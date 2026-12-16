"""
Pont vers les applis « *arr » de la seedbox (Radarr, Prowlarr, et la détection de Sonarr…).

Détection : via SSH, on lit les config.xml (port, UrlBase, ApiKey) dans ~/.apps (Ultra.cc),
~/.config, etc. Aucun mot de passe à saisir : la clé API suffit.

Accès : - Ultra.cc (applis en conteneur Docker) : https://<utilisateur>.<serveur>/<urlbase>
        - sinon : tunnel SSH vers 127.0.0.1:<port>
Le chemin qui marche est mémorisé.

Le navigateur appelle /api/arr/<appli>/<chemin API> ; on relaie vers <urlbase>/api/vN/<chemin>.
"""
import http.client
import json
import re
import ssl  # noqa: F401

import tls
import threading
from urllib.parse import quote

from flask import Blueprint, Response, jsonify, request

bp = Blueprint("arr", __name__)
_S = None
_need_conn = None

API_VERSION = {"radarr": "v3", "sonarr": "v3", "prowlarr": "v1", "lidarr": "v1", "readarr": "v1"}
SUPPORTED_UI = ("radarr", "prowlarr")
APPS = {}            # nom -> {type, port, urlbase, apikey, mode, version, ...}
_lock = threading.Lock()
_ssh_id = [None]


def _tunnel_request(*a, **kw):
    from qbit import tunnel_request
    return tunnel_request(*a, **kw)


# --------------------------------------------------------------------------- détection
DISCOVER_CMD = r"""for f in $(ls -d ~/.apps/*/config.xml ~/.config/*/config.xml ~/.config/*/*/config.xml 2>/dev/null); do
  if grep -q '<ApiKey>' "$f" 2>/dev/null; then echo "###FILE $f"; cat "$f"; fi
done"""


def _tag(xml, name):
    m = re.search(rf"<{name}>(.*?)</{name}>", xml, re.S | re.I)
    return m.group(1).strip() if m else ""


def discover():
    code, out, _ = _S.run(DISCOVER_CMD, timeout=30)
    found = {}
    for block in out.split("###FILE ")[1:]:
        path, _, xml = block.partition("\n")
        low = path.lower()
        kind = next((k for k in API_VERSION if f"/{k}" in low), None)
        if not kind:
            continue
        name = kind if kind not in found else f"{kind}-{len(found)}"
        port = _tag(xml, "Port")
        found[name] = {
            "name": name, "type": kind, "path": path.strip(),
            "port": int(port) if port.isdigit() else None,
            "urlbase": ("/" + _tag(xml, "UrlBase").strip("/")) if _tag(xml, "UrlBase").strip("/") else "",
            "bind": _tag(xml, "BindAddress") or "*",
            "apikey": _tag(xml, "ApiKey"),
            "mode": None, "version": None, "error": None,
        }
    return found


# --------------------------------------------------------------------------- requêtes
def _https_host():
    return f"{_S.info['username']}.{_S.info['host']}"


def raw(app, method, path, body=None, headers=None, mode=None):
    """Requête vers l'appli. path = chemin après l'UrlBase (ex. /api/v3/movie)."""
    mode = mode or app["mode"]
    h = {"X-Api-Key": app["apikey"], "Accept": "application/json", "User-Agent": "SeedboxUI"}
    h.update(headers or {})
    full = app["urlbase"] + path
    if mode == "tunnel":
        addr = "127.0.0.1" if app["bind"] in ("*", "", "0.0.0.0", "::") else app["bind"]
        return _tunnel_request(_S.client.get_transport(), addr, app["port"], method, full, body, h, timeout=60)
    # https (proxy nginx Ultra.cc) : l'UrlBase est souvent /<type>
    base = app["urlbase"] or f"/{app['type']}"
    c = http.client.HTTPSConnection(_https_host(), 443, timeout=60, context=tls.context())
    try:
        c.request(method, base + path, body=body, headers=h)
        r = c.getresponse()
        return r.status, r.getheaders(), r.read()
    finally:
        c.close()


def _probe(app, mode):
    st, _, data = raw(app, "GET", f"/api/{API_VERSION[app['type']]}/system/status", mode=mode)
    if st == 200:
        info = json.loads(data)
        return info
    if st == 401:
        raise PermissionError("clé API refusée")
    raise IOError(f"réponse {st}")


