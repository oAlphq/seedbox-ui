"""
Outils macOS : Trousseau (mots de passe) et Touch ID (LocalAuthentication).
Sur un autre système, tout renvoie « indisponible » sans erreur.
"""
import subprocess
import sys
import threading

IS_MAC = sys.platform == "darwin"


# --------------------------------------------------------------------------- Trousseau
def keychain_get(service, account):
    if not IS_MAC:
        return None
    try:
        r = subprocess.run(["security", "find-generic-password", "-s", service, "-a", account, "-w"],
                           capture_output=True, text=True, timeout=5)
        return r.stdout.rstrip("\n") if r.returncode == 0 else None
    except Exception:
        return None


def keychain_has(service, account):
    if not IS_MAC:
        return False
    try:
        r = subprocess.run(["security", "find-generic-password", "-s", service, "-a", account],
                           capture_output=True, timeout=5)
        return r.returncode == 0
    except Exception:
        return False


def keychain_set(service, account, password):
    if not IS_MAC:
        return False
    try:
        r = subprocess.run(["security", "add-generic-password", "-U", "-s", service, "-a", account,
                            "-l", "Seedbox UI", "-w", password], capture_output=True, timeout=5)
        return r.returncode == 0
    except Exception:
        return False


def keychain_delete(service, account):
    if IS_MAC:
        try:
            subprocess.run(["security", "delete-generic-password", "-s", service, "-a", account],
                           capture_output=True, timeout=5)
        except Exception:
            pass


# --------------------------------------------------------------------------- Touch ID
# Le module PyObjC « LocalAuthentication » n'est pas toujours installé (ancien lanceur,
# installation interrompue…). Dans ce cas on l'installe en arrière-plan dans le Python
# qui fait tourner l'appli, dès le démarrage, pour qu'il soit prêt au moment voulu.
_install = {"thread": None, "error": None}


def _import_la():
    from LocalAuthentication import LAContext, LAPolicyDeviceOwnerAuthentication
    return LAContext, LAPolicyDeviceOwnerAuthentication


def _install_la():
    pkg = "pyobjc-framework-LocalAuthentication"
    try:
        import objc  # même version que pyobjc-core déjà présent, pour éviter les conflits
        pkg += f"=={objc.__version__}"
    except Exception:
        pass
    r = subprocess.run([sys.executable, "-m", "pip", "install", "-q", pkg],
                       capture_output=True, text=True, timeout=600)
    if r.returncode != 0 and "==" in pkg:   # version exacte introuvable : dernière version
        r = subprocess.run([sys.executable, "-m", "pip", "install", "-q",
                            "pyobjc-framework-LocalAuthentication"],
                           capture_output=True, text=True, timeout=600)
    if r.returncode != 0:
        _install["error"] = (r.stderr or r.stdout).strip()[-300:]


def ensure_la_background():
    if not IS_MAC or _install["thread"] is not None:
        return
    try:
        _import_la()
        return
    except Exception:
        pass
    t = threading.Thread(target=_install_la, daemon=True)
    _install["thread"] = t
    t.start()


def _la(wait=0):
    try:
        return _import_la()
    except Exception:
        pass
    ensure_la_background()
    t = _install["thread"]
    if t is not None and wait:
        t.join(wait)
    import importlib
    importlib.invalidate_caches()
    return _import_la()   # lève une exception si toujours indisponible


def touchid_available():
    """True si le Mac peut demander Touch ID (ou, à défaut, le mot de passe de session)."""
    if not IS_MAC:
        return False
    try:
        LAContext, policy = _la()
        ok, _ = LAContext.new().canEvaluatePolicy_error_(policy, None)
        return bool(ok)
    except Exception:
        return False


def touchid_authenticate(reason, timeout=120):
    """Affiche la fenêtre Touch ID du système. Renvoie (ok, message_erreur)."""
    try:
        LAContext, policy = _la(wait=180)   # attend la fin de l'installation si elle est en cours
    except Exception:
        detail = f" Détail : {_install['error']}" if _install["error"] else ""
        return False, "Touch ID indisponible : le module LocalAuthentication n'a pas pu être installé." + detail
    ctx = LAContext.new()
    done = threading.Event()
    result = {"ok": False, "err": None}

    def reply(success, error):
        result["ok"] = bool(success)
        if error is not None:
            try:
                result["err"] = str(error.localizedDescription())
            except Exception:
                result["err"] = "Authentification annulée."
        done.set()

    ctx.evaluatePolicy_localizedReason_reply_(policy, reason, reply)
    if not done.wait(timeout):
        return False, "Délai dépassé."
    return result["ok"], result["err"]


# Lancement de l'installation en arrière-plan dès l'import (sans bloquer le démarrage)
ensure_la_background()
