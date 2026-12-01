# Time Capsule API

<!-- Команды запуска и миграции обновляем в корневом README, на который ведёт ссылка ниже. -->

See the [project guide](../README.md) for PostgreSQL configuration, migrations, Swagger exercises and tests. Routes are in `app/routers`, Pydantic contracts in `app/schemas`, business rules in `app/services`, and SQLAlchemy mappings in `app/models.py`. Alembic revisions are in `migrations/versions`.

### Proxy headers

Start Uvicorn with `--no-proxy-headers` so the app receives the direct peer IP.
Set `TRUSTED_PROXIES` to the comma-separated CIDRs of your reverse proxies.
The default is `127.0.0.1/32,172.16.0.0/12,10.0.0.0/8`. Set an empty value
if no reverse proxy forwards client IPs. Trusted proxies must control the
forwarded headers before sending requests to the app.
