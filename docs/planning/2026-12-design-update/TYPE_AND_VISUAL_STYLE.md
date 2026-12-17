# AscendSME type and visual style

Taken from Landing Page v4 (December 2026). This replaces the heavy Outfit
700 and 800 headlines of the v3 design. Apply it to new work, and to existing
screens when they are next updated, rather than in one big redesign.

## What is in the code now

| Where | What |
|---|---|
| `tailwind.config.ts` | `site-*` colours, `site-*` type scale, `tracking-eyebrow` 0.14em, `tracking-heading` -0.02em, `rounded-site-card` 20px, `rounded-photo` 22px, `animate-fadein` 0.4s |
| `app/globals.css` | Headings tracked -0.02em; `.eyebrow` is Inter 600, 13px, uppercase, 0.14em, #00766E; `--site-*` variables |
| `components/website/pill.ts` | The five website buttons: white, glass, dark, teal, outline; regular 50px or compact 44px |
| `app/page.tsx`, `components/website/*` | The home page, built from Landing Page v4 |

### The pass over the app (17 December 2026)

Every Outfit heading in the app went through one mechanical pass:

- 20px and larger (screen titles, large figures such as takings): stays
  Outfit, weight 500.
- Under 20px, or uppercase (card headings, row labels, small figures in
  dense screens): moves to Inter 600 (`font-sans font-semibold`). It is
  interface text, and dense screens need the slightly heavier weight.

The app keeps its own palette (canvas #F4F5F7, ink #111827, action teal
#007A6F). The website palette below is for the website and marketing pages.

## 1. Typefaces

- Headings: Outfit 400, letter-spacing -0.02em. 500 only where a heading
  needs a little more presence, such as a screen title in the app. No 700 or
  800 headlines.
- Body and interface: Inter 400 for text, Inter 500 for buttons, links and
  emphasis.
- Labels and eyebrows: Inter 600, 13px, uppercase, 0.14em, #00766E.

## 2. Type scale (desktop / phone)

| Use | Font | Size / line height | Token |
|---|---|---|---|
| Hero headline | Outfit 400 | 62 / 1.08, phone 40 | `text-site-hero` |
| Section heading | Outfit 400 | 48 / 1.1, phone 34 | `text-site-section` |
| Closing statement | Outfit 400 | 52 / 1.1, phone 34 | `text-site-close` |
| Step or card title | Outfit 400 | 22 to 30 / 1.15 | `text-site-card` (30) |
| Quote | Outfit 400 | 26 / 1.35, phone 21 | `text-site-quote` |
| Lead paragraph | Inter 400, muted | 18 / 1.55 | `text-site-lead` |
| Body | Inter 400 | 15.5 to 16.5 / 1.55 | |
| Small and footer | Inter 400 | 13 to 14.5 | |

## 3. Colour (website)

| Use | Colour | Token |
|---|---|---|
| Page background | #FCFCFA | `site-bg` |
| Soft panels | #F2F5F3 | `site-soft` |
| Text (ink) | #14201F | `site-ink` |
| Muted text | #5D6766 | `site-muted` |
| Lines | ink at 8% | `site-line` |
| Primary teal (marks, rings, ticks) | #00A99D | `site-teal` |
| Dark teal (labels, links, teal buttons) | #00766E | `site-label`, `site-action` |
| Deep teal (dark sections) | #0A2E2A | `site-deep` |
| Accent on dark grounds | #7FE0D6 | `site-accent` |

The brand teal #00A99D carries white text at only 2.9:1, so the teal button
uses #00766E (5.4:1), the same hue deeper. Text faded with opacity is not
used for content: an inactive step steps back to the muted colour instead.

## 4. Buttons

Pills, 50px tall (44px compact, not 42, to keep the touch target), 24px side
padding, Inter 500 at 15.5px. White and glass on photos, dark ink, teal for
the main action, outline for a second action.

## 5. Layout

- Content up to 1200px wide, 40px side padding (20px on phones).
- 120px above each section (80px on phones).
- Section titles centred, with a one-line subtitle under them.
- Cards 20 to 22px round, flat, no heavy shadows.
- Photos full width, 22px corners, inset 10px from the page edge.

## 6. Imagery

Real merchants and real AscendSME screens, never decorative dashboard
collages. Text on a photo sits under a soft deep-teal shade.

## 7. Motion

Restrained: 0.3 to 0.5s fades and expands only.

## 8. Rules

- One message per section, short headlines, little supporting text.
- No em dashes and no sparkle icons.
- Our own details make the page recognisably ours, such as each step naming
  the part of Ascend it updates.
- Every claim is something Ascend does today.

## 9. Where it applies

- Website and marketing pages: fully.
- Decks: headings to Outfit 400, looser spacing.
- Product app (mobile, web, POS): Inter for the interface; Outfit 500 only
  for screen titles and large figures such as takings.
