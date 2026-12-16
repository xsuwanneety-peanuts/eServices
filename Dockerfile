# JMI E-Service server: nginx + PHP 8.3-FPM in one container, run as user 10001 (not root).
# Built on the server by `docker compose build` (see docker-compose.yml and server-php/README.md).
FROM php:8.3-fpm-bookworm

# nginx, and Microsoft's ODBC driver + the sqlsrv extension for SQL Server.
# curl, openssl, mbstring and json are already in the official PHP image.
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends nginx gnupg $PHPIZE_DEPS; \
    curl -fsSL https://packages.microsoft.com/keys/microsoft.asc | gpg --dearmor -o /usr/share/keyrings/microsoft-prod.gpg; \
    echo "deb [arch=amd64,arm64 signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/debian/12/prod bookworm main" \
        > /etc/apt/sources.list.d/mssql-release.list; \
    apt-get update; \
    ACCEPT_EULA=Y apt-get install -y --no-install-recommends msodbcsql18 unixodbc-dev; \
    pecl install sqlsrv; \
    docker-php-ext-enable sqlsrv; \
    apt-get purge -y --auto-remove gnupg; \
    rm -rf /var/lib/apt/lists/* /tmp/pear

COPY docker/php.ini /usr/local/etc/php/conf.d/zz-eservice.ini
COPY docker/php-fpm.conf /usr/local/etc/php-fpm.d/zz-eservice.conf
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/fastcgi-app.conf /etc/nginx/fastcgi-app.conf
COPY docker/start.sh /usr/local/bin/start-eservice
COPY server-php/ /var/www/app/

# Settings come from .env.prod (environment variables), never from a config.php inside the image.
# DATA_DIR (rate limits, token cache) is a volume the non-root user can write.
RUN set -eux; \
    chmod 755 /usr/local/bin/start-eservice; \
    rm -rf /var/www/app/config.php /var/www/app/data/runtime /var/www/app/tests; \
    mkdir -p /var/lib/eservice; \
    chown 10001:10001 /var/lib/eservice

ENV DATA_DIR=/var/lib/eservice \
    SERVICE_ACCOUNT_FILE=/run/secrets/firebase-service-account.json

USER 10001:10001
EXPOSE 8080
# The PHP-FPM base image stops with SIGQUIT; start-eservice handles SIGTERM and stops both programs
STOPSIGNAL SIGTERM
CMD ["start-eservice"]
