"""
Seedbox UI — version « serveur », installée directement sur la seedbox.

Elle réutilise toute l'appli (app.py, qbit.py, arr.py) mais :
  - remplace la connexion SSH par un accès local (fichiers, commandes, connexions directes) ;
  - ajoute une vraie authentification web : mot de passe (scrypt) + clés d'accès (Face ID /
    Touch ID via WebAuthn), sessions par cookie sécurisé, blocage après plusieurs échecs.

Configuration : ~/.config/seedboxui-server/config.json (écrite par l'installateur de l'appli Mac).
Écoute uniquement sur 127.0.0.1 ; l'accès public passe par le nginx d'Ultra.cc
(https://<utilisateur>.<serveur>/seedboxui/).
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import socket
import stat as stmod
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.environ.setdefault("SEEDBOX_UI_NO_BROWSER", "1")

import app as A  # noqa: E402
from flask import jsonify, make_response, request  # noqa: E402

CONF_DIR = os.environ.get("SEEDBOX_SERVER_CONF", os.path.expanduser("~/.config/seedboxui-server"))
CONF_FILE = os.path.join(CONF_DIR, "config.json")
SESS_FILE = os.path.join(CONF_DIR, "sessions.json")
SESSION_DAYS = 30
COOKIE = "sbx_session"


# =========================================================================== configuration
def load_conf():
    with open(CONF_FILE) as f:
        return json.load(f)


def save_conf(c):
    tmp = CONF_FILE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(c, f, indent=1)
    os.chmod(tmp, 0o600)
    os.replace(tmp, CONF_FILE)


CONF = load_conf()
BASE = CONF.get("base", "/seedboxui").rstrip("/")
A.i18n.forced = CONF.get("lang")   # langue choisie à l'installation (config.json)
RP_ID = CONF.get("rp_id") or f"{CONF['username']}.{CONF['host']}"
ORIGIN = CONF.get("origin") or f"https://{RP_ID}"
A.ALLOWED_HOSTS.add(RP_ID)   # app.py refuse tout autre en-tête Host / Origin


# =========================================================================== accès local
class LocalAttr:
    def __init__(self, name, st):
        self.filename = name
        self.st_mode, self.st_size, self.st_mtime = st.st_mode, st.st_size, int(st.st_mtime)


class LocalFile:
    def __init__(self, path, mode):
        self.f = open(path, mode)

    def prefetch(self, *a):
        pass

    def set_pipelined(self, *a):
        pass

    def read(self, n=-1):
        return self.f.read(n)

    def write(self, data):
        return self.f.write(data)

    def close(self):
        self.f.close()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.close()


class LocalSFTP:
    """Même interface que paramiko.SFTPClient, pour les méthodes utilisées par app.py."""

    def listdir_attr(self, path):
        out = []
        with os.scandir(path) as it:
            for e in it:
                try:
                    out.append(LocalAttr(e.name, e.stat(follow_symlinks=False)))
                except OSError:
                    pass
        return out

    def stat(self, path):
        return os.stat(path)

    def lstat(self, path):
        return os.lstat(path)

    def mkdir(self, path, mode=0o755):
        os.mkdir(path, mode)

    def rename(self, src, dst):
        if os.path.exists(dst):
            raise IOError(f"« {os.path.basename(dst)} » existe déjà")
        os.rename(src, dst)

    def posix_rename(self, src, dst):
        os.replace(src, dst)

    def open(self, path, mode="rb"):
        return LocalFile(path, mode if "b" in mode else mode + "b")

    def normalize(self, path):
        return os.path.realpath(os.path.expanduser("~") if path in (".", "") else path)

    def close(self):
        pass


class LocalChannel:
    """Remplace un canal SSH 'exec' (utilisé pour le téléchargement d'un dossier en .tar)."""

    def __init__(self):
        self.p = None

    def exec_command(self, cmd):
        self.p = subprocess.Popen(["bash", "-c", cmd], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)

    def recv(self, n):
        return self.p.stdout.read1(n) if self.p else b""

    def close(self):
        if self.p and self.p.poll() is None:
            self.p.kill()


class LocalTransport:
    def open_channel(self, kind, dest, src=None, timeout=30):
        # Connexion directe (qBittorrent, applis locales) au lieu d'un tunnel SSH
        return socket.create_connection(dest, timeout=timeout)

    def open_session(self):
        return LocalChannel()

    def is_active(self):
        return True

    def set_keepalive(self, *a):
        pass


class LocalClient:
    def __init__(self):
        self.t = LocalTransport()

    def get_transport(self):
        return self.t

    def close(self):
        pass


class Sessions:
    """Sessions web (une par appareil), conservées sur disque pour survivre aux redémarrages."""

    def __init__(self):
        self.lock = threading.Lock()
        try:
            with open(SESS_FILE) as f:
                self.data = json.load(f)
        except Exception:
            self.data = {}
        self._purge()

    def _save(self):
        tmp = SESS_FILE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.data, f)
        os.chmod(tmp, 0o600)
        os.replace(tmp, SESS_FILE)

    def _purge(self):
        now = time.time()
        self.data = {k: v for k, v in self.data.items() if v.get("exp", 0) > now}

    def create(self, how):
        tok = secrets.token_urlsafe(32)
        with self.lock:
            self._purge()
            self.data[tok] = {"exp": time.time() + SESSION_DAYS * 86400, "created": time.time(), "how": how,
                              "ua": request.headers.get("User-Agent", "")[:160], "ip": client_ip()}
            self._save()
        return tok

    def valid(self, tok):
        if not tok:
            return False
        with self.lock:
            s = self.data.get(tok)
            if not s or s["exp"] < time.time():
                return False
            # prolongation glissante (au plus une écriture par heure)
            new_exp = time.time() + SESSION_DAYS * 86400
            if new_exp - s["exp"] > 3600:
                s["exp"] = new_exp
                self._save()
            return True

    def drop(self, tok=None, all_=False):
        with self.lock:
            if all_:
                self.data = {}
            else:
                self.data.pop(tok, None)
            self._save()


