# Time Capsule v2 — social overhaul design

Date: 2026-12-01. Owner: Amir. Status: approved to build (the user asked for an autonomous build with Codex agents and a deployment).

## Intent

Turn the course prototype into a product that feels like a startup launch: people write letters to the future, send them to friends, build group capsules together, and see a friends feed when capsules seal and open. The PostgreSQL, JWT and Alembic foundation stays. The site goes live at `https://time-capsule.ailab-sdu.com/app/` on the user's Oracle server.

## Goals

- The website works with JWT auth end to end. Today it sends no token, so every capsule call returns 401.
- A social layer: profiles, friends, a friends feed, reactions and comments.
- Capsules for friends and group capsules, with an inbox for capsules addressed to you.
- Photo and voice attachments that stay hidden until the seal is broken.
- In-app notifications.
- A distinctive, polished, responsive visual design with dark mode.
- One-command production deployment with Docker Compose behind a Cloudflare tunnel.

## Non-goals (roadmap, not this build)

Email or push delivery, native apps, payments, prediction betting, location-locked capsules, OAuth login.

## Anti-goals

- Never leak sealed content. Message, prediction, song, media and notes stay hidden from everyone, including recipients and the feed, until the seal is broken.
- Never break the existing assignment story. Existing endpoints, constraints, tests and Russian comments stay valid. Add new migrations; never edit old ones.
- No secrets in Git.

## Approaches considered

1. **Extend FastAPI with a vanilla multi-page frontend (chosen).** Builds on what exists, needs no build step, and FastAPI serves it.
2. Rewrite the frontend in React or Next.js. Nicer component model, but it adds a Node build and a second deploy unit, and throws away working pages.
3. Use a BaaS such as Supabase for social features. Faster, but it abandons the PostgreSQL and FastAPI work the project is graded on.

## Product rules

### Visibility
Each capsule has `visibility`: `private` (default), `friends` or `public`.
- Owner, members (recipients and contributors) and admins can always GET the capsule. Sealed content stays hidden as today.
- A friend of the owner can GET an opened `friends` or `public` capsule. Anyone signed in can GET an opened `public` capsule. Others get 404, so existence does not leak.
- `GET /public/capsules/{id}` needs no auth. It returns opened public capsules only and 404 otherwise.

### Members
- When creating a capsule, the owner can pass `recipientUsernames` and `contributorUsernames`, at most 20 each. Every one of them must be an accepted friend, or the request fails with 422 and field errors.
- A recipient sees the capsule in their inbox and can break the seal once it is ready. Opening is shared: the first person to open it opens it for everyone.
- A contributor can add notes and media while the capsule is sealed.
- `hideOpenDate: true` (a mystery capsule) hides `openAt` from everyone except the owner and admins until the capsule is ready. API responses return `openAt: null` and `mystery: true` in that case.

### Feed
The `activities` table records `sealed` (a capsule was created), `opened`, and `friends` (two users became friends). `GET /feed` returns activities by the user and their accepted friends, newest first, filtered by visibility:
- `sealed`: shows the title, the `openAt` (or the mystery flag) and the owner. A private capsule appears only to its owner.
- `opened`: shows the full capsule card only if the viewer may GET the capsule. Otherwise it is omitted.

### Reactions and comments
Allowed only on opened capsules the viewer may GET. Reactions are one per user per capsule, from the fixed set `heart`, `tear`, `laugh`, `wow`, `fire`. Comments are 1–500 characters. The author, the capsule owner or an admin can delete a comment.

### Media
`POST /capsules/{id}/media` (multipart, field `file`). Only the owner or a contributor can upload, and only while the capsule is sealed. Limits: 10 per capsule, 10 MB each. Allowed types: image/jpeg, image/png, image/webp, image/gif, audio/webm, audio/mpeg, audio/mp4, audio/ogg. Check the real type from magic bytes as well as the declared type. Files are stored under `MEDIA_DIR` (env, default `./media`) with random names. `GET /media/{id}` streams the file only when the viewer may GET the capsule and the capsule is opened. The owner, uploader and admins may also see it while sealed. Only the count is visible while sealed.

### Notifications
The `notifications` table has `type`, a JSONB `payload`, `read_at` and `created_at`. Notifications are written for: friend request received, friend request accepted, you were added as a recipient or contributor, a comment or reaction on your capsule, and a capsule of yours or addressed to you became ready. The "ready" notification is generated lazily when notifications are listed, at most once per capsule per user.

## API contract (new and changed)

All JSON is camelCase, as before. Auth is `Authorization: Bearer <token>`. Errors keep the existing `{"error": {...}}` shape.

