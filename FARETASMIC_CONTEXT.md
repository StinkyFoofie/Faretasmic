# FARETASMIC! Architecture & Rules

## 1. Identity & Branded Nomenclature
- **App:** FARETASMIC! v6 — personal, zero-login, single-owner (configured in `firestore.rules` / `OWNER_EMAIL`) flight fare surveillance & predictive oracle dashboard (default home airport: `SFO`).
- **Stack & Styling:** React 18 + TypeScript + Vite + Express (`server.ts`) + Firebase Firestore. Styled via custom CSS tokens in `src/index.css` (10 Disney themes)—preserve existing CSS architecture; no unsolicited Tailwind rewrites.
- **Terminology:**
  - **POOHTRAX** (`poohtrax` collection + active Sheet): active monitored trips (**POOHs**, IDs `POOH-001`, icon `🐻`).
  - **Scrooge Grotto** (`scrooge_grotto` collection + archive Sheet): historical observation ledger & retired ("Scrooged") trips.
  - **Star Command:** Firebase Firestore cloud sync (`faretasmic` / `(default)`).
  - **Tronminal** (`tronminal/telemetry`): workspace settings, linked Sheet IDs, Fetch Shield threshold, 3-API monthly counters, and sync timestamps.
  - **Zurgulate:** target fare & cabin surveillance panel.
  - **Brunophesy** & **AeroFlux / AeroCadabra:** predictive oracle & Fauxrecast simulator (Fauxrecast is strictly limited to `🌱 QA Sandbox` Seed route; never archive to Scrooge Grotto).
  - **Tikimetry:** trajectory & Vault Trends charts.
  - **Tracking Modes:** `Lightning Lane` and `Park Hopper`.

## 2. Data Contracts & Pricing Separation
- **Primary Source ($0 / ∞):** G-Agent read-only Google Sheets CSV proxy (`/api/g-agent/fetch`, zero-login):
  - **POOHTRAX (51 cols):** active daily sheet (ID configured in `src/config.ts` / Tronminal)
  - **Scrooge Grotto Archive (52 cols, adds `archived_at`):** archived history sheet (ID configured in `src/config.ts` / Tronminal)
- **3-API Backup Waterfall (only when G-Agent is unavailable or API trips exist):** `1. SerpApi (250/mo)` -> `2. Scrappa (500/mo)` -> `3. Ignav (1,000 one-time)`. Recurring pool: `750/mo`; Fetch Shield default lockout: `700` (`93.3%`).
- **Objective Data vs. Personal Perks (Strict):**
  - Sheets CSVs and Firestore `scrooge_grotto` must remain **100% objective public market data** (`free_bags_count` = fare-included only, `bag_fee` = public airline fee e.g. UA `$40` USD / AC `$49.50` CAD, `fx_to_usd`, `effective_usd_with_1bag`, `rank`, `is_window_lowest`).
  - Personal card bag perks (default: **United Club Card**, 2 free bags on `UA`-operated flights) apply **only in the UI pricing layer** (`src/engine/bagPricing.ts`) across Base / 1 Bag / 2 Bags toggles and must match `operatingCarrierCode` (codeshare-safe, never marketing carrier).
- **Firestore Modeling:** 1 doc per daily pull per trip in `scrooge_grotto` (bundling full travel window matrix + up to 5 carrier candidates/date), 1 doc per active trip in `poohtrax`, 1 settings doc in `tronminal/telemetry`.

## 3. UI & Mission Control Standards
- **Themes & Typography:** 10 Disney Themes (5 Dark + 5 Light + Random). All `.panel-title` headers must use `var(--text-main)` (never muted). Timestamps: `Mon DD, YYYY @ HH:MM:SS TZ` (24-hour military).
- **Dynamic Traffic-Light Ribbon:**
  - When G-Agent is active with 0 API-tracked flights, show **2 centered, evenly spaced lights** (`G-Agent` | `Star Command`) and hide **Flights (`X/Y`)** and **Shield** completely.
  - **G-Agent States:** `🟢 G-Agent Synced` / latest pull timestamp (muted gray); `🟡 G-Agent Checking...` / `Checking Sheet` (yellow); `🟠 G-Agent +X Trax / Sync Me!` / exact check timestamp (all orange `#f97316`, including tooltip CTA & `1. G-Agent:` row; startup check detects new pulls & edited rows); `🔴 G-Agent Offline` / `Click to Retry / CSV` (red).
  - **G-Agent Tooltip Tiers:** `Click to open the G-Agent Sync window!`, blank line, `1. G-Agent: [status] • [latency]ms`, `2. SerpApi: X/250 per month`, `3. Scrappa: X/500 per month`, `4. Ignav (Rainy Day): X/1000` (no `(Sandbox)` or `left one-time` text).
  - **Star Command:** `🟢 Star Command` / last sync timestamp (muted gray); tooltip leads with `To infinity... click to radio Star Command!`, followed by `Star Command (Firestore)`, `POOHTRAX: X POOH(s)`, `Scrooge Grotto: X Scrooged • Y POOH(s) • Z Pull(s)`, and `Tronminal`.
  - **Tooltips & Dropdown:** Theme-aware, non-wrapping in-DOM hover tooltips centered under each light (CTA on line 1, blank line 2, status rows below). POOHTRAX dropdown & Flight Info strip use 2-line layout: Line 1 emerald `🐻 POOH-XXX` pill + trip name; Line 2 travel window range.

## 4. Database & Deployment Safety
- **Firestore Rules:** Stay well under Firestore's 1,000-expression ceiling—never use `Map.diff()` over large nested arrays (`windowDateMatrix`, `topOffers`) on `update`; use `hasAll`/`hasOnly` + explicit immutable-field checks. Lint with `npx eslint firestore.rules` and redeploy after edits.
- **Database Safety:** Never write directly to Firestore from ad-hoc scripts; run read-only audits and let the app execute mutations.