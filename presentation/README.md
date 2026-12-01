# Time Capsule defense deck

`defense.html` is a single self-contained presentation (23 slides) for defending Time Capsule to teachers and the client. It uses the app's Airmail language: navy postal ink, airmail red and blue stripes, stamps and postmarks. Fonts load from Google Fonts, so connect to the internet once before presenting. Without a connection the deck still works with fallback fonts.

## Present

Open `presentation/defense.html` in Edge or Chrome and press `F` for full screen. The slides keep a fixed 16:9 stage that scales to any screen, including a phone.

| Key or gesture | Action |
|---|---|
| Right arrow, Down arrow, Space, Page Down, Enter | Next slide |
| Left arrow, Up arrow, Page Up, Backspace | Previous slide |
| Click | Next slide. Click the left quarter of the screen to go back. |
| Mouse wheel, swipe left or right | Next or previous slide |
| Home, End | First or last slide |
| `N` | Show or hide the speaker notes |
| `F` | Full screen |
| `E` | Edit mode (see below) |

The red and blue bar at the top shows progress. Hover the bottom-right corner for previous and next buttons, the slide counter and a notes button. The URL tracks the slide (`defense.html#13`), so you can open a slide directly.

### Speaker notes

Each slide has its notes in an HTML comment that starts with `NOTES:`, inside its `<section>`. Press `N` during the talk to show them in an overlay. To change a note, edit the comment.

### Demo tip

Slides 2 and 23 have a QR code for the live app, `https://time-capsule.ailab-sdu.com/app/`. Ask the client to sign up and seal a capsule that opens one minute later. On the last slide, ask them to break the seal.

### Edit text in the browser

Press `E`, or hover the top-left corner and click **Edit**. Click any text to change it. Edits save in this browser. Press `Esc` or `E` to leave edit mode. Press `Ctrl+S` to download an edited copy of `defense.html`, then replace the file with it.

## Before you present: fill in the ownership line

Slide 21 (How we worked) ends with a "Who owns what" line. Replace each `<Name>` placeholder and its area with the presenter and the part they own. Press `E` and click the line, or edit the `<p class="own">` element in `defense.html`. Each presenter should be ready to explain and change their part live.

## Screenshots

The four feature slides (16 to 19) show screenshots from `presentation/img/`. Each missing file shows a drawn placeholder, so the deck always looks finished.

| File | Slide | Size |
|---|---|---|
| `create.png` | 16, Seal it | Desktop, 1280×800 |
| `break-seal-1.png`, `break-seal-2.png`, `capsule-open.png` | 17, Break the seal | Desktop, 1280×800 |
| `feed.png`, `friends.png`, `profile.png` | 18, Share it | Desktop, 1280×800 |
| `landing.png`, `home.png` | 19, From first visit to your pocket | Desktop, 1280×800 |
| `mobile.png` | 19 | Phone, 375×812 |

Desktop slots draw a browser bar with the page URL above a 16:10 image area. The phone slot draws a bezel around a 375:812 image area. Images use `object-fit: cover` from the top, so an exact 1280×800 or 375×812 PNG shows whole. A taller full-page capture also works; only its top part shows.

To capture them:

1. Run the app with the dev seed data (see `tools/dev`), or use the live site with a demo account.
2. Capture desktop pages at a 1280×800 viewport. Capture `mobile.png` at 375×812.
3. For `break-seal-1.png` and `break-seal-2.png`, capture a ready capsule before you break the seal and during the animation.
4. Save the files as PNG with the exact names above in `presentation/img/` and reload the deck.

## Repository figures (slides 3 to 10, 11 and 21)

Every number lives in one place: the `STATS` object and the `STAGES` array near the top of the `<script>` in `defense.html`. Slide 10's tiles and bars, the stage counters, the table count on slide 11 and the test count on slide 21 are filled from them. The last `STAGES` row is the "at defense time" value. The code keeps moving while parallel work merges, so recount on the current `v2` HEAD and edit that row (and `STATS.countedAt`, `STATS.migrations`) just before presenting.

The current last row was counted at `v2` commit `f6d9e4d`: 130 tests (130 passed), 45 endpoints, 11 tables, 6 migrations, 9,847 lines. Run these from the repository root (Git Bash):

```sh
C=HEAD   # or a milestone commit
# Tests (collect; then run them in full against a test database)
(cd "Time-capsule backend" && python -m pytest --collect-only -q | tail -1)
(cd "Time-capsule backend" && TEST_DATABASE_URL=postgresql://USER:PASS@127.0.0.1:5433/DB python -m pytest -q | tail -1)
# Endpoints
git grep -h -E '^\s*@(router|app)\.(get|post|put|patch|delete)\(' $C -- '*.py' | wc -l
# Tables
git grep -h -E '__tablename__' $C -- '*.py' | wc -l
# Migrations
git ls-tree -r --name-only $C -- "Time-capsule backend/migrations/versions" | grep -c '\.py$'
# Lines: every tracked .py, .js, .html and .css file, without the deck itself
git ls-tree -r --name-only $C | grep -E '\.(py|js|html|css)$' | grep -v '^presentation/' | while IFS= read -r f; do git show "$C:$f"; done | wc -l
```

The earlier rows come from the milestone commits `d37b90c`, `efddc48`, `894be5c`, `f9c609c`, `f2e33ac` and `9201a4f`, with the same commands (`presentation/` did not exist then).

## Check the layout

The deck was checked with Playwright in Edge at 1280×720 and 390×844 for overflow and overlap. The per-slide renders are in `presentation/shots/`. That folder is not committed.
