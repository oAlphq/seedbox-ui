# Seedbox UI

🇬🇧 [English version](README.md)

Interface graphique pour gérer une seedbox Ultra.cc : fichiers (SSH/SFTP), qBittorrent, Radarr, Prowlarr et Plex.

- **Mac** : application native, avec Touch ID.
- **iPhone / iPad** : version web installée sur la seedbox, avec Face ID.

Projet personnel, sans lien avec Ultra.cc, Plex, Radarr, Prowlarr, qBittorrent ni Apple.

## Installation (une seule fois)

1. Installe **Python 3** depuis https://www.python.org/downloads/macos/ (installeur .pkg).
2. Télécharge ce dépôt (**Code → Download ZIP**) et décompresse-le où tu veux (ex. dans Documents).

**Langue** : au tout premier lancement, une fenêtre te demande *Français* ou *English* (installation et appli entière). Tu peux changer ensuite avec le lien en bas de l'écran de connexion. Les textes anglais sont dans `i18n_en.txt`.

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
L'ancien lanceur `Launch Seedbox UI.command` fonctionne toujours (version navigateur).

## Connexion UltraCC

Dans ton tableau de bord UltraCC, section **Connection details / SSH** :
- **Serveur** : le nom d'hôte de ta seedbox (ex. `xxxx.usbx.me`)
- **Port** : 22 (sauf indication contraire)
- **Utilisateur / mot de passe** : tes identifiants SSH

Le mot de passe n'est enregistré que si tu coches « Se souvenir » : il va alors dans le **Trousseau macOS**,
et Touch ID le déverrouille. Sinon, il reste en mémoire le temps de la session.

## Version iPhone / iPad

Dans l'appli Mac, clique sur le bouton en forme de téléphone (« Installer sur la seedbox ») et choisis un mot de passe web.
L'interface est ensuite disponible sur `https://<utilisateur>.<serveur>.usbx.me/seedboxui/`, même Mac éteint.
Dans Safari : Partager → « Sur l'écran d'accueil ». Après une mise à jour sur le Mac, reclique sur ce bouton.

## Onglets

- **Fichiers** : voir le tableau ci-dessous.
- **Torrents** (qBittorrent) : ajout, pause, catégories, trackers, priorités des fichiers.
- **Radarr** : bibliothèque, ajout de films, recherche, file d'attente et import manuel.
- **Prowlarr** : indexeurs, recherche, synchronisation des applis.
- **Plex** (lecture seule) : conseille la qualité de lecture film par film, pour ménager la batterie.

Radarr et Prowlarr apparaissent seulement s'ils sont installés sur la seedbox.

## Fichiers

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

- Sur le Mac, le serveur écoute uniquement sur `127.0.0.1` : personne d'autre sur ton réseau ne peut y accéder.
- Chaque requête doit porter un jeton propre à la session.
- La suppression du dossier personnel ou de `/` est bloquée.

- Version web : mot de passe haché (scrypt), clés d'accès (Face ID / Touch ID), blocage de 15 min après 5 échecs.

Port de la version navigateur : variable d'environnement `SEEDBOX_UI_PORT` (ex. `export SEEDBOX_UI_PORT=9000`).

## Licence

[MIT](LICENSE). Icônes : [Lucide](https://lucide.dev), [licence ISC](static/LICENSE-lucide.txt).
