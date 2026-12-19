# Running Note Trainer in Docker (e.g. on wyse)

The app is static files; the container serves them with [Caddy](https://caddyserver.com).
**The phone must open the app over HTTPS**: Chrome only allows Bluetooth MIDI, the offline cache and
sharing on a secure (https://) address.

## 1. Get the code and start it

```sh
git clone https://github.com/vvvlc/note-trainer.git
cd note-trainer
cp .env.example .env        # then choose a mode in .env (below)
docker compose up -d --build
docker compose ps           # STATUS should say "healthy" (plain-HTTP mode) or "Up"
```

## 2. Choose how the phone reaches it over HTTPS

### A) Tailscale (recommended if wyse and the phone are on your tailnet)
Keep `SITE_ADDRESS=:80` and `HTTP_PORT=8080` in `.env`, then on wyse:
```sh
tailscale serve --bg --https=443 http://localhost:8080
tailscale serve status       # shows https://wyse.<your-tailnet>.ts.net
```
Open that address on the phone. The certificate is trusted automatically; nothing to install.

### B) Your own domain
Point a DNS name (e.g. `notes.example.com`) at your public IP, forward ports 80 and 443 to wyse, and set
`SITE_ADDRESS=notes.example.com`, `HTTP_PORT=80`, `HTTPS_PORT=443`. Caddy gets a Let's Encrypt
certificate by itself.

### C) Home network only (no Tailscale, no domain)
Set `SITE_ADDRESS` to wyse's LAN IP (or a LAN host name), `TLS_DIRECTIVE=tls internal`, `HTTPS_PORT=8443`.
Caddy then makes its own certificate, which the phone must trust once:
```sh
docker compose cp note-trainer:/data/caddy/pki/authorities/local/root.crt ./note-trainer-root.crt
```
Copy `note-trainer-root.crt` to the phone and install it: **Settings → Security (and privacy) →
More security settings → Encryption & credentials → Install a certificate → CA certificate**
(the menu names differ a little between phones). Then open `https://<wyse-ip>:8443/`.
Without this step Chrome shows a warning and the app cannot work offline.

### Plain HTTP (testing only)
`http://wyse:8080/` works for practising with the on-screen keyboard, but Bluetooth, offline mode and
sharing need HTTPS. As a stopgap Chrome can treat one http address as secure:
`chrome://flags/#unsafely-treat-insecure-origin-as-secure` → add `http://<wyse-ip>:8080` → Relaunch.

## 3. Updating

```sh
cd note-trainer && git pull && docker compose up -d --build
```
Phones running the app show the "new version available" banner within 10 minutes (or when the app is
reopened); tap **Reload**.

## Your data on the phone

The browser keeps data **per address**. History recorded at `https://vvvlc.github.io/note-trainer/` is
not visible at the wyse address. To move it: in the old app **Settings → Data → Export backup**, then in
the new one **Import backup**. Recordings are not part of backups: send them to AI or save them as MIDI
files first, or keep using the old address for them.

## Files

| File | Purpose |
|---|---|
| `deploy/Dockerfile` | `caddy:2.8.4-alpine` + the app files |
| `deploy/Caddyfile` | static serving; `no-cache` for `index.html`, `sw.js`, `js/version.js`, the manifest (so updates arrive); correct manifest type; `/healthz` |
| `docker-compose.yml` | ports, restart policy, volumes for Caddy's certificates |
| `.env.example` | the three HTTPS modes |
