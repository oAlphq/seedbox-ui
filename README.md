# Seedbox UI

Interface graphique locale pour gérer les fichiers de ta seedbox UltraCC via SSH/SFTP.
Elle tourne sur ton ordinateur et s'ouvre dans le navigateur (http://127.0.0.1:8765).

## Installation (une seule fois)

1. Installe **Python 3** depuis https://www.python.org/downloads/macos/ (installeur .pkg).
2. Décompresse le dossier `seedbox-ui` où tu veux (ex. dans Documents).

## Lancement

Double-clic sur **Seedbox UI.app** (dans le dossier seedbox-ui).

- La toute première fois, macOS peut bloquer l'appli (« développeur non identifié ») :
  clic droit sur l'appli → **Ouvrir** → **Ouvrir**. Ensuite le double-clic suffit.
- Au premier lancement, une notification indique l'installation (1 à 2 minutes), puis la fenêtre s'ouvre.
- Pour l'avoir dans le Dock : lance-la, puis clic droit sur son icône dans le Dock → Options → **Garder dans le Dock**.
- Quitter : Cmd+Q (ou fermer la fenêtre).
- L'appli doit rester dans le dossier seedbox-ui (elle y trouve ses fichiers).
- En cas de souci, le journal est dans `~/Library/Logs/SeedboxUI.log`.

L'environnement Python est installé dans `~/Library/Application Support/SeedboxUI` (hors iCloud).
L'ancien lanceur `Lancer Seedbox UI.command` fonctionne toujours (version navigateur).

## Connexion UltraCC

Dans ton tableau de bord UltraCC, section **Connection details / SSH** :
- **Serveur** : le nom d'hôte de ta seedbox (ex. `xxxx.usbx.me`)
- **Port** : 22 (sauf indication contraire)
- **Utilisateur / mot de passe** : tes identifiants SSH

Le mot de passe n'est jamais enregistré : il reste en mémoire le temps de la session.
Seuls le serveur, le port et l'utilisateur sont retenus par le navigateur pour pré-remplir le formulaire.

## Fonctions

| Action | Comment |
|---|---|
| Naviguer | clic sur un dossier, fil d'Ariane, bouton Parent (ou Retour arrière) |
| Sélection multiple | cases à cocher, Ctrl+clic, Ctrl+A |
| Télécharger | fichier : direct · dossier : archive `.tar` créée à la volée |
| Envoyer | bouton « Envoyer » ou glisser-déposer des fichiers dans la fenêtre (barre de progression + vitesse) |
| Renommer | bouton ou F2 |
| Déplacer | saisir le dossier de destination |
| Supprimer | bouton ou touche Suppr (confirmation demandée, irréversible) |
| Extraire | `.rar`, `.zip`, `.7z`, `.tar(.gz/.bz2/.xz)` extraits directement sur la seedbox |
| Aperçu | clic sur un `.nfo`, `.txt`, `.srt`, `.log`… |
| Espace disque | taille du dossier courant + quota |
| Filtrer / trier | champ « Filtrer », clic sur les en-têtes de colonnes |

## Sécurité

- Le serveur écoute uniquement sur `127.0.0.1` : personne d'autre sur ton réseau ne peut y accéder.
- Chaque requête doit porter un jeton propre à la session.
- La suppression du dossier personnel ou de `/` est bloquée.

Changer de port : variable d'environnement `SEEDBOX_UI_PORT` (ex. `set SEEDBOX_UI_PORT=9000`).
