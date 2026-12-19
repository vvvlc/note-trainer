# Note Trainer: a static PWA served by Caddy (small, automatic HTTPS when given a domain).
FROM caddy:2.8.4-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY index.html manifest.webmanifest sw.js /srv/
COPY css /srv/css
COPY js /srv/js
COPY icons /srv/icons
EXPOSE 80 443
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1/healthz >/dev/null 2>&1 || [ "${SITE_ADDRESS:-:80}" != ":80" ]
