# Note Trainer

A sight-reading trainer web app for an Android phone and a **Roland HP704** (or any Bluetooth/USB MIDI piano).
The app shows notes on a staff, and you play them on the piano before the time runs out.
If no piano is connected, it shows an on-screen keyboard instead.

It's plain HTML/CSS/JS with no build step and no backend. It can be installed as a PWA ("Add to Home screen") and works offline.

## Features

| | |
|---|---|
| 📅 Daily practice | A 15-minute timebox (configurable): sight reading → ear → rhythm → retry mistakes. Pauses when you leave the app; builds a streak |
| 🎼 Sight reading | Treble, bass or both clefs; octave range; sharps/flats; 1–6 notes as a chord or in order; time limit |
| 🎧 Ear training | The app plays a note (or chord, or melody) and you play the same note; optional reference C |
| 🎵 Hidden Melody | A game: read a mystery tune note by note; the title appears as you go and the piano plays the melody at the end. Combo, stars and best scores |
| 🥁 Rhythm | Read a rhythm (levels 1–4, 3/4 or 4/4, 40–160 BPM), hear it, count in, play it on any key or the TAP pad; scored to the millisecond with latency calibration |
| 🪜 16th ladder | One 16th rhythm at a time, counted as ko-lo-běž-ka; tempo follows your results, syllables fade |
| 🔁 Mistakes | Every wrong note, timeout and failed rhythm is saved, comes back later in the run and in the daily review, and weak notes show up more often |
| 📈 Progress | Coach tips with one-tap setting changes, 28-day practice calendar, daily, weekly and monthly accuracy per skill, weakest notes, common confusions |
| 💾 Data | Stored on the device (settings and runs in localStorage, the per-answer log in IndexedDB); export/import a JSON backup |
| 🎼 Songs | Import a piece (one song .json, or MusicXML + MIDI), pick measures and hands, see the score, listen at any tempo with optional band accompaniment. Learning modes and progress come next |
| 🎙 Music recorder | Record what you play on the piano (notes, velocities, pedals, piano-clock timing); play back, save as .mid, or 🤖 Send to AI for feedback with suggestions how to improve |
| 🤖 AI analysis | Settings → Data → Export for AI analysis: a self-describing text file (readme, column dictionary, changelog, runs, answers, rhythm taps, summary) shared to the Claude app |

The full product and technical specification is in [docs/SPEC.md](docs/SPEC.md). See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

**Releasing:** bump `APP_VERSION` and add a changelog entry in `js/version.js` (and `CHANGELOG.md`), then `git push origin main main:gh-pages`. Phones running an older version show an "update available" banner within 10 minutes, or as soon as the app is reopened.

## Keeping the screen on

The app asks Chrome to keep the screen on (Screen Wake Lock) while it is open. This is on by default: Settings → General → "Keep the screen on while the app is open". If the phone still dims:
- Turn off **Battery saver / Power saving mode**, which can block wake locks.
- Or raise **Settings → Display → Screen timeout** on the phone.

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

### Docker (wyse or any server)

`docker compose up -d --build` runs it in a Caddy container. See [deploy/README-docker.md](deploy/README-docker.md) for HTTPS (Tailscale, own domain, or home network with Caddy's certificate) and updating.

### Hosting on `wyse` without Docker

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

Third-party code: [OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay) 2.3.1 (BSD-3-Clause, `vendor/opensheetmusicdisplay-LICENSE.txt`) draws the scores.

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