SESSIONS = Sessions()


class LocalSession:
    def __init__(self):
        self.lock = threading.Lock()
        self.client = LocalClient()
        self.sftp = LocalSFTP()
        home = os.path.realpath(os.path.expanduser("~"))
        self.info = {"host": CONF["host"], "port": 0, "username": CONF["username"], "home": home, "mode": "server"}
        self.token = None

    def alive(self):
        return True

    def token_ok(self, tok):
        # le jeton (en-tête X-Token ou paramètre t) doit correspondre au cookie de session
        cookie = request.cookies.get(COOKIE)
        return (bool(tok) and bool(cookie) and hmac.compare_digest(str(tok), csrf_token(cookie))
                and SESSIONS.valid(cookie))

    def new_sftp(self):
        return LocalSFTP()

    def run(self, cmd, timeout=600):
        p = subprocess.run(["bash", "-c", cmd], capture_output=True, timeout=timeout)
        return p.returncode, p.stdout.decode("utf-8", "replace"), p.stderr.decode("utf-8", "replace")

    def close(self):
        pass

    def connect(self, *a, **kw):
        raise PermissionError("Indisponible en mode serveur")


# On remplace la session SSH partagée par la session locale, partout
S = LocalSession()
A.S = S
A.qbit._S = S
A.arr._S = S
A.plex._S = S


# =========================================================================== mots de passe
def hash_password(pw, salt=None, n=2 ** 15, r=8, p=1):
    salt = salt or secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=n, r=r, p=p, maxmem=128 * 1024 * 1024, dklen=32)
    return f"scrypt${n}${r}${p}${base64.b64encode(salt).decode()}${base64.b64encode(h).decode()}"


def check_password(pw, stored):
    try:
        _, n, r, p, salt, h = stored.split("$")
        calc = hashlib.scrypt(pw.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p),
                              maxmem=128 * 1024 * 1024, dklen=32)
        return hmac.compare_digest(calc, base64.b64decode(h))
    except Exception:
        return False


# =========================================================================== anti-force brute
FAILS = {}            # ip -> [horodatages des échecs]
FAILS_LOCK = threading.Lock()
MAX_FAILS, WINDOW, GLOBAL_MAX = 5, 15 * 60, 30


def client_ip():
    return (request.headers.get("X-Real-IP") or request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
            or request.remote_addr or "?")


def locked_for(ip):
    now = time.time()
    with FAILS_LOCK:
        for k in list(FAILS):
            FAILS[k] = [t for t in FAILS[k] if now - t < WINDOW]
            if not FAILS[k]:
                del FAILS[k]
        mine = FAILS.get(ip, [])
        total = sum(len(v) for v in FAILS.values())
        if len(mine) >= MAX_FAILS:
            return int(WINDOW - (now - mine[0])) + 1
        if total >= GLOBAL_MAX:
            return 60
    return 0


def add_fail(ip):
    with FAILS_LOCK:
        FAILS.setdefault(ip, []).append(time.time())
    time.sleep(1.0)   # ralentit les essais en rafale


def csrf_token(session_tok):
    """Jeton donné à la page : dérivé du cookie de session sans le révéler (il peut se retrouver dans une URL)."""
    return hmac.new(session_tok.encode(), b"seedboxui-csrf", "sha256").hexdigest()


