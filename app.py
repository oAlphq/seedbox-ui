"""
Seedbox UI - interface graphique locale pour gérer les fichiers d'une seedbox (UltraCC ou autre)
via SSH/SFTP.

Lancement :  python app.py   puis ouvrir http://127.0.0.1:8765
Les identifiants ne sont jamais écrits sur le disque : ils restent en mémoire le temps de la session.
"""
import os
import posixpath
import secrets
import shlex
import stat
import sys
import threading
import webbrowser
from urllib.parse import urlparse
from datetime import datetime
from functools import wraps

import paramiko

import i18n
import macauth
from flask import Flask, Response, jsonify, request, send_from_directory, stream_with_context

HOST = "127.0.0.1"
PORT = int(os.environ.get("SEEDBOX_UI_PORT", "8765"))
CHUNK = 1024 * 1024  # 1 Mo
# Noms d'hôte acceptés dans l'en-tête Host / Origin (parade au DNS rebinding et au CSRF) ;
# server.py y ajoute le nom public de la version web.
ALLOWED_HOSTS = {"127.0.0.1", "localhost"}
# Empreintes des serveurs SSH déjà vus (confiance à la première connexion, refus si la clé change)
KNOWN_HOSTS = os.path.expanduser("~/Library/Application Support/SeedboxUI/known_hosts" if sys.platform == "darwin"
                                 else "~/.config/seedboxui/known_hosts")

import mimetypes  # noqa: E402
mimetypes.add_type("application/manifest+json", ".webmanifest")
app = Flask(__name__, static_folder="static")
app.config["MAX_CONTENT_LENGTH"] = None  # pas de limite de taille d'upload


# --------------------------------------------------------------------------- connexion SSH
class Session:
    def __init__(self):
        self.lock = threading.Lock()
        self.client = None
        self.sftp = None
        self.info = {}
        self.token = None

    def connect(self, host, port, username, password=None, key_path=None):
        self.close()
        client = paramiko.SSHClient()
        os.makedirs(os.path.dirname(KNOWN_HOSTS), exist_ok=True)
        open(KNOWN_HOSTS, "a").close()
        client.load_host_keys(KNOWN_HOSTS)
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())  # enregistre la clé au 1er contact
        kwargs = dict(hostname=host, port=port, username=username, timeout=15,
                      banner_timeout=15, auth_timeout=15)
        if key_path:
            kwargs["key_filename"] = os.path.expanduser(key_path)
            if password:
                kwargs["passphrase"] = password
        else:
            kwargs["password"] = password
            kwargs["look_for_keys"] = False
            kwargs["allow_agent"] = False
        client.connect(**kwargs)
        client.get_transport().set_keepalive(30)
        self.client = client
        self.sftp = client.open_sftp()
        home = self.sftp.normalize(".")
        self.info = {"host": host, "port": port, "username": username, "home": home}
        self.token = secrets.token_urlsafe(24)
        return self.info

    def alive(self):
        t = self.client.get_transport() if self.client else None
        return bool(t and t.is_active())

    def token_ok(self, tok):
        return bool(tok) and secrets.compare_digest(str(tok), str(self.token or ""))

    def new_sftp(self):
        """SFTP dédié pour les transferts longs (évite de bloquer la navigation)."""
        return self.client.open_sftp()

    def run(self, cmd, timeout=600):
        _, out, err = self.client.exec_command(cmd, timeout=timeout)
        code = out.channel.recv_exit_status()
        return code, out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")

    def close(self):
        for obj in (self.sftp, self.client):
            try:
                if obj:
                    obj.close()
            except Exception:
                pass
        self.client = self.sftp = None
        self.info = {}
        self.token = None


S = Session()


