#!/usr/bin/env bash
cd "$(dirname "$0")"
# Langue de l'interface (demandée une seule fois ; modifiable ensuite sur l'écran de connexion)
SUPPORT="$HOME/Library/Application Support/SeedboxUI"
if [ ! -s "$SUPPORT/lang" ]; then
  read -r -p "Langue / Language [fr/en] : " CHOICE
  mkdir -p "$SUPPORT"; case "$CHOICE" in en*|EN*|En*) echo en > "$SUPPORT/lang";; *) echo fr > "$SUPPORT/lang";; esac
fi
L="$(cat "$SUPPORT/lang")"
t() { if [ "$L" = en ]; then echo "$2"; else echo "$1"; fi; }   # t "français" "english"
if ! command -v python3 >/dev/null 2>&1; then
  echo "$(t "Python 3 introuvable. Installe-le depuis https://www.python.org/downloads/macos/ puis relance." "Python 3 not found. Install it from https://www.python.org/downloads/macos/ then run again.")"
  read -n 1 -s -r -p "$(t "Appuie sur une touche pour fermer..." "Press any key to close...")"; exit 1
fi
if [ ! -x .venv/bin/python ]; then
  echo "$(t "Première installation (une minute environ)..." "First installation (about a minute)...")"
  python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt || { echo "$(t "Échec de l'installation." "Installation failed.")"; read -n 1 -s -r; exit 1; }
fi
.venv/bin/python app.py
