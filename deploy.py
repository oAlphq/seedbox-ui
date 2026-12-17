"""
Installateur : publie la version « serveur » de Seedbox UI sur la seedbox, via la connexion SSH
de l'appli Mac.

Étapes : copie des fichiers → environnement Python → configuration (mot de passe haché) →
service systemd utilisateur → bloc nginx /seedboxui/ → vérifications, avec retour arrière si
nginx ne publie pas l'appli correctement (pour ne jamais laisser une configuration cassée).
"""
import base64
import hashlib
import io
import json
import os
import posixpath
import secrets
import shlex
import threading
import time

import i18n
from flask import Blueprint, jsonify, request

bp = Blueprint("deploy", __name__)
_S = None
_need_conn = None
HERE = os.path.dirname(os.path.abspath(__file__))

APP_DIR = "seedboxui-web"
CONF_DIR = ".config/seedboxui-server"
NGINX_CONF = ".apps/nginx/proxy.d/seedboxui.conf"
UNIT = ".config/systemd/user/seedboxui.service"
BASE = "/seedboxui"
FILES = ["app.py", "i18n.py", "i18n_en.txt", "qbit.py", "arr.py", "tls.py", "macauth.py", "server.py", "deploy.py", "plex.py",
         "static/index.html", "static/arr.js", "static/web.js", "static/plex.js", "static/ui.js", "static/theme.css",
         "static/manifest.webmanifest",
         "static/icon-192.png", "static/icon-512.png", "static/apple-touch-icon.png"]
REQS = "flask>=3.0\nparamiko>=3.4\ncertifi\nwebauthn>=2.0\n"

STATE = {"running": False, "log": [], "ok": False, "url": None, "error": None}
SYSTEMCTL = 'export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"; systemctl --user'

UNIT_TEXT = """[Unit]
Description=Seedbox UI (interface web)
After=network.target

[Service]
Type=simple
WorkingDirectory=%h/seedboxui-web
ExecStart=%h/seedboxui-web/.venv/bin/python %h/seedboxui-web/server.py
Restart=always
RestartSec=5
Environment=PYTHONUNBUFFERED=1

[Install]
WantedBy=default.target
"""


def nginx_block(port, auth_off=True):
    return f"""# Seedbox UI — installé par l'appli Mac (https://<utilisateur>.<serveur>{BASE}/)
location = {BASE} {{
  return 301 {BASE}/;
}}

location {BASE}/ {{
{"  auth_request off;" + chr(10) if auth_off else ""}  proxy_pass                         http://127.0.0.1:{port}/;
  proxy_http_version                 1.1;
  proxy_set_header Host              $http_host;
  proxy_set_header X-Real-IP         $remote_addr;
  proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto https;
  proxy_set_header X-Forwarded-Prefix {BASE};
  proxy_buffering                    off;
  proxy_request_buffering            off;
  proxy_max_temp_file_size           0;
  client_max_body_size               0;
  proxy_connect_timeout              60;
  proxy_send_timeout                 3600;
  proxy_read_timeout                 3600;
}}
"""


def hash_password(pw, n=2 ** 15, r=8, p=1):
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=n, r=r, p=p, maxmem=128 * 1024 * 1024, dklen=32)
    return f"scrypt${n}${r}${p}${base64.b64encode(salt).decode()}${base64.b64encode(h).decode()}"


# --------------------------------------------------------------------------- outils SSH
def log(msg):
    STATE["log"].append(msg)


def run(cmd, timeout=120, check=True, quiet=False):
    code, out, err = _S.run(cmd, timeout=timeout)
    if check and code != 0:
        raise RuntimeError((err or out).strip()[-600:] or f"commande en échec ({code})")
    return code, out, err


def put_text(remote, text, mode=0o644):
    with _S.sftp.open(remote, "wb") as f:
        f.write(text.encode())
    _S.sftp.chmod(remote, mode)


