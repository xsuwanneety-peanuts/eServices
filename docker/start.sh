#!/bin/bash
# Starts PHP-FPM and nginx side by side. When either one stops, the container stops too,
# so Docker restarts it (restart: unless-stopped) instead of leaving half a server running.
set -e

mkdir -p /tmp/nginx

# The new OTP refuses to start without its settings (company manual S9)
php /var/www/app/tools/check-config.php

php-fpm --nodaemonize &
fpm=$!
nginx -e stderr -g 'daemon off;' &
web=$!

# Nightly backup of the data (DATA_DIR/backups, 14 kept), once a day in the 02:00 hour (TZ from compose).
# A failed backup is logged and tried again the next night; it never stops the server.
(
  while true; do
    if [ "$(date +%H)" = "02" ] && [ "$(cat /tmp/backup-day 2>/dev/null)" != "$(date +%F)" ]; then
      php /var/www/app/tools/backup.php || echo "backup failed" >&2
      date +%F > /tmp/backup-day
    fi
    sleep 600
  done
) &
backup=$!

trap 'kill -TERM "$fpm" "$web" "$backup" 2>/dev/null; wait' TERM INT

# Only PHP-FPM or nginx stopping ends the container
wait -n "$fpm" "$web"
status=$?
kill -TERM "$fpm" "$web" "$backup" 2>/dev/null || true
wait || true
exit "$status"
