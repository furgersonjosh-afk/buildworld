# Baller Prints

A kids' 3D-print picker for the Entina Tina2 Plus, served beside Build World
on GitHub Pages:

https://furgersonjosh-afk.github.io/buildworld/prints/

Soccer theme (red, gold, black, a plain number 7, SIUUU celebration, goal
counter). Original art only: no photos of real players, no club crests, no
shoe-brand logos.

This folder is its own app. It does not change the Build World game. Its
service worker is `prints/sw.js`, scoped to `/buildworld/prints/`, and it only
deletes caches named `baller-prints-*`.

## Run it the way the tablet will

Paths are relative to this folder. GitHub Pages serves the repo at
`/buildworld/`, so open the app with that prefix locally too:

```bash
cd /path/to/buildworld
python3 -m http.server 8765
```

Then visit http://127.0.0.1:8765/buildworld/prints/

Use a trailing slash (or `index.html`). `./` URLs need the directory URL.

The layout fits a phone (portrait or landscape), a tablet, and a wide desktop.
The gallery stays inside a 1440px column. Category tabs scroll sideways on a
narrow screen and wrap on a large one. Coach 7 keeps the message box above
the on-screen keyboard. Add it to the home screen from Chrome, Edge, Android,
or Safari on iPhone.

## Printing

**Print — SIUUU!** celebrates, counts a goal, then tries:

`POST http://<printer-ip>/api/files/local?print=true`
with header `X-Api-Key` (Tina2 Plus default `123`) and the pre-sliced `.gcode`.

An HTTPS page cannot call that HTTP address (mixed content), and many browsers
also block the printer's CORS. The app still tries, then shows:

> Ask a grown-up to print from the SD card: `<filename>`

Set the printer IP and parent PIN from the gear. Defaults live only in this
tablet's `localStorage`: PIN `1234`, API key `123`. Change the PIN. This repo
is public, and the PIN only hides the settings screen on the device.

## Coach 7

The chat button calls Build World's existing AI proxy. Keys stay on that
server. See the comment at `AI_API_BASE` in `app.js` for the request shape.

**Draw this idea** calls `POST /api/image` and shows a cartoon concept. It is
not a sliced file. A grown-up still has to make G-code for anything that is
not already in the gallery.

Designer and license for every file are in `catalog.json` (CC0, CC BY, and one
CC BY-NC family ornament).

The Android app that can send a print over home Wi-Fi is documented in
`ANDROID.md`, including how to sideload it onto a Fire tablet. The iPhone
project is in `ios/` and TestFlight steps are in `IOS.md`.
