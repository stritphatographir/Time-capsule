# Production deployment

Use an Oracle Cloud Ubuntu 24.04 server (arm64 or amd64), with Git, OpenSSL,
Docker Engine and the Docker Compose v2 plugin. Install Docker from its official
Ubuntu repository. Check `docker version` and `docker compose version`. The
deploy user must be able to run Docker. Sign in again after adding it to the
`docker` group. Keep SSH access restricted. No public database or app port is needed.

## First deployment

```sh
git clone <repository-url> time-capsule
cd time-capsule
cp .env.example .env
chmod 600 .env
openssl rand -hex 32  # paste into POSTGRES_PASSWORD
openssl rand -hex 32  # paste into JWT_SECRET (a separate value)
nano .env
sh deploy/deploy.sh
```

Alternatively, omit the copy step and run `sh deploy/deploy.sh` to create `.env`
with generated secrets. The script pulls the current branch, builds the image,
applies migrations, and waits up to 180 seconds for healthy services. It can be
run again. Use a branch with an upstream. Store `.env` outside Git in a secure backup.
Use URL-safe hex database passwords. Keep POSTGRES_USER and POSTGRES_DB at their
defaults unless this is a new database. Editing these settings or the password
does not change an existing database; use PostgreSQL administration commands.

The app listens at `127.0.0.1:8010`. Set APP_PORT to change it. The website is
`https://time-capsule.ailab-sdu.com/app/`. `/` returns API metadata; it does not
redirect. `/healthz` returns an API health response. It does not probe the database.
Compose waits for PostgreSQL before starting migrations. MEDIA_DIR is fixed to
`/data/media` in the container. ACCESS_TOKEN_MINUTES sets token life. CORS_ORIGINS
requires application support; the current app uses a fixed development allowlist.
The production frontend uses the same origin, so it does not need cross-origin access.
The container includes all root HTML pages and css/js/assets/fonts directories;
the app must allow each page and mount any additional asset directories.

## Cloudflare Tunnel

Run cloudflared on the host. If a tunnel already exists, add this rule **before**
the final catch-all in its config (usually `/etc/cloudflared/config.yml`):

```yaml
ingress:
  - hostname: time-capsule.ailab-sdu.com
    service: http://localhost:8010
  # Keep other existing hostname rules here.
  - service: http_status:404
```

```sh
cloudflared tunnel ingress validate
cloudflared tunnel route dns <tunnel-name-or-id> time-capsule.ailab-sdu.com
sudo systemctl restart cloudflared
```

For a new tunnel, install cloudflared for your architecture, then run:

```sh
cloudflared tunnel login
cloudflared tunnel create timecapsule
```

Create `/etc/cloudflared/config.yml` with `tunnel: <tunnel-id>`,
`credentials-file: /etc/cloudflared/<tunnel-id>.json` and the ingress above.
Copy the generated credentials JSON to that path with restricted permissions.
Run the DNS route command above, then `sudo cloudflared service install` and
`sudo systemctl enable --now cloudflared`. Use the existing service if one is
already installed. Match the tunnel origin port to APP_PORT. Proxy headers trust
the tunnel; keep the app port bound to loopback. Check `/app/` through the hostname.

## Updates and rollback

Back up before each update. Run `sh deploy/deploy.sh` from the checkout.
For a code rollback, check out the known good commit and run
`docker compose -f compose.prod.yaml up -d --build --wait` directly (the deploy
script pulls). Migrations run on every start. Older code must support the current
schema. If it does not, stop the app and restore a matching database and media
backup first. Do not run a blind Alembic downgrade. Return to the deployment branch
before the next update. Never use `down -v` on production: it deletes stored data.

## Backups and restore

Run from the repository root with `.env` present. Keep backups off the server.
For a consistent database/media pair, stop app writes during both backups:

```sh
mkdir -p backups
chmod 700 backups
docker compose -f compose.prod.yaml stop app
docker compose -f compose.prod.yaml exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > backups/database.dump
docker compose -f compose.prod.yaml run --rm --no-deps --user root --entrypoint sh app -c 'tar -czf - -C /data/media .' > backups/media.tar.gz
docker compose -f compose.prod.yaml start app
chmod 600 backups/*
```

To restore, stop the app and back up the current state first. Restore into the
same database with the matching deployment code and `.env`:

```sh
docker compose -f compose.prod.yaml stop app
docker compose -f compose.prod.yaml exec -T db sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backups/database.dump
docker compose -f compose.prod.yaml run --rm --no-deps -T --user root --entrypoint sh app -c 'tar -xzf - -C /data/media && chown -R 10001:10001 /data/media' < backups/media.tar.gz
docker compose -f compose.prod.yaml up -d --wait
```

Restore media into an empty volume for an exact restore; extraction does not remove
newer files. Protect backups because they contain private capsule content.

## Logs and troubleshooting

```sh
docker compose -f compose.prod.yaml ps
docker compose -f compose.prod.yaml logs --tail=100 app db
curl -f http://127.0.0.1:8010/healthz
curl -I http://127.0.0.1:8010/app/
sudo journalctl -u cloudflared -n 100 --no-pager
```

A migration error prevents app startup: inspect app logs and database credentials.
A port conflict needs a free APP_PORT and a matching tunnel origin. For upload
permission errors, check media ownership (container UID/GID 10001) and MEDIA_DIR.
For tunnel 502 errors, check local health, origin port, credentials and ingress order.
If localhost resolves to IPv6 on the host, use `http://127.0.0.1:8010` in the rule.
A new page returning 404 needs an application frontend allowlist update.
