# CLAUDE.md - Project Instructions for Claude Code

## Project Overview

This is the **Playmaker** of the RasenBürosport Leipzig stack — the backend REST API powering the office-foosball app. It is a Fastify 5 service that handles authentication, game recording, AI-powered match reports, predictions, and a comprehensive stats engine with 15 unlockable badges.

**Repository roles in the ecosystem:**

- **Playmaker** (API) — Build-up play & data distribution (this repo: `rasenbuerosport-leipzig-api`)
- **Striker** (Application) — Goal scoring & frontend delivery (`rasenbuerosport-leipzig-app`)

There is no separate Coach repo for this project — infrastructure is provisioned manually in GCP (Cloud SQL, Cloud Run, Firebase Hosting, Cloud Scheduler).

This project follows the same architectural patterns as the RB Leipzig engineering-unit stack, but is **independent**: it does **not** use the `@rasenballsport-leipzig/*` shared packages (referee, jersey, tactics) and does **not** depend on the Microsoft Entra ID auth flow.

## Language & Communication

- **All code artifacts must be in English**: JSDoc, comments, documentation, variable names, commit messages
- User communication can be in German, but code output is always English

## Development Philosophies

- **KISS (Keep It Simple, Stupid)** — Prefer the simplest solution that works. Avoid over-engineering, unnecessary abstractions, and premature complexity.
- **DRY (Don't Repeat Yourself)** — Extract shared patterns into local utils/helpers. There are no cross-project shared packages for this stack.
- **YAGNI (You Ain't Gonna Need It)** — Only implement what is currently needed. No speculative configurability.
- **Layered Architecture** — Routes (HTTP interface) → Controllers (request handling) → Services (business logic) → Data Layer (Postgres via `pg`). Dependencies flow top-down.

## Technology Stack

- **Framework**: Fastify 5 with auto-loaded routes (`@fastify/autoload`)
- **Language**: Plain JavaScript only — NO TypeScript (ES Modules, `"type": "module"`)
- **Node.js**: >= 26.0.0 (LTS)
- **Database**: Google Cloud SQL (PostgreSQL 16) via the `pg` driver
- **Authentication**: Firebase Authentication (ID tokens verified by Firebase Admin SDK)
- **AI**: Anthropic Claude Sonnet 5.5 (`claude-sonnet-5-5`, text + Vision). Spread a preset from `src/constants/ai.constants.js` into every call and read the answer with `firstTextOf()` from `ai.helpers.js`: adaptive thinking can put a thinking block before the text. Sonnet 5.5 rejects `temperature`/`top_p`/`top_k`, assistant prefills, a forced `tool_choice` and `thinking: { type: "disabled" }` (use `between_tools` to turn thinking off). Every preset sets `fallbacks: "default"`; the client sends the matching beta header
- **Logging**: Pino (structured JSON, Cloud Run compatible)
- **Validation**: JSON Schema (Fastify built-in)
- **Testing**: Vitest
- **Linting/Formatting**: Biome 2.x (no shared config — local `biome.json`)

## Development Server

DO NOT start dev servers automatically. The dev server is either already running or will be started manually.

```bash
npm run dev   # node --watch
npm start     # production start
```

**Default port**: 3001 (the frontend expects `http://localhost:3001`).
On Cloud Run, the runtime sets `PORT=8080`; the server reads `process.env.PORT`.

## Local Database

The recommended local DB is a **Docker Postgres 16 seeded from a PROD snapshot** on `127.0.0.1:5434`. The Cloud SQL Auth Proxy is only used for the one-off snapshot dump.

See `README.md` → *Local Development with a PROD Snapshot* for the full workflow. Default local credentials: user `postgres`, password `localdev`, database `rasenbuerosport`.

## Architecture Pattern

### Request Flow

```
Client Request
  -> Fastify Route (auto-loaded from src/api/routes/, prefix /api)
    -> Authentication Middleware (requireAuth — Firebase ID token)
    -> Schema Validation (JSON Schema, built-in Fastify)
    -> Controller (request handling, error formatting)
      -> Service (business logic, data operations)
        -> Postgres (pg) / Anthropic API
    -> Standard Response (setGeneralResponse helper)
```

### Route Auto-Loading

Routes live under `src/api/routes/` and are auto-loaded with prefix `/api`:

```javascript
// src/api/routes/v1/games/index.js
import { requireAuth } from "../../../middlewares/auth.middlewares.js";

export default async function (fastify) {
  fastify.get("/", {
    schema: getGamesController.schema,
    preHandler: [requireAuth],
    handler: getGamesController.handler,
  });
}
```

Folder names prefixed with `_` become route params: `routes/v1/games/_gameId/index.js` → `/api/v1/games/:gameId`.

### Controller Pattern

Controllers are objects with `schema` and `handler`:

```javascript
export const getGamesController = {
  schema: {
    querystring: gamesQuerySchema,
    response: { 200: gamesResponseSchema },
  },
  handler: async (request, reply) => {
    try {
      const data = await gamesService.getGames(request.user.id, request.query);
      return setGeneralResponse(reply, 200, "Success", "Games retrieved", data);
    } catch (error) {
      return handleErrorResponse(reply, error, request);
    }
  },
};
```

### Standard Response Format

ALL responses go through `setGeneralResponse()` from `src/api/helpers/response.helpers.js`:

```javascript
{
  code: 200,
  title: "Success",
  message: "Games retrieved",
  data: { /* payload */ },
  error: []  // empty array on success
}
```

**Always `return reply.send(...)` (or `return setGeneralResponse(...)` which already calls `reply.send`) in async handlers.** Returning the reply lets Fastify await any response-stream finalization. If `@fastify/compress` is added later, missing `return` causes silent empty-body bugs on payloads ≥ 1024 bytes — see fastify-compress#286 / fastify#6017.

### Service Layer Pattern

Services contain business logic and data access via the `query` / `queryOne` helpers:

```javascript
import { query, queryOne } from "../helpers/database.helpers.js";

export const gamesService = {
  async getGames(userId, { limit = 20 }) {
    return query(
      `SELECT g.* FROM games g
         JOIN game_players gp ON gp.game_id = g.id
        WHERE gp.player_id = $1
        ORDER BY g.played_at DESC
        LIMIT $2`,
      [userId, limit],
    );
  },
};
```

Always use parameterized queries (`$1`, `$2`, …) — never string-interpolate user input.

## Authentication & Authorization

### Token Verification

The frontend signs in with Firebase Authentication (Google Sign-In) and sends the resulting ID token as `Authorization: Bearer <id-token>`.

The `requireAuth` middleware:

1. Extracts the bearer token from the `Authorization` header
2. Verifies it via `getFirebaseAuth().verifyIdToken(token)` (Firebase Admin SDK)
3. Admits only verified `@redbulls.com` accounts: `email_verified === true` and an address ending in `@` + `ALLOWED_EMAIL_DOMAIN`. Everyone else gets a neutral 403 `User not authorized`
4. Attaches `{ id, email }` to `request.user`. It does **not** load the `profiles` row; `requireAdmin` reads `profiles.role` itself

Keep the 403 message exactly `User not authorized`: the app (`rasenbuerosport-leipzig-app`) signs the user out when it sees it. Keep 401 bodies generic too. Log the Firebase error code via `request.log`, and never echo it to the client.

### Credentials

- **Cloud Run (prod)**: Application Default Credentials — the service account has Firebase Admin permissions
- **Local dev**: `gcloud auth application-default login` is sufficient. Fallback: `GOOGLE_APPLICATION_CREDENTIALS=./service-account.json`
- `FIREBASE_PROJECT_ID` pins the project the Admin SDK validates tokens against

### Role-Based Access Control

Roles are simple strings stored on `profiles.role`:

```javascript
// src/constants/roles.constants.js
export const ROLES = {
  USER: "user",
  ADMIN: "admin",
};
```

For admin-only routes, add `requireAdmin` after `requireAuth` (`preHandler: [requireAuth, requireAdmin]`). It reads `profiles.role` itself, because `request.user` carries only `{ id, email }`. There is no generic `requireRole` middleware yet. If you add one, follow the engineering-unit pattern (`requireRole(role)`, `requireAnyRole([roles])`).

### Public Endpoints

`/health`, `/api/v1/leaderboard`, `GET /api/v1/seasons` and `/api/v1/seasons/archive`. The per-season routes (`/seasons/:seasonId/rating|awards|recap/me`) require `requireAuth`. The scheduler and office-agent routes use the shared-secret middlewares below. Everything else requires `requireAuth`.

### Scheduler Endpoints

`POST /api/v1/wrapped/generate`, `POST /api/v1/talkshow/generate` and the season operator routes (`/seasons/:seasonId/recap/generate|notify`, `/seasons/:seasonId/talkrunde/generate|audio`) are protected by `requireSchedulerSecret` (header `X-Trigger-Secret`, value `WRAPPED_TRIGGER_SECRET`).

### Ratings (League-ELO v2)

Only `recomputeLeagueElo` / `recomputeLeagueEloSafely` (`src/api/services/elo/leagueEloV2Persistence.services.js`) write ratings — never update `profiles.current_rating` or `games.elo_snapshot` anywhere else. Call `recomputeLeagueEloSafely({ reason, gameId })` after every committed change to a game's rating inputs (score, timeline, shootout, lineup, `match_stats.red_cards`, `played_at`, deletion). It replays all games, writes only changed rows and is a no-op until `app_state` 'elo' is activated.

`games.joker_side` (with `joker_player_id`, migration 028) is the underdog joker: the whole match counts double for both sides and the duo rating (`jokerFactor`, applied before the zero-sum correction). It is an engine input like the score, so `loadEloInputs` must keep selecting it and `inputHash` keeps covering it, otherwise a replay silently drops every joker. Rules and limits live in `src/constants/joker.constants.js`; `POST /games` validates a joker (422 `Joker not allowed`), and the odds endpoint reads the same engine functions, so there is no second win-chance formula.

## Database Integration

### Postgres Pool (Singleton)

```javascript
import { getPool } from "../config/database.config.js";
const pool = getPool();
```

The pool reads `DATABASE_URL`. On Cloud Run, this is the Cloud SQL Unix socket path (`/cloudsql/<INSTANCE>`); locally, it points at the Docker Postgres on `127.0.0.1:5434` (or the Cloud SQL Auth Proxy on `5433`).

### Query Helpers

```javascript
import { query, queryOne } from "../helpers/database.helpers.js";

const games = await query("SELECT * FROM games WHERE season_id = $1", [seasonId]);
const profile = await queryOne("SELECT * FROM profiles WHERE id = $1", [userId]);
```

### Schema

| Table | Purpose |
|-------|---------|
| `profiles` | User profiles (id = Firebase uid, username, avatar, role) |
| `games` | Match records with scores, timelines, JSONB `match_stats` |
| `game_players` | Links players to games with team assignment |
| `teams` | ~633 real football clubs from 25 European leagues |
| `weekly_wrapped` | Generated weekly recap snapshots |

Authorization is enforced in the API layer — there is no Postgres RLS.

### Migrations

SQL files in `migrations/` are applied manually (or as part of a release). On prod, apply them BEFORE deploying the API release that uses them (see `DEPLOY_PROD.md` §4 and §4a); e.g. migration 029 (`game_players.controller_color`) is read and written by `POST /games` and `/recording/timeline`. On a fresh local DB:

```bash
PGPASSWORD=localdev psql -h 127.0.0.1 -p 5434 -U postgres -d rasenbuerosport -f migrations/001_init.sql
```

## JSON Schema Validation

Schemas live in `src/api/schemas/{name}.schemas.js`:

```javascript
export const gamesQuerySchema = {
  type: "object",
  properties: {
    limit: { type: "integer", minimum: 1, maximum: 100 },
    seasonId: { type: "string", format: "uuid" },
  },
};
```

Wire them into the controller's `schema` object: `params`, `querystring`, `body`, `response`.

## Error Handling

Use the shared helper from `src/api/helpers/error.helpers.js`:

```javascript
import { handleErrorResponse } from "../helpers/error.helpers.js";

try {
  const data = await service.getData();
  return setGeneralResponse(reply, 200, "Success", "Data retrieved", data);
} catch (error) {
  return handleErrorResponse(reply, error, request);
}
```

Fastify's global error handler (in `setup.js`) catches schema validation errors and returns the standard response shape.

## Logging

- **Pino** with structured JSON output (parsed by Cloud Logging on Cloud Run)
- Local dev: pretty-printed via `pino-pretty`
- Use `request.log.info({ ... }, "message")` inside handlers; the request id is automatically attached for tracing

## Security

- **Helmet** — security headers via `@fastify/helmet`
- **Rate Limiting** — 250 requests / minute per client IP via `@fastify/rate-limit`.
  - `trustProxy: trustFrontEndHop` (`src/server.js`) trusts exactly one hop, so `request.ip` is the address Cloud Run's front end appends to `X-Forwarded-For`. Never set it to `true`: that picks the left-most entry, which the client can spoof. Do not go back to `trustProxy: 1` either: since fastify 5.12.1 a number is ignored, and every request would share the front end's rate-limit bucket.
  - A route-level limit keyed on `request.user` needs `requireAuth` as an `onRequest` hook, so that it runs before the limiter; see the feedback route.
- **Avatar URLs** — `avatar_url` is allow-listed in `isAllowedAvatarUrl` (`auth.services.js`): own Storage upload (`avatars/<uid>/…`) or Google account photo
- **CORS** — origin from `CORS_ORIGIN` (comma-separated for multiple), credentials enabled
- **Input Validation** — JSON Schema on all endpoints
- Never log secrets (Firebase tokens, `WRAPPED_TRIGGER_SECRET`, `ANTHROPIC_API_KEY`, DB password)

## Code Style

- Plain JavaScript with ES6+ syntax, async/await, destructuring
- ES Modules (`import`/`export`) — `"type": "module"` in package.json
- Tabs for indentation (matches Biome config)
- Use optional chaining (`?.`) and nullish coalescing (`??`) wherever they help
- JSDoc on ALL exported functions with `@param`, `@returns`, and at least one `@example` for non-trivial logic
- Biome handles linting and formatting — run `npm run check` before committing

## File Naming Conventions

| Type | Pattern | Example |
|------|---------|---------|
| Controllers | `{name}.controllers.js` | `games.controllers.js` |
| Services | `{name}.services.js` | `games.services.js` |
| Middlewares | `{name}.middlewares.js` | `auth.middlewares.js` |
| Helpers | `{name}.helpers.js` | `response.helpers.js` |
| Schemas | `{name}.schemas.js` | `games.schemas.js` |
| Constants | `{name}.constants.js` | `roles.constants.js` |
| Config | `{name}.config.js` | `database.config.js` |
| Routes | Nested folders with `index.js` | `v1/games/_gameId/index.js` |
| Tests | `{name}.test.js` | `games.services.test.js` |

Folders prefixed with `_` define dynamic route params (e.g. `_gameId` → `:gameId`).

## Project Structure

```
src/
  index.js                     # Entry point (loads .env, starts server)
  server.js                    # Fastify instance creation
  setup.js                     # Plugins (helmet, cors, rate-limit, autoload), routes, /health
  config/
    database.config.js         # pg Pool singleton (DATABASE_URL)
    firebase.config.js         # Firebase Admin SDK singleton
    anthropic.config.js        # Anthropic client singleton
    logger.config.js           # Pino logger config
  constants/
    roles.constants.js         # User role strings
  api/
    routes/v1/                 # Auto-loaded route handlers (prefixed with /api)
      auth/                    # /me, PATCH /profile
      games/                   # CRUD, recent, prediction, _gameId/{match-report,match-stats}
      compare/                 # _player1Id/_player2Id
      duos/                    # /, _player1Id/_player2Id
      leaderboard/             # public
      players/                 # /
      seasons/                 # /, /archive (public)
      stats/                   # /, _playerId
      teams/                   # /
      wrapped/                 # /, /latest, POST /generate (scheduler-auth)
    controllers/               # Request handlers (object with schema + handler)
    middlewares/               # auth (Firebase), schedulerAuth (shared secret)
    services/                  # Business logic and SQL
    schemas/                   # JSON Schema definitions
    helpers/                   # response, error, database
migrations/                    # SQL migration files (001_init.sql, ...)
scripts/                       # One-off scripts (import-teams.js, legacy seed.js)
```

## Testing

```bash
npm test                # vitest run
npm run test:watch      # watch mode
npm run test:coverage   # with coverage report
```

- **Framework**: Vitest 4
- **Pattern**: AAA (Arrange-Act-Assert)
- **Mocking**: mock external dependencies — never call the real Firebase, Anthropic, or PROD database in tests
- **Test files**: `{name}.test.js` co-located under `tests/` (mirroring `src/` layout) or alongside the source file
- The repo currently has no `tests/` directory yet — when adding the first test, set up `tests/setup.js` with env-var defaults and shared mocks

## CI/CD

### Git Workflow

Never push directly to `main`. Always use feature branches and pull requests.

- **Branch naming**: `<type>/<short-description>` (e.g., `feat/add-duos-endpoint`, `fix/auth-token-refresh`)
- **PR checks**: GitHub Actions must pass (lint, format, tests)
- **Merge strategy**: Squash merge, delete branch after merge

### Deployment — Release-driven

- **Platform**: Google Cloud Run (Docker image built from `Dockerfile`)
- **Database**: Cloud SQL Postgres 16, reached via the Cloud SQL connector
- **Auth**: Firebase Admin SDK uses the runtime service account's ADC
- **Trigger**: GitHub Actions `Match Day` runs **only on `v*` tag pushes**. Pushes to `main` run `Pre-Match Checks` (lint + format) but do **not** deploy.
- **Releases**: cut with `npm run release` (uses `changelogen`). The script bumps the version, writes `CHANGELOG.md`, tags `v<version>`, pushes — and the tag push triggers Match Day.

```bash
npm run release           # auto-bump from conventional commits
npm run release -- 1.2.0  # explicit version
```

Pre-release sanity: ensure all PRs you want included are merged into `main` and `Pre-Match Checks` is green there before running `npm run release`.

The frontend (`rasenbuerosport-leipzig-app`) is deployed to **Firebase Hosting**, not GCS+CDN. Keep CORS origins in sync between API config and the deployed Firebase Hosting URL.

## Commit Messages

Follow Conventional Commits:

```
<type>[optional scope]: <description>
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`

Breaking changes: `feat(api)!: rename /stats/me to /stats`

## Code Review Standards

After completing any implementation, review the code for:

- Functions longer than 30 lines (likely doing too much — split them)
- Logic duplicated more than twice (extract to a util/helper)
- Exported functions without JSDoc — every one needs name, description, `@param`, `@returns`, and at least one `@example` for non-trivial behavior
- Routes with more than 3 query/body fields that could be grouped into a sub-object schema
- Missing error handling on async operations
- Raw SQL with string interpolation instead of parameterized queries
- New endpoints not reflected in `README.md` → API Endpoints table
