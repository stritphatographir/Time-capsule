# Time Capsule

Send a letter, a song, and a prediction to your future self. FastAPI holds the contents back until the opening date arrives and someone digs the capsule up. After opening, you can write a reflection and revisit the letter on its anniversary.

## Live application

- **App:** https://time-capsule.ailab-sdu.com/app/
- **API docs (Swagger):** https://time-capsule.ailab-sdu.com/docs
- **Presentation:** https://time-capsule.ailab-sdu.com/presentation/

The frontend (HTML, CSS, ES modules) and the FastAPI backend run in one Docker container on an Oracle Cloud server, next to a PostgreSQL 17 container. A Cloudflare Tunnel publishes the site over HTTPS. Configuration comes from environment variables in a server-only `.env` file (`DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `CORS_ORIGINS` and others; see `.env.example`). To redeploy, run `sh deploy/deploy.sh` on the server.

## Run locally on Windows

You need Python 3.13 or later and PostgreSQL. The included Docker Compose service starts a local PostgreSQL instance with a named volume. From the repository root, run these commands in the same PowerShell window:

```powershell
$env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
# Сохраните пароль: он понадобится при следующем запуске с тем же томом.
$env:DATABASE_URL = "postgresql+psycopg://capsule:$($env:POSTGRES_PASSWORD)@127.0.0.1:5432/capsules"
# Секрет для подписи JWT: минимум 32 символа. При смене секрета все выданные токены перестанут работать.
$env:JWT_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
docker compose up -d --wait
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r 'Time-capsule backend/requirements-dev.txt'
.\.venv\Scripts\python.exe -m alembic -c 'Time-capsule backend/alembic.ini' upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir 'Time-capsule backend' --host 127.0.0.1 --port 8000 --no-proxy-headers
```

For later runs, reuse the same password and URL. With an existing PostgreSQL server, set `DATABASE_URL` to a database your role owns and skip the Docker commands. URL-encode special characters in credentials. Apply Alembic migrations before starting the API. Tables and data survive process restarts and `docker compose down`.

Open [the website](http://127.0.0.1:8000/app/) to write letters, attach songs, and dig capsules up. Use [Swagger UI](http://127.0.0.1:8000/docs) for the full API, including predictions, reflections, anniversaries, and recipients. Original browser saves and bundled examples are separate from database records. Capsule endpoints require a JWT (see Authentication below).

## Authentication and authorization

Google sign-in is optional. In [Google Cloud Console](https://console.cloud.google.com/), select or create a project. Configure the OAuth consent screen in Google Auth Platform, then create an OAuth client with application type **Web application**. Add these **Authorized JavaScript origins**:

- `https://time-capsule.ailab-sdu.com`
- `http://127.0.0.1:8000`

Set `GOOGLE_CLIENT_ID` to that client ID in the backend environment. No client secret or redirect URI is needed. Google Identity Services supplies an ID token; send it as `POST /auth/google {"credential":"<ID token>"}`. The response is `{accessToken, tokenType, user}`, as for password login. `GET /auth/config` is public and returns `{"googleClientId":"<client ID>"}` or `{"googleClientId":null}`. With no client ID, Google sign-in returns 503. Verified Google email addresses link to existing accounts without changing their passwords. New Google accounts have no password and cannot use password login. Google picture URLs are not imported because avatars use local files.

Before downgrading the Google migration, note that Google-only accounts receive random, discarded password hashes to satisfy the old schema. After re-upgrade they must sign in with Google again to restore their Google link.

Register with **POST /auth/register** (`email`, `username`, `password` of 8 to 72 bytes). Passwords are stored only as bcrypt hashes. Log in with **POST /auth/login** (`login` is the email or the username) and copy `accessToken`. In Swagger click **Authorize** and paste the token; from code send `Authorization: Bearer <token>`. Tokens last 60 minutes (`ACCESS_TOKEN_MINUTES`). **GET /auth/me** shows the current user.

| Who | What they can do |
|---|---|
| Not logged in | `/auth/register`, `/auth/login`, `/auth/config`, `/auth/google`, `/songs/search`, `/healthz`. Everything else returns 401. |
| User | Create capsules. Read, edit, open, reflect on, delete their own capsules and manage their recipients. List only their own capsules. Add signed notes to sealed capsules they own or contribute to. |
| Admin | Everything a user can do, on every capsule. |

A capsule you cannot see returns 404, the same as a missing one. A capsule you can see but may not change returns 403. Nobody can become an admin through the API. Promote a user from the command line: `python -m app.make_admin ana@example.com`, run in `Time-capsule backend` with `DATABASE_URL` set. Capsules created before this migration have no owner and are visible only to admins.

## Try a group capsule

On the website, **New capsule** lets you seal an optional prediction with your letter. After you dig the capsule up, **Then and now** shows your prediction and lets you write or edit what actually happened. Your saved reflection is included in the keepsake download. In **All your capsules**, search by title or choose **Ready** to find a letter you can open. A filtered archive can be bookmarked.

Create a capsule on the website and share its detail-page link with someone who can reach the same server. While the countdown runs, choose **Tuck in a note**, sign it and submit. Each capsule holds up to 20 notes. A signature is a display name. The count is visible while the capsule is sealed. Opening the capsule reveals every note in the order it was added.

On an opened capsule, **Download keepsake** saves the original letter, dates, signed notes and any attached song title, prediction or reflection. The file can be read offline.

In Swagger, use **POST /capsules/{capsule_id}/notes** with `{"signature":"Ana","text":"Remember the lake?"}`. Retrieve the capsule before and after opening to see the response change. Adding a note after the deadline or to a full capsule returns 409. Deleting a capsule also deletes its notes.

## Demonstrate the assignment in Swagger

1. Expand **POST /capsules**, select **Try it out**, enter a title, message, future `openAt` in ISO 8601, and optional `prediction`, then **Execute**. Copy the returned ID. Expect 201 with the letter and prediction hidden. A past opening date gives 400.
2. Use **POST /capsules/{capsule_id}/recipients** to add two people. Try adding the first email again in uppercase. The duplicate gives 409. Listing the capsule shows the recipient count.
3. Before the opening date, try editing the title (200), opening the seal (403), and writing a reflection (403). Restart the API with the same URL and retrieve the capsule and its recipients.
4. For a short demo, set `$env:CAPSULE_MIN_LEAD_SECONDS = '2'` before starting the API and create a letter due about 30 seconds from now. When ready, **POST /capsules/{capsule_id}/open** reveals its prediction and song. **PUT /capsules/{capsule_id}/reflection** accepts `{"text":"Here is what actually happened."}`. Retrieve the letter to see the original prediction and your later reflection together.
5. In **GET /capsules/anniversaries**, enter the UTC date one year after you opened that letter. The archive returns previously opened letters whose opening anniversary falls on that day. Without a date it uses today in UTC.
6. Delete the capsule (204). Getting it again gives 404 and PostgreSQL removes its recipients.

## Data model and tests

A capsule has many recipients. PostgreSQL enforces the foreign key, cascading deletion, unique normalized email per capsule, and constraints on seal dates and reflections. The services lock the parent row when changing a capsule or its recipients so concurrent requests respect the seal and the 20-recipient limit.

Tests (registration, login, tokens, 401/403 cases, admin) require a PostgreSQL database where the test role can create schemas. Each test migrates a uniquely named schema and removes it afterward. In a terminal with the environment above:

```powershell
$env:TEST_DATABASE_URL = $env:DATABASE_URL
cd 'Time-capsule backend'
..\.venv\Scripts\python.exe -m pytest -q
```

## Debugging and AI-assisted development

We tested the integrated app with pytest (155 tests, each in its own migrated PostgreSQL schema), browser DevTools, and Playwright scripts. Problems we found and fixed:

| Symptom | Cause | Fix |
|---|---|---|
| Every capsule request returned 401 from the website | The pages sent no token | The API client adds `Authorization: Bearer <token>` and sends you to log in on a 401 |
| The production container crashed on start: `Directory '/srv/timecapsule/img' does not exist` | The Docker image did not copy the `img` folder | Added `img` to the Dockerfile copy step |
| Login rate limiting counted every visitor as one IP | Behind the tunnel all requests came from the proxy | The real IP is read from `CF-Connecting-IP`, only from trusted proxy networks |
| After a deploy, browsers still ran the old JavaScript | Cloudflare cached the files at its edge | The app sends `Cache-Control: no-cache` for `/app`, enforced by a test |
| The song did not play when the seal broke | Older capsules had no preview link, and browsers block sound outside a click | Look up the preview through iTunes and unlock audio on the press of the button |

We used AI coding agents as tools. We wrote the spec first, the agents drafted code to it, and we reviewed every change and kept the test suite green before merging. A second model reviewed the backend, and we checked and fixed its findings. We can explain and change any part of the code.
