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

trap 'kill -TERM "$fpm" "$web" 2>/dev/null; wait' TERM INT

wait -n
status=$?
kill -TERM "$fpm" "$web" 2>/dev/null || true
wait || true
exit "$status"
