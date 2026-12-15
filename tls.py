"""
Contexte SSL avec une liste d'autorités de certification fiable.

Le Python de python.org sur macOS n'utilise pas les certificats du système tant qu'on n'a pas
lancé « Install Certificates.command » : toute connexion HTTPS échoue alors avec
CERTIFICATE_VERIFY_FAILED. On essaie dans l'ordre :
  1. le paquet certifi (installé avec l'appli) ;
  2. les certificats racine de macOS, exportés depuis le Trousseau système ;
  3. le contexte par défaut de Python.
"""
import os
import ssl
import subprocess
import sys
import time

_ctx = None


def _mac_roots():
    path = os.path.expanduser("~/Library/Application Support/SeedboxUI/cacert.pem")
    fresh = os.path.exists(path) and time.time() - os.path.getmtime(path) < 7 * 86400
    if not fresh:
        out = subprocess.run(
            ["security", "find-certificate", "-a", "-p",
             "/System/Library/Keychains/SystemRootCertificates.keychain",
             "/Library/Keychains/System.keychain"],
            capture_output=True, timeout=30).stdout
        if not out:
            return None
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(out)
    return path


def context():
    global _ctx
    if _ctx is not None:
        return _ctx
    try:
        import certifi
        _ctx = ssl.create_default_context(cafile=certifi.where())
        return _ctx
    except Exception:
        pass
    if sys.platform == "darwin":
        try:
            path = _mac_roots()
            if path:
                _ctx = ssl.create_default_context(cafile=path)
                return _ctx
        except Exception:
            pass
    _ctx = ssl.create_default_context()
    return _ctx