def set_session_cookie(resp, tok):
    resp.set_cookie(COOKIE, tok, max_age=SESSION_DAYS * 86400, httponly=True, secure=ORIGIN.startswith("https"),
                    samesite="Strict", path=(BASE + "/") if BASE else "/")
    return resp


def current_session():
    tok = request.cookies.get(COOKIE)
    return tok if SESSIONS.valid(tok) else None


def logged_in():
    return current_session() is not None


def login_success(how):
    tok = SESSIONS.create(how)
    resp = make_response(jsonify(ok=True, token=csrf_token(tok), info=S.info))
    A.qbit.autoconnect_background()
    A.arr.background_warmup()
    A.plex.warmup()
    return set_session_cookie(resp, tok)


# =========================================================================== routes : pages & état
app = A.app

# Points d'entrée réservés à l'appli Mac : désactivés ici
DESKTOP_ONLY = {"/api/connect", "/api/touchid", "/api/connect_touchid", "/api/forget", "/api/disconnect",
                "/api/deploy", "/api/deploy/status"}


@app.before_request
def guard():
    if request.path in DESKTOP_ONLY:
        return jsonify(error="Indisponible sur la version web."), 404
    if request.path == "/api/lang" and not logged_in():
        return jsonify(error="Session expirée, reconnecte-toi."), 401


@app.after_request
def security_headers(resp):
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'")
    if ORIGIN.startswith("https"):
        resp.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    return resp


def index_server():
    with open(os.path.join(HERE, "static", "index.html"), encoding="utf-8") as f:
        html = f.read()
    inject = (f"<script>window.SEEDBOX_BASE={json.dumps(BASE)};window.SEEDBOX_MODE='server';"
              f"window.SEEDBOX_WHO={json.dumps(CONF['username'] + '@' + CONF['host'])};</script>")
    html = html.replace("<head>", "<head>\n" + inject, 1)
    resp = make_response(html)
    resp.headers["Content-Type"] = "text/html; charset=utf-8"
    resp.headers["Cache-Control"] = "no-store, max-age=0"
    return resp


app.view_functions["index"] = index_server


def status_server():
    tok = current_session()
    if tok:
        return jsonify(connected=True, mode="server", info=S.info, token=csrf_token(tok))
    return jsonify(connected=False, mode="server", passkeys=len(CONF.get("passkeys", [])),
                   who=f"{CONF['username']}@{CONF['host']}", locked=locked_for(client_ip()))


app.view_functions["api_status"] = status_server


@app.get("/api/ping")
def ping():
    return "ok"


@app.post("/api/login")
def login():
    ip = client_ip()
    wait = locked_for(ip)
    if wait:
        return jsonify(error=f"Trop d'essais. Réessaie dans {max(1, wait // 60)} min.", locked=wait), 429
    pw = (request.get_json(force=True) or {}).get("password", "")
    if not CONF.get("password_hash") or not check_password(pw, CONF["password_hash"]):
        add_fail(ip)
        left = MAX_FAILS - len(FAILS.get(ip, []))
        return jsonify(error="Mot de passe incorrect." + (f" Encore {left} essai(s)." if 0 < left < MAX_FAILS else "")), 401
    with FAILS_LOCK:
        FAILS.pop(ip, None)
    return login_success("password")


@app.post("/api/logout")
def logout():
    all_ = (request.get_json(silent=True) or {}).get("all")
    tok = current_session()
    if tok:
        SESSIONS.drop(tok, all_=bool(all_))
    resp = make_response(jsonify(ok=True))
    resp.delete_cookie(COOKIE, path=(BASE + "/") if BASE else "/")
    return resp


# =========================================================================== clés d'accès (Face ID)
from webauthn import (generate_authentication_options, generate_registration_options,  # noqa: E402
                      options_to_json, verify_authentication_response, verify_registration_response)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url  # noqa: E402
from webauthn.helpers.structs import (AuthenticatorSelectionCriteria, PublicKeyCredentialDescriptor,  # noqa: E402
                                      ResidentKeyRequirement, UserVerificationRequirement)

CHALLENGES = {}   # ticket -> (challenge, expiration, type)


def _challenge_put(kind, challenge):
    t = secrets.token_urlsafe(16)
    now = time.time()
    for k in [k for k, v in CHALLENGES.items() if v[1] < now]:
        CHALLENGES.pop(k, None)
    CHALLENGES[t] = (challenge, now + 300, kind)
    return t


def _challenge_take(t, kind):
    v = CHALLENGES.pop(t, None)
    if not v or v[1] < time.time() or v[2] != kind:
        return None
    return v[0]


