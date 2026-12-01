---
name: Note Your Mind
description: A personal workspace whose Expenses and Day notes surfaces share one split-flap departures-board world.
colors:
  board: "#111214"
  frame: "#2B2E33"
  face: "#1E2024"
  face-raised: "#26292E"
  hover: "#2F3237"
  hinge: "#0B0C0D"
  line: "#33363C"
  line-strong: "#4A4E55"
  text: "#F1F1EE"
  dim: "#A2A5AB"
  ink: "#111214"
  amber: "#FFB21A"
  amber-hover: "#FFC24D"
  green: "#5ED68D"
  green-hi: "#93EBB5"
  green-lo: "#43B872"
  green-hinge: "#1F5C38"
  green-ink: "#0E1A12"
  late: "#FF5A4F"
  late-text: "#FFB3AD"
  error: "#FF8A80"
  needs: "#6CC6EE"
  wants: "#FF5A36"
typography:
  display:
    fontFamily: "Oswald, 'Arial Narrow', sans-serif"
    fontSize: "52px"
    fontWeight: 600
    lineHeight: 0.9
    letterSpacing: "0.01em"
  headline:
    fontFamily: "Oswald, 'Arial Narrow', sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "0.02em"
  time:
    fontFamily: "Oswald, 'Arial Narrow', sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.02em"
    fontFeature: "tnum"
  title:
    fontFamily: "Oswald, 'Arial Narrow', sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "0.03em"
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.35
  label:
    fontFamily: "Oswald, 'Arial Narrow', sans-serif"
    fontSize: "12px"
    fontWeight: 500
    letterSpacing: "0.16em"
  status:
    fontFamily: "Oswald, 'Arial Narrow', sans-serif"
    fontSize: "12px"
    fontWeight: 600
    letterSpacing: "0.1em"
rounded:
  tag: "3px"
  control: "6px"
  panel: "8px"
  frame: "10px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "14px"
  lg: "16px"
  gutter: "24px"
components:
  button:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "34px"
    padding: "0 14px"
  button-hover:
    backgroundColor: "{colors.face-raised}"
  button-primary:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "34px"
    padding: "0 14px"
  button-primary-hover:
    backgroundColor: "{colors.amber-hover}"
  entry-tile:
    backgroundColor: "{colors.face}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "4px 4px 4px 7px"
  entry-tile-done:
    backgroundColor: "{colors.board}"
    textColor: "{colors.dim}"
  status-boarding:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.ink}"
    typography: "{typography.status}"
    rounded: "{rounded.tag}"
    height: "20px"
    padding: "0 7px"
  status-late:
    backgroundColor: "{colors.late}"
    textColor: "{colors.ink}"
    typography: "{typography.status}"
    rounded: "{rounded.tag}"
    height: "20px"
    padding: "0 7px"
  panel:
    backgroundColor: "{colors.face}"
    rounded: "{rounded.panel}"
    padding: "16px"
  frame-band:
    backgroundColor: "{colors.frame}"
    rounded: "{rounded.frame}"
    padding: "14px 16px"
  input:
    backgroundColor: "{colors.board}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 12px"
  view-tab-active:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.amber}"
    rounded: "5px"
    height: "30px"
    padding: "0 14px"
  category-pill-needs:
    backgroundColor: "{colors.needs}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
---

# Design System: Note Your Mind

## Overview

**Creative North Star: "The Departures Board"**

Two surfaces of Note Your Mind, Expenses and Day notes, live in one world: a matte black station board read from across a concourse. Numbers and times are the loudest things on screen, set in white or amber condensed Oswald; everything else is quiet dark faces, hairline rules and dim Inter text. Expenses shows the month total as split-flap digits and the month as a calendar of flap faces. Day notes shows the day's programme as departures: each session gets a big amber time, an uppercase name and a flight-style status.

The world is dark in both site themes (`color-scheme: dark`); it does not follow the app's light/dark toggle. Density is that of an operations board: tight rows, tabular numerals and hairline dividers rather than cards and shadows. Colour is signal, never decoration. Amber means time, now, next, selection and change. Green means done, earned or complete. Red means late or something going wrong.

