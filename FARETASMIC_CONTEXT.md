# FARETASMIC! Architecture & Rules

## 1. Identity & Branded Nomenclature
- **App:** FARETASMIC! v7 — personal, zero-login, single-workspace flight fare surveillance & predictive oracle dashboard (default home airport: `SFO`).
- **Workspace Partition Key (Canon):** `WORKSPACE_ID = 'faretasmic-primary'` (`workspaceID` doc field) across `src/lib/firebase.ts`, `firestore.rules`, and `firebase-blueprint.json`. Zero Firebase Auth scaffolding and zero personal email strings anywhere in the repo or rules.
- **Stack & Styling:** React 18 + TypeScript + Vite + Express (`server.ts`) + Firebase Firestore. Styled via custom CSS tokens in `src/index.css` (10 Disney themes)—preserve existing CSS architecture; no unsolicited Tailwind rewrites.
- **Terminology:**
  - **POOHTRAX** (`poohtrax` collection + active Sheet): active monitored trips (**POOHs**, IDs `POOH-001`, icon `🐻`).
  - **Hunny(s):** daily fare pull snapshots / observations stored per trip (replaces legacy "Pulls").
  - **TRAX:** individual flight quote rows within each Hunny / Sheet (replaces legacy "Quotes").
  - **Scrooge Grotto** (`scrooge_grotto` collection + archive Sheet): historical Hunny ledger & retired ("Scrooged") trips.
  - **Star Command:** Firebase Firestore cloud sync (`faretasmic` / `(default)`).
  - **Tronminal** (`tronminal/telemetry`): workspace settings, linked Sheet IDs, Fetch Shield threshold, 3-API monthly counters, and sync timestamps.
  - **PeterPlanifest** (`🧚 PeterPlanifest 🧚`): 3-row boarding-pass strip (Row 1: clickable `🐻 POOH-XXX ↗` / purple `🐻 POOH-DEV ↗` Flight Dossier pill + flight name + rename pencil + tracking mode pill; Row 2: `✈️` route + clickable tracked cabin pills synced to `activeCabin` + PAX; Row 3: `📅` sweep window + interactive `🛫` Target Departure [with live countdown chip] & `🛬` Target Return [round-trip/open-jaw only, with trip duration chip], both unset by default and persisted via `plannedDepDate`/`plannedRetDate` using a 10-theme-aware inline mini-calendar that highlights Sweep Window days).
  - **Zurgulate:** target fare & cabin surveillance panel (top-right **2-tap Reset All** button: hidden at defaults, pops in on any change, bright yellow `Reset?` confirmation + `Escape` disarm + toast back to Economy [or lowest tracked cabin], `All Tiers`, `Window`, no fare target, `1 Bag`, `Card Perks ON` without touching PeterPlanifest planned dates; left funnel: Cabin -> cabin-compatible Fare Tier dropdown [`🏷️ All Tiers` / `🚫 No Basic` above divider, then `🎒 Basic` / `🎟️ Standard` / `✨ Extra` / `🔄 Refundable` on Economy or `Standard (Lowest)` / `Refundable (Flexible)` on upper cabins, with inline lowest fares and unobserved tiers muted & locked except on `🌱 QA Sandbox`] -> `WINDOW DATE(S)` analytics filter with `Pick Best 📌` & `🛫` shortcuts; right: `$` target input with smart 1-tap `×` clear / `↵` commit swap + `🎯 10th%`/`🎯 25th%` anchors; Bag/Card Perks strip; 2-row gauge header pills [Row 1: Window/Hunnys/Currency; Row 2: non-traffic-light icy-cyan Cabin + Tier], dynamic `🚫 No Basic` sweep verdict pill [`👑 Standard holds the crown! 👑` vs upset callout], `--zurg-target`-bordered target delta pill, and interactive Gaussian KDE distribution curve shaded by real `P25`/`P75` quartiles with double-click target setting, cyan `🛫` Target Departure pin inside the full-window distribution, and hover scrub proximity yield for top pins).
  - **Brunophesy** & **AeroFlux / AeroCadabra:** predictive oracle & Fauxrecast simulator (Fauxrecast is strictly limited to `🌱 QA Sandbox` Seed route; never archive to Scrooge Grotto).
  - **Tikimetry:** trajectory & Vault Trends charts (dynamic `X-Day TIKIMETRY` linked to active travel window; Cabin Vibe emojis `💺`/`🛋️`/`🥂`/`👑` with untracked cabins muted & locked except on `🌱 QA Sandbox`).
  - **Tracking Modes:** `Lightning Lane` and `Park Hopper`.

