# Mill UI style guide

Mill runs in a browser side panel that is often 320–400 px wide. Design for the narrow
case first; wider panels should simply get more breathing room.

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

## Secrets on screen

- Recovery phrases and private keys start **hidden** (blurred), and the user must choose to
  reveal them. Never default a secret to visible.

## Copy

- US English spelling (color, canceled, gray, …).