The rest of the app (Board/kanban, All notes, the sidebar, sign-in) still uses the older app theme in `frontend/src/styles.css`. It sits outside this world, and this file does not define tokens for it. The two worlds meet at the content area, which `App.vue` paints board-black (#111214) whenever Expenses or the Day notes list is showing.

**Key Characteristics:**
- Matte board, dark faces, hairline lines; depth comes from tone, not shadow.
- Oswald, uppercase and tracked, for every number, time, name, status and label; Inter for anything a person typed.
- Amber is the single accent and always means time or attention.
- Status is shown with rings and outlined tags, never with full-width coloured bars.
- The split-flap face (a lighter top half, a dark hinge line and a darker bottom half) is the signature form.

## Colors

The palette is a near-black board with a single amber signal, plus green and red kept strictly for state.

### Primary
- **Departure Amber** (#FFB21A): times, the clock, the next session, the selected cell, waiting entry rings, primary buttons, focus rings, text selection (at 35%) and the "changed" flash on flap digits. Its tints (6–8% fill, 45–55% border) mark the next row and the Now card. Hover goes to Amber Hover (#FFC24D).

### Secondary
- **Done Green** (#5ED68D): done entry rings, progress meters, packed boxes, the "Next" status outline, the all-confirmed Venue count and, on Expenses, earned money. The earned flap uses Green Hi (#93EBB5) on top, a Green Hinge (#1F5C38) line and Green Lo (#43B872) below, with Green Ink (#0E1A12) text.
- **Late Red** (#FF5A4F): the LATE status tag and an overdue entry's ring. An overdue tile uses a 12% red wash, a 45% red border and Late Text (#FFB3AD).
- **Error Coral** (#FF8A80): error messages, destructive menu items and delete-button hover. It is softer than Late Red so that a form error never reads as a schedule alarm.

### Tertiary (Expenses categories only)
- **Food** uses Departure Amber; **Needs Sky** (#6CC6EE) and **Wants Flare** (#FF5A36) complete the set. They appear only as category pills with dark ink, as the category bar and as legend dots.

### Neutral
- **Board** (#111214): the page ground, input wells and done tiles. **Ink** has the same value and is used as text on amber, green and red fills.
- **Steel Frame** (#2B2E33): Expenses' month band, day panel and bottom sheet.
- **Face** (#1E2024) and **Face Raised** (#26292E): tiles, cards, panels, menus and dialogs; the raised face is the hover state and the top half of a flap.
- **Hover** (#2F3237): active tabs, menu hover and name chips.
- **Hinge** (#0B0C0D): the split line through a flap face and the track of the category bar.
- **Line** (#33363C) and **Line Strong** (#4A4E55): row rules, control borders, dialog and menu borders, dashed "new" outlines and placeholder text.
- **Text** (#F1F1EE) and **Dim** (#A2A5AB): primary and secondary text.

### Named Rules
**The Amber Means Time Rule.** Amber marks time, now, next, selection or change. A waiting count stays amber until every item is done, and only then turns green.

**The Red Is Late Rule.** Late Red is reserved for lateness. Format tags (Combined, Split) are neutral outlined tags, and errors use the softer Error Coral.

## Typography

**Display Font:** Oswald 500/600 (with 'Arial Narrow', sans-serif)
**Body Font:** Inter 400–700 (with system-ui, sans-serif)

**Character:** Oswald is the board's printed lettering: condensed, uppercase and tracked, with tabular numerals. Inter is the handwriting on the board, kept for entry text, details and helper copy.

### Hierarchy
- **Display** (Oswald 600, 52px, 0.9; 40px on phones): the next session's time on the Now view. Flap digits on Expenses run at 46px inside 44×64 faces.
- **Headline** (Oswald 600, 32px, 1.15, uppercase; 24px on phones): the day note title.
- **Time** (Oswald 600, 26px, 1, tabular): session times in the Board grid; the clock runs at 24px. All times are amber.
- **Title** (Oswald 600, 17–19px, uppercase, 0.03–0.04em): session names, card titles and dialog titles.
- **Body** (Inter 400–500, 13px, 1.35; 14.5px in large tiles): entry text, inputs and messages. Hints run at 12.5px/1.6, capped at 110ch.
- **Label** (Oswald 500, 12px, 0.16em, uppercase): column headers and group heads, in amber. Tabs and date chips run at 14px with 0.08em tracking.
- **Status** (Oswald 600, 11–12px, 0.1em, uppercase): flight-style status tags and counts.

### Named Rules
**The Printed Board Rule.** Anything the board prints (numbers, times, names, statuses, column headers) is Oswald, uppercase and tracked, with `tabular-nums` on numbers. Anything a person wrote stays in sentence-case Inter.

## Layout

Each surface takes the full width with a 24px gutter (16px on Expenses' top edge; 12–16px on phones). Day notes is a fixed full-screen layer with a 56px top bar (breadcrumb, save state, amber clock) and a scrolling body.

- **Board view:** a grid of 80px time, 290px session and N entry columns, each at least 180px wide. It scrolls sideways inside a lined 8px-radius frame, and on phones the fixed columns shrink to 64px and 170px.
- **Now and Venue views:** a flexible main column beside a fixed side column (380px and 330px). They stack below 900px.
- **Packing view:** an auto-fill grid of cards at least 260px wide.
- **Day notes list:** an auto-fill grid of cards at least 290px wide.
- **Expenses:** a 7-column calendar beside a side panel of `clamp(320px, 30vw, 420px)`. On phones the calendar goes full width, the day panel becomes a bottom sheet and a 56px amber button floats at the corner.

On phones (640px and below) the Day notes view tabs become a fixed bottom bar of 44px tabs. Gaps follow a 6 / 8 / 14 / 16px rhythm, rows sit 38–46px tall, and controls are 30–40px tall.

## Elevation & Depth

The board is flat. Depth comes from tone: Board, then Face, then Face Raised, then Hover, separated by 1px lines. Shadows appear only on things that float above the board, plus the physical flap.

### Shadow Vocabulary
- **Dialog** (`box-shadow: 0 24px 60px rgba(0,0,0,.55)`): the session dialog.
- **Menu** (`box-shadow: 0 18px 40px rgba(0,0,0,.55)`): context menus.
- **Flash** (`box-shadow: 0 12px 30px rgba(0,0,0,.5)`): the transient toast.
- **Frame band** (`box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 8px 20px rgba(0,0,0,.4)`): Expenses' brushed-steel month band.
- **Flap face** (`box-shadow: 0 2px 3px rgba(0,0,0,.5)`): a single split-flap digit.
- **Selection ring** (`box-shadow: inset 0 0 0 2px #FFB21A` or `0 0 0 2px #FFB21A`): the active cell or selected day. This marks state, not elevation.

### Named Rules
**The Flat Board Rule.** Tiles, rows and cards rest flat on the board. A shadow means the element floats (dialog, menu, toast, sheet) or is a physical flap.

## Shapes

Corners are small and mechanical. Tags have 3px corners, controls and tiles 6px (7px on Expenses controls), panels and cards 8px, and frame bands and dialogs 10px. The Expenses bottom sheet has 18px top corners. Fully round shapes are kept for entry status rings, category pills, name chips and the floating add button. Borders are 1px hairlines; a dashed Line Strong border marks a "new" or "restore" affordance. The signature silhouette is the split-flap face: a hard 1–2% hinge band across the middle of a lighter top half and a darker bottom half.

## Components

### Buttons
- **Shape:** gently squared (6px), 34px tall, 14px side padding, Inter 600 at 13px.
- **Default:** a transparent fill with a Line border; on hover it fills with Face Raised and the border moves to Line Strong (120ms ease-out).
- **Primary:** an amber fill with Ink text; hover moves to Amber Hover. There is one per view at most (Save, Add).
- **Icon:** 34px square, transparent and Dim. A destructive icon turns Error Coral on hover.
- **Focus:** a 2px amber outline with a 2px offset, used across the whole world.

### Entry tile (signature)
- **Style:** a dark Face tile (6px, 1px Line border) with Inter 500 at 13px and a 16px status ring at the left. A large variant (40px tall, 14.5px text, 20px ring) is used on the Now view.
- **Ring:** an amber outline while waiting, a green fill with a check when done, and a red fill when overdue.
- **Done:** the tile drops to Board, the text dims and is struck through at 55% Dim.
- **Overdue:** a 12% red wash, a 45% red border and Late Text.
- **Name chip:** an inline mention on a Hover-coloured round chip in amber, 700 weight.
- **More button:** hidden until hover or focus, always visible on touch screens.

### Status tags
- **Shape:** 20px tall, 3px corners, Oswald 600 at 12px, uppercase with 0.1em tracking.
- **Late:** a solid red fill. **Boarding** (the countdown): a solid amber fill. **Now:** an amber outline. **Next or on time:** a green outline at 45%. **Done:** a Line outline with Dim text.
- **Format tags** (Combined, Split): a neutral Line Strong outline with Text, or Dim for Combined.
- **Counts** ("3 open", "2/5 confirmed"): an amber outline at 45%, turning green only when every item is confirmed.

### Cards / Containers
- **Corner Style:** 8px (panels and cards); 10px (frame bands and dialogs).
- **Background:** Face on Day notes; Steel Frame on Expenses.
- **Border:** 1px Line; a card's hover border on the Day notes list is amber.
- **Next card:** a 5% amber wash with a 55% amber border, the only tinted container.
- **Internal Padding:** 14–22px.

### Inputs / Fields
- **Style:** a Board well, 1px Line Strong border, 6px corners, 40px tall (34px on Expenses), with an amber caret.
- **Focus:** the border turns amber; Expenses fields add a 3px amber ring at 20%.
- **Time input:** Oswald 600 at 20px in amber.
- **Error:** the border turns Error Coral.

### Navigation
- **View tabs:** a segmented Face track (3px inset, 8px corners). Tabs use Oswald 500 at 14px, uppercase, in Dim; the active tab gets a Hover fill and amber text. On phones they become a fixed bottom bar.
- **Segmented choice** (dialog; Spent / Earned): a Board or outlined track. The selected segment gets a Hover or Text fill, or a green fill for Earned.

### Departure row (signature)
A Board grid row: an amber time cell, a session cell (uppercase name, a hall label in Dim, a status tag and format tags), then entry columns of tiles. Past rows sit at 60% opacity and return to full on hover. The next row gets a 6% amber wash and amber rules above and below. Column headers are amber Oswald labels on a Face band.

### Split-flap digit and calendar cell (signature, Expenses)
A flap face is a Face Raised top, a Hinge line and a Face bottom, with white Oswald numerals; changed digits flip in (500ms, 60ms stagger) and flash amber. Calendar cells use the same face at 70px (46px on phones). Today's date is amber, a selected day gets a 2px amber ring, heavy days show an amber amount, and a new entry from Telegram lights an amber lamp dot.

## Do's and Don'ts

### Do:
- **Do** set every time in amber Oswald with `tabular-nums`, from 16px list times up to the 52px next-session time.
- **Do** show entry state with the ring on a dark Face tile: amber while waiting, green when done, red when late.
- **Do** keep counts and progress amber until they are complete, then green.
- **Do** use the 2px amber outline (2px offset) for every focus-visible state.
- **Do** keep the world dark in both site themes and paint the host content area #111214 when a board surface shows.
- **Do** honour `prefers-reduced-motion`: drop transitions and flap animations.

### Don't:
- **Don't** colour entries or rows with full-width bright bars; the board shows state with rings, outlined tags and tints.
- **Don't** use Late Red for anything except lateness; format tags are neutral and errors use Error Coral (#FF8A80).
- **Don't** put a shadow on resting tiles, rows or cards; shadows belong only to floating layers and flap faces.
- **Don't** set user-written text in Oswald or uppercase.
- **Don't** extend these tokens to the kanban Board, All notes, sidebar or auth screens without a deliberate redesign; they still use the older app theme.
