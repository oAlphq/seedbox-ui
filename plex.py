"""
Pont (lecture seule) vers Plex Media Server.

Jeton : - lu automatiquement dans le Preferences.xml de Plex sur la seedbox (via SSH ou en local) ;
        - sinon, connexion au compte Plex par code PIN (app.plex.tv/link), jeton mémorisé localement.
Serveur : trouvé via l'API de plex.tv (adresses https *.plex.direct), puis mémorisé.
Le jeton n'est jamais envoyé au navigateur : toutes les requêtes passent par ici.
"""
import http.client
import json
import os
import re
import secrets
import sys
import threading
import time
from urllib.parse import quote, urlencode, urlparse

from flask import Blueprint, Response, jsonify, request

import tls

bp = Blueprint("plex", __name__)
_S = None
_need_conn = None

PRODUCT = "Seedbox UI"
STATE = {"token": None, "source": None, "base": None, "server": None, "machine": None, "ssh_id": None, "error": None}
_lock = threading.Lock()


# --------------------------------------------------------------------------- mémoire locale
def _state_file():
    d = os.path.expanduser("~/Library/Application Support/SeedboxUI" if sys.platform == "darwin" else "~/.config/seedboxui")
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, "plex.json")


def _load():
    try:
        with open(_state_file()) as f:
            return json.load(f)
    except Exception:
        return {}


def _save(d):
    try:
        cur = _load()
        cur.update(d)
        with open(_state_file(), "w") as f:
            json.dump(cur, f)
        os.chmod(_state_file(), 0o600)
    except Exception:
        pass


def client_id():
    d = _load()
    if not d.get("client_id"):
        d["client_id"] = "seedboxui-" + secrets.token_hex(8)
        _save({"client_id": d["client_id"]})
    return d["client_id"]


def plex_headers(token=None):
    h = {"Accept": "application/json", "X-Plex-Product": PRODUCT, "X-Plex-Client-Identifier": client_id(),
         "X-Plex-Version": "1.0", "X-Plex-Platform": "Web", "X-Plex-Device-Name": PRODUCT}
    if token:
        h["X-Plex-Token"] = token
    return h


# --------------------------------------------------------------------------- HTTP
def https(method, url, headers=None, body=None, timeout=20):
    u = urlparse(url)
    conn_cls = http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection
    kw = {"timeout": timeout}
    if u.scheme == "https":
        kw["context"] = tls.context()
    c = conn_cls(u.hostname, u.port or (443 if u.scheme == "https" else 80), **kw)
    try:
        path = u.path or "/"
        if u.query:
            path += "?" + u.query
        c.request(method, path, body=body, headers=headers or {})
        r = c.getresponse()
        return r.status, dict((k.lower(), v) for k, v in r.getheaders()), r.read()
    finally:
        c.close()


# --------------------------------------------------------------------------- jeton
def token_from_seedbox():
    """Cherche le jeton du serveur Plex installé sur la seedbox (Preferences.xml)."""
    cmd = (r"""for f in $(find ~/.apps ~/.config ~/.local ~/Library -maxdepth 7 -name Preferences.xml -path '*Plex Media Server*' 2>/dev/null | head -3); do """
           r"""echo "###$f"; grep -o 'PlexOnlineToken="[^"]*"\|ProcessedMachineIdentifier="[^"]*"\|ManualPortMappingPort="[^"]*"' "$f"; done""")
    try:
        _, out, _ = _S.run(cmd, timeout=30)
    except Exception:
        return None, None
    tok = re.search(r'PlexOnlineToken="([^"]+)"', out)
    mid = re.search(r'ProcessedMachineIdentifier="([^"]+)"', out)
    return (tok.group(1) if tok else None), (mid.group(1) if mid else None)


def find_server(token, machine=None):
    """Liste les serveurs du compte via plex.tv et renvoie (base_url, nom, machine) qui répond."""
    st, _, data = https("GET", "https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1", plex_headers(token))
    if st == 401:
        raise PermissionError("jeton Plex refusé")
    if st != 200:
        raise IOError(f"plex.tv répond {st}")
    servers = [r for r in json.loads(data) if "server" in (r.get("provides") or "")]
    if machine:
        servers.sort(key=lambda r: r.get("clientIdentifier") != machine)
    servers.sort(key=lambda r: not r.get("owned"))
    errors = []
    for srv in servers:
        tok = srv.get("accessToken") or token
        # https direct d'abord, relais Plex en dernier recours
        conns = sorted(srv.get("connections") or [], key=lambda c: (c.get("relay", False), c.get("protocol") != "https", c.get("local", False)))
        for c in conns:
            uri = c.get("uri")
            try:
                s2, _, _ = https("GET", uri + "/identity", plex_headers(tok), timeout=6)
                if s2 == 200:
                    return uri, srv.get("name"), srv.get("clientIdentifier"), tok, bool(c.get("relay"))
            except Exception as e:
                errors.append(f"{uri.split('//')[-1][:40]} : {e.__class__.__name__}")
    raise IOError("aucun serveur Plex joignable" + (f" ({' · '.join(errors[:3])})" if errors else ""))


def check_pin(pid):
    """Demande à plex.tv si le code PIN a été validé ; mémorise alors le jeton du compte."""
    st, _, data = https("GET", f"https://plex.tv/api/v2/pins/{pid}", plex_headers())
    tok = json.loads(data).get("authToken") if st == 200 else None
    if tok:
        _save({"token": tok, "pin": None})
    return st, tok


