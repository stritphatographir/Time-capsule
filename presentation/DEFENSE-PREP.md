# Time Capsule: presentation prep

The team guide for presenting the final version. The older `DEFENSE-PREP.md` in the repository root covers the PostgreSQL assignment only.

- Deck: `presentation/defense.html`. See `presentation/README.md` for the keys, the editor and how to recount the numbers.
- Live app: https://time-capsule.ailab-sdu.com/app/
- Authors: Tukhtakhunov Amir and Nurdaulet Balaussa. We built every stage together, so either of us answers any question.

## The story in 60 seconds

Time Capsule is mail for the future. You seal a letter, a song, photos and a voice memo until a date you choose. You can write to yourself, to a friend, or fill one capsule together with friends. Nobody, not even the server's API, shows sealed content before the date.

We grew it in seven stages, and each stage fixed the weakness of the one before:

| Stage | What we added | The weakness it fixed |
|---|---|---|
| Initial | Static HTML, CSS and JS, localStorage, live countdowns, themes | We proved the idea before building infrastructure. |
| 2 | FastAPI backend: routers, schemas, services | Anyone could read a "sealed" letter in DevTools. |
| 3 | Front end connected to the API, song search through iTunes | The pages and the server were separate. |
| 4 | PostgreSQL, SQLAlchemy 2, Alembic migrations, notes | The data was lost on every restart. |
| 5 | Predictions, reflections, archive search and filters | The product had no emotional payoff. |
| 6 | Accounts: bcrypt, JWT, user and admin roles, ownership | Anyone could open anyone's capsule. |
| Final | Friends, feed, group capsules, media, notifications, Google sign-in, the Airmail design, Docker deploy | It was a solo tool, not a product. |

The numbers today, from commit `b6629b8`: 139 tests (all passing), 46 endpoints, 11 tables, 6 migrations, about 11,400 lines.

## Running the show

1. Before you start, open the deck in Edge or Chrome and press `F` for full screen. Open the live app in a second tab and sign in.
2. On slide 2, show the QR code. Ask someone in the audience to sign up and seal a capsule that opens in one minute.
3. Walk the seven stages: about 30 seconds each, one weakness and one fix.
4. On the feature slides, switch to the live tab. Show the demo below.
5. On the last slide ("Later is now"), ask the audience member to break their seal live.

Share the slides evenly between the two of us, and swap speakers at every stage. Press `N` to see the speaker notes.

## Live demo script (3 minutes)

1. **Create.** Click New capsule, pick a template, write two lines, search a song, and add a photo. Address it to a friend. Set the date one minute from now. Seal it, and watch the stamp land and the postmark strike.
2. **Sealed.** Open the capsule: the countdown runs, and the content is hidden. Open DevTools and the network tab, and show that the API response has no message. The server hides it, not the browser.
3. **Feed and friends.** Show the friend's feed: the sealed card shows only the title and the date.
4. **Break the seal.** Press and hold the button. The wax cracks, the flap opens, the letter rises, and the song starts playing on its own.
5. **After opening.** React, comment, and write a reflection next to the prediction.

**Backup plan:** if the network fails, play the screenshots in `presentation/img/`. The deck already contains them on the feature slides.

## Questions we should expect

### Product

**Why would anyone use this instead of a notes app?** A note can be opened at any time. A capsule cannot, and that wait is the product. The social layer (group capsules, a friend opening it with you) adds what notes can't.

**What is the most important feature?** Breaking the seal: press and hold, the wax cracks, the letter rises and the song plays. Everything else leads to that moment.

### Architecture

**Why vanilla JS and no React?** The app is a set of pages with clear flows. ES modules give us components without a build step, and FastAPI serves the files directly. We avoided a second build and deploy unit.

**How is the backend organised?** Routers handle HTTP, schemas (Pydantic, camelCase) validate input and output, and services hold the business rules. Models are typed SQLAlchemy 2. Errors share one shape: `{"error": {...}}`.

