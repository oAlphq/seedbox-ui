"""
Langue de l'interface : le code reste en français, la version anglaise est obtenue en
remplaçant les textes au moment de les servir (voir i18n_en.txt : « français ||| anglais »).

Langue choisie : variable SEEDBOX_UI_LANG, sinon fichier « lang » (écrit par le lanceur au premier
démarrage, puis par le bouton Réglages), sinon celle de config.json sur la seedbox, sinon français.
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LANG_FILE = os.path.expanduser("~/Library/Application Support/SeedboxUI/lang" if sys.platform == "darwin"
                               else "~/.config/seedboxui/lang")
forced = None   # server.py : langue de la version web à l'installation


def get_lang():
    lang = os.environ.get("SEEDBOX_UI_LANG")
    if not lang:
        try:
            with open(LANG_FILE, encoding="utf-8") as f:
                lang = f.read()
        except OSError:
            lang = forced or ""   # pas encore de choix : langue d'installation (server.py)
    return "en" if lang.strip().lower().startswith("en") else "fr"


def set_lang(lang):
    os.makedirs(os.path.dirname(LANG_FILE), exist_ok=True)
    with open(LANG_FILE, "w", encoding="utf-8") as f:
        f.write("en" if lang == "en" else "fr")


def tr(text):
    """Pour un texte du serveur qui n'est pas une réponse web (notification, console)."""
    return localize(text, api=True) if get_lang() == "en" else text


def _compile(pairs):
    table = dict(pairs)
    keys = sorted(table, key=len, reverse=True)   # le texte le plus long l'emporte

    def word(k):   # jamais au milieu d'un mot : « Profil » ne doit pas toucher « mvProfile »
        return (r"(?<!\w)" if k[0].isalnum() else "") + re.escape(k) + (r"(?!\w)" if k[-1].isalnum() else "")
    return re.compile("|".join(map(word, keys))), table


def _load():
    page, api, py = [], [], False
    with open(os.path.join(HERE, "i18n_en.txt"), encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if line.startswith("# ----"):
                py = "Python" in line
            if line.startswith("#") or " ||| " not in line:
                continue
            fr, en = line.split(" ||| ", 1)
            api.append((fr, en))
            if not py:
                page += [(fr, en), (fr.replace("'", "\\'"), en)]   # dans le code JS, l'apostrophe peut être « \' »
    return _compile(page), _compile(api)


_PAGE, _API = _load()


def localize(text, api=False):
    """Texte français -> anglais (api=True : messages renvoyés par le serveur)."""
    rx, table = _API if api else _PAGE
    return rx.sub(lambda m: table[m.group(0)], text)


def localize_json(obj):
    if isinstance(obj, str):
        return localize(obj, api=True)
    if isinstance(obj, list):
        return [localize_json(x) for x in obj]
    if isinstance(obj, dict):
        return {k: localize_json(v) for k, v in obj.items()}
    return obj


def translate_response(resp, path):
    """À appeler dans after_request : traduit la page, les scripts et les messages d'erreur."""
    if get_lang() != "en":
        return resp
    page = path == "/" or (path.startswith("/static/") and path.endswith((".html", ".js", ".webmanifest")))
    msgs = path.startswith("/api/") and resp.mimetype == "application/json" and (resp.status_code >= 400 or path.startswith("/api/deploy"))
    if resp.status_code != 200 and not msgs:
        return resp
    if page:
        resp.direct_passthrough = False
        resp.set_data(localize(resp.get_data(as_text=True)))
        resp.headers.pop("ETag", None)
        resp.headers.pop("Last-Modified", None)
    elif msgs:
        resp.set_data(json.dumps(localize_json(json.loads(resp.get_data(as_text=True))), ensure_ascii=False))
    return resp
