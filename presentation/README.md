# Time Capsule defense deck

`defense.html` is a single self-contained presentation (22 slides) for defending Time Capsule to teachers and the client. It uses the app's Airmail language: navy postal ink, airmail red and blue stripes, stamps and postmarks. Fonts load from Google Fonts, so connect to the internet once before presenting. Without a connection the deck still works with fallback fonts.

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

Slide 2 has a QR code for the live app. Ask the client to sign up and seal a capsule that opens one minute later. On the last slide, ask them to break the seal.

### Edit text in the browser

Press `E`, or hover the top-left corner and click **Edit**. Click any text to change it. Edits save in this browser. Press `Esc` or `E` to leave edit mode. Press `Ctrl+S` to download an edited copy of `defense.html`, then replace the file with it.

## Screenshots

The four feature slides (15 to 18) show screenshots from `presentation/img/`. Each missing file shows a drawn placeholder, so the deck always looks finished.

| File | Slide | Shape |
|---|---|---|
| `create.png` | 15, Seal it | Desktop, 16:10 |
| `break-seal-1.png`, `break-seal-2.png`, `capsule-open.png` | 16, Break the seal | Desktop, 16:10 |
| `feed.png`, `friends.png`, `profile.png` | 17, Share it | Desktop, 16:10 |
| `landing.png`, `home.png` | 18, From first visit to your pocket | Desktop, 16:10 |
| `mobile.png` | 18 | Phone, portrait |

To refresh them after the Airmail redesign:

1. Run the app with the dev seed data (see `tools/dev`), or use the live site with a demo account.
2. Capture desktop pages at 1440×900 (16:10). Capture `mobile.png` at 390×844.
3. For `break-seal-1.png` and `break-seal-2.png`, capture a ready capsule before you break the seal and during the animation.
4. Save the files as PNG with the exact names above in `presentation/img/` and reload the deck.

Slots crop to the top of the image. A taller full-page screenshot works, but only its top part shows.

## Repository figures on slides 3 to 10

The counters come from Git at each milestone commit (`d37b90c`, `efddc48`, `894be5c`, `f9c609c`, `f2e33ac`, `9201a4f`, `9002c65`):

- Tests: `python -m pytest --collect-only -q` in `Time-capsule backend` of each commit's tree (the last one also passes in full: 130 passed).
- Endpoints: `git grep -h -E '^\s*@(router|app)\.(get|post|put|patch|delete)\(' <commit> -- '*.py' | wc -l`
- Tables: `git grep -h -E '__tablename__' <commit> -- '*.py' | wc -l`
- Lines: the line total of every tracked `.py`, `.js`, `.html` and `.css` file at that commit (`git ls-tree -r --name-only <commit>`, then `git show <commit>:<file> | wc -l`).

If the code changes, update the `STAGES` array near the end of `defense.html` and the `data-to` and `data-series` values on slide 10.

## Check the layout

The deck was checked with Playwright in Edge at 1280×720 and 390×844 for overflow and overlap. The per-slide renders are in `presentation/shots/`. That folder is not committed.
