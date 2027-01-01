# Arcane Ledger

![Arcane Ledger hero](app/src/assets/img/empty-roster-banner.webp)

**A 5e-ready campaign workbench for characters, rules, encounters, and table prep.**

Arcane Ledger is a polished, full-stack tabletop companion built around a persistent character
roster, a searchable compendium, and GM tools for preparing and running sessions. It is designed to
feel like a useful artifact at the table: fast enough for live play, detailed enough for character
management, and flexible enough for homebrew-heavy campaigns.

## What It Does

- **Character roster and sheets**: create, manage, duplicate, import, share, and sync characters
  with rich sheet sections for profile, stats, skills, proficiencies, features, feats, companions,
  equipment, spellcasting, and gameplay.
- **Manual stat overrides**: open a stat drawer and choose Overwrite to enable or disable an override.
  Armor Class, Initiative, and Passive Perception accept whole numbers from 0–30; each movement
  speed accepts 0–300 feet; Proficiency Bonus accepts 0–10 and applies throughout proficiency-based
  calculations. Enabled overrides take priority over calculated values and hard-set effects, with
  formulas marked `OVERWRITTEN`. Disabling them restores normal calculation. Overrides are retained
  in saved, exported, and synced sheets.
- **Gameplay tracking**: track hit points, temporary hit points, death saves, rests, resources,
  action economy, feature actions, traits, conditions, reactions, and dice-driven outcomes from one
  play-focused surface.
- **Spellcasting and inventory**: manage prepared spells, slots, rituals, always-prepared spells,
  equipment, containers, currency, attunement, custom items, and class-derived spell behavior.
- **Compendium browsing**: search and inspect spells, items, monsters, classes, species,
  backgrounds, rules, feats, divinities, and other reference material through reusable drawers and
  detail pages.
- **AU and RHW feats**: 40 feats from Arcana Unleashed and Ravenloft: The Horrors Within
  support references, prerequisites, and selection. Their 18 ability-score increases are tracked;
  other benefits remain reference-only. Dark Gifts are Origin feats with a dedicated compendium
  subset filter. The Ravenloft campaign prerequisite is informational.
