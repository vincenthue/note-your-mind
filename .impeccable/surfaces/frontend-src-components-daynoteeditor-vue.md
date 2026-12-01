---
version: 1
slug: "frontend-src-components-daynoteeditor-vue"
primary_target: "frontend/src/components/DayNoteEditor.vue"
related_targets: ["frontend/src/components/DayNoteList.vue","frontend/src/components/DayPill.vue"]
---

# Day notes

Scope: the Day notes list (`DayNoteList.vue`), the full-screen editor (`DayNoteEditor.vue`) with its Board, Now, Venue and Packing views, and entry bars (`DayPill.vue`). Visitor mode: Operate.

Audience and job: an event organiser writes a one-day program flow session by session, with the user's own three columns (Default setup, Assigned task, Venue), then on the event day checks on a phone, in bright halls, what the next session needs and ticks items off. Phone and desktop.

Approved storyboard: https://claude.ai/artifact/AvcHydBfNMMnUsLeuXLyPr (boards "B · Departures Board", redrawn around the user's three columns). User decision: direction B; the three columns stay exactly as the user set them, including on the phone Now view.

## Direction contract

THESIS: The day's program flow read as a departures board: each session is a departure with a big amber time and a flight-style status; it refuses the generic productivity table of bright full-width colour bars.

OWN-WORLD: Shares the Expenses split-flap world: matte board #111214, faces #1E2024/#26292E, lines #33363C, text #F1F1EE, dim #A2A5AB, amber #FFB21A for time, next session and waiting; green #5ED68D done; red #FF8A80/#FF5A4F late. Oswald for times, session names and statuses, uppercase, tracked; Inter for entry text. Entries are dark face tiles with a status ring, not coloured bars.

STORY: The organiser sees which session is boarding, what is late, and ticks entries in the user's three columns; on the phone the next session opens in place grouped by those columns.

FIRST VIEWPORT: Editor: top bar with crumb, save state and amber clock; title row with date, progress meter and tabs Board / Now / Venue / Packing; then the board table: Time | Session · Hall (status + Combined/Split + hall) | Default setup | Assigned task | Venue. Past sessions dim, the boarding session tinted. Phone: tabs at the bottom, Now first.

FORM: Departures Board, my top grounded candidate shown as IMPECCABLE'S PICK and chosen by the user over the assigned Cue Sheet; position 1 of my ordered list; seed:21f01451aa8b7a21.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
