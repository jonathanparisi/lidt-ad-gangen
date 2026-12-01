FROM composer:2 AS composer
FROM php:8.3-apache
RUN apt-get update && apt-get install -y --no-install-recommends libsqlite3-dev libcurl4-openssl-dev libonig-dev libgmp-dev unzip && docker-php-ext-install pdo_sqlite curl mbstring bcmath gmp && rm -rf /var/lib/apt/lists/*
COPY --from=composer /usr/bin/composer /usr/bin/composer
RUN printf "upload_max_filesize=16M\npost_max_size=17M\n" > /usr/local/etc/php/conf.d/uploads.ini
WORKDIR /var/www/app
COPY app/composer.json app/composer.lock ./
RUN composer install --no-dev --no-interaction --prefer-dist
COPY app/ ./
RUN sed -i 's#/var/www/html#/var/www/app/public#g' /etc/apache2/sites-available/000-default.conf && mkdir -p data && chown -R www-data:www-data data
