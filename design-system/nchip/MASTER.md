# nChip UI Design System

## Product read

nChip is a temporary, mobile-first accounting utility for in-person card and board-game sessions. It is not a game lobby and not a marketing site. The interface prioritizes quick amount entry, trustworthy balances, clear ownership, and one-handed use at the table.

The automated design database initially misclassified the product as a waitlist and later as a portfolio. Those layout recommendations are intentionally rejected. The useful finance match is retained: sober sans typography, green semantic cues, high-contrast amounts, and restrained motion.

## Design dials

- Variance: 5/10. Balanced layouts with a clear hierarchy and limited asymmetry.
- Motion: 4/10. Press feedback and short state transitions only, with reduced-motion support.
- Density: 5/10. Efficient for frequent use without making forms or balances feel crowded.

## Visual direction

- Style: a fresh digital scorekeeper: cool white planes, electric indigo actions, mint-positive feedback, and a two-chip brand mark.
- Theme: system-aware dual theme with a user override for system, light, or dark. A single theme is applied to the whole screen at once.
- Typography: Avenir Next/PingFang carries titles and working copy; DIN Alternate/Avenir condensed carries amounts. Weight and scale create personality without introducing a decorative display face.
- Radius rule: 20-24rpx for hero surfaces, 16rpx for controls, full radius only for avatars and the chip mark.
- Shadows: hero, room identity, and active primary controls may carry a soft indigo-tinted shadow. Fixed bars use a hairline, not elevation.
- Container rule: cards are reserved for forms, grouped lists, and room identity. Introductory copy and single-purpose feedback remain on the canvas.

## Semantic colors

| Role | Value | Usage |
| --- | --- | --- |
| Canvas | `#F6F7FB` | App background |
| Surface | `#FFFFFF` | Grouped content |
| Soft surface | `#F0F2F8` | Inputs and secondary controls |
| Ink | `#171A24` | Primary text |
| Muted | `#71778B` | Supporting text |
| Line | `#E4E7F0` | Borders and dividers |
| Primary | `#5B66F5` | Primary actions and selected state |
| Accent | `#2FCF9A` | Second chip and positive feedback |
| Active status | `#4D56CC` / `#EEF0FF` | Live room state only |
| Idle status | `#686E80` / `#F0F2F8` | Closed, expired, and read-only room states |
| Win | `#178267` | Positive balances only |
| Lose | `#C54B60` | Negative balances and destructive meaning |
| Warning | `#FFF6DD` / `#725613` | Blocking settlement state |

### Dark palette

| Role | Value | Usage |
| --- | --- | --- |
| Canvas | `#0F1411` | App background |
| Surface | `#181D1A` | Grouped content |
| Raised surface | `#1D231F` | Hero and primary form groups |
| Ink | `#EEF3EF` | Primary text |
| Muted | `#AAB5AD` | Supporting text |
| Line | `#303833` | Borders and dividers |
| Primary | `#72BD8D` | Selection and brand actions |
| Accent | `#DFBD49` | Primary CTA |
| Active status | `#A4AAFF` / `#292E52` | Live room state only |
| Idle status | `#A8ADBF` / `#232735` | Closed, expired, and read-only room states |
| Win | `#70C9A8` | Positive balances |
| Lose | `#F18494` | Negative balances |

## Interaction rules

- The fixed bottom bar contains exactly one primary action. Primary actions are electric indigo; mint is reserved for positive meaning and the second brand chip.
- Room lifecycle and money direction never share a semantic color: active rooms use an indigo dot label, while positive and negative amounts use the quieter financial green/red pair.
- The overlapping indigo and mint chips appear only in the home thesis. They refer to the product name without turning the interface into a casino or game lobby.
- Use Vant Weapp outline icons for recognizable actions such as scan, share, ledger, settlement, edit, undo, and theme switching. Do not add icons to values, labels, or every list row.
- The app uses one custom navigation component across all pages. It reads the native menu capsule geometry, reserves the status-bar safe area, and keeps native back-stack behavior.
- The appearance control is a capsule-adjacent circular button with a 44 px hit area. It cycles system, light, and dark modes using a consistent outline icon family.
- All interactive targets are at least 88rpx tall or provide an equivalent hit area.
- Adjacent actions use at least 12rpx spacing.
- Amount entry uses a numeric keyboard, visible currency prefix, and four equal quick-amount buttons.
- Selected recipients and quick amounts are conveyed by both fill and contrast, not color alone.
- Loading, empty, blocked, read-only, undo, and correction states remain visible and contextual.
- Press feedback changes opacity or color without shifting layout.
- Bottom actions include the device safe area.
- Navigation uses z-index 20 and its appearance control uses z-index 21. Content remains on the base layer and fixed action bars remain at z-index 10.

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
