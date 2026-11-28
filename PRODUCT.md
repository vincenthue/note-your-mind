# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **The site owner** (primary for Expenses): records daily spending from a Telegram bot on the phone, and checks the month on both phone and desktop browsers, about equally often.
- **Other signed-in users**: use notes, day notes and the Expenses page by hand; they have no Telegram bot.

## Product Purpose
Note Your Mind (noteyourmind.com) is a personal workspace: a Kanban board and list of rich-text notes, one-day timetable notes (Day notes), and a daily expense record. The Expenses page exists so the owner knows **how much was spent this month** and how it spread across the days. That is the first thing the page must answer.

## Operating Context
- Spending is logged as it happens, mostly from Telegram with the fixed message format `category_amount_details` (e.g. `food_12_mamak`); the bot writes straight into the owner's account.
- The website is used to review the month, back-fill a missed day, and fix or delete an entry.
- Currency is Malaysian ringgit (RM). Days are counted in Asia/Kuala_Lumpur time.

## Capabilities and Constraints
- Stack: Vue 3 (Vite) app and Express API in `frontend/`, deployed on Vercel; libSQL/Turso database; token-based accounts, every record scoped to its owner.
- Expense categories are exactly three: **Food**, **Needs**, **Wants**.
- Each expense has a day, amount, category, optional details, and a source (`web` or `telegram`). Deletes are soft (`deleted_at`).
- Bot commands beyond recording (`/today`, `/month`, `/undo`) and reply wording are undecided; they are settled during the build.
- Undecided: budgets, month-to-month comparison, receipt photos, exports.

## Brand Commitments
- The whole site is silent: no sound anywhere, and browser notifications use `silent: true`.
- Interface copy is in English; the owner communicates in Chinese.

## Evidence on Hand
- No real expense data yet. Any amounts in mockups are sample data and must be labelled as such.

## Product Principles
1. The month total comes first; everything else explains it.
2. Logging must stay as fast as the Telegram one-liner; the website never makes recording slower.
3. Bot and hand entries are one record; the page shows where an entry came from without treating it differently.
4. Works equally well on a phone and a desktop.