def pending_pin():
    """Code en attente (plex.tv les garde 30 min) : l'iPhone peut recharger l'appli pendant la connexion."""
    pin = _load().get("pin")
    return pin if pin and time.time() - pin["ts"] < 25 * 60 else None


def ensure(force=False):
    with _lock:
        if not force and STATE["base"] and STATE["ssh_id"] == id(_S.client):
            return True
        STATE.update(base=None, error=None)
        pin = pending_pin()
        if pin:
            _safe(lambda: check_pin(pin["id"]))
        saved = _load()
        candidates = []
        tok, mid = token_from_seedbox()
        if tok:
            candidates.append((tok, "seedbox", mid))
        if saved.get("token"):
            candidates.append((saved["token"], "compte", saved.get("machine")))
        if not candidates:
            STATE["error"] = "login"
            return False
        for tok, source, machine in candidates:
            try:
                base, name, machine2, srv_tok, relay = find_server(tok, machine or saved.get("machine"))
                STATE.update(token=srv_tok, source=source, base=base, server=name, machine=machine2,
                             ssh_id=id(_S.client), relay=relay)
                _save({"machine": machine2, "base": base})
                return True
            except PermissionError:
                if source == "compte":
                    _save({"token": None})
                STATE["error"] = "login"
            except Exception as e:
                STATE["error"] = str(e)
        return False


def warmup():
    threading.Thread(target=lambda: _safe(ensure), daemon=True).start()


def _safe(fn):
    try:
        fn()
    except Exception:
        pass


# --------------------------------------------------------------------------- routes
def need_ssh(fn):
    from functools import wraps

    @wraps(fn)
    def w(*a, **kw):
        return _need_conn(fn)(*a, **kw)
    return w


@bp.get("/api/plex/status")
@need_ssh
def plex_status():
    ok = ensure(force=request.args.get("refresh") == "1")
    if ok:
        return jsonify(connected=True, server=STATE["server"], source=STATE["source"], relay=STATE.get("relay", False))
    return jsonify(connected=False, needs_login=STATE["error"] == "login", error=None if STATE["error"] == "login" else STATE["error"])


@bp.post("/api/plex/pin")
@need_ssh
def plex_pin():
    pin = pending_pin()
    if not pin:
        st, _, data = https("POST", "https://plex.tv/api/v2/pins?strong=true", plex_headers(), body=b"")
        if st not in (200, 201):
            return jsonify(error=f"plex.tv répond {st}"), 502
        pin = json.loads(data)
        _save({"pin": {"id": pin["id"], "code": pin["code"], "ts": time.time()}})
    params = {"clientID": client_id(), "code": pin["code"], "context[device][product]": PRODUCT}
    url = "https://app.plex.tv/auth#?" + urlencode(params)
    return jsonify(id=pin["id"], code=pin["code"], url=url)


@bp.get("/api/plex/pin/<int:pid>")
@need_ssh
def plex_pin_check(pid):
    st, tok = check_pin(pid)
    if st != 200:
        return jsonify(error=f"plex.tv répond {st}"), 502
    if not tok:
        return jsonify(done=False)
    ok = ensure(force=True)
    return jsonify(done=True, connected=ok, error=None if ok else STATE["error"])


@bp.post("/api/plex/logout")
@need_ssh
def plex_logout():
    _save({"token": None, "machine": None, "base": None, "pin": None})
    STATE.update(token=None, base=None, error="login")
    return jsonify(ok=True)


@bp.get("/api/plex/raw/<path:sub>")
@need_ssh
def plex_raw(sub):
    if ".." in sub.split("/"):
        return jsonify(error="Chemin invalide."), 400
    if not ensure():
        return jsonify(error="Plex non connecté"), 409
    qs = request.query_string.decode()
    qs = "&".join(p for p in qs.split("&") if p and not p.startswith("t="))
    url = STATE["base"] + "/" + quote(sub, safe="/:") + (("?" + qs) if qs else "")
    h = plex_headers(STATE["token"])
    h["X-Plex-Container-Start"] = request.headers.get("X-Plex-Container-Start", "0")
    h["X-Plex-Container-Size"] = request.headers.get("X-Plex-Container-Size", "5000")
    try:
        st, hd, data = https("GET", url, h, timeout=45)
    except Exception as e:
        STATE["base"] = None
        return jsonify(error=f"Plex ne répond pas : {e}"), 502
    if st >= 400:
        return jsonify(error=f"Plex répond {st}"), st
    return Response(data, status=200, content_type=hd.get("content-type", "application/json"))


@bp.get("/api/plex/img")
@need_ssh
def plex_img():
    if not ensure():
        return "", 404
    path = request.args.get("path", "")
    if not path.startswith("/library/"):
        return "", 400
    w = min(int(request.args.get("w", 240)), 800)
    hgt = int(w * 1.5)
    url = (STATE["base"] + "/photo/:/transcode?" +
           urlencode({"width": w, "height": hgt, "minSize": 1, "upscale": 1, "url": path}))
    try:
        st, hd, data = https("GET", url, plex_headers(STATE["token"]), timeout=30)
    except Exception:
        return "", 502
    if st != 200:
        return "", st
    resp = Response(data, content_type=hd.get("content-type", "image/jpeg"))
    resp.headers["Cache-Control"] = "private, max-age=86400"
    return resp


def init(flask_app, session, need_conn):
    global _S, _need_conn
    _S, _need_conn = session, need_conn
    flask_app.register_blueprint(bp)
