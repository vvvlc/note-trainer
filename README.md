# Note Trainer

A sight-reading trainer web app for an Android phone and a **Roland HP704** (or any Bluetooth/USB MIDI piano).
The app shows notes on a staff, and you play them on the piano before the time runs out.
If no piano is connected, it shows an on-screen keyboard instead.

It's plain HTML/CSS/JS with no build step and no backend. It can be installed as a PWA ("Add to Home screen") and works offline.

## Features

| | |
|---|---|
| Response time | 0.5–30 s per prompt, or no limit; a timer bar counts down |
| Octaves | Octave range per clef (octave 4 = middle C), optional sharps/flats, optional "octave must match" |
| Clef | Treble, bass or both (random clef for each prompt) |
| Notes per prompt | 1–6 notes, played **together** (chord, one-hand span) or **in order** (sequence) |
| History | Every run is saved: score, accuracy, average reaction time and best streak, with daily (14 days), weekly (12 weeks) and monthly (12 months) progress |
| Mistakes | Every wrong key or timeout is saved as *shown → played*. Missed notes come back 3 prompts later in the same run, weak notes come up more often, and **Practice mistakes** starts a run made only of them |
| Data | Export/import a JSON backup; history lives in the browser's localStorage |

## Connecting the HP704

1. On the piano, turn **Bluetooth** on (Function menu → Bluetooth). MIDI over Bluetooth is Bluetooth LE.
2. In the app, tap **Bluetooth** and pick the piano in Chrome's device chooser.
   Don't pair it in Android's Bluetooth settings first: the Bluetooth *audio* pairing is separate from MIDI.
3. When it connects, the status dot turns green and the on-screen keyboard is hidden. The app tries to reconnect on its own if the link drops.

The **MIDI** button uses Web MIDI instead. Use it for a USB-OTG cable, or for a device already connected through an Android MIDI app.

Requirements: **Chrome on Android**, and the page must be served over **HTTPS** (or from `localhost`).
Web Bluetooth and Web MIDI only work in a secure context.

## Running it

Any static web server works:

```sh
npx serve .            # or: python3 -m http.server 8080
```

### Hosting on `wyse` so the phone can reach it over HTTPS

Pick one:

- **Tailscale** (easiest if you already use it): `tailscale serve --bg 8080` after starting a static server on port 8080.
  Then open `https://wyse.<tailnet>.ts.net` on the phone.
- **Caddy** with a real domain: put the repo in `/srv/note-trainer` and use this Caddyfile:
  ```
  notes.example.com {
      root * /srv/note-trainer
      file_server
  }
  ```
- **LAN only over plain HTTP:** on the phone, open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, add `http://wyse:8080`, and relaunch Chrome.

Then open it in Chrome and choose **⋮ → Add to Home screen** to install it full-screen.

## Project layout

```
index.html            UI shell (Practice / Settings / Progress)
css/style.css
js/app.js             game loop, settings, stats view
js/midi.js            Web MIDI + Web Bluetooth BLE-MIDI (packet parser)
js/staff.js           SVG staff / note rendering
js/keyboard.js        on-screen keyboard + small synth
js/music.js           note model
js/stats.js           day/week/month aggregation + chart
js/store.js           localStorage persistence, backup
sw.js                 offline cache
```
