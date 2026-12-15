"""
Seedbox UI - version application Mac (fenêtre native, sans Terminal).
Lancée par « Seedbox UI.app ». Le serveur tourne dans le même processus et s'arrête
quand on ferme la fenêtre ou qu'on quitte l'appli (Cmd+Q).
"""
import os
import socket
import sys
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import webview  # noqa: E402
from werkzeug.serving import make_server  # noqa: E402

from app import S, app as flask_app  # noqa: E402

APP_NAME = "Seedbox UI"
SUPPORT = os.path.expanduser("~/Library/Application Support/SeedboxUI")
PREFERRED_PORT = 8766  # port fixe : le navigateur intégré retient ainsi serveur/utilisateur


def pick_port():
    for port in (PREFERRED_PORT, 0):
        s = socket.socket()
        try:
            s.bind(("127.0.0.1", port))
            return s.getsockname()[1]
        except OSError:
            continue
        finally:
            s.close()


def mac_identity():
    """Nom et icône corrects dans la barre de menus et le Dock (au lieu de « Python »)."""
    try:
        from Foundation import NSBundle
        info = NSBundle.mainBundle().infoDictionary()
        info["CFBundleName"] = APP_NAME
        info["CFBundleDisplayName"] = APP_NAME
    except Exception:
        pass
    try:
        from AppKit import NSApplication, NSImage
        icon = os.environ.get("SEEDBOX_UI_ICON") or os.path.join(HERE, "icon.icns")
        if os.path.exists(icon):
            img = NSImage.alloc().initWithContentsOfFile_(icon)
            NSApplication.sharedApplication().setApplicationIconImage_(img)
    except Exception:
        pass


def main():
    os.makedirs(SUPPORT, exist_ok=True)
    port = pick_port()
    server = make_server("127.0.0.1", port, flask_app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    mac_identity()
    try:
        webview.settings["ALLOW_DOWNLOADS"] = True  # boîte « Enregistrer sous » pour les téléchargements
    except Exception:
        pass

    webview.create_window(APP_NAME, f"http://127.0.0.1:{port}", width=1220, height=800,
                          min_size=(820, 520), text_select=True, background_color="#1C1C1E")
    try:
        webview.start(private_mode=False, storage_path=os.path.join(SUPPORT, "webview"))
    finally:
        S.close()
        server.shutdown()


if __name__ == "__main__":
    main()
