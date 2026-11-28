---
version: 1
slug: "frontend-src-components-expensesview-vue"
primary_target: "frontend/src/components/ExpensesView.vue"
related_targets: []
---

# Expenses page

Scope: the Expenses view inside the Note Your Mind app (`frontend/src/components/ExpensesView.vue` and its children). Visitor mode: Operate.

Audience and job: the owner checks how much was spent this month, back-fills a missed day, and fixes entries; entries mostly arrive from a Telegram bot. Other users record by hand. Phone and desktop equally.

Approved storyboard: https://claude.ai/artifact/BHmif3hWJ5fd4kQ1kBxUDD (final, 10 boards). User decisions: split-flap direction (3); category bar with percentages under the total; Needs light blue, Wants orange-red; category shown as a coloured pill with dark text (4A); a 😎 on past days with no spending; layout calendar left, day panel right; category picked with three buttons.

## Direction contract

THESIS: The month total is a departure board that flips when money moves; the page refuses the fintech dashboard of cards and donut charts.

OWN-WORLD: Matte black board (#111214) inside a brushed steel frame (#2B2E33); flap faces split by a dark hinge line; white condensed Oswald numerals; amber (#FFB21A) only for change, today, selection and days at RM 100+; Food amber, Needs light blue (#6CC6EE), Wants orange-red (#FF5A36) as pills with dark text.

STORY: The visitor reads the month total and its Food/Needs/Wants split, scans the calendar for heavy days, opens a day, and adds or fixes an entry in seconds. A Telegram entry announces itself with a flip and a lamp.

FIRST VIEWPORT: Full-width frame band: flap digits RM total at left, "November spend" with daily average, category totals at right, category bar and percentages beneath. Below: 7-column flap calendar (left) and the selected day's panel (right) with category buttons, amount, details and a timetable of entries. On phones: band, calendar, a floating + button, the day panel as a bottom sheet.

FORM: Split-flap concourse board, the dealt challenger chosen over the assigned menu-board direction; seed:7c5051ef519a9ec2.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
