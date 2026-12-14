# Mill design system

This is the reference for how Mill looks and behaves. It ties three things together:

| Layer | Where | Role |
| --- | --- | --- |
| **Code** | [`src/sidepanel/theme.css`](../src/sidepanel/theme.css), [`components/ui.tsx`](../src/sidepanel/components/ui.tsx) | **Source of truth.** Tokens and components ship from here. |
| **Tokens** | [`design/tokens.json`](../design/tokens.json) | Generated from `theme.css` (W3C design-token format). Never edit by hand. |
| **Figma** | [Mill — Brand](https://www.figma.com/design/dUgcQrYGP9Y5EKUIec3sx0/Mill-%E2%80%94%C2%A0Brand) | Brand assets, variables, styles and components that mirror the code. |

The UX rules (layout in a narrow panel, notices, attention, secrets, QR codes, the grain
mark, copy) live in [`STYLE_GUIDE.md`](./STYLE_GUIDE.md). The Figma file's **UX
Guidelines** page shows the same rules visually.

## The Figma library

| Page | Contents |
| --- | --- |
| Cover | Overview and links. |
| Brand | Wordmark (accent and mono), symbol, mark, grain, ℈ glyph, app icon, QR logo, coin faces in Umber and Vellum, and a showcase of each theme. |
| Foundations | Color swatches for every token in all three themes, with WCAG contrast ratios; the type ramp; spacing, radius, elevation and motion. |
| Icons | The 81 Lucide icons the app uses, as `Icon/<Name>` components (16 px, Lucide's default stroke). |
| Components | The components listed below, built on the variables and styles. |
| UX Guidelines | `STYLE_GUIDE.md` as cards, plus do and don't examples. |

### Variables

The **Color** collection has one mode per theme: **Umber** (`data-theme="dark"`, the
default), **Vellum** (`light`) and **Pitch** (`pitch`). Each variable's code syntax is
its CSS custom property, so Dev Mode shows `var(--…)` directly.

| Figma group | CSS variables |
| --- | --- |
| `bg/page` | `--page-bg` |
| `surface/*` | `--surface-card`, `--surface-soft`, `--surface-hover`, `--surface-elevated`, `--surface-input`, `--surface-chrome`, `--surface-overlay` |
| `border/*` | `--border-default`, `--border-hover`, `--divider` |
| `text/*` | `--text-strong`, `--text-secondary`, `--text-subtle`, `--telemetry-fg` |
| `accent/*` | `--accent`, `--accent-hover`, `--accent-strong`, `--accent-earth`, `--accent-fg`, `--accent-soft`, `--accent-border`, `--earth-soft` |
| `status/*` | `--success-text`, `--success-soft`, `--warning-text`, `--warning-soft`, `--danger-text`, `--danger-soft`, `--danger-hover` |
| `focus/*`, `attention/*` | `--focus-ring`, `--focus-outline`, `--attention-glow`, `--attention-ring` |
| `particle/*`, `selection/*` | `--particle-ochre`, `--particle-dust`, `--selection-bg`, `--selection-fg` |
| `shadow/*` | Colors pulled out of `--panel-shadow`, `--hero-shadow`, `--toast-shadow` and `--tab-shadow` |

The other collections (Radius, Spacing, Size and Motion) hold one value each:

- **Radius:** `card` 12, `inset` 10, `control` 8, `chip` 6, `full`.
- **Spacing:** the Tailwind 4 px scale, `calc(var(--spacing) * N)`.
- **Size:** header 45, controls 32/36/40, icon button 28, icons 16/14, panel width 360.
- **Motion:** `--dur-*` durations.

Gradients can't be variables, so the hero gradients are paint styles, one per theme
(`Gradient/Hero …`). The QR colors (`Static/QR ink` and `Static/QR paper`) are paint
styles because they never change with the theme.

Shadows are effect styles (`Elevation/Panel`, `Hero`, `Toast`, `Tab`, `Focus/Ring` and
`Attention/Glow`). Their colors are bound to the `shadow/*` variables, so they follow the
theme. Their offsets and blur match Umber.

### Type

| Style | Font | Use |
| --- | --- | --- |
| Heading/Title, Heading/Section | Plus Jakarta Sans SemiBold 16 / 13 | Screen and card titles |
| Body/Default, Body/Small (+ Strong) | Plus Jakarta Sans 13 / 12 | Running text, controls |
| Caption/Default, Caption/Strong | Plus Jakarta Sans 11 | Hints, notice text |
| Label/Field | Plus Jakarta Sans SemiBold 10.5, uppercase, 8% tracking | Field labels |
| Label/Tab, Label/Micro | Plus Jakarta Sans 10 | Tab labels, badges |
| Numeric/* | JetBrains Mono Bold 30–14, Medium 12 | Balances, amounts, heights (tabular figures) |
| Mono/Address | JetBrains Mono 11 | Addresses, hashes, txids |

JetBrains Mono has no SemiBold in Figma, so Bold stands in where the app uses weight 600.
The ℈ glyph (U+2108) isn't in either font; the app falls back to a system font, and the
Figma file includes it as a vector (`Brand/XSL glyph`).

### Components

| Figma component | Code | Variants and properties |
| --- | --- | --- |
| Button | `Button` (`ui.tsx`) | Variant: Primary, Secondary, Ghost, Danger · Size: Small 32, Medium 36, Large 40 · State · Label, Show icon, Icon |
| Icon button | `IconButton` | Style: Default, Quiet · State: Default, Hover, Active |
| Input | `Input` | State: Default, Hover, Focus, Error, Disabled · Value |
| Select | `Select` | State: Default, Focus |
| Field | `Field` | State: Hint, Error |
| Switch | `Switch` | Checked × Disabled |
| Segmented control | `Segmented` | Selected: First, Second |
| Notice | `.mill-notice` | Tone: Info, Success, Warning, Danger, Attention |
| Status dot | `StatusDot` | Tone: Success, Warning, Danger, Accent, Neutral |
| Network badge | `.mill-network-badge` | Testnet, Devnet |
| Toast | `components/Toast.tsx` | Tone: Info, Success, Warning, Danger · Message |
| Card | `Card` (`.mill-panel`) | Title, Body |
| Tab, Tab bar | `.mill-tab`, `.mill-nav` (`App.tsx`) | Active / inactive; five-tab bar |
| Loading pill | `LoadingPill` | — |

Brand assets map to `components/MillLogo.tsx` (`MillLogo`, `MillSymbol`, `MillMark` and
`MillGrain`) and to `public/icons/`.

## Keeping code and Figma in sync

1. **Change tokens in `theme.css` first.** Never invent a color in a component or in Figma.
2. Run `pnpm tokens` to regenerate `design/tokens.json`. CI runs `pnpm tokens --check`
   and fails if the JSON is stale.
3. Update the matching Figma variable in every mode it changes. Every token in
   `tokens.json` lists its value per theme, so you can paste from there.
4. For a new token, add the CSS variable to every theme block, add a Figma variable with
   the same name pattern (`group/name`), set its code syntax to `var(--css-name)` and
   scope it (for example, text colors only to text fills).
5. For a new or changed component, update the Figma component, bind every color,
   radius and spacing to variables, and add a description that names the code
   component.
6. Check the result in all three Figma modes and at a 350 px panel width before shipping.

## Standards for every change

- **Three themes, every time.** Check Umber, Vellum and Pitch.
- **WCAG 2.1 AA.** 4.5:1 for body text, and 3:1 for large text, icons and control
  boundaries. The Foundations page lists each text and status color's contrast against
  `surface/card`.
- **Design for 320–440 px.** Lay out for 360 px and check at 350 px.
- **Hit targets.** Interactive controls are at least 28 px (icon buttons) and usually
  32–40 px tall.
- **Reduced motion.** Animations shrink to near-instant, and the attention pulse becomes a
  steady ring.
- **Secrets start hidden**, and QR codes are always black on white. See
  [`STYLE_GUIDE.md`](./STYLE_GUIDE.md).
- **US English** in all UI text.
