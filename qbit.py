"""
Pont vers l'API Web de qBittorrent (v2).

Deux façons de joindre qBittorrent, essayées dans cet ordre :
  1. via la connexion SSH déjà ouverte (tunnel vers le port local de qBittorrent sur la seedbox,
     port lu dans ~/.config/qBittorrent/qBittorrent.conf) ;
  2. via HTTPS : https://<utilisateur>.<serveur>/qbittorrent (proxy Ultra.cc).

Le navigateur appelle /api/qb/v2/<méthode> ; on relaie vers /api/v2/<méthode> en ajoutant le
cookie de session qBittorrent, et on se reconnecte tout seul si la session expire.
"""
import http.client
import json
import shlex
import ssl  # noqa: F401

import tls
import subprocess
import sys
import threading
import uuid
from urllib.parse import quote, urlencode

from flask import Blueprint, Response, jsonify, request

bp = Blueprint("qbit", __name__)
_S = None          # session SSH (fournie par app.py via init)
_need_conn = None  # décorateur d'app.py (vérifie connexion SSH + jeton)
KEYCHAIN_SERVICE = "SeedboxUI-qBittorrent"


# --------------------------------------------------------------------------- trousseau macOS
import macauth  # noqa: E402


def keychain_get(account):
    return macauth.keychain_get(KEYCHAIN_SERVICE, account)


def keychain_set(account, password):
    return macauth.keychain_set(KEYCHAIN_SERVICE, account, password)


def keychain_delete(account):
    macauth.keychain_delete(KEYCHAIN_SERVICE, account)


# --------------------------------------------------------------------------- connexion HTTP
def _parse_http(raw):
    """Découpe une réponse HTTP brute en (status, headers, body) ; gère le 'chunked'."""
    head, _, body = raw.partition(b"\r\n\r\n")
    lines = head.decode("iso-8859-1").split("\r\n")
    status = int(lines[0].split()[1])
    headers = []
    for line in lines[1:]:
        k, _, v = line.partition(":")
        headers.append((k.strip(), v.strip()))
    hd = {k.lower(): v for k, v in headers}
    if "chunked" in hd.get("transfer-encoding", "").lower():
        out, rest = b"", body
        while rest:
            size_line, _, rest = rest.partition(b"\r\n")
            n = int(size_line.split(b";")[0] or b"0", 16)
            if n == 0:
                break
            out += rest[:n]
            rest = rest[n + 2:]
        body = out
    elif "content-length" in hd:
        body = body[:int(hd["content-length"])]
    return status, headers, body


def tunnel_request(transport, addr, port, method, path, body=None, headers=None, timeout=30):
    """Requête HTTP/1.1 envoyée dans un canal 'direct-tcpip' de la session SSH.
    On lit tout jusqu'à la fermeture (Connection: close), sans passer par http.client."""
    ch = transport.open_channel("direct-tcpip", (addr, port), ("127.0.0.1", 0), timeout=timeout)
    ch.settimeout(timeout)
    try:
        body = body.encode() if isinstance(body, str) else (body or b"")
        h = {"Host": f"{addr}:{port}", "Connection": "close", "Accept-Encoding": "identity"}
        h.update(headers or {})
        if body or method == "POST":
            h["Content-Length"] = str(len(body))
        req = f"{method} {path} HTTP/1.1\r\n" + "".join(f"{k}: {v}\r\n" for k, v in h.items()) + "\r\n"
        ch.sendall(req.encode("utf-8") + body)
        chunks = []
        while True:
            data = ch.recv(65536)
            if not data:
                break
            chunks.append(data)
            raw = b"".join(chunks)
            # Réponse complète avec Content-Length : inutile d'attendre la fermeture
            if b"\r\n\r\n" in raw:
                head = raw.split(b"\r\n\r\n", 1)[0].lower()
                for line in head.split(b"\r\n"):
                    if line.startswith(b"content-length:"):
                        if len(raw) - len(head) - 4 >= int(line.split(b":")[1]):
                            return _parse_http(raw)
        return _parse_http(b"".join(chunks))
    finally:
        ch.close()


