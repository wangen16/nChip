# nChip UI Design System

## Product read

nChip is a temporary, mobile-first accounting utility for in-person card and board-game sessions. It is not a game lobby and not a marketing site. The interface prioritizes quick amount entry, trustworthy balances, clear ownership, and one-handed use at the table.

The automated design database initially misclassified the product as a waitlist and later as a portfolio. Those layout recommendations are intentionally rejected. The useful finance match is retained: sober sans typography, green semantic cues, high-contrast amounts, and restrained motion.

## Design dials

- Variance: 5/10. Balanced layouts with a clear hierarchy and limited asymmetry.
- Motion: 3/10. Press feedback and short state transitions only.
- Density: 6/10. Compact enough for frequent use, with 44 px minimum touch targets.

## Visual direction

- Style: calm mobile finance utility with subtle card-table character.
- Theme: system-aware dual theme with a user override for system, light, or dark. A single theme is applied to the whole screen at once.
- Typography: system Chinese sans stack. Amounts use tabular numerals and strong weight.
- Radius rule: 20rpx for surfaces, 16rpx for controls, full radius only for status badges.
- Shadows: only the hero/banner and fixed action bar may carry a soft tinted shadow.

## Semantic colors

| Role | Value | Usage |
| --- | --- | --- |
| Canvas | `#F5F7F3` | App background |
| Surface | `#FFFFFF` | Cards and fields |
| Ink | `#172019` | Primary text |
| Muted | `#667068` | Supporting text |
| Line | `#DCE4DC` | Borders and dividers |
| Primary | `#174D32` | Brand, selected state, secondary actions |
| Accent | `#F2C94C` | The single primary CTA color |
| Win | `#157347` | Positive balances only |
| Lose | `#B4232C` | Negative balances and destructive meaning |
| Warning | `#FFF4D6` / `#6B4D00` | Blocking settlement state |

### Dark palette

| Role | Value | Usage |
| --- | --- | --- |
| Canvas | `#0D1510` | App background |
| Surface | `#151F18` | Cards and fields |
| Ink | `#EDF4EE` | Primary text |
| Muted | `#AEBBB1` | Supporting text |
| Line | `#314036` | Borders and dividers |
| Primary | `#3F9B69` | Selection and brand actions |
| Accent | `#E7C24B` | Primary CTA |
| Win | `#72D69A` | Positive balances |
| Lose | `#FF9097` | Negative balances |

## Interaction rules

- The fixed bottom bar contains exactly one primary action.
- All interactive targets are at least 88rpx tall or provide an equivalent hit area.
- Adjacent actions use at least 12rpx spacing.
- Amount entry uses a numeric keyboard, visible currency prefix, and four equal quick-amount buttons.
- Selected recipients and quick amounts are conveyed by both fill and contrast, not color alone.
- Loading, empty, blocked, read-only, undo, and correction states remain visible and contextual.
- Press feedback changes opacity or color without shifting layout.
- Bottom actions include the device safe area.

## Page hierarchy

- Home: quick-create is primary; custom creation and room-code entry are secondary; recent rooms follow.
- Room: room identity and sharing, net balances, optional table pool, recent ledger, fixed record action.
- Record: payment mode, recipient, amount, optional note, fixed confirmation.
- Ledger: traceable records, contextual correction, time-limited undo.
- Settlement: blocking pool warning, final net balances, minimized transfer routes, owner-only close action.

## Do not use

- Handwritten or decorative type for financial values.
- Casino neon, poker-chip decoration, felt textures, or game-lobby visuals.
- Multiple accent colors or gradients on buttons.
- Emoji as structural icons.
- Decorative motion, floating actions, glass navigation, or pulsing badges.
- Low-contrast gray text, tiny tap targets, or placeholder-only labels.
