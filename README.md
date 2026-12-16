<div align="center">

# RasenBürosport Leipzig API

**The Backend Powering Office Kicker Legends**

![Version](https://img.shields.io/badge/version-v2.3.0-blue)

Fastify 5 REST API with Claude AI integration, Firebase authentication, Cloud SQL Postgres, and a comprehensive stats engine for tracking foosball matches.

---

[API Endpoints](#api-endpoints) · [AI Features](#-ai-features) · [Stats Engine](#-stats-engine) · [Authentication](#-authentication) · [Database](#-database) · [Getting Started](#-getting-started)

---

</div>

## What Is This?

The RasenBürosport Leipzig API is the backend service (Playmaker) that powers the [RasenBürosport Leipzig App](https://github.com/juniordev4life/rasenbuerosport-leipzig-app). It handles everything from user authentication and game recording to AI-powered match reports, predictions, and a full-featured statistics engine with 15 unlockable badges.

---

## Architecture

```
Client Request
  → Fastify Route (auto-loaded from src/api/routes/)
    → Authentication Middleware (Firebase ID token)
    → JSON Schema Validation (params, query, body)
    → Controller (request/response handling)
      → Service (business logic)
        → Cloud SQL Postgres (pg) / Claude API
    → Standardized JSON Response
```

In production, Cloud Run reaches Cloud SQL via the built-in Cloud SQL connector. Locally, the Cloud SQL Auth Proxy (or a Docker Postgres with a snapshot — see below) provides the same `DATABASE_URL` interface.

The API follows a strict **layered architecture** — Routes define endpoints, Controllers handle HTTP concerns, and Services contain all business logic and data access.

---

## Tech Stack

| Component | Technology | Version |
|-----------|-----------|---------|
| **Framework** | Fastify | 5.7 |
| **Runtime** | Node.js | >= 26.0 |
| **Language** | JavaScript (ES Modules) | — |
| **Database** | Google Cloud SQL (PostgreSQL 16) via `pg` | 8.x |
| **Auth** | Firebase Authentication (Admin SDK verifies ID tokens) | 13.x |
| **Hosting** | Google Cloud Run (API), Firebase Hosting (Frontend) | — |
| **AI Model** | Claude Sonnet 5.5 (`claude-sonnet-5-5`, Anthropic) | — |
| **AI Vision** | Claude Vision API | — |
| **Security** | Helmet, CORS, Rate Limiting | — |
| **Validation** | JSON Schema (Fastify built-in) | — |
| **Logging** | Pino (structured JSON) | — |
| **Linting** | Biome | 2.4 |
| **Testing** | Vitest | 4.0 |

---

## API Endpoints

### Overview

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `GET` | `/health` | — | Health check |
| `GET` | `/api/v1/auth/me` | Bearer | Get current user profile (`needsSetup: true` on first sign-in) |
| `PATCH` | `/api/v1/auth/profile` | Bearer | Create or update the current user's profile (`avatar_url`: own Storage upload or Google photo only) |
| `GET` | `/api/v1/games` | Bearer | Get user's game history |
| `POST` | `/api/v1/games` | Bearer | Create a new game. Optional `joker: { side, player_id }` (underdog joker, the whole match counts double in the rating): a rejected joker answers 422 `Joker not allowed` and saves nothing |
| `POST` | `/api/v1/games/odds` | Bearer | Win chance before kick-off for `{ home: [ids], away: [ids] }` (0-5 ids per side) plus the underdog-joker offer: `rated`, `mode`, `chance`, `joker { threshold, weeklyLimit, week, side, remaining, preview }`. Computed by the League-ELO v2 engine; `rated: false` (nulls) for line-ups it does not rate |
| `GET` | `/api/v1/games/recent` | Bearer | Global activity feed |
| `GET` | `/api/v1/games/:gameId` | Bearer | Get game details (every game response carries `joker_side` and `joker_player_id`, `null` without a joker) |
| `DELETE` | `/api/v1/games/:gameId` | Bearer + admin | Delete a game (its `game_players` rows cascade) |
| `PATCH` | `/api/v1/games/:gameId/goals` | Bearer (players of the game, admins) | Correct scorer and assist of saved goals (`{ goals: [{ index, scored_by?, assist_by? }] }`, `null` clears); re-rates the game |
| `POST` | `/api/v1/games/:gameId/match-stats` | Bearer | Extract stats from an EA FC post-match screenshot |
| `DELETE` | `/api/v1/games/:gameId/match-stats` | Bearer + admin | Remove match stats (re-rates the game: reported red cards are a League-ELO v2 input) |
| `POST` | `/api/v1/games/:gameId/match-report` | Bearer | Generate reporter-style AI match report (Buschmann/Reif tone) |
| `POST` | `/api/v1/games/:gameId/match-report/audio` | Bearer | Render the report as mp3 via ElevenLabs TTS (cached on Firebase Storage) |
| `POST` | `/api/v1/games/prediction` | Bearer | Generate AI match prediction |
| `PATCH` | `/api/v1/games/:gameId` | Agent, or Bearer for `joker: null` | Office agent / highlight pipeline reports `video_status` (+ optional `highlight_url`). With a Bearer token, `{ "joker": null }` removes the joker (players of the game and admins) and re-rates; a joker cannot be set afterwards |
| `GET` | `/api/v1/recording/next` | Agent | Office agent polls the next recording command (`start` / `stop` / `idle`) |
| `POST` | `/api/v1/recording/command` | Bearer | App sets the next command — `start` on kickoff (provisional recording id), `stop` after saving (real game id), `abort` on cancel |
| `POST` | `/api/v1/recording/report` | Agent | Office agent reports capture state (`recording` / `failed` / `stopped` / `aborted`) for the provisional recording id |
| `GET` | `/api/v1/recording/status` | Bearer | App polls the agent-reported capture state for its recording id during the live step |
| `GET` | `/api/v1/recording/timeline` | Agent | Office agent fetches a game's tap timeline + lineup for the highlight pipeline's anchor mode |
| `POST` | `/api/v1/recording/finalize` | Agent | Pipeline delivers the vision-extracted timeline for a PENDING game — writes score (plus `result_type` / `penalty_shootout` when a shootout was detected), runs deferred ELO/push |
| `POST` | `/api/v1/recording/stats` | Agent | Pipeline submits stats-screen URLs pulled from the recording; reuses the Claude-Vision extraction |
| `GET` | `/api/v1/leaderboard` | — | Get leaderboard standings |
| `GET` | `/api/v1/players` | Bearer | All player profiles, alphabetical, each with `games_played` (the new-game lobby sorts by it) |
| `GET` | `/api/v1/stats` | Bearer | Get comprehensive user stats |
| `GET` | `/api/v1/stats/:playerId` | Bearer | Head-to-head vs specific player |
| `GET` | `/api/v1/compare/:player1Id/:player2Id` | Bearer | Compare two players |
| `GET` | `/api/v1/duos` | Bearer | List teammate duos |
| `GET` | `/api/v1/duos/:player1Id/:player2Id` | Bearer | Detail for a specific duo |
| `GET` | `/api/v1/seasons` | — | League seasons (EA FC editions, e.g. `fc27` open, `fc26` closed), newest first |
| `GET` | `/api/v1/seasons/:seasonId/rating` | Bearer | Skill rating of a season (`:seasonId` = `fc26` \| `fc27` \| `current`): League-ELO v2 players and duos with ≥ 5 games in that season (`season.ranking_min_games`), start/end rating, week and form deltas; closed seasons rank players with ≥ 30 games first |
| `GET` | `/api/v1/seasons/:seasonId/awards` | Bearer | Season awards (after the recap was generated) |
| `GET` | `/api/v1/seasons/:seasonId/recap/me` | Bearer | The viewer's season recap ("Rückblick"), `null` when there is none |
| `POST` | `/api/v1/seasons/:seasonId/recap/generate` | Scheduler | Generate every player's recap + awards (`?skip_ai=true` skips the AI summaries) |
| `POST` | `/api/v1/seasons/:seasonId/recap/notify` | Scheduler | Push "Dein Rückblick ist fertig" once per season (`?only_user=<uid>` = test send, not counted) |
| `POST` | `/api/v1/seasons/:seasonId/talkrunde/generate` | Scheduler | Season special of the talk show: write the script |
| `POST` | `/api/v1/seasons/:seasonId/talkrunde/audio` | Scheduler | Season special: render the stored script with ElevenLabs |
| `GET` | `/api/v1/seasons/archive` | — | Calendar-quarter archive (legacy stats view) |
| `GET` | `/api/v1/teams` | Bearer | Get all available teams |
| `GET` | `/api/v1/wrapped` | Bearer | List user's weekly wrapped entries |
| `GET` | `/api/v1/wrapped/latest` | Bearer | Latest weekly wrapped (totals, highlights, embedded talkrunde status) |
| `GET` | `/api/v1/wrapped/:weekStart` | Bearer | Deep-link to a specific week (YYYY-MM-DD, Monday of the target week) |
| `POST` | `/api/v1/wrapped/generate` | Scheduler | Trigger weekly wrapped generation (Cloud Scheduler only) |
| `POST` | `/api/v1/talkshow/generate` | Scheduler | Generate weekly talkshow episode — Claude script + multi-speaker ElevenLabs mp3 (Cloud Scheduler only) |
| `GET` | `/api/v1/talkshow/latest` | Bearer | Latest persisted talkshow episode (week, audio URL, turn count, summary) — feeds the dashboard Talkrunde card |
| `POST` | `/api/v1/talkshow/_preview` | Bearer + admin | Debug: regenerate the drehbuch via Claude for the current week (or the week of `reference`). Persists by default, replacing the episode and clearing its `audio_url`; `persist: false` is a dry run |
| `POST` | `/api/v1/talkshow/audio` | Bearer + admin | Render the ElevenLabs mp3 for a persisted episode (idempotent — returns the cached `audio_url` if already rendered) |
| `POST` | `/api/v1/feedback` | Bearer | Submit in-app feedback (general → email via Resend, bug/feature → GitHub issue) |
| `GET` | `/api/v1/players/:playerId/trophies` | Bearer | Player trophy room — all 64 trophies with unlocked-state, progress on threshold trophies, hidden trophies masked until unlocked |

> User registration and login happen client-side via Firebase Authentication in the frontend. The API never issues credentials — it only verifies Firebase ID tokens supplied as `Authorization: Bearer <id-token>`.

[Full API Documentation →](docs/features/API_ENDPOINTS.md)

---

## AI Features

Three AI features powered by **Claude Sonnet 5.5** make RasenBürosport unique:

### 1. FC26 Stats Extraction (Vision)

Upload a screenshot of FC26's post-match statistics screen. **Claude Vision** analyzes the image and automatically extracts all 18 stat categories — from possession and xG to yellow cards and dribbling success rate. Works with German and English game language.

### 2. Match Prediction

When players and teams are selected in the game wizard, the API generates a pre-match prediction based on career statistics, H2H records, current form, and xG efficiency. The prediction is entertaining, data-driven, and includes a score estimate.

### 3. Match Report (Multi-Reporter)

After a game with FC26 statistics, the API generates a German-language **reporter-style** match commentary (60–90 words). The text is narrated by one of three reporter personas — **Der Klassiker** (Buschmann/Reif tone), **Der Analyst** (data-driven, precise) or **Der Euphoriker** (energetic, spectacular) — picked per match by `selectReporter()` (`src/api/utils/selectReporter.utils.js`).

Selection pipeline:
1. **Hard rules** — comeback / hattrick → Euphoriker; clear win without drama → Analyst; early red card → Klassiker.
2. **Drama-weighted random** — fallback uses per-drama-level probability tables.
3. **Anti-repetition** — if the last two reports were narrated by the same persona, that persona's weight is divided by four.

The chosen persona drives both the prompt (`buildReporterPrompt(reporterId)` injects a persona-specific block and one-shot example into the shared scaffold) and the TTS voice. The selected `reporter_id` is persisted on the game row. Re-generating the report invalidates the cached audio so it can be re-rendered with the new persona's voice.

### 4. Audio Match Report

`POST /api/v1/games/:gameId/match-report/audio` renders the reporter text to an mp3 via **ElevenLabs v3** (model `eleven_v3`). Voice ID and tuning (`stability`, `similarity_boost`, `style`) are persona-specific (see `src/constants/reporters.constants.js`); persona voice IDs live in `ELEVENLABS_VOICE_ID_KLASSIKER` / `_ANALYST` / `_EUPHORIKER` with a fallback to the shared `ELEVENLABS_VOICE_ID`. A pronunciation map (`src/constants/playerPronunciation.constants.js`) rewrites tricky usernames before TTS. The mp3 is uploaded to Firebase Storage (`match-reports/<gameId>.mp3`), made public, and the URL is cached on the game row — subsequent calls skip the TTS roundtrip.

[Full AI Documentation →](docs/features/AI_FEATURES.md)

---

## Stats Engine

The stats engine computes comprehensive player analytics from game data:

### Career Statistics

| Metric | Description |
|--------|-------------|
| **Win Rate** | Overall win percentage |
| **Mode Split** | Separate 1v1 and 2v2 records |
| **Current Streak** | Active win/loss streak (draws don't break) |
| **Favorite Opponent** | Most frequent opponent |
| **Best Teammate** | Highest win rate partner (min. 2 games) |
| **Favorite Team** | Most selected team |

### Career Match Stats (FC26)

Aggregated averages from all games with uploaded FC26 data:

| Metric | Example |
|--------|---------|
| **Avg Possession** | 54% |
| **Avg Pass Accuracy** | 88% |
| **xG Efficiency** | 1.08x |
| **Avg Duel Win Rate** | 59% |

### 15 Unlockable Badges

| Badge | Name | Condition |
|-------|------|-----------|
| 🎯 | Tiki-Taka | Avg pass accuracy > 85% (min 3 games) |
| 🧲 | Ball Magnet | Avg possession > 55% (min 3 games) |
| ⚡ | Counter King | Win with < 40% possession |
| 🔫 | xG Killer | xG efficiency > 1.3 (min 5 games) |
| 💪 | Duel Monster | Avg duel win rate > 60% (min 3 games) |
| 💎 | Perfectionist | 100% pass accuracy in one game |
| 🎉 | Goal Fest | 5+ goals in a single game |
| 🛡️ | Clean Sheet | Win without conceding |
| 🏹 | David vs Goliath | Win with < 30% possession |
| 🤝 | Fair Play | 10+ games without yellow card |
| 👶 | Debutant | First game played |
| ⭐ | Regular | 25+ games played |
| 👑 | Club Legend | 100+ games played |
| ⚽ | Top Scorer | 50+ career goals |
| 🔥 | Streak Master | 5+ win streak (historical) |

[Full Stats & Badges Documentation →](docs/features/STATS_ENGINE.md)

---

## Authentication

The API uses **Firebase Authentication** with ID-token verification:

1. The frontend signs in via Firebase Auth (Google Sign-In) and obtains a Firebase ID token
2. Each API request sends the token as `Authorization: Bearer <id-token>`
3. The `requireAuth` middleware verifies the token via the **Firebase Admin SDK** (`getFirebaseAuth().verifyIdToken`)
4. It admits only **verified `@redbulls.com` accounts**: `email_verified` must be true and the address must end in `@` + `ALLOWED_EMAIL_DOMAIN` (`src/constants/auth.constants.js`). Every other account gets a 403
5. The decoded user (`uid`, `email`) is attached to `request.user`. The middleware does not load the `profiles` row; routes that need the role use `requireAdmin`, which reads `profiles.role` itself

**Rejections are generic.**
- A token that fails verification gets 401 `Invalid or expired token` with `error: ["Token verification failed"]`. The reason is logged server-side only.
- Every account outside the gate (foreign domain, unverified address, no email) gets the same 403 body with the message `User not authorized`. The app matches on that exact message and signs the user out, so keep it stable.

Because the gate sits in `requireAuth`, it covers every Bearer route. That includes `PATCH /api/v1/auth/profile`, so an outside account can no longer create a profile. `GET /api/v1/auth/me` answers an admitted account that has no profile yet with `needsSetup: true`.

**Avatar URLs:** `PATCH /api/v1/auth/profile` accepts `avatar_url` only as
- the user's own upload in the project's Storage bucket (`https://firebasestorage.googleapis.com/v0/b/<FIREBASE_STORAGE_BUCKET>/o/avatars%2F<uid>%2F…`), or
- a Google account photo (`https://lh3.googleusercontent.com/…`).

Anything else gets a 400, so nobody can make every viewer's browser load an image from a host of their choosing. `null` leaves the avatar unchanged.

**Credentials**

- **Cloud Run (prod):** Application Default Credentials — the runtime service account is granted Firebase Admin permissions
- **Local dev:** `gcloud auth application-default login` is sufficient — no service account JSON needed. As a fallback, set `GOOGLE_APPLICATION_CREDENTIALS=./service-account.json`
- The `FIREBASE_PROJECT_ID` env var pins the project the Admin SDK validates tokens against

**Public endpoints:** `/health`, `/api/v1/leaderboard`, `/api/v1/seasons*`. Everything else requires a Bearer token. The internal `/api/v1/wrapped/generate` and `/api/v1/talkshow/generate` endpoints use a separate scheduler-secret middleware for Cloud Scheduler.

**Admin endpoints:** `DELETE /api/v1/games/:gameId`, `POST /api/v1/talkshow/_preview` and `POST /api/v1/talkshow/audio` run `requireAdmin` after `requireAuth`. It reads the caller's `profiles.role` and answers 403 `Admin access required` unless the role is `admin`. The two talkshow routes are operator tools: they spend Claude and ElevenLabs credits, and a persisting `_preview` replaces a week's episode. The app only reads `GET /api/v1/talkshow/latest`; the weekly episode comes from the scheduler route.

**Agent endpoints:** `GET /api/v1/recording/next`, `POST /api/v1/recording/report`, `GET /api/v1/recording/timeline` and `PATCH /api/v1/games/:gameId` (video fields; `{ "joker": null }` is the one exception and takes a user Bearer token instead) authenticate via the `X-Agent-Secret` header (`AGENT_SECRET` env var, `requireAgentSecret` middleware) — machine auth for the office recording agent (`rasenbuerosport-leipzig-capture`), same pattern as the scheduler secret. The flow: the app POSTs `start` to `/v1/recording/command` on kickoff with a client-generated provisional recording id (the game row does not exist until after the final whistle), the agent polls `/v1/recording/next` and records; after saving, the app POSTs `stop` with the real game id, and the agent runs the highlight pipeline (extract goals → cut a reel → upload it public to Storage) and PATCHes `video_status` onto the game row: `processing` while the reel builds, then `ready` + `highlight_url` (or `failed`). The app renders `highlight_url` straight from the game response (`<video>`), polling while `processing` — no file lookups. A leftover `start` older than 3 h is served as `idle` (stale-start guard).

**Zero-tracking flow (pending games):** When nobody taps goals during a match, the app saves the game as `pending: true` (0:0, empty timeline) — `createGame` then skips ELO, profile-cache invalidation and the match push. The capture pipeline extracts the real timeline from the recording (events screen via Claude Vision), POSTs it to `/v1/recording/finalize`, which writes score + timeline, flips `pending` off and runs the deferred scoring tail. A non-pending game is refused with 409 so ELO can never apply twice. The pipeline can also submit the stats screens it finds in the recording via `/v1/recording/stats` — same extraction + merge as the manual screenshot upload, which unlocks the match report exactly the same way.

A detected shootout travels **with** the finalize call, not on the later `video_status` PATCH. Finalize is where the deferred ELO runs, and the engine needs to know the match was decided — reported afterwards it arrives too late and the shootout win is rated as a draw, i.e. zero. The PATCH still accepts the same fields (COALESCE, idempotent) so a non-pending game whose shootout is only detected in the video still gets it recorded.

**Recording status back-channel:** `recording_command` is one-way (app → agent), so a second single-row slot, `recording_status`, carries the reverse direction (agent → app). The agent POSTs `/v1/recording/report` with the provisional recording id and a state — `recording` once ffmpeg is confirmed alive, `failed` if it died on launch, `stopped`/`aborted` when capture ends. The app polls `GET /v1/recording/status?recording_id=…` during the live step: on `failed` (or its own timeout, when the agent is offline and never reports) it shows an error dialog offering retry or play-without-recording. `abort` (vs. `stop`) tells the agent to stop ffmpeg and **delete** the file — sent when the user backs out of the live step or dismisses the error dialog; the recording is discarded, not linked to a game.

A reported `failed`/`aborted` capture is also carried onto the **game row**, not just the status slot: `reportRecordingStatus` sets `video_status = 'failed'` on any game with that `recording_id` whose status is still empty, and `createGame` adopts the failure for a game created *after* the report (the usual case — ffmpeg dying on launch is reported before the game row exists, so there is nothing to update at that moment). Without this the game keeps `video_status = NULL`, and the app blocks the match report indefinitely: its game detail page treats "`recording_id` set + status neither `ready` nor `failed`" as "pipeline still running" and shows a preparing spinner. That happened to six games in August 2026 when a full disk made ffmpeg die instantly on every start.

[Full Auth Documentation →](docs/features/AUTHENTICATION.md)

---

## Database

### Google Cloud SQL (PostgreSQL 16)

| Table | Purpose |
|-------|---------|
| **profiles** | User profiles (username, avatar, role) — `id` matches the Firebase Auth `uid` |
| **games** | Match records with scores, timelines, stats |
| **game_players** | Links players to games with team assignment |
| **teams** | ~633 real football clubs from 25 European leagues |
| **weekly_wrapped** | Generated weekly recap snapshots |

Key features: JSONB columns for match stats and score timelines, foreign-key relationships, indexes on hot query paths. Authorization is enforced in the API layer (no Postgres RLS — auth flows through the Firebase token + `profiles.role`).

**Connectivity**

- **Cloud Run:** uses the Cloud SQL connector (`/cloudsql/<INSTANCE>` Unix socket) — `pg` reads `DATABASE_URL`
- **Local dev:** Cloud SQL Auth Proxy on `127.0.0.1:5433`, or a local Docker Postgres seeded from a PROD snapshot (recommended — see *Local Development with a PROD Snapshot* below)

[Full Database Documentation →](docs/features/DATABASE.md)

---

## Supported Leagues

The app includes ~400 real football clubs from **25 European top leagues** (curated from Transfermarkt):

| # | Country | League | Teams |
|---|---------|--------|-------|
| 1 | England | Premier League | 20 |
| 2 | Spain | La Liga | 20 |
| 3 | Italy | Serie A | 20 |
| 4 | Germany | Bundesliga | 18 |
| 5 | France | Ligue 1 | 18 |
| 6 | Portugal | Liga Portugal | 18 |
| 7 | Netherlands | Eredivisie | 18 |
| 8 | Turkey | Süper Lig | 18 |
| 9 | Poland | Ekstraklasa | 18 |
| 10 | Belgium | Jupiler Pro League | 16 |
| 11 | Russia | Premier Liga | 16 |
| 12 | Ukraine | Premier Liga | 16 |
| 13 | Czech Republic | Chance Liga | 16 |
| 14 | Norway | Eliteserien | 16 |
| 15 | Serbia | Super Liga | 16 |
| 16 | Romania | Superliga | 16 |
| 17 | Sweden | Allsvenskan | 16 |
| 18 | Bulgaria | efbet Liga | 16 |
| 19 | Greece | Super League 1 | 14 |
| 20 | Israel | Ligat ha'Al | 14 |
| 21 | Denmark | Superliga | 12 |
| 22 | Scotland | Premiership | 12 |
| 23 | Austria | Bundesliga | 12 |
| 24 | Switzerland | Super League | 12 |
| 25 | Croatia | SuperSport HNL | 10 |

### Updating Teams

Team data is sourced from SoFIFA (FC27 ratings, roster of 17.09.2026) and refreshed with a single command:

```bash
npm run db:proxy                                          # terminal 1, keep it open
bash scripts/with-prod-db.sh npm run teams:update         # terminal 2
```

This runs the three-stage pipeline in order:

1. `scripts/parse-sofifa-leagues.js` — parses the saved SoFIFA league pages in `ligen/` and regenerates `scripts/scraped-teams.json`. The parsing itself lives in `scripts/lib/sofifaParser.utils.js` (unit-tested in `tests/scripts/`).
2. `scripts/import-teams.js` — writes every team to Cloud SQL in one all-or-nothing transaction. See *How teams are matched* below. This step writes SoFIFA-CDN logo URLs.
3. `scripts/update-logo-urls.js` — rewrites `logo_url` from the SoFIFA CDN back to the Firebase Storage bucket, so logos stay self-hosted. Bundling this in means the re-hosting can't be forgotten.

`DATABASE_URL` is required and checked **up front** — a missing connection string aborts before any parsing. `scripts/with-prod-db.sh` sets it to PROD through the Cloud SQL Auth Proxy; without the wrapper, `.env` points at your local Docker Postgres (port 5434). Each step is transactional; a non-zero exit aborts the run before the next step.

**Saving the league pages.** Each league is `https://sofifa.com/league/<id>` — pin the roster with `?r=<roster>` (FC27, 17.09.2026: `r=270002`). Save the page source as `ligen/liga <id>.html`; the older RTF copies (`liga <id>.rtf`) still parse. SoFIFA and its image CDN sit behind Cloudflare, so `curl`/`fetch` from a script gets a 403 — save the pages from a normal browser. The parser refuses to write any output when a league yields no teams (that is what a SoFIFA markup change looks like), and when the same league id is saved twice. The FC 26 RTF files are archived in `ligen/fc26/`.

**How teams are matched.** `import-teams.js` matches on `sofifa_id` first and **keeps the existing name**: games store team names as text (`game_players.team_name`, `games.home_team_name` / `away_team_name`), so renaming a team would orphan its history and crest — and SoFIFA does rename clubs between editions (FC27: "Arsenal" → "Arsenal FC", "Inter" → "Inter Milan"). Ratings, stars, league, country and logo are refreshed. A team without a `sofifa_id` match falls back to its name (and adopts the id); anything else is inserted. UUIDs are always preserved, and teams missing from the scrape are left unchanged, never deleted. Preview a run with `bash scripts/with-prod-db.sh node scripts/import-teams.js --dry-run` — it executes everything, prints what was updated, inserted and kept, then rolls back.

**League names.** Since FC27, SoFIFA titles carry sponsored names ("Serie A Enilive", "Sky Bet Championship"). The app's league filter groups by `teams.league_name`, so `LEAGUE_NAMES` in `scripts/lib/sofifaParser.utils.js` pins the established name per SoFIFA league id; only a league missing there uses the SoFIFA title.

**Logos.** `update-logo-urls.js` only points a team at `team-logos/<cdnId>.png` when that object exists in the bucket. A brand-new club — or one whose crest got a new CDN id (FC27: Bayer 04 Leverkusen, Juventus) — keeps its SoFIFA CDN URL and is listed as missing; upload the logo to `team-logos/` and re-run the script.

> `migrations/migrate-teams.js` is the original one-off bootstrap (CSV-based, `DELETE FROM teams` first, then downloads + uploads logos). It is **destructive** — do not use it for incremental updates.

---

## Correcting a Recorded Match

Swapping a player in an already-recorded game is not a one-row update. The player id is denormalized into the game's JSONB blobs, and it is spelled differently in each:

| Location | Fields |
|----------|--------|
| `game_players` | `player_id` |
| `score_timeline` → goal | `scored_by`, `assist_by` |
| `score_timeline` → `red_card` / `card` | `player_id` |
| `score_timeline` → `penalty_missed` | `shooter_id`, `keeper_id` |
| `penalty_shootout.shots[]` | `shooter_id`, `keeper_id`, **`elo_deltas` keys** |
| `games.elo_snapshot` | player-keyed (rebuilt by the recompute) |

The `elo_deltas` keys are the trap. Swap only the lineup row and a replay hands the shootout deltas straight back to the player who was just removed — silently undoing the correction.

`scripts/swap-game-player.js` rewrites all of them in one transaction:

```bash
npm run game:swap-player -- --game=<uuid> --from=Hendrik --to=Alex --dry-run
npm run game:swap-player -- --game=<uuid> --from=Hendrik --to=Alex --apply --backup
```

`--from` and `--to` accept a profile id or a username (case-insensitive, ambiguity is an error). The script also clears `elo_snapshot` (rebuilt by the League-ELO v2 replay it runs after the commit), nulls `profile_cache` for both players, and clears `match_report` plus its audio — the report narrates the old lineup by name, so leaving it would display a stale, wrong text. Keep it with `--keep-report`. Regenerate afterwards with `POST /api/v1/games/<id>/match-report`.

Left alone on purpose: `match_stats` (team-level counts), the pass networks (jersey numbers), `reporter_id` (AI persona), `created_by` (who recorded it), and `game_players.rating` (the slot's performance rating, carried over).

Two players who **both** already played cannot be swapped this way — `UNIQUE(game_id, player_id)` forbids it, and exchanging their teams is a different operation. The script refuses with that explanation rather than failing on the constraint.

Roll back by running the same command with `--from` and `--to` reversed.

**Full runbook for a lineup correction:**

1. `npm run game:swap-player -- --game=… --from=… --to=… --dry-run` — check the change set
2. Same command with `--apply --backup`
3. Nothing to do for the ratings: the swap script replays League-ELO v2 after its commit (see below)
4. `POST /api/v1/games/<id>/match-report` — regenerate the report
5. Fix trophies by hand if the match unlocked any (see below)

---

## League-ELO v2

Ratings follow the league's rulebook "EAFC Liga-Elo" (α-weighted duos, a learned handicap H for the duo side in 1v2, goal-difference factor, capped side bonus and contribution shift, shootout damping, strict zero-sum with a +1 minimum win, repetition damping for the same line-up within a Berlin ISO week, a parallel duo rating). The engine lives in `src/api/services/elo/leagueEloV2*.services.js`.

**Ratings are a pure function of the games.** After every write to a game — create, finalize, the agent's video/shootout PATCH, a stats upload, a delete, `scripts/swap-game-player.js` — the API replays all finished games in `played_at, id` order (`recomputeLeagueElo` in `leagueEloV2Persistence.services.js`). Handicap, repetition factor and zero-sum depend on the complete order, so there is no incremental update. The replay:

- runs after the game write is committed and never fails the request — a failed replay is logged and repaired by the next write;
- is serialized with `pg_advisory_xact_lock` (taken first, READ COMMITTED) and writes only the rows that changed (`games.elo_snapshot`, the rating columns of `profiles`, `season_elo_standings`);
- checks the invariants on the stored data before commit: every game sums to zero, winners get at least +1, all ratings sum to 1500 × rated players;
- keeps the snapshot shape the readers know (`teamA` = home, `teamB` = away, `playerId`, `ratingBefore`, `ratingAfter`, `delta`, `contribution`) with `version: "v2.0"` and the v2 details in `breakdown`/`matchMeta`.

Not rated: pending games, games with an empty side (CPU) and sides with more than two players. Client-sent `penalty_shootout.shots[].elo_deltas` are ignored. Yellow cards play no role; red cards come from the timeline, surplus reds from the screenshot count for the side bonus.

### Switching over, verifying, rolling back

Nothing is rated until `app_state` key `elo` says `{engine: "v2"}`. `scripts/recompute-league-elo.js` flips that switch after taking its backup:

```bash
npm run elo:recompute-v2 -- --dry-run          # READ ONLY: ranking before → after, changes, invariants, input + plan hash
npm run elo:recompute-v2 -- --apply --expect-input=<hash> --expect-plan=<hash>
npm run elo:recompute-v2 -- --restore=<suffix> # only after traffic is back on a pre-v2 revision
```

`--apply` works in one transaction: advisory lock, `LOCK TABLE games, game_players IN SHARE ROW EXCLUSIVE MODE`, abort unless both hashes equal the dry run's, copy profiles (incl. `profile_cache`, `trophies`) and all snapshots into `elo_backup_<suffix>_*` tables, write, activate, re-check the invariants and that a new plan would change nothing. A dry run afterwards reports 0 changes. `--restore` puts the backup back exactly and deactivates v2.

**Which database?** `.env` holds the LOCAL `DATABASE_URL`. For production run through the wrapper (proxy on 5433 first):

```bash
bash scripts/with-prod-db.sh npm run elo:recompute-v2 -- --dry-run
```

Not changed by a replay: trophies stay append-only (peak-ELO trophies now unlock at 1600/1700/1800), stored weekly wrapped payloads keep their old ELO movers, and pushes already delivered stay delivered.

### Simulating (offline)

`scripts/simulate-elo-v2.js` replays every finalized game read-only and prints the v2 ranking next to the stored ratings — handy against a local PROD snapshot:

```bash
DATABASE_URL=postgresql://postgres:localdev@127.0.0.1:5434/<snapshot-db> npm run elo:simulate-v2
```

## Seasons & Season Recap

A **league season** is an EA FC edition in `league_seasons` (FC26 until 2026-09-22 15:00 Berlin, FC27 open since). ELO runs through; a season is a logical cut: membership is the half-open `played_at` range, the replay stores every season's start and end ratings in `season_elo_standings`. The calendar-quarter "seasons" (`src/utils/season.utils.js`) stay for the stats page.

One definition of win and goal for all season views (`src/api/services/season/seasonFacts.services.js`): a shootout decides W/L, shootout kicks and own goals are not goals, times are Europe/Berlin. There is no points table: players who play more would collect more points, so seasons rank by ELO only.

The **recap** of a closed season is generated once and stored per player (`season_recaps`) — stats, ELO journey, the old rating from the switch-over backup next to the new one, 12 awards, and an optional two-sentence AI summary (Claude Sonnet 5.5 at low effort, names checked against the facts). Operator steps (scheduler secret, see DEPLOY_PROD §4c):

1. `POST /api/v1/seasons/fc26/recap/generate`
2. `POST /api/v1/seasons/fc26/talkrunde/generate`, then `/talkrunde/audio` (season special of the talk show)
3. `POST /api/v1/seasons/fc26/recap/notify?only_user=<uid>` (test), then without the parameter (once)

## Trophies

Progress and unlocks come from two different places, and keeping them in step is the whole point of the sync step:

| | Source | Freshness |
|---|---|---|
| Progress (`27 / 10`) | aggregated live from the player's match history on every request | always current |
| Unlocked badge | `profiles.trophies` (individual) + `duo_trophies` (per pair) | persisted, add-only |

`GET /api/v1/players/:playerId/trophies` therefore calls `syncPlayerTrophies` before rendering: it evaluates the conditions against the freshly aggregated stats, persists whatever is newly earned, and merges in the duo unlocks of every pair the player belongs to. A duo trophy counts for a player as soon as **any** of their pairs earned it, and the earliest unlock wins so the date reflects the first time.

Why persisted instead of derived on the fly: two conditions are not monotonic (`winRate`, `duoWinRate` — an 80% rate can fall back below the threshold), so deriving would let an earned badge disappear. `wrapped.services.js` also reads the stored map for its "trophies this week" section, which needs stable timestamps.

This used to be broken in two independent ways, both reported as "Trophäen werden trotz Erreichen nicht freigeschaltet":

1. **Nothing evaluated trophies at runtime.** `evaluateTrophiesForPlayer` / `evaluateDuoTrophies` were called only from the backfill script, so anything achieved after the last manual run stayed locked while the progress bar next to it kept counting up.
2. **`duo_trophies` was written but never read.** No code in `src/` touched the table, so the profile reported "0 von 5 erreicht" regardless of what was stored.

`scripts/trophy-backfill.js` is still useful as a one-shot catch-up for players who never open their profile — it walks every player and pair rather than waiting for a request:

```bash
node scripts/trophy-backfill.js                    # dry-run
bash scripts/with-prod-db.sh node scripts/trophy-backfill.js --commit
```

---

## Security

| Layer | Implementation |
|-------|---------------|
| **Helmet** | Security headers (CSP, X-Frame-Options, etc.) |
| **CORS** | Configurable origin (default: `localhost:5173`) |
| **Rate Limiting** | 250 requests per minute per client IP. Trusting exactly one proxy hop (`trustFrontEndHop` in `src/server.js`) makes that the address Cloud Run's front end appends to `X-Forwarded-For`, which the client cannot spoof. Counters are per instance. `POST /api/v1/feedback`: 5 per 10 minutes per user |
| **Token Verification** | Firebase ID token validation via Firebase Admin SDK; generic 401, details only in the server log |
| **Account Gate** | Only verified `@redbulls.com` accounts pass `requireAuth`; a neutral 403 `User not authorized` otherwise |
| **Avatar URLs** | Allow-list: own Storage upload (`avatars/<uid>/…`) or Google account photo |
| **Scheduler Auth** | Shared secret on `POST /wrapped/generate` (Cloud Scheduler) |
| **Input Validation** | JSON Schema on all endpoints |
| **Standardized Errors** | Consistent error response format |

---

## Response Format

All endpoints return a standardized JSON response:

```json
{
  "code": 200,
  "title": "Success",
  "message": "Games retrieved",
  "data": { },
  "error": []
}
```

Error responses follow the same structure with appropriate status codes and error messages in the `error` array.

---

## Getting Started

### Prerequisites

- Node.js >= 26.0
- Google Cloud SDK (`gcloud`) authenticated (`gcloud auth login` + `gcloud auth application-default login`)
- Cloud SQL Auth Proxy (or Docker for the PROD-snapshot workflow below)
- Firebase project access (`rasenbuerosport-leipzig-9d54f`) for token verification
- Anthropic API key (for AI features)

### Environment Variables

Create a `.env` file in the project root (see `.env.example`):

```env
PORT=3001
HOST=0.0.0.0
NODE_ENV=development

# Postgres connection. Locally either to the Cloud SQL Proxy (5433) or a local Docker Postgres (5434).
DATABASE_URL=postgresql://postgres:<password>@127.0.0.1:5434/rasenbuerosport

# Firebase Admin SDK — Cloud Run uses Application Default Credentials automatically.
# For local dev, `gcloud auth application-default login` is enough.
# Optional fallback: GOOGLE_APPLICATION_CREDENTIALS=./service-account.json
FIREBASE_PROJECT_ID=rasenbuerosport-leipzig-9d54f

ANTHROPIC_API_KEY=sk-ant-...
WRAPPED_TRIGGER_SECRET=<shared-secret-for-cloud-scheduler>

# In-app feedback. RESEND_API_KEY routes "general" feedback to FEEDBACK_RECIPIENT_EMAIL via Resend.
# FEEDBACK_GITHUB_TOKEN is a fine-grained PAT with "Issues: write" on FEEDBACK_GITHUB_REPO; it files bug/feature feedback as GitHub issues.
RESEND_API_KEY=re_...
FEEDBACK_GITHUB_TOKEN=github_pat_...
# Optional overrides — all have sensible defaults:
# FEEDBACK_GITHUB_REPO=juniordev4life/rasenbuerosport-leipzig-app
# FEEDBACK_RECIPIENT_EMAIL=marco.slusalek@redbulls.com
# FEEDBACK_SENDER_EMAIL=onboarding@resend.dev (sandbox; verify a domain in Resend for arbitrary recipients)

CORS_ORIGIN=http://localhost:5173
```

### Installation

```bash
npm install
```

To talk directly to PROD via the Cloud SQL Auth Proxy (read-only use cases like `pg_dump`):

```bash
npm run db:proxy
```

Runs `scripts/db-proxy.sh`, which pre-flights your gcloud auth (prints the active account/project and reminds you to run `gcloud auth application-default login` if ADC is missing), then starts `cloud-sql-proxy …:rasenbuerosport-db` on port 5433. The proxy runs in the foreground — Ctrl+C to stop. It authenticates via IAM (ADC), not a DB password. Instance and port can be overridden with `CLOUD_SQL_INSTANCE` / `CLOUD_SQL_PROXY_PORT`.

### Development

```bash
npm run dev          # Start with --watch (auto-reload)
```

The API runs on `http://localhost:3001` by default.

### Legacy Seed Script

`scripts/seed.js` is a legacy Supabase-based seeder kept only for historical reference. It targets a Supabase project that no longer exists and **will not work** against the current Cloud SQL + Firebase Auth stack. Use the **PROD snapshot workflow** below instead.

### Local Development with a PROD Snapshot

The recommended local setup is a Docker-based Postgres 16 with a one-off snapshot pulled from the production Cloud SQL instance via the Auth Proxy. **PROD is read-only in this flow** — `pg_dump` only reads.

**Prerequisites**

- Docker Desktop running
- `cloud-sql-proxy`, `pg_dump`, `psql` installed (`pg_dump` ≥ 16; if you have `pg_dump` ≥ 17, see the note about `transaction_timeout` below)
- `gcloud auth login` and `gcloud auth application-default login` done, project set to `rasenbuerosport-leipzig-9d54f`, role **Cloud SQL Client**

**1. Dump PROD via the Cloud SQL Auth Proxy**

In one terminal, start the proxy on port 5433:

```bash
npm run db:proxy
```

In another terminal, dump (uses the PROD `DATABASE_URL` from `.env`):

```bash
set -a; source .env; set +a
pg_dump "$DATABASE_URL" --no-owner --no-acl --format=plain --file=$HOME/rbsl-prod-dump.sql
```

Stop the proxy once the dump finishes (`Ctrl+C` in its terminal).

**2. Start a local Postgres 16 in Docker on port 5434**

Port 5434 avoids clashing with the proxy on 5433.

Quick path — `npm run db:local` creates the container (or resumes it if it already exists) and waits until Postgres is ready. The manual equivalent:

```bash
docker run -d \
  --name rbsl-pg \
  -e POSTGRES_PASSWORD=localdev \
  -e POSTGRES_DB=rasenbuerosport \
  -p 5434:5432 \
  -v rbsl-pg-data:/var/lib/postgresql/data \
  postgres:16

# Wait until ready
until docker exec rbsl-pg pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
```

**3. Restore the dump**

If you used `pg_dump` ≥ 17 against PG 16, strip the unsupported `SET transaction_timeout` line first:

```bash
sed -i.bak '/^SET transaction_timeout/d' $HOME/rbsl-prod-dump.sql
```

Restore:

```bash
PGPASSWORD=localdev psql -h 127.0.0.1 -p 5434 -U postgres -d rasenbuerosport \
  -v ON_ERROR_STOP=1 -f $HOME/rbsl-prod-dump.sql
```

Verify:

```bash
PGPASSWORD=localdev psql -h 127.0.0.1 -p 5434 -U postgres -d rasenbuerosport \
  -c "SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC;"
```

**4. Point the API at the local DB**

In `.env`, comment the PROD `DATABASE_URL` and add the local one:

```env
# PROD via Cloud SQL Proxy (port 5433): postgresql://postgres:<prod-pw>@127.0.0.1:5433/rasenbuerosport
DATABASE_URL=postgresql://postgres:localdev@127.0.0.1:5434/rasenbuerosport
```

Then `npm run dev` — the API now runs against your local snapshot.

**Lifecycle commands**

```bash
docker stop rbsl-pg          # pause
docker start rbsl-pg         # resume (data persists in volume rbsl-pg-data)
docker rm -f rbsl-pg && docker volume rm rbsl-pg-data   # full reset
```

**Refresh the snapshot later** — repeat steps 1 and 3 (drop and recreate the DB inside the container if you want a clean slate):

```bash
docker exec -e PGPASSWORD=localdev rbsl-pg psql -U postgres -c "DROP DATABASE rasenbuerosport;"
docker exec -e PGPASSWORD=localdev rbsl-pg psql -U postgres -c "CREATE DATABASE rasenbuerosport;"
```

### Production

```bash
npm start
```

### Linting & Formatting

```bash
npm run check        # All checks with auto-fix
npm run lint:check   # Lint only (no fix)
npm run format:check # Format only (no fix)
```

### Testing

```bash
npm test             # Run tests
npm run test:watch   # Watch mode
npm run test:coverage # With coverage report
```

---

## Project Structure

```
backend/
├── scripts/
│   ├── update-teams.js                  # Team pipeline: parse → import → re-host logos
│   ├── parse-sofifa-leagues.js          # Saved SoFIFA league pages → scraped-teams.json
│   ├── lib/sofifaParser.utils.js        # Pure SoFIFA page parsing (unit-tested)
│   ├── import-teams.js                  # scraped-teams.json → teams (matched by sofifa_id)
│   ├── update-logo-urls.js              # CDN logo URLs → Firebase Storage
│   ├── seed.js                          # Demo data generator
│   └── invite.js                        # User invitation script
├── src/
│   ├── index.js                         # Entry point
│   ├── server.js                        # Fastify instance
│   ├── setup.js                         # Plugin & route registration
│   ├── config/
│   │   ├── database.config.js           # pg Pool singleton (Cloud SQL / local Postgres)
│   │   ├── firebase.config.js           # Firebase Admin SDK singleton
│   │   ├── anthropic.config.js          # Anthropic client singleton
│   │   └── logger.config.js             # Pino logger config
│   ├── constants/
│   │   ├── roles.constants.js           # User role definitions
│   │   └── feedback.constants.js        # Feedback recipient / GitHub repo / labels
│   └── api/
│       ├── routes/v1/                   # Auto-loaded route handlers
│       │   ├── auth/                    # /me, PATCH /profile (Firebase-backed)
│       │   ├── games/                   # Game CRUD & sub-routes
│       │   │   ├── recent/              # Activity feed
│       │   │   ├── prediction/          # AI match prediction
│       │   │   └── _gameId/             # Game detail & sub-resources
│       │   │       ├── match-report/    # AI match report
│       │   │       └── match-stats/     # FC26 stats extraction
│       │   ├── compare/                 # Player vs player comparison
│       │   ├── duos/                    # Teammate duos
│       │   ├── leaderboard/             # Rankings (public)
│       │   ├── players/                 # Player profiles
│       │   ├── seasons/                 # Seasons + archive (public)
│       │   ├── stats/                   # User stats & H2H
│       │   ├── teams/                   # Team catalog
│       │   ├── wrapped/                 # Weekly wrapped (Cloud Scheduler trigger)
│       │   └── feedback/                # In-app feedback (Resend mail + GitHub issues)
│       ├── controllers/                 # Request handlers
│       ├── middlewares/                 # auth (Firebase), schedulerAuth (shared secret)
│       ├── services/                    # Business logic layer
│       ├── schemas/                     # JSON Schema definitions
│       ├── middlewares/                 # Auth middleware
│       └── helpers/                     # Response & error helpers
└── package.json
```

---

## Related Repository

| Repository | Description |
|-----------|-------------|
| [rasenbuerosport-leipzig-app](https://github.com/juniordev4life/rasenbuerosport-leipzig-app) | Frontend (Svelte 5, SvelteKit, TailwindCSS 4) |

---

<div align="center">

---

**RasenBürosport Leipzig API** — Where office kicker meets data engineering.

*Built with passion and AI*

</div>