def read_text(remote):
    try:
        with _S.sftp.open(remote, "rb") as f:
            return f.read().decode()
    except IOError:
        return None


def http_code(url, timeout=15):
    _, out, _ = run(f"curl -sS -m {timeout} -o /dev/null -w '%{{http_code}}' {shlex.quote(url)} 2>/dev/null || echo 000",
                    timeout=timeout + 10, check=False)
    return out.strip()[-3:]


def body_of(url, timeout=15):
    _, out, _ = run(f"curl -sS -m {timeout} {shlex.quote(url)} 2>/dev/null", timeout=timeout + 10, check=False)
    return out.strip()


def nginx_reload():
    """Recharge nginx (signal HUP au processus principal) : en cas d'erreur de configuration,
    nginx garde l'ancienne et continue de tourner."""
    run(f"{SYSTEMCTL} reload nginx 2>/dev/null || kill -HUP $({SYSTEMCTL} show -p MainPID --value nginx)", check=False)
    time.sleep(2.5)


# --------------------------------------------------------------------------- déploiement
def deploy(password, port):
    STATE.update(running=True, log=[], ok=False, url=None, error=None)
    home = _S.info["home"]
    user, host = _S.info["username"], _S.info["host"]
    app_dir = posixpath.join(home, APP_DIR)
    conf_dir = posixpath.join(home, CONF_DIR)
    public = f"https://{user}.{host}{BASE}/"
    nginx_path = posixpath.join(home, NGINX_CONF)
    try:
        # 1. fichiers
        log("① Copie des fichiers…")
        run(f"mkdir -p {shlex.quote(app_dir)}/static {shlex.quote(conf_dir)} {shlex.quote(posixpath.join(home, '.config/systemd/user'))} && chmod 700 {shlex.quote(conf_dir)}")
        for rel in FILES:
            _S.sftp.put(os.path.join(HERE, rel), posixpath.join(app_dir, rel))
        put_text(posixpath.join(app_dir, "requirements-server.txt"), REQS)
        log(f"   {len(FILES)} fichiers copiés dans ~/{APP_DIR}")

        # 2. Python
        log("② Préparation de Python (1 à 3 minutes la première fois)…")
        find_py = ("for p in $(ls -d ~/.pyenv/versions/3.*/bin/python3 2>/dev/null | sort -V -r) ~/.pyenv/shims/python3 "
                   "$(command -v python3) /usr/bin/python3; do [ -x \"$p\" ] && \"$p\" -c 'import sys,venv,ssl; "
                   "assert sys.version_info>=(3,9)' 2>/dev/null && echo \"$p\" && break; done")
        _, py, _ = run(find_py, check=False)
        py = py.strip().splitlines()[0] if py.strip() else ""
        if not py:
            raise RuntimeError("aucun Python 3.9+ utilisable trouvé sur la seedbox")
        log(f"   Python : {py}")
        q = shlex.quote(app_dir)
        run(f"cd {q} && ( [ -x .venv/bin/python ] && .venv/bin/python -c 'import sys' ) || {shlex.quote(py)} -m venv --clear .venv", timeout=300)
        run(f"cd {q} && .venv/bin/python -m pip install -q --upgrade pip && .venv/bin/python -m pip install -q -r requirements-server.txt", timeout=900)
        log("   composants installés")

        # 3. configuration
        log("③ Configuration…")
        conf_path = posixpath.join(conf_dir, "config.json")
        old = read_text(conf_path)
        conf = json.loads(old) if old else {}
        if password:
            conf["password_hash"] = hash_password(password)
        elif not conf.get("password_hash"):
            raise RuntimeError("un mot de passe web est nécessaire pour la première installation")
        conf.update(username=user, host=host, port=int(port), base=BASE,
                    rp_id=f"{user}.{host}", origin=f"https://{user}.{host}", lang=i18n.get_lang())
        conf.setdefault("passkeys", [])
        put_text(conf_path, json.dumps(conf, indent=1), 0o600)
        log("   mot de passe " + ("enregistré (haché)" if password else "inchangé") + f" · {len(conf['passkeys'])} clé(s) Face ID conservée(s)")

        # 4. service
        log("④ Démarrage du service…")
        put_text(posixpath.join(home, UNIT), UNIT_TEXT)
        run(f"{SYSTEMCTL} daemon-reload && {SYSTEMCTL} enable seedboxui >/dev/null 2>&1; {SYSTEMCTL} restart seedboxui")
        local = f"http://127.0.0.1:{int(port)}/api/ping"
        for _ in range(20):
            time.sleep(1)
            if body_of(local, 5) == "ok":
                break
        else:
            _, j, _ = run(f"{SYSTEMCTL} status seedboxui --no-pager -n 25 2>&1 | tail -25", check=False)
            raise RuntimeError("le service ne démarre pas :\n" + j.strip()[-1200:])
        log(f"   service actif sur le port {port} (démarre tout seul avec la seedbox)")

        # 5. nginx (avec retour arrière)
        log("⑤ Publication via nginx…")
        before = read_text(nginx_path)
        ok = False
        for auth_off in (True, False):
            put_text(nginx_path, nginx_block(int(port), auth_off))
            nginx_reload()
            code = http_code(public + "api/ping")
            if code == "200" and body_of(public + "api/ping") == "ok":
                ok = True
                break
            log(f"   essai {'avec' if auth_off else 'sans'} « auth_request off » : réponse {code}")
        if not ok:
            # on remet nginx exactement comme avant
            if before is None:
                run(f"rm -f {shlex.quote(nginx_path)}", check=False)
            else:
                put_text(nginx_path, before)
            nginx_reload()
            raise RuntimeError("nginx ne publie pas l'appli (configuration retirée, rien n'a été cassé). "
                               "Le service reste joignable en local sur la seedbox.")
        log(f"   publié sur {public}")

        # 6. vérification des autres applis
        code = http_code(f"https://{user}.{host}/qbittorrent/")
        log(f"⑥ Vérification : qBittorrent répond toujours ({code})" if code not in ("000", "502", "503") else
            f"⑥ ⚠ qBittorrent répond {code} — vérifie ton tableau de bord Ultra.cc")
        log("✓ Terminé !")
        STATE.update(ok=True, url=public)
    except Exception as e:
        STATE["error"] = str(e)
        log("✕ " + str(e))
    finally:
        STATE["running"] = False