class QB:
    def __init__(self):
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        self.mode = None          # "tunnel" | "https"
        self.port = None
        self.addr = "127.0.0.1"
        self.https_host = None
        self.base = ""            # préfixe d'URL (/qbittorrent en mode https)
        self.cookie = None
        self.username = None
        self.password = None
        self.version = None
        self.ssh_id = None        # pour détecter un changement de session SSH

    def _conn(self):
        return http.client.HTTPSConnection(self.https_host, 443, timeout=30,
                                           context=tls.context())

    def raw(self, method, path, body=None, headers=None):
        """Requête brute vers qBittorrent. Renvoie (status, headers, body_bytes)."""
        h = {"User-Agent": "SeedboxUI"}
        if self.mode == "https":
            # qBittorrent vérifie que Referer/Origin correspondent à l'hôte (protection CSRF)
            h["Referer"] = f"https://{self.https_host}{self.base}/"
            h["Origin"] = f"https://{self.https_host}"
        if self.cookie:
            h["Cookie"] = self.cookie
        h.update(headers or {})
        if self.mode == "tunnel":
            return tunnel_request(_S.client.get_transport(), self.addr, self.port, method,
                                  self.base + path, body, h)
        c = self._conn()
        try:
            c.request(method, self.base + path, body=body, headers=h)
            r = c.getresponse()
            data = r.read()
            return r.status, r.getheaders(), data
        finally:
            c.close()

    def login(self):
        body = urlencode({"username": self.username, "password": self.password or ""})
        status, headers, data = self.raw("POST", "/api/v2/auth/login", body,
                                         {"Content-Type": "application/x-www-form-urlencoded"})
        for k, v in headers:
            if k.lower() == "set-cookie" and v.split("=", 1)[0] in ("SID", "QBT_SID"):
                self.cookie = v.split(";", 1)[0]
        text = data.decode("utf-8", "replace").strip()
        if status == 403:
            raise PermissionError("Trop d'échecs : qBittorrent a bloqué l'IP temporairement.")
        return status == 200 and text.lower().startswith("ok")

    def probe(self):
        """True si l'API répond sans (nouvelle) authentification."""
        status, _, data = self.raw("GET", "/api/v2/app/version")
        if status == 200:
            self.version = data.decode().strip()
            return True
        return False

    def request(self, method, path, body=None, headers=None):
        status, h, data = self.raw(method, path, body, headers)
        if status == 403 and self.password is not None:   # session expirée : reconnexion
            if self.login():
                status, h, data = self.raw(method, path, body, headers)
        return status, h, data


QBI = QB()


def ssh_session():
    return _S


def discover_port(S):
    """Lit le port (et l'adresse) de l'interface web dans la config qBittorrent de la seedbox."""
    cmd = ("f=$(ls ~/.config/qBittorrent/qBittorrent.conf 2>/dev/null || "
           "find ~ -maxdepth 4 -name qBittorrent.conf 2>/dev/null | head -1); "
           "[ -n \"$f\" ] && grep -E '^WebUI\\\\(Port|Address)=' \"$f\"")
    code, out, _ = S.run(cmd, timeout=20)
    port, addr = None, "127.0.0.1"
    for line in out.splitlines():
        k, _, v = line.partition("=")
        v = v.strip()
        if k.endswith("Port") and v.isdigit():
            port = int(v)
        elif k.endswith("Address") and v not in ("", "*", "0.0.0.0", "::"):
            addr = v
    return port, addr


# --------------------------------------------------------------------------- mémoire locale
def _state_path():
    import os
    if sys.platform == "darwin":
        d = os.path.expanduser("~/Library/Application Support/SeedboxUI")
    else:
        d = os.path.expanduser("~/.config/seedboxui")
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, "qbittorrent.json")


def _state_load():
    try:
        with open(_state_path()) as f:
            return json.load(f)
    except Exception:
        return {}


def _state_save(account, data):
    try:
        st = _state_load()
        st[account] = data
        with open(_state_path(), "w") as f:
            json.dump(st, f)
    except Exception:
        pass


class AuthFailed(Exception):
    pass


def _auth(password):
    """Connexion sur le mode déjà choisi. Lève AuthFailed si qBittorrent refuse."""
    if password is None:
        if QBI.probe():                       # pas de mot de passe demandé (accès local autorisé)
            return
        raise AuthFailed("mot de passe requis")
    if not QBI.login():                       # 1 requête
        raise AuthFailed("identifiants refusés")
    if not QBI.probe():                       # 1 requête (version)
        raise AuthFailed("session refusée")


