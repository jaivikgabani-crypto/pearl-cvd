# Pearl UI v1: "Calm Precision Glass" (owner 27-12-2026)
Tokens: `src/styles/tokens.css`. Primitives: `src/components/ui/`. Guard: `tests/designSystemGuard.test.ts`.

## Layers (neutral only, no navy)
| Layer | Used for | Light | Dark |
|---|---|---|---|
| L0 `--l0` | page | #F3F5F8 | #0B0D10 |
| L1 `--l1` (`.surface`) | cards, lists, tables: solid, 1px hairline, **no blur** | #FFFFFF | #14171C |
| L2 `--l2` (`.lg`, `.lg-bar`) | top bar, tab bar, StickyBar: liquid glass with a rim | white 72% | #1C2026 74% |
| L3 `--l3` (`<Sheet>`) | sheets and dialogs over `--scrim` | #FFFFFF | #1C2026 |

Ink: `--ink-1` 95%, `--ink-2` 65%, `--ink-3` 45%, `--ink-off` 40% (disabled), `--hairline`. Weight stays 600 at most; numbers `tabular-nums`.

## Actions (`<Button kind>`)
- `primary`: solid #111317 / white in Light, #F8FAFC / #0B0D10 in Dark. **One per screen or sheet.**
- `secondary`: faint fill + hairline (Back, Clear all). `ghost`: text only (Later, Cancel). `danger`: muted red, only destructive / hold / reject.
- `ok`: emerald, factory status only (OK beside REJECT).
- A solid on a badge or step number: `ui-solid`. **The chosen one of a set** (toggle, segment, pick card, chip): `ui-picked` or `<FilterBar>`, outlined in ink, never filled.
- No sky, blue or navy anywhere else: links are ink with an underline, info notes are a neutral tint, focus rings are ink.
- Disabled: **always hollow**, faint hairline, 40% ink. Never a grey block. A saving button (spinner) keeps its colour.

## Primitives
- `Sheet`: every sheet and dialog. `place` bottom / center / top, `action` (header right, default Close), `footer`, `tall` (fixed height, the children scroll their own list), keyboard and safe-area aware. Never hand-roll `fixed inset-0`.
  On a phone a bottom sheet's grip drags it down to close (a quarter of its height or 120px, or a flick); `onScrim={null}` turns that off.
- `Field` / `NumField` (`Num` is a `NumField` with a spoken name): 48px, 16px text, unit, error line. `FilterBar`: 44px chips. `StickyBar`: process header under the top bar (Laser's required work, Make a batch's running total).
- `Swap` (`@/components/ui`): a button's idle and saving labels in one cell, crossfaded, same width.

## Shape and size
Radii: `rounded-xl` (inputs, buttons, thumbnails), `rounded-2xl` (cards), `rounded-t-3xl` (sheets). Buttons and inputs `h-12`; chips and icon buttons `h-11`.
**Concentric:** inner radius = outer radius − padding. Sheets pad 12px, so a `rounded-2xl` inside one draws at 12px (tokens.css); a card with `p-2` takes `ui-nest` (8px inside).

## Motion (tokens.css, all off with reduced motion)
Button label crossfade (`Swap`), a short shake on a wrong PIN or a field error, a soft reveal when a section opens. One element at a time: never stagger a long list or a 32-row table.

## Locked exceptions
Emerald / amber / red = factory status. The 4 KindPill tints (Chocolate, Blocks, Seeds, Packet). Outline BoxMark. `@media print` is #000 on #fff (62 mm labels, A4 challans).
Status badges and dots, charts and the holder map may keep their colours; camera, photo viewer and croppers are full-screen black. Each is listed by line in the guard.
Photos never carry a share icon on the thumbnail; Share is in the full-screen viewer (black, edge to edge; its bars fade on a tap).
Nothing of ours floats above the phone keyboard: the field bar was removed in PR 160.

## Status
Phase 1 (PR 158): tokens, primitives, ShareTray, SignOff, PinPad, SavedAck, HoldPick.
**Phase 2 (PR 159): complete.** Every sheet on `Sheet`, actions and chips monochrome, `Num` on `NumField`, the guard covers all of `src/components` and `src/app`.
Not moved on purpose: the inputs inside the 32-row height and piece tables (their own keyboard wiring), and search boxes.

## Vault box colours (owner 28-12-2026)
By role, from `ROLE_COLOR` in `src/lib/boxRole.ts`, the only place: Hold for Laser blue · Laser Box amber · OK Box emerald · Rejection Box rose · Loading Box violet. A left strip on cards, a tinted icon badge and BOX-n pill (`BoxMark`), the same in pickers. Never colour a box by hand or by number.