# --------------------------------------------------------------------------- routes
def need_ssh(fn):
    from functools import wraps

    @wraps(fn)
    def w(*a, **kw):
        return _need_conn(fn)(*a, **kw)
    return w


@bp.get("/api/deploy/status")
@need_ssh
def deploy_status():
    out = dict(STATE)
    if not STATE["running"]:
        conf = read_text(posixpath.join(_S.info["home"], CONF_DIR, "config.json"))
        if conf:
            try:
                c = json.loads(conf)
                out.update(installed=True, port=c.get("port"), passkeys=len(c.get("passkeys", [])))
            except Exception:
                out["installed"] = True
        else:
            out["installed"] = False
    return jsonify(out)


@bp.post("/api/deploy")
@need_ssh
def deploy_start():
    if STATE["running"]:
        return jsonify(error="Installation déjà en cours."), 409
    d = request.get_json(force=True)
    pw = d.get("password") or ""
    if pw and len(pw) < 10:
        return jsonify(error="Mot de passe trop court (10 caractères minimum)."), 400
    port = int(d.get("port") or 39864)
    if not (1024 < port < 65536):
        return jsonify(error="Port invalide."), 400
    threading.Thread(target=deploy, args=(pw, port), daemon=True).start()
    return jsonify(ok=True)


def init(flask_app, session, need_conn):
    global _S, _need_conn
    _S, _need_conn = session, need_conn
    flask_app.register_blueprint(bp)