**Why PostgreSQL?** Relations (users, capsules, members, friendships) and constraints inside the database. Examples: `valid_seal` (`opened_at >= open_at`), `reflection_after_opening`, and an ordered pair with a unique constraint so a friendship can't be stored twice.

**How do you change the schema?** With Alembic migrations committed to Git. We add a new migration and never edit an old one. The container runs `alembic upgrade head` on start.

### Security

**How do you stop someone reading a sealed capsule?** The server never sends sealed content: message, prediction, song, media and notes. Every capsule read checks access in the service layer.

**Why 404 and not 403 for someone else's capsule?** A 403 would confirm that the capsule exists. A 404 leaks nothing.

**How do passwords and tokens work?** Passwords are stored only as bcrypt hashes with 12 rounds. Login returns a JWT signed with HS256 that lasts 60 minutes (`ACCESS_TOKEN_MINUTES`). The server requires `exp` and `sub`. The browser also drops an expired token before it renders a page.

**The token is in localStorage. Isn't that an XSS risk?** Yes, that is the trade-off. We limit it: there is no `innerHTML` with user text, and tokens are short-lived. The next step would be an httpOnly cookie with CSRF protection.

**How does Google sign-in work?** The browser gets an ID token from Google Identity Services. The server verifies its signature, audience and issuer with `google-auth`, then finds or creates the user. We store no Google password or secret.

**What about brute-force attacks on login?** Sign-in and sign-up are limited to 10 a minute per client IP. Behind Cloudflare we read the real IP from `CF-Connecting-IP`, but only when the request comes from a trusted proxy network. A client can't fake the header.

**How do you validate uploads?** Up to 10 files per capsule, 10 MB each, read in streams. The type is checked from the file's magic bytes as well as the declared type. Files get random names, and the server sends them only when the viewer may see the opened capsule.

### Data and edge cases

**What if two people break the same seal at once?** `open_capsule` locks the row (`SELECT ... FOR UPDATE`). The first person opens it for everyone. The second gets "already opened".

**What is a mystery capsule?** Friends see the stamp but not the date. The API returns `openAt: null` and `mystery: true` to everyone except the owner and admins until the capsule is ready.

**How do the "ready" notifications work without a scheduler?** They are created lazily when notifications are listed, at most once per capsule per user. A unique constraint in the database enforces that.

### Deploy

**How is it hosted?** Docker Compose on an Oracle Cloud arm64 server: a PostgreSQL 17 container and an app container bound to `127.0.0.1:8010`. A Cloudflare Tunnel publishes it with HTTPS, and no port is open on the server. `deploy/deploy.sh` pulls, builds and restarts.

**How do you make sure users get the new version after a deploy?** The app sends `Cache-Control: no-cache` for every file under `/app`. Cloudflare and browsers check for a newer version on each request, and the server answers 304 when nothing changed. A test enforces it.

**How do you test?** 139 pytest tests. Each test runs in its own freshly migrated schema, so tests can't affect each other.

### How we worked

**Did you use AI?** Yes, as a tool, and we say so on slide 21. We wrote the spec with its anti-goals first. AI agents drafted code to that spec. We reviewed every merge, kept the test suite green, and a second model reviewed the backend; we triaged and fixed its 14 findings. Ask us about any file and we can explain it and change it live.

**What would you build next?** Email delivery on the opening day, an installable app (PWA) with push notifications, prediction betting between friends, and capsules that open only in the place they were sealed.

## Checklist before you walk in

- [ ] The live site opens, and sign-in works with email and with Google.
- [ ] A capsule with a song, ready to open, is waiting in the demo account.
- [ ] The deck opens in full screen and the fonts have loaded (connect to the internet once).
- [ ] The laptop's sound is on, so the song plays when the seal breaks.
- [ ] Both of us can explain any slide; we have practised the speaker swaps.
- [ ] Phone hotspot ready in case the room Wi-Fi fails.