def try_connect(username, password, port_override=None):
    """Connexion rapide : mode et port mémorisés d'abord, détection complète seulement si besoin.
    Renvoie (ok, message)."""
    S = ssh_session()
    account = f"{S.info.get('username')}@{S.info.get('host')}"
    saved = _state_load().get(account, {})
    QBI.reset()
    QBI.username, QBI.password = username, password
    QBI.ssh_id = id(S.client)
    errors = []

    def via_tunnel(port, addr):
        QBI.mode, QBI.port, QBI.addr, QBI.base, QBI.cookie = "tunnel", port, addr, "", None
        _auth(password)

    def via_https():
        QBI.mode, QBI.base, QBI.cookie = "https", "/qbittorrent", None
        QBI.https_host = f"{S.info['username']}.{S.info['host']}"
        _auth(password)

    attempts = []
    if port_override:
        attempts.append(("tunnel", int(port_override), "127.0.0.1"))
    elif saved.get("mode") == "https":
        attempts.append(("https", None, None))
    elif saved.get("port"):
        attempts.append(("tunnel", saved["port"], saved.get("addr", "127.0.0.1")))
    attempts.append(("discover", None, None))
    attempts.append(("https", None, None))

    tried = set()
    for kind, port, addr in attempts:
        try:
            if kind == "discover":
                port, addr = discover_port(S)   # commande SSH : seulement si le port mémorisé échoue
                if not port:
                    errors.append("port de qBittorrent introuvable")
                    continue
                kind = "tunnel"
            key = (kind, port)
            if key in tried:
                continue
            tried.add(key)
            via_tunnel(port, addr) if kind == "tunnel" else via_https()
            _state_save(account, {"mode": QBI.mode, "port": QBI.port, "addr": QBI.addr})
            return True, None
        except AuthFailed as e:
            # qBittorrent a répondu : inutile d'essayer un autre chemin
            QBI.reset()
            return False, str(e)
        except PermissionError as e:
            QBI.reset()
            return False, str(e)
        except Exception as e:
            errors.append(f"{kind} : {e}")

    QBI.reset()
    return False, " · ".join(errors)


def autoconnect():
    """Connexion automatique avec le mot de passe du Trousseau (ou sans, si non requis)."""
    S = ssh_session()
    if not S or not S.alive():
        return False
    with QBI.lock:
        if QBI.version and QBI.ssh_id == id(S.client):
            return True
        ok, _ = try_connect(S.info["username"], keychain_get(account_key()))
        return ok


def autoconnect_background():
    """Lancé juste après la connexion SSH : qBittorrent est prêt quand on ouvre l'onglet."""
    threading.Thread(target=lambda: _safe(autoconnect), daemon=True).start()


def _safe(fn):
    try:
        fn()
    except Exception:
        pass


def account_key():
    S = ssh_session()
    return f"{S.info.get('username')}@{S.info.get('host')}"


def need_ssh(fn):
    from functools import wraps

    @wraps(fn)
    def wrapper(*a, **kw):
        return _need_conn(fn)(*a, **kw)
    return wrapper


def init(flask_app, session, need_conn):
    global _S, _need_conn
    _S, _need_conn = session, need_conn
    flask_app.register_blueprint(bp)


# --------------------------------------------------------------------------- routes
@bp.get("/api/qb/status")
@need_ssh
def qb_status():
    S = ssh_session()
    ok = autoconnect()   # attend la connexion d'arrière-plan si elle est déjà en cours
    if ok:
        return jsonify(connected=True, version=QBI.version, mode=QBI.mode)
    return jsonify(connected=False, username=S.info["username"], keychain=sys.platform == "darwin")


@bp.post("/api/qb/connect")
@need_ssh
def qb_connect():
    d = request.get_json(force=True)
    S = ssh_session()
    user = (d.get("username") or S.info["username"]).strip()
    with QBI.lock:
        ok, msg = try_connect(user, d.get("password") or "", d.get("port") or None)
    if not ok:
        return jsonify(error=f"Connexion à qBittorrent impossible ({msg})."), 401
    if d.get("remember"):
        keychain_set(account_key(), d.get("password") or "")
    return jsonify(connected=True, version=QBI.version, mode=QBI.mode)


@bp.post("/api/qb/logout")
@need_ssh
def qb_logout():
    keychain_delete(account_key())
    QBI.reset()
    return jsonify(ok=True)


@bp.route("/api/qb/v2/<path:method>", methods=["GET", "POST"])
@need_ssh
def qb_proxy(method):
    if not QBI.version or QBI.ssh_id != id(ssh_session().client):
        return jsonify(error="qBittorrent non connecté."), 409
    if ".." in method.split("/"):
        return jsonify(error="Chemin invalide."), 400
    path = "/api/v2/" + quote(method, safe="/")
    if request.query_string:
        path += "?" + request.query_string.decode()
    body, headers = None, {}
    if request.method == "POST":
        body = request.get_data()
        headers["Content-Type"] = request.headers.get("Content-Type", "application/x-www-form-urlencoded")
    try:
        status, h, data = QBI.request(request.method, path, body, headers)
    except Exception as e:
        return jsonify(error=f"qBittorrent ne répond pas : {e}"), 502
    ctype = next((v for k, v in h if k.lower() == "content-type"), "text/plain")
    if status >= 400:
        msg = data.decode("utf-8", "replace").strip() or f"Erreur {status}"
        return jsonify(error=msg, status=status), status
    return Response(data, status=status, content_type=ctype)
