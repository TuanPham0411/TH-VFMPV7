FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --chmod=0644 index.html gps.js dashboard.js playlist.js road.js speech.js road-audio.js charging.js voice-chat.js /srv/
COPY --chmod=0644 assets/ /srv/assets/
# Keep dashboard controls and the matching HTML in the same HTTP response.
RUN awk '/<script data-cfasync="false" src="(gps|dashboard|playlist|road|speech|road-audio|charging|voice-chat)[.]js"><\/script>/ { \
      split($0, attrs, "\""); print "  <script data-cfasync=\"false\">"; \
      script = "/srv/" attrs[4]; while ((getline line < script) > 0) print line; \
      close(script); print "  </script>"; next } { print }' /srv/index.html > /tmp/mpv7-index.html \
    && mv /tmp/mpv7-index.html /srv/index.html
