# Pearl UI v1: "Calm Precision Glass" (owner 27-12-2026)
Tokens: `src/styles/tokens.css`. Primitives: `src/components/ui/`. Guard: `tests/designSystemGuard.test.ts`.

## Layers (neutral only, no navy)
| Layer | Used for | Light | Dark |
|---|---|---|---|
| L0 `--l0` | page | #F3F5F8 | #0B0D10 |
| L1 `--l1` (`.surface`) | cards, lists, tables: solid, 1px hairline, **no blur** | #FFFFFF | #14171C |
| L2 `--l2` (`.lg`, `.lg-bar`) | top bar, tab bar, FocusBar, StickyBar: liquid glass with a rim | white 72% | #1C2026 74% |
| L3 `--l3` (`<Sheet>`) | sheets and dialogs over `--scrim` | #FFFFFF | #1C2026 |

Ink: `--ink-1` 95%, `--ink-2` 65%, `--ink-3` 45%, `--ink-off` 40% (disabled), `--hairline`. Weight stays 600 at most; numbers `tabular-nums`.

## Actions (`<Button kind>`)
- `primary`: solid #111317 / white in Light, #F8FAFC / #0B0D10 in Dark. **One per screen or sheet.**
- `secondary`: faint fill + hairline (Back, Clear all). `ghost`: text only (Later, Cancel). `danger`: muted red, only destructive / hold / reject.
- `ok`: emerald, factory status only (OK beside REJECT).
- Disabled: **always hollow**, faint hairline, 40% ink. Never a grey block. A saving button (spinner) keeps its colour.

## Primitives
- `Sheet`: every sheet and dialog. `place` bottom / center / top, `action` (header right, default Close), `footer` (Back + primary), keyboard and safe-area aware. Never hand-roll `fixed inset-0`.
- `Field` / `NumField`: 48px, 16px text, unit, error line. `FilterBar`: 44px chips. `StickyBar`: process header under the top bar.

## Shape and size
Radii: `rounded-xl` (inputs, buttons, thumbnails), `rounded-2xl` (cards), `rounded-t-3xl` (sheets). Buttons and inputs `h-12`; chips and icon buttons `h-11`.

## Locked exceptions
Emerald / amber / red = factory status. The 4 KindPill tints (Chocolate, Blocks, Seeds, Packet). Outline BoxMark. `@media print` is #000 on #fff (62 mm labels, A4 challans).
Photos never carry a share icon on the thumbnail; Share is in the full-screen viewer.

## Phase 1 and next
Done: tokens, primitives, ShareTray, SignOff, PinPad, SavedAck, HoldPick. Next: the remaining hand-made sheets, `bg-slate-900` / sky buttons on screens, `Num` → `NumField`, and the guard repo-wide.