def need_login(fn):
    from functools import wraps

    @wraps(fn)
    def w(*a, **kw):
        tok = request.headers.get("X-Token")
        if not S.token_ok(tok):
            return jsonify(error="Session expirée, reconnecte-toi."), 401
        return fn(*a, **kw)
    return w


@app.get("/api/passkeys")
@need_login
def passkeys_list():
    return jsonify(passkeys=[{"id": p["id"], "name": p.get("name", ""), "created": p.get("created")}
                             for p in CONF.get("passkeys", [])])


@app.post("/api/passkey/register/begin")
@need_login
def pk_reg_begin():
    user_id = CONF.setdefault("user_handle", secrets.token_urlsafe(16))
    save_conf(CONF)
    opts = generate_registration_options(
        rp_id=RP_ID, rp_name="Seedbox UI", user_name=CONF["username"], user_display_name=f"{CONF['username']} — Seedbox UI",
        user_id=user_id.encode(),
        authenticator_selection=AuthenticatorSelectionCriteria(resident_key=ResidentKeyRequirement.PREFERRED,
                                                               user_verification=UserVerificationRequirement.REQUIRED),
        exclude_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(p["id"])) for p in CONF.get("passkeys", [])])
    ticket = _challenge_put("reg", opts.challenge)
    return jsonify(ticket=ticket, options=json.loads(options_to_json(opts)))


@app.post("/api/passkey/register/finish")
@need_login
def pk_reg_finish():
    d = request.get_json(force=True)
    challenge = _challenge_take(d.get("ticket"), "reg")
    if not challenge:
        return jsonify(error="Demande expirée, recommence."), 400
    try:
        v = verify_registration_response(credential=d["credential"], expected_challenge=challenge,
                                         expected_rp_id=RP_ID, expected_origin=ORIGIN, require_user_verification=True)
    except Exception as e:
        return jsonify(error=f"Clé refusée : {e}"), 400
    CONF.setdefault("passkeys", []).append({
        "id": bytes_to_base64url(v.credential_id), "public_key": bytes_to_base64url(v.credential_public_key),
        "sign_count": v.sign_count, "name": (d.get("name") or "Appareil")[:60], "created": int(time.time())})
    save_conf(CONF)
    return jsonify(ok=True)


@app.post("/api/passkey/delete")
@need_login
def pk_delete():
    pid = (request.get_json(force=True) or {}).get("id")
    CONF["passkeys"] = [p for p in CONF.get("passkeys", []) if p["id"] != pid]
    save_conf(CONF)
    return jsonify(ok=True)


@app.post("/api/passkey/login/begin")
def pk_login_begin():
    if locked_for(client_ip()):
        return jsonify(error="Trop d'essais, patiente un peu."), 429
    if not CONF.get("passkeys"):
        return jsonify(error="Aucune clé d'accès enregistrée."), 404
    opts = generate_authentication_options(
        rp_id=RP_ID, user_verification=UserVerificationRequirement.REQUIRED,
        allow_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(p["id"])) for p in CONF["passkeys"]])
    ticket = _challenge_put("auth", opts.challenge)
    return jsonify(ticket=ticket, options=json.loads(options_to_json(opts)))


@app.post("/api/passkey/login/finish")
def pk_login_finish():
    ip = client_ip()
    if locked_for(ip):
        return jsonify(error="Trop d'essais, patiente un peu."), 429
    d = request.get_json(force=True)
    challenge = _challenge_take(d.get("ticket"), "auth")
    if not challenge:
        return jsonify(error="Demande expirée, recommence."), 400
    cred = d.get("credential") or {}
    key = next((p for p in CONF.get("passkeys", []) if p["id"] == cred.get("id")), None)
    if not key:
        add_fail(ip)
        return jsonify(error="Clé d'accès inconnue."), 401
    try:
        v = verify_authentication_response(credential=cred, expected_challenge=challenge, expected_rp_id=RP_ID,
                                           expected_origin=ORIGIN, credential_public_key=base64url_to_bytes(key["public_key"]),
                                           credential_current_sign_count=key.get("sign_count", 0), require_user_verification=True)
    except Exception as e:
        add_fail(ip)
        return jsonify(error=f"Échec de la vérification : {e}"), 401
    key["sign_count"] = v.new_sign_count
    key["last_used"] = int(time.time())
    save_conf(CONF)
    return login_success("passkey")


# =========================================================================== démarrage
def main():
    from werkzeug.serving import make_server
    port = int(CONF.get("port", 39864))
    srv = make_server("127.0.0.1", port, app, threaded=True)
    print(f"Seedbox UI (serveur) sur 127.0.0.1:{port} — public : {ORIGIN}{BASE}/", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
