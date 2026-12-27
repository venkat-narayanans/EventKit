# What one Feztra site does. Included by the server blocks that feztra-https writes.
client_max_body_size 5m;
access_log off;

proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header Host $host;
proxy_set_header X-Forwarded-Host $host;
proxy_set_header X-Forwarded-Proto $scheme;
# Replaced, not added to: otherwise anyone could invent an address and get around the limits.
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Real-IP $remote_addr;
proxy_connect_timeout 3s;
proxy_read_timeout 65s;

location /_next/static/ {
  alias /srv/feztra/static/;
  gzip_static on;
  add_header Cache-Control "public, max-age=31536000, immutable";
  add_header X-Content-Type-Options nosniff;
}

# Students' phones ask this again and again. nginx answers them for as long as the app allows,
# asks the app only once at a time, and keeps answering when the app is busy.
location = /api/workspace {
  proxy_pass http://feztra;
  proxy_cache $feztra_cache;
  proxy_cache_lock on;
  proxy_cache_background_update on;
  proxy_cache_use_stale updating error timeout http_502 http_503 http_504;
  add_header X-Cache $upstream_cache_status;
}

# These pages depend only on their address (src/app/page.tsx reads no cookie), so everyone gets the
# same one. An update empties this store.
location ~ ^/(|portal|dashboard|workspace|organizer|scanner)$ {
  proxy_pass http://feztra;
  proxy_cache feztra;
  proxy_ignore_headers Cache-Control Expires;
  proxy_cache_valid 200 5m;
  proxy_cache_lock on;
  proxy_cache_background_update on;
  proxy_cache_use_stale updating error timeout http_502 http_503 http_504;
  add_header X-Cache $upstream_cache_status;
}

location / {
  proxy_pass http://feztra;
}
