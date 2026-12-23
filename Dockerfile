# DeskOS: the web pages (React, built here) + nginx + PHP 8.3-FPM in one container, run as user 10001.
# Built on a PC by scripts/ship-image.sh, never on the shared server (server-php/README.md).

# 1. The web pages (.env.production). Data, files, sign-in and the AI page all use this same server.
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json .env.production ./
COPY public/ public/
COPY src/ src/
# production: no environment badge. uat / development show one. (Overrides VITE_APP_ENV in .env.production.)
ARG VITE_APP_ENV=production
ENV VITE_APP_ENV=$VITE_APP_ENV
RUN npm run build

# 2. The server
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

COPY docker/php.ini /usr/local/etc/php/conf.d/zz-deskos.ini
COPY docker/php-fpm.conf /usr/local/etc/php-fpm.d/zz-deskos.conf
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/fastcgi-app.conf /etc/nginx/fastcgi-app.conf
COPY docker/start.sh /usr/local/bin/start-deskos
COPY server-php/ /var/www/app/
COPY --from=web /web/dist/ /var/www/web/

# Settings come from .env.prod (environment variables), never from a config.php inside the image.
# DATA_DIR (rate limits, token cache) is a volume the non-root user can write.
RUN set -eux; \
    chmod 755 /usr/local/bin/start-deskos; \
    rm -rf /var/www/app/config.php /var/www/app/data/runtime /var/www/app/tests; \
    mkdir -p /var/lib/deskos; \
    chown 10001:10001 /var/lib/deskos

ENV DATA_DIR=/var/lib/deskos

USER 10001:10001
EXPOSE 8080
# The PHP-FPM base image stops with SIGQUIT; start-deskos handles SIGTERM and stops both programs
STOPSIGNAL SIGTERM
CMD ["start-deskos"]
