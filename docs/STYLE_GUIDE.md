# Mill UI style guide

Mill runs in a browser side panel that is often 320–400 px wide. Design for the narrow
case first; wider panels should simply get more breathing room.

Tokens, the Figma library and the component map are in [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md).

## Layout: prefer full-width rows over side-by-side columns

Side-by-side layouts squeeze text in a narrow panel. Headings wrap mid-phrase, descriptions
collapse into tall, thin columns, and buttons crowd their labels.

- **Never put a heading and its actions on the same row** when the heading is more than
  one or two short words. Give the heading its own full-width row and put the actions on
  the row below, as equal-width buttons (`grid grid-cols-2 gap-2`) or one full-width button.
- **Never put an icon + text block beside a button.** Stack them instead: icon and title
  on one row, description at full width below, then a full-width button.
- **Keep label + value + control rows for short content only**, such as a settings row
  with a one-line title, a one-line subtitle and a chevron or toggle.
- **Choice controls use the segmented control** (`grid grid-cols-2 gap-1 rounded-xl border p-1`)
  with one short label per option. Put any explanation in a single line below that
  changes with the selection, not as subtitles inside each option.
- Before shipping a new layout, check it at **350 px**. If any text wraps to more lines
  than it would at full width because a neighbor is taking space, stack it.

## Color and theming

- Use theme tokens from `src/sidepanel/theme.css` (`var(--text-strong)`, `var(--surface-soft)`,
  `var(--accent-strong)`, …). No hardcoded colors in components.
- Every change must work in all three themes: Umber (`dark`), Vellum (`light`) and
  Pitch (`pitch`).
- Text and interactive elements must meet WCAG 2.1 AA contrast (4.5:1 for body text,
  3:1 for large text and UI boundaries) in every theme.

## Notices

- Notices (`.mill-notice`) signal their tone with the **icon color** (and title color for
  multi-line notices), not a colored edge. Keep the outline even all the way around.

## Drawing attention to unfinished tasks

- Use `.mill-attention` for something the user still needs to do, such as an unfinished
  backup. It adds a slow, gentle pulsing glow, and becomes a steady ring when the user has
  reduced motion turned on.
- Remove the class as soon as the task is done. Use it on **one** element per screen at
  most; several pulsing elements compete and turn into noise.
- Leave at least **12 px** (`space-y-3`) between an element with `.mill-attention` and its
  neighbors so the glow doesn't spill onto them.
- Glow colors come from `--attention-glow` and `--attention-ring`, defined per theme in
  `theme.css`. Tune those tokens rather than adding colors on the component.

## Secrets on screen

- Recovery phrases and private keys start **hidden** (blurred), and the user must choose to
  reveal them. Never default a secret to visible.

## QR codes

- Render QR codes with `QrDisplay` (or `SecretQr` for secrets) from
  `src/sidepanel/components/QrDisplay.tsx`. Don't use `qrcode.react` directly.
- QR codes are **always black on white**, in every theme, from the `--qr-ink` and
  `--qr-paper` tokens. Scanners read dark modules on a light ground most reliably.
- Put the Mill logo (`logo`) only on **public** codes, such as addresses and npubs. Secret
  codes stay plain.
- A secret's QR code starts hidden behind a "Show QR code" button, like the secret itself.
  Give recovery-phrase codes an auto-hide timer.
- Keep the brightness and enlarge controls. Dimming cuts glare when a camera reads the code
  straight off the screen, and enlarging helps low-resolution cameras.

## The grain mark

- Wherever the grain symbol stands alone (page headers, the coin face, badges, icons), use the
  compact three-grain mark: the center kernel and one leaf pair, about 1:1. In React that's
  `MillMark` from `components/MillLogo.tsx`; as a file it's `public/icons/mill-mark.svg`.
- Keep the full stalk (`MillSymbol`) for the wordmark only, where it sits beside the name.
- For a single inline grain, such as privacy masks or amounts, use `MillGrain`.

## Copy

- US English spelling (color, canceled, gray, …).