def need_conn(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if not S.alive():
            return jsonify(error="Non connecté (ou connexion perdue). Reconnecte-toi."), 401
        # Protection basique : seules les requêtes portant le jeton de la page sont acceptées
        tok = request.headers.get("X-Token") or request.args.get("t")
        if not S.token_ok(tok):
            return jsonify(error="Jeton invalide, recharge la page."), 403
        try:
            return fn(*a, **kw)
        except FileNotFoundError:
            return jsonify(error="Fichier ou dossier introuvable."), 404
        except PermissionError:
            return jsonify(error="Permission refusée."), 403
        except (IOError, OSError, paramiko.SSHException) as e:
            return jsonify(error=str(e) or e.__class__.__name__), 500
    return wrapper


def clean(path):
    if not path:
        return S.info.get("home", "/")
    if not path.startswith("/"):
        path = posixpath.join(S.info.get("home", "/"), path)
    return posixpath.normpath(path)


def is_dir(sftp, path):
    return stat.S_ISDIR(sftp.stat(path).st_mode)


# --------------------------------------------------------------------------- pages
@app.before_request
def guard_origin():
    # DNS rebinding : une page web hostile ne peut pas se faire passer pour 127.0.0.1 (en-tête Host vérifié)
    if request.host.rsplit(":", 1)[0].lower() not in ALLOWED_HOSTS:
        return jsonify(error="Hôte refusé."), 403
    # CSRF : une requête qui modifie quelque chose doit venir de la page elle-même
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("Origin")
        if origin and urlparse(origin).hostname not in ALLOWED_HOSTS:
            return jsonify(error="Origine refusée."), 403


@app.after_request
def no_cache(resp):
    # La fenêtre de l'appli ne doit jamais garder une ancienne version de l'interface
    if request.path == "/" or request.path.startswith("/static/"):
        resp.headers["Cache-Control"] = "no-store, max-age=0"
    elif request.path.startswith("/api/"):
        resp.headers.setdefault("Cache-Control", "no-store")   # jetons et listes de fichiers : jamais en cache
    return i18n.translate_response(resp, request.path)


@app.route("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


def clean_host(raw):
    """Accepte 'https://user@serveur.usbx.me:22/xyz' et n'en garde que 'serveur.usbx.me'."""
    h = raw.strip().replace(" ", "")
    if "://" in h:
        h = h.split("://", 1)[1]
    h = h.split("/", 1)[0]
    if "@" in h:
        h = h.rsplit("@", 1)[1]
    if h.count(":") == 1:
        h = h.split(":", 1)[0]
    return h


SSH_SERVICE = "SeedboxUI-SSH"


def ssh_account(host, port, username):
    return f"{username}@{host}:{port}"


def do_connect(host, port, username, password, key_path):
    import socket
    try:
        socket.getaddrinfo(host, None)
    except socket.gaierror:
        return None, (jsonify(error=f"Serveur « {host} » introuvable. Vérifie le nom d'hôte "
                                    "(ex. tonserveur.usbx.me) et ta connexion internet."), 400)
    try:
        info = S.connect(host, port, username, password, key_path)
        return info, None
    except paramiko.BadHostKeyException:
        return None, (jsonify(error=f"La clé SSH de « {host} » a changé : connexion refusée (possible interception). "
                                    f"Si le changement est normal, supprime la ligne de {host} dans {KNOWN_HOSTS}."), 403)
    except paramiko.AuthenticationException:
        return None, (jsonify(error="Identifiants refusés par le serveur."), 401)
    except Exception as e:
        return None, (jsonify(error=f"Connexion impossible : {e}"), 500)


@app.post("/api/connect")
def api_connect():
    d = request.get_json(force=True)
    host, port, user = clean_host(d["host"]), int(d.get("port") or 22), d["username"].strip()
    password = d.get("password") or None
    key_path = (d.get("key_path") or "").strip() or None
    info, err = do_connect(host, port, user, password, key_path)
    if err:
        return err
    qbit.autoconnect_background()
    arr.background_warmup()
    plex.warmup()
    saved = False
    if d.get("remember") and password and not key_path:
        saved = macauth.keychain_set(SSH_SERVICE, ssh_account(host, port, user), password)
    return jsonify(ok=True, info=info, token=S.token, saved=saved)


@app.get("/api/touchid")
def api_touchid():
    """Touch ID dispo ? Et un mot de passe est-il enregistré pour ce compte ?"""
    host = clean_host(request.args.get("host", ""))
    port = int(request.args.get("port") or 22)
    user = request.args.get("username", "").strip()
    saved = bool(host and user) and macauth.keychain_has(SSH_SERVICE, ssh_account(host, port, user))
    return jsonify(available=macauth.touchid_available(), keychain=macauth.IS_MAC, saved=saved)


@app.post("/api/connect_touchid")
def api_connect_touchid():
    d = request.get_json(force=True)
    host, port, user = clean_host(d["host"]), int(d.get("port") or 22), d["username"].strip()
    account = ssh_account(host, port, user)
    if not macauth.keychain_has(SSH_SERVICE, account):
        return jsonify(error="Aucun mot de passe enregistré pour ce compte."), 404
    ok, msg = macauth.touchid_authenticate(i18n.tr(f"se connecter à {host}"))
    if not ok:
        return jsonify(error=msg or "Authentification refusée.", cancelled=True), 401
    password = macauth.keychain_get(SSH_SERVICE, account)
    info, err = do_connect(host, port, user, password, None)
    if err:
        return err
    qbit.autoconnect_background()
    arr.background_warmup()
    plex.warmup()
    return jsonify(ok=True, info=info, token=S.token)


@app.post("/api/forget")
def api_forget():
    d = request.get_json(force=True)
    host, port, user = clean_host(d["host"]), int(d.get("port") or 22), d["username"].strip()
    macauth.keychain_delete(SSH_SERVICE, ssh_account(host, port, user))
    return jsonify(ok=True)


@app.post("/api/disconnect")
def api_disconnect():
    S.close()
    return jsonify(ok=True)


@app.get("/api/status")
def api_status():
    # Le jeton n'est rendu qu'à la page servie depuis 127.0.0.1 (même origine)
    if S.alive():
        return jsonify(connected=True, info=S.info, token=S.token)
    return jsonify(connected=False)


@app.post("/api/lang")
def api_lang():
    i18n.set_lang(request.get_json(force=True).get("lang"))
    return jsonify(ok=True)


# --------------------------------------------------------------------------- fichiers
@app.get("/api/list")
@need_conn
def api_list():
    path = clean(request.args.get("path"))
    show_hidden = request.args.get("hidden") == "1"
    items = []
    with S.lock:
        entries = S.sftp.listdir_attr(path)
    for e in entries:
        if not show_hidden and e.filename.startswith("."):
            continue
        mode = e.st_mode or 0
        full = posixpath.join(path, e.filename)
        kind = "dir" if stat.S_ISDIR(mode) else "link" if stat.S_ISLNK(mode) else "file"
        items.append({
            "name": e.filename,
            "path": full,
            "type": kind,
            "size": e.st_size or 0,
            "mtime": e.st_mtime or 0,
            "perm": stat.filemode(mode),
        })
    # Liens symboliques : on demande en une seule commande lesquels pointent vers un dossier
    links = [i for i in items if i["type"] == "link"]
    if links:
        try:
            _, out, _ = S.run(f"cd {shlex.quote(path)} && find . -maxdepth 1 -type l -xtype d", timeout=20)
            link_dirs = {l[2:] for l in out.splitlines() if l.startswith("./")}
        except Exception:
            link_dirs = set()
        for i in links:
            i["type"] = "dir" if i["name"] in link_dirs else "file"
    items.sort(key=lambda x: (x["type"] != "dir", x["name"].lower()))
    return jsonify(path=path, items=items)


@app.post("/api/mkdir")
@need_conn
def api_mkdir():
    d = request.get_json(force=True)
    path = clean(posixpath.join(clean(d["path"]), d["name"]))
    with S.lock:
        S.sftp.mkdir(path)
    return jsonify(ok=True)


@app.post("/api/rename")
@need_conn
def api_rename():
    d = request.get_json(force=True)
    src = clean(d["src"])
    dst = clean(d["dst"]) if d["dst"].startswith("/") else posixpath.join(posixpath.dirname(src), d["dst"])
    with S.lock:
        try:
            S.sftp.posix_rename(src, dst)
        except IOError:
            S.sftp.rename(src, dst)
    return jsonify(ok=True)


@app.post("/api/move")
@need_conn
def api_move():
    d = request.get_json(force=True)
    dest = clean(d["dest"])
    with S.lock:
        for p in d["paths"]:
            src = clean(p)
            S.sftp.rename(src, posixpath.join(dest, posixpath.basename(src)))
    return jsonify(ok=True)


@app.post("/api/delete")
@need_conn
def api_delete():
    d = request.get_json(force=True)
    paths = [clean(p) for p in d["paths"]]
    home = S.info.get("home", "/")
    for p in paths:
        if home == p or home.startswith(p.rstrip("/") + "/"):   # « / », « // », « /home », le dossier perso
            return jsonify(error=f"Suppression refusée pour {p}"), 400
    # rm -rf côté serveur : beaucoup plus rapide que la suppression récursive en SFTP
    cmd = "rm -rf -- " + " ".join(shlex.quote(p) for p in paths)
    code, _, err = S.run(cmd)
    if code != 0:
        return jsonify(error=err.strip() or "Échec de la suppression"), 500
    return jsonify(ok=True)


@app.post("/api/extract")
@need_conn
def api_extract():
    d = request.get_json(force=True)
    path = clean(d["path"])
    folder = posixpath.dirname(path)
    low = path.lower()
    q, qd = shlex.quote(path), shlex.quote(folder)
    if low.endswith(".rar"):
        cmd = f"cd {qd} && (unrar x -o+ {q} || 7z x -y {q})"
    elif low.endswith(".zip"):
        cmd = f"cd {qd} && (unzip -o {q} || 7z x -y {q})"
    elif low.endswith((".tar.gz", ".tgz", ".tar.bz2", ".tar.xz", ".tar")):
        cmd = f"cd {qd} && tar -xf {q}"
    elif low.endswith(".7z"):
        cmd = f"cd {qd} && 7z x -y {q}"
    else:
        return jsonify(error="Format d'archive non pris en charge."), 400
    code, out, err = S.run(cmd, timeout=3600)
    if code != 0:
        return jsonify(error=(err or out).strip()[-800:] or "Échec de l'extraction"), 500
    return jsonify(ok=True, output=out[-800:])


@app.get("/api/usage")
@need_conn
def api_usage():
    path = clean(request.args.get("path"))
    code, out, _ = S.run(f"du -sb {shlex.quote(path)} 2>/dev/null | cut -f1", timeout=300)
    size = int(out.strip()) if out.strip().isdigit() else None
    code2, quota, _ = S.run("quota -s 2>/dev/null || df -h ~ 2>/dev/null", timeout=30)
    return jsonify(size=size, quota=quota.strip())


@app.get("/api/download")
@need_conn
def api_download():
    path = clean(request.args.get("path"))
    sftp = S.new_sftp()
    try:
        st = sftp.stat(path)
        if stat.S_ISDIR(st.st_mode):
            sftp.close()
            return api_download_dir(path)
        f = sftp.open(path, "rb")
        f.prefetch(st.st_size)
    except Exception:
        sftp.close()
        raise

    def gen():
        try:
            while True:
                chunk = f.read(CHUNK)
                if not chunk:
                    break
                yield chunk
        finally:
            f.close()
            sftp.close()

    name = posixpath.basename(path)
    headers = {
        "Content-Disposition": f"attachment; filename*=UTF-8''{_urlq(name)}",
        "Content-Length": str(st.st_size),
    }
    return Response(stream_with_context(gen()), mimetype="application/octet-stream", headers=headers)


def api_download_dir(path):
    """Téléchargement d'un dossier : archive tar créée à la volée côté serveur."""
    parent, base = posixpath.split(path)
    chan = S.client.get_transport().open_session()
    chan.exec_command(f"tar -cf - -C {shlex.quote(parent)} -- {shlex.quote(base)}")

    def gen():
        try:
            while True:
                data = chan.recv(CHUNK)
                if not data:
                    break
                yield data
        finally:
            chan.close()

    headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{_urlq(base + '.tar')}"}
    return Response(stream_with_context(gen()), mimetype="application/x-tar", headers=headers)


@app.post("/api/upload")
@need_conn
def api_upload():
    dest = clean(request.args.get("path"))
    name = request.args.get("name")
    if not name or "/" in name:
        return jsonify(error="Nom de fichier invalide"), 400
    target = posixpath.join(dest, name)
    sftp = S.new_sftp()
    try:
        with sftp.open(target, "wb") as f:
            f.set_pipelined(True)
            stream = request.stream
            while True:
                chunk = stream.read(CHUNK)
                if not chunk:
                    break
                f.write(chunk)
    finally:
        sftp.close()
    return jsonify(ok=True)


@app.get("/api/preview")
@need_conn
def api_preview():
    """Aperçu des petits fichiers texte (.nfo, .txt, .log...)."""
    path = clean(request.args.get("path"))
    with S.lock:
        st = S.sftp.stat(path)
        if st.st_size > 512 * 1024:
            return jsonify(error="Fichier trop volumineux pour l'aperçu (> 512 Ko)."), 400
        with S.sftp.open(path, "rb") as f:
            data = f.read()
    return jsonify(text=data.decode("utf-8", "replace"))


import qbit  # noqa: E402
import arr  # noqa: E402
import deploy  # noqa: E402
import plex  # noqa: E402
qbit.init(app, S, need_conn)
plex.init(app, S, need_conn)
arr.init(app, S, need_conn)
deploy.init(app, S, need_conn)


def _urlq(s):
    from urllib.parse import quote
    return quote(s, safe="")


if __name__ == "__main__":
    url = f"http://{HOST}:{PORT}"
    print(i18n.tr(f"\n  Seedbox UI démarré : {url}\n  (Ctrl+C pour arrêter)\n"))
    # Le rechargeur relance le serveur dès qu'un fichier .py est modifié : on n'ouvre le
    # navigateur qu'au tout premier démarrage (pas à chaque rechargement).
    if not os.environ.get("SEEDBOX_UI_NO_BROWSER") and not os.environ.get("WERKZEUG_RUN_MAIN"):
        threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    app.run(host=HOST, port=PORT, threaded=True, debug=False, use_reloader=True)