- **AU backgrounds**: All ten [Arcana Unleashed backgrounds](https://5e.tools/backgrounds.html#agent%20of%20the%20ninth%20quill_au)
  (pp. 21–25) are available in the compendium and character creation. Each grants its origin feat
  and proficiencies, with a choice of starting gear or 50 GP. The feats’ benefits are reference-only.
- **RHW backgrounds**: Haunted One, Investigator, Mist Wanderer, and Spirit Medium are available
  in the compendium and character creation, including their Dark Gift choices and starting
  equipment. They are marked Not Tracked; their granted feats remain reference-only. Data follows
  the [RHW backgrounds on 5e.tools](https://5e.tools/backgrounds.html#haunted%20one_rhw), pp. 26–27.
- **GM tools and prep tray**: build campaigns, organize party groups, prepare encounter templates,
  attach session notes, tune player visibility, and run live encounters with initiative and round
  tracking.
- **Companions and creatures**: create custom companions, inherit monster-backed creatures, inspect
  stat blocks, and reuse the same creature pipeline across sheets, compendium views, and encounter
  tools.

## Architecture

Arcane Ledger is split into two TypeScript projects:

- `app` is the frontend PWA. It owns the player-facing and GM-facing experience: routing,
  character sheets, the compendium, offline-friendly local state, sync status, dice rolling,
  drawers, modals, and responsive UI.
- `server` is the backend API. It handles authenticated accounts, cloud character storage, sharing,
  party groups, campaigns, encounter templates, live encounter state, support feedback, analytics,
  and database-backed reference browsing.

The frontend keeps most sheet behavior derivation-driven: class features, spells, resources,
actions, statuses, companions, and equipment flow from shared codex/runtime modules plus the current
character state. The backend keeps durable account and campaign data in MongoDB and exposes the app's
server-backed workflows under one versioned API surface.

After a successful online session check or login, the app remembers the account on that device.
Reopening offline preserves that account and locally saved character sheets; edits remain local
until connectivity returns. The app retries session verification on reconnect, focus, and periodically
while visible after a failed check. Cloud operations resume after the cookie session is verified.
Temporary signal loss also preserves the signed-in appearance and local edits when the browser still
reports being online. Pending cloud writes retry every 30 seconds while the app is visible and the
browser reports a connection. Responses from an earlier login cannot expire the current session or
replace its data. A deleted/not-found save response detaches the cloud link while preserving the
latest local edits.
Explicit logout (including offline logout) and confirmed session expiry clear the remembered account.
Server-only features still require a connection. Existing installations need to open online once
after this update to remember their account for subsequent offline launches.

Architecture guides:

- [Concurrent Master Chest transactions](docs/master-chest-transactions.md)
- [Visitor activity analytics and historical coverage](docs/analytics-activity.md)

## Tech Stack

- **Frontend**: React, TypeScript, Vite, React Router, Redux Toolkit, React Hook Form, CSS Modules,
  lucide-react, Three.js, `vite-plugin-pwa`, and `vite-plugin-svgr`.
- **Backend**: Node.js, Express, TypeScript, MongoDB, Mongoose, cookie-based auth, rate limiting,
  Helmet, image processing, and structured service/controller layers.
- **Tooling and delivery**: independent npm projects, ESLint, Prettier, Docker, GitHub Actions,
  Ansible, Netlify configuration, and separate Docker builds for the frontend and backend.

## Running Locally

Use Node 22; the backend image processor requires Node 20.9 or newer.

Install and run the frontend:

```bash
cd app
npm install
cp .env.example .env
npm run dev
```

Install and run the backend:

```bash
cd server
npm install
cp .env.example .env
npm run db:docker:up
npm run dev
```

**Local email testing**: set `LOCAL_EMAIL_FILE_PATH=.local-emails.log` in `server/.env` to write verification and password-reset emails to a local file instead of sending them via Resend. This file is ignored by git.

**Google sign-in (optional)**: create a Web OAuth client in Google Cloud with the redirect URI
`http://localhost:3001/api/v1/auth/google/callback`, then set `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` in the untracked `server/.env`. Without them the
"Continue with Google" button shows a "not available" message.

Google sign-in and registration require a Google-verified `@gmail.com` address. Other addresses
use email and password. Returning users are identified by Google's stable subject ID. On first
sign-in, an exact email match (after trimming and lowercasing) links an active, verified Arcane
Ledger account, including an administrator, without changing its password, role, or ID. Unverified
accounts must complete Arcane Ledger email verification first. A different Google identity cannot
replace an existing link. A new Gmail address creates a regular user.

The Express request logger omits query strings. Before deployment, configure the reverse proxy
to omit query strings from callback logs as well. They contain the authorization code and state.

Build each project from its own directory:

```bash
cd app && npm run build
cd server && npm run build
```

The frontend expects `VITE_API_BASE_URL` to point at the backend API root. The backend expects a
MongoDB connection and the environment values shown in `server/.env.example`.

## Staging

A staging environment runs next to production on the same host, behind the same Traefik instance:

- Frontend: `https://stg.arcane-ledger.com` (behind Traefik basic auth)
- Backend: `https://stg.backend.arcane-ledger.com`
- MongoDB: its own container and volume, reachable on port `27018`

Deploy it with the manually triggered GitHub Actions workflows **Build and Deploy Frontend
(Staging)** and **Build and Deploy Backend (Staging)**. The branch selected in "Run workflow" is the
one that gets built. Staging images are pushed under the `stg` tag; production keeps `latest`.

The staging files live in `ansible/*/deploy-stg.yml` and `ansible/*/files-stg/`. The frontend's API
URL and Sentry environment are Docker build arguments set by the staging workflow.

Prerequisites outside this repository:

- Traefik needs a TCP entrypoint named `mongodb-stg` listening on `:27018`, with that port published.
- `ansible/backend/files-stg/` needs vault-encrypted `arcane-ledger-backend.env` and `mongo.env`
  files, using the same vault password as production. Compared with production, at least these
  values must differ: `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`, `MONGODB_URI` (host `mongodb-stg`),
  `JWT_SECRET`, `GOOGLE_REDIRECT_URI`, `SENTRY_ENVIRONMENT`, the `CHARACTER_AVATAR_S3_*` values, and
  the MongoDB root credentials.

## Project Notes

Arcane Ledger is unofficial, free, noncommercial fan software for supporting tabletop play. The
original project source and documentation are licensed under the PolyForm Noncommercial License;
rules text, game terms, third-party data, and third-party assets remain under their own licenses and
source terms.

Read the repository's licensing boundary before reusing material:

- [LICENSE.md](LICENSE.md)
- [NOTICE.md](NOTICE.md)
- [ATTRIBUTIONS.md](ATTRIBUTIONS.md)

This repository is actively maintained as a portfolio centerpiece and a real application. The codebase
prioritizes feature-derived character behavior, reusable interaction surfaces, and practical session
workflows over demo-only scaffolding.

## Tests

Pull requests run lint, test type checks, the non-browser suites (`npm test`), and both production
builds through `.github/workflows/tests.yml`. Run the Playwright suites (`npm run test:e2e` and
`npm run test:updates`) locally when requested for the work under development. See
[the testing guide](docs/testing.md) for setup, coverage, and local failure artifacts.

After `npm --prefix app run build`, run `npm --prefix app run bundle:report` to measure all
compiled JavaScript, gzip JavaScript, CSS, other assets, and the main entry chunk. See the
[September 2026 quality improvements](docs/repo-quality-2026-09-29.md) for the baseline,
measured changes, and verification scope.

The [deep scalability pass](docs/scalability-2026-09-29.md) reports the subsequent runtime,
description, component, and bundle measurements. Use the [feature authoring guide](docs/feature-authoring.md)
when connecting new subclasses or feats to the existing runtime and sheet UI.