## 2. Data Contracts & Pricing Separation
- **Primary Source ($0 / ∞):** G-Agent read-only Google Sheets CSV proxy (`/api/g-agent/fetch`, zero-login):
  - **POOHTRAX (52 cols, incl. `fare_tier`):** active daily sheet (ID configured in `src/config.ts` / Tronminal)
  - **Scrooge Grotto Archive (53 cols, adds `archived_at`):** archived history sheet (ID configured in `src/config.ts` / Tronminal)
- **3-API Backup Waterfall (`/api/waterfall/*`, only when G-Agent is unavailable or API trips exist):** `1. SerpApi (250/mo)` -> `2. Scrappa (500/mo)` -> `3. Ignav (1,000 one-time)`. Recurring pool: `750/mo`; Fetch Shield default lockout: `700` (`93.3%`).
- **Objective Data vs. Personal Perks (Strict):**
  - Sheets CSVs and Firestore `scrooge_grotto` must remain **100% objective public market data** (`free_bags_count` = fare-included only, `bag_fee` = public airline fee e.g. UA `$40` USD / AC `$49.50` CAD, `fx_to_usd` / `fxToUsd`, `effective_usd_with_1bag`, `fare_class`, `fare_tier`, `carry_on_included`, `rank`, `is_window_lowest`).
  - Personal card bag perks (default: **United Club Card**, 2 free bags on `UA`-operated flights) apply **only in the UI pricing layer** (`src/engine/bagPricing.ts`) across Base / 1 Bag / 2 Bags toggles and must match `operatingCarrierCode` (codeshare-safe, never marketing carrier).
- **Firestore Modeling:** 1 doc per daily Hunny per trip in `scrooge_grotto` (bundling full travel window matrix + up to 20 carrier/sub-class candidates/date), 1 doc per active trip in `poohtrax`, 1 settings doc in `tronminal/telemetry`.

## 3. UI & Mission Control Standards
- **Themes & Typography:** 10 Disney Themes (5 Dark + 5 Light + Random). All `.panel-title` headers must use `var(--text-main)` (never muted). Timestamps: `Mon DD, YYYY @ HH:MM:SS TZ` (24-hour military).
- **Dynamic Traffic-Light Ribbon:**
  - When G-Agent is active with 0 API-tracked flights, show **2 centered, evenly spaced lights** (`G-Agent` | `Star Command`) and hide **Flights (`X/Y`)** and **Shield** completely.
  - **G-Agent States:** `🟢 G-Agent Synced` / latest Hunny timestamp (muted gray); `🟡 G-Agent Checking...` / `Checking Sheet` (yellow); `🟠 G-Agent +X TRAX (current/sheet)` (or `G-Agent X Edit(s) (current/sheet)` on zero-row-delta edits) / exact check timestamp (all orange `#f97316`, including tooltip CTA & `1. G-Agent:` row; startup check detects new Hunnys & edited rows); `🔴 G-Agent Offline` / `Click to Retry / CSV` (red).
  - **G-Agent Tooltip Tiers:** `Click to open the G-Agent Sync window!`, blank line, `1. G-Agent: [status] • [latency]ms`, `2. SerpApi: X/250 per month`, `3. Scrappa: X/500 per month`, `4. Ignav (Rainy Day): X/1000` (no `(Sandbox)` or `left one-time` text).
  - **Star Command:** `🟢 Star Command` / last sync timestamp (muted gray); tooltip leads with `To infinity... click to radio Star Command!`, followed by `Star Command (Firestore)`, `POOHTRAX: X POOH(s) • Y Hunny(s) • Z TRAX`, `Scrooge Grotto: X Scrooged • Y Hunny(s) • Z TRAX`, and `Tronminal`.
  - **Tooltips & Dropdown:** Theme-aware, non-wrapping in-DOM hover tooltips centered under each light (CTA on line 1, blank line 2, status rows below). POOHTRAX dropdown uses `Escape`-closable 2-line layout with disabled `🐻 Select Route 🐻` header (Line 1: emerald `🐻 POOH-XXX` or purple `🐻 POOH-DEV` pill + trip name; Line 2: quick-glance glowing `🎯 $XXX HIT` or neutral `$XXX` fare pill + `📅` travel window pill).

## 4. Database & Deployment Safety
- **Firestore Rules:** Strictly lock all reads/writes to immutable `workspaceID == 'faretasmic-primary'`. Stay well under Firestore's 1,000-expression ceiling—never use `Map.diff()` over large nested arrays (`windowDateMatrix`, `topOffers`) on `update`; use concise `okOptStr` helpers + `hasAll`/`hasOnly` + explicit immutable-field checks. Lint with `npx eslint firestore.rules` and redeploy via `DeployRules` after edits.
- **Database Safety:** Never write directly to Firestore from ad-hoc scripts; run read-only audits and let the app execute mutations.