```
# Auth / profile
POST  /auth/register            (unchanged) + optional displayName
POST  /auth/login               (unchanged) -> {accessToken, tokenType, user}
GET   /auth/me                  -> UserMe {id, email, username, displayName, bio, avatarUrl, role, createdAt}
PATCH /auth/me                  {displayName?, bio? (<=280)} -> UserMe
POST  /auth/me/avatar           multipart file (image, <=5MB) -> UserMe
GET   /users/search?q=          -> [UserCard]   (prefix match on username/displayName, max 20)
GET   /users/{username}         -> Profile {user: UserCard + bio, friendship: none|friends|outgoing|incoming|self,
                                   stats: {sealed, opened}, capsules: [CapsuleOut] (those the viewer may GET, opened only)}
UserCard = {id, username, displayName, avatarUrl}

# Friends
GET    /friends                          -> [UserCard]
GET    /friends/requests                 -> {incoming: [FriendRequest], outgoing: [FriendRequest]}
POST   /friends/requests {username}      -> FriendRequest (201). Accepts automatically if the other user already requested you. 409 if already friends or pending.
POST   /friends/requests/{id}/accept     -> UserCard
DELETE /friends/requests/{id}            -> 204 (decline or cancel)
DELETE /friends/{username}               -> 204
FriendRequest = {id, from: UserCard, to: UserCard, createdAt}

# Capsules (changed)
POST /capsules  + visibility, hideOpenDate, recipientUsernames[], contributorUsernames[]
CapsuleOut      + visibility, mystery, owner: UserCard|null, myRole: owner|recipient|contributor|viewer,
                  mediaCount, reactionCounts {heart:n,...}, myReaction, commentCount
CapsuleDetail   + media: [MediaOut] (only when visible), members: [{user: UserCard, role}]
GET /capsules?scope=mine|inbox|all   (default mine; inbox = capsules where I am a recipient or contributor)
PATCH /capsules/{id} + visibility (also allowed after opening)
GET /public/capsules/{id}   (no auth)

# Media
POST   /capsules/{id}/media   -> MediaOut {id, kind: photo|audio, mime, size, url: "/media/{id}", createdAt} (201)
DELETE /media/{id}            -> 204 (uploader or owner, while sealed)
GET    /media/{id}            -> file bytes

# Social
GET    /feed?before={activityId}&limit=20  -> {items: [Activity], nextBefore: id|null}
Activity = {id, type: sealed|opened|friends, actor: UserCard, createdAt, capsule?: CapsuleOut, friend?: UserCard}
PUT    /capsules/{id}/reaction {emoji}     -> {reactionCounts, myReaction}
DELETE /capsules/{id}/reaction             -> {reactionCounts, myReaction}
GET    /capsules/{id}/comments             -> [Comment]
POST   /capsules/{id}/comments {text}      -> Comment (201)
DELETE /comments/{id}                      -> 204
Comment = {id, author: UserCard, text, createdAt}

# Notifications and stats
GET  /notifications?limit=30   -> [Notification {id, type, payload, read, createdAt}]
GET  /notifications/unread-count -> {count}
POST /notifications/read-all   -> 204
GET  /me/stats -> {sealed, ready, opened, inbox, friends, nextOpenAt|null, predictions}
```

## Frontend

Plain HTML, CSS and ES modules, served by FastAPI under `/app/`. No build step. Pages:

- `index.html`: a landing page for visitors with the hero, how it works, use cases, and the example letters from `capsules.json`. Signed-in users are redirected to `home.html`.
- `login.html` and `signup.html`: auth with a `?next=` redirect.
- `home.html`: the signed-in dashboard (the old dashboard.html content), with a stats strip, "Ready to open", "Opening soon", the inbox, and search and filter. `dashboard.html` redirects here.
- `create.html`: a multi-step composer. Pick a template (Me in 1 year, Me at 30, New Year, Graduation, Wedding, Baby's 18th, Blank). Then the letter, prediction, song, photos and voice memo (recorded in the browser with MediaRecorder), the date or mystery date, who it is for (myself, friends as recipients, or contributors), and visibility. Then a review and seal step with a wax-seal animation.
- `capsule.html`: the countdown or ready state, the break-the-seal animation, letter, media gallery, notes, reactions, comments, reflection and keepsake. Visitors who are not signed in see the public view through `/public/capsules/{id}`.
- `feed.html`: the friends feed with infinite scroll.
- `friends.html`: search people, incoming and outgoing requests, and the friend list.
- `profile.html?u=username`: a profile, with an edit mode for your own (display name, bio, avatar).
- Shared nav, built by a JS module on every page: logo, Home, Feed, Friends, New capsule, a notifications bell with an unread badge and dropdown, an avatar menu (Profile, Theme, Log out), and a bottom tab bar on mobile.
- The token is stored in localStorage. A 401 clears it and redirects to `login.html?next=...`.

Design direction (the builder's call, following the `frontend-design` skill): warm archival stationery. Paper textures, wax-seal reds, an editorial serif for display type with a clean humanist sans for body text, generous whitespace, tactile seal and envelope micro-interactions, and full light and dark themes (keep `theme.js`). Responsive down to 360px wide. Respect `prefers-reduced-motion`. Accessible labels and focus states.

## Deployment

- `Dockerfile` (python:3.13-slim, multi-arch, works on arm64). The entrypoint runs `alembic upgrade head` and then uvicorn.
- `compose.prod.yaml`: `db` (postgres:17 with a volume) and `app` (bound to `127.0.0.1:8010`, a `media` volume), configured from `.env`. `.env.example` is committed; `.env` is not.
- `DEPLOY.md`: Oracle Ubuntu 24.04 arm64 steps, plus routing a Cloudflare tunnel hostname to `http://localhost:8010`.
- Target: `ubuntu@92.5.171.120`, hostname `time-capsule.ailab-sdu.com`.

## Left to the builders

Internal module layout, migration splitting, CSS architecture, animation details, copywriting, and exact empty states.
