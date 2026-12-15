#!/usr/bin/env bash
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 introuvable. Installe-le depuis https://www.python.org/downloads/macos/ puis relance."
  read -n 1 -s -r -p "Appuie sur une touche pour fermer..."; exit 1
fi
if [ ! -x .venv/bin/python ]; then
  echo "Première installation (une minute environ)..."
  python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt || { echo "Échec de l'installation."; read -n 1 -s -r; exit 1; }
fi
.venv/bin/python app.py
