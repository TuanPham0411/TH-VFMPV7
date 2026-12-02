FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --chmod=0644 index.html gps.js dashboard.js playlist.js /srv/
