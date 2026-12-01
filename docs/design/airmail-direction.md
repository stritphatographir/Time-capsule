# Time Capsule v2 — visual direction "Airmail"

Design lead's brief for the redesign of the visual layer. The JS logic, routes and API calls stay. This changes markup, CSS and render templates.

## Why change

The first v2 build is functional but looks like the most common generated look: a cream background, a high-contrast serif and a burgundy accent. Pages read as documents. Nothing on screen says how long until a capsule opens, who it's from, or whether it's sealed. The feed is plain text with no faces.

## Concept

A capsule is a piece of mail sent through time. The post office already has a complete, beloved visual language, and every part of it carries information:

| Postal object | Means in the product |
|---|---|
| Stamp, perforated edge | A capsule card. Perforations mean it's still sealed. |
| Circular postmark with a date | The opening date. It is the most important fact about a capsule. |
| Airmail chevron border (red/blue stripes) | "In transit": a sealed capsule travelling to its date. |
| Cancellation wavy lines over the stamp | Opened. Animate the cancel stroke when the seal breaks. |
| Envelope with a flap | Break-the-seal moment: the flap lifts and the letter slides out. |
| Postcard | A feed item: a picture side (title, sender avatar, postmark) and a message side. |
| Sorting-office pigeonholes | Home: your mail sorted into Ready, In transit, Inbox, Opened. |

The single bold place is **the stamp plus postmark component**, and the break-the-seal envelope moment on the capsule page. Everything around them stays quiet and disciplined.

## Tokens

Colour (light):

- `--paper` #EEF2F7 (onionskin airmail paper, cool, not cream). The page background.
- `--sheet` #FBFCFE. Cards and letter sheets.
- `--ink` #1D2742 (navy postal ink). Text.
- `--ink-soft` #55607A. Secondary text.
- `--airmail-red` #CF3340. Primary actions, the sealed-state stripe.
- `--airmail-blue` #2B57A6. Links, focus, the stripe's partner colour.
- `--stamp-gold` #E2A631. The ready-to-open state. Use sparingly; it means "act now".
- `--rule` #CBD3E1. Hairlines.

Dark: `--paper` #10182B (night sorting office), `--sheet` #18223A, `--ink` #E8ECF5, `--ink-soft` #A3ADC4. The reds and blues are lifted for contrast (red #F05A63, blue #7FA6F0, gold #F2BE55). Meet WCAG AA for text.

Type (Google Fonts):

- **Big Shoulders Display** 700–800: page titles, capsule titles on stamps, big numbers (countdowns, stats), postmark text. A condensed postal/signage face. Sentence case, never all caps.
- **Public Sans** 400/500/600: all UI text, labels, buttons, forms. Civic, plain, readable.
- **Literata** 400 and italic: only for letter content, written by people (letters, notes, comments, reflections, predictions). It separates human writing from the interface.

Scale: 14 / 16 / 18 / 22 / 28 / 40 / 64 / 96. Body 16–17px at line-height 1.55. Letter text 19px at 1.7. Measure at most 68ch.

Shape: stamps use a perforated edge (CSS radial-gradient mask). Postcards have a 6px radius. Buttons have a 999px pill radius for the primary action ("Seal capsule", "Break the seal") and 8px for the rest. Shadows are a crisp paper lift (`0 1px 0 rgba(29,39,66,.08), 0 8px 24px -12px rgba(29,39,66,.25)`), not a grey blur.

## Layouts

Landing (`index.html`):
```
[nav: logo stamp · Log in · Sign up (pill)]
HERO  left: "Write it now. Open it later." + sub + [Start a capsule] [See an example]
      right: large envelope with airmail border, a stamp, and a live postmark
             "OPENS 2 DEC 2031" with a ticking countdown
How it travels (a real sequence, so numbering is allowed): Write → Seal & address → In transit → Break the seal
Made for people: 3 postcards (yourself / a friend / a group capsule) with short real examples
Friends feed preview: 3 postcard items (static, from the examples)
Footer CTA
```
Home: a greeting plus a stats strip, with the numbers in Big Shoulders. Ready capsules come first as large gold-stamped cards with the "Break the seal" action. In transit is a grid of stamps, each with a postmark countdown. Then the inbox (from friends, with sender avatars), then the Opened archive with search and filters.
Capsule page: a sealed capsule shows the envelope, a giant countdown, contributors' avatars, the note count, and "Tuck in a note". A ready capsule shows the envelope with a gold stamp and the Break-the-seal button. Opening animates the flap, the letter slides up, and the cancellation lines draw. An opened capsule shows a letter sheet in Literata, the media gallery, the prediction vs. reflection side by side, the song, notes as small slips, reactions as stamp-like chips, and comments.
Feed: a postcard stream with avatars, a relative time ("2 hours ago"), and a postmark on each card. Sealed events show the stamp and countdown only.
Friends and profile: avatar-led layout with clear request actions. Each profile has a "stamp album" of opened public/friends capsules.
Create: a stepper as a postage route (Write → Attach → Address → Seal). The template picker is a row of postcards. The review step shows a live preview of the actual stamp and envelope. Sealing animates the stamp landing and the postmark striking.

Alignment: left-aligned content on a 12-column grid, max width 1120. Centre only the break-the-seal moment.

## Motion

- One orchestrated moment per page at most: the hero envelope on the landing page, the seal and strike in create, the break the seal on the capsule page.
- No fade-up on every section and no hover lift on every card.
- Respect `prefers-reduced-motion`: replace animations with instant state changes.

## Avoid

All-caps eyebrow labels, middle-dot meta strings, "→" appended to links, monospace data labels, identical rounded SaaS cards, gradient washes, emoji as UI icons (draw reactions as small SVG or stamp chips; emoji are fine inside the chips).

## Quality floor

Responsive to 360px with the bottom tab bar on mobile. Visible focus (2px airmail-blue outline, offset 2px). Labelled form fields. Contrast at AA. Empty states that tell you what to do next. Errors that say what happened and how to fix it.
