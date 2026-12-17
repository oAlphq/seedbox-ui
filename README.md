# Seedbox UI

🇫🇷 [Version française](README.fr.md)

A graphical interface to manage an Ultra.cc seedbox: files (SSH/SFTP), qBittorrent, Radarr, Prowlarr and Plex.

- **Mac**: native app, with Touch ID.
- **iPhone / iPad**: web version installed on the seedbox, with Face ID.

Personal project, not affiliated with Ultra.cc, Plex, Radarr, Prowlarr, qBittorrent or Apple.

## Installation (once)

1. Install **Python 3** from https://www.python.org/downloads/macos/ (.pkg installer).
2. Download this repository (**Code → Download ZIP**) and unzip it wherever you like (e.g. in Documents).

**Language**: the first time you start the app, a window asks you to pick *Français* or *English* (installer messages and the whole app). You can switch later with the link at the bottom of the sign-in screen. English texts live in `i18n_en.txt`.

## Starting the app

Double-click **Seedbox UI.app** (inside the seedbox-ui folder).

- The very first time, macOS may block the app (“unidentified developer”):
  right-click the app → **Open** → **Open**. After that, double-clicking is enough.
- On first launch a notification tells you the installation is running (1 to 2 minutes), then the window opens.
- To keep it in the Dock: start it, then right-click its Dock icon → Options → **Keep in Dock**.
- Quit: Cmd+Q (or close the window).
- The app must stay inside the seedbox-ui folder (it finds its files there).
- If something goes wrong, the log is in `~/Library/Logs/SeedboxUI.log`.

The Python environment is installed in `~/Library/Application Support/SeedboxUI` (outside iCloud).
The old launcher `Launch Seedbox UI.command` still works (browser version).

## Connecting to UltraCC

In your UltraCC dashboard, section **Connection details / SSH**:
- **Server**: your seedbox host name (e.g. `xxxx.usbx.me`)
- **Port**: 22 (unless stated otherwise)
- **User / password**: your SSH credentials

The password is only saved if you tick “Remember”: it then goes into the **macOS Keychain**,
and Touch ID unlocks it. Otherwise it stays in memory for the duration of the session.

## iPhone / iPad version

In the Mac app, click the phone-shaped button (“Install on the seedbox”) and choose a web password.
The interface is then available at `https://<user>.<server>.usbx.me/seedboxui/`, even with the Mac switched off.
In Safari: Share → “Add to Home Screen”. After an update on the Mac, click that button again.
The web version uses the language selected on the Mac at install time.

## Tabs

- **Files**: see the table below.
- **Torrents** (qBittorrent): add, pause, categories, trackers, file priorities.
- **Radarr**: library, adding movies, search, queue and manual import.
- **Prowlarr**: indexers, search, app sync.
- **Plex** (read-only): recommends the playback quality movie by movie, to spare the battery.

Radarr and Prowlarr only appear if they are installed on the seedbox.

## Files

| Action | How |
|---|---|
| Browse | click a folder, breadcrumb, Parent button (or Backspace) |
| Multi-select | checkboxes, Ctrl+click, Ctrl+A |
| Download | file: direct · folder: `.tar` archive built on the fly |
| Upload | “Upload” button or drag and drop files into the window (progress bar + speed) |
| Rename | button or F2 |
| Move | type the destination folder |
| Delete | button or Delete key (confirmation required, irreversible) |
| Extract | `.rar`, `.zip`, `.7z`, `.tar(.gz/.bz2/.xz)` extracted directly on the seedbox |
| Preview | click a `.nfo`, `.txt`, `.srt`, `.log`… |
| Disk space | size of the current folder + quota |
| Filter / sort | “Filter” field, click the column headers |

## Security

- On the Mac, the server only listens on `127.0.0.1`: nobody else on your network can reach it.
- Every request must carry a token specific to the session.
- Deleting the home folder or `/` is blocked.

- Web version: hashed password (scrypt), passkeys (Face ID / Touch ID), 15-minute lockout after 5 failures.

Port of the browser version: environment variable `SEEDBOX_UI_PORT` (e.g. `export SEEDBOX_UI_PORT=9000`).

## How the translation works

The code is written in French. When the language is English, the server replaces each French text with the one from `i18n_en.txt` (`French ||| English`, one per line) as it serves the pages. Adding or fixing a translation is a one-line change in that file.

## License

[MIT](LICENSE). Icons: [Lucide](https://lucide.dev), [ISC license](static/LICENSE-lucide.txt).