def connect_app(app, saved_mode=None):
    order = ["https", "tunnel"] if _S.info["host"].endswith("usbx.me") else ["tunnel", "https"]
    if saved_mode in order:
        order.remove(saved_mode)
        order.insert(0, saved_mode)
    errors = []
    for mode in order:
        if mode == "tunnel" and not app["port"]:
            continue
        try:
            info = _probe(app, mode)
            app["mode"], app["version"], app["error"] = mode, info.get("version"), None
            app["instance"] = info.get("instanceName") or info.get("appName") or app["type"].title()
            return True
        except PermissionError as e:
            app["error"] = str(e)
            return False
        except Exception as e:
            errors.append(f"{mode} : {e}")
    app["error"] = " · ".join(errors) or "injoignable"
    return False


# --------------------------------------------------------------------------- mémoire locale
def _state_file():
    import os
    import sys
    d = os.path.expanduser("~/Library/Application Support/SeedboxUI" if sys.platform == "darwin"
                           else "~/.config/seedboxui")
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, "arr.json")


def _state(account=None, data=None):
    try:
        with open(_state_file()) as f:
            st = json.load(f)
    except Exception:
        st = {}
    if account and data is not None:
        st[account] = data
        try:
            with open(_state_file(), "w") as f:
                json.dump(st, f)
        except Exception:
            pass
    return st


def ensure_apps(force=False):
    """Détecte et connecte les applis (une fois par session SSH)."""
    with _lock:
        if not force and _ssh_id[0] == id(_S.client) and APPS:
            return APPS
        APPS.clear()
        account = f"{_S.info['username']}@{_S.info['host']}"
        saved = _state().get(account, {})
        found = discover()
        threads = []
        for name, app in found.items():
            t = threading.Thread(target=connect_app, args=(app, saved.get(name)))
            t.start()
            threads.append(t)
        for t in threads:
            t.join(70)
        APPS.update(found)
        _ssh_id[0] = id(_S.client)
        _state(account, {n: a["mode"] for n, a in APPS.items() if a["mode"]})
        return APPS


def background_warmup():
    def run():
        try:
            ensure_apps()
        except Exception:
            pass
    threading.Thread(target=run, daemon=True).start()


# --------------------------------------------------------------------------- routes
def need_ssh(fn):
    from functools import wraps

    @wraps(fn)
    def wrapper(*a, **kw):
        return _need_conn(fn)(*a, **kw)
    return wrapper


@bp.get("/api/arr/apps")
@need_ssh
def arr_apps():
    apps = ensure_apps(force=request.args.get("refresh") == "1")
    out = []
    for a in apps.values():
        out.append({k: a.get(k) for k in ("name", "type", "mode", "version", "error", "instance", "urlbase")}
                   | {"supported": a["type"] in SUPPORTED_UI, "connected": bool(a["mode"])})
    return jsonify(apps=out)


@bp.route("/api/arr/<name>/<path:sub>", methods=["GET", "POST", "PUT", "DELETE"])
@need_ssh
def arr_proxy(name, sub):
    if ".." in sub.split("/"):
        return jsonify(error="Chemin invalide."), 400
    if _ssh_id[0] != id(_S.client):
        ensure_apps()
    app = APPS.get(name)
    if not app or not app["mode"]:
        return jsonify(error=f"{name} n'est pas connecté."), 409
    path = f"/api/{API_VERSION[app['type']]}/" + quote(sub, safe="/")
    if request.query_string:
        path += "?" + request.query_string.decode()
    body, headers = None, {}
    if request.method in ("POST", "PUT"):
        body = request.get_data()
        headers["Content-Type"] = request.headers.get("Content-Type", "application/json")
    try:
        st, h, data = raw(app, request.method, path, body, headers)
    except Exception as e:
        return jsonify(error=f"{app['type'].title()} ne répond pas : {e}"), 502
    ctype = next((v for k, v in h if k.lower() == "content-type"), "application/json")
    if st >= 400:
        msg = data.decode("utf-8", "replace").strip()
        try:
            j = json.loads(msg)
            if isinstance(j, list):
                msg = " · ".join(x.get("errorMessage") or str(x) for x in j)
            elif isinstance(j, dict):
                msg = j.get("message") or j.get("error") or msg
        except Exception:
            pass
        return jsonify(error=msg[:500] or f"Erreur {st}", status=st), st
    return Response(data, status=st, content_type=ctype)


def init(flask_app, session, need_conn):
    global _S, _need_conn
    _S, _need_conn = session, need_conn
    flask_app.register_blueprint(bp)
