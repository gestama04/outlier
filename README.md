# Outlier

> A bilingual (PT/EN) daily and real-time multiplayer “beat the crowd” web game built with Next.js, Fastify, Socket.IO, PostgreSQL, Redis, and a hybrid deterministic + AI validation engine.

<p align="center">
  <a href="https://outlier-lac.vercel.app"><img src="https://img.shields.io/badge/Live_Demo-Play_Outlier-f5b700?style=for-the-badge" alt="Live demo"></a>
  <a href="https://github.com/gestama04/outlier/actions/workflows/ci.yml"><img src="https://github.com/gestama04/outlier/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
</p>
<p align="center">Next.js · TypeScript · Fastify · Socket.IO · PostgreSQL · Redis · Playwright</p>

<p align="center">
  <a href="https://outlier-lac.vercel.app/opengraph-image"><img src="https://outlier-lac.vercel.app/opengraph-image" width="720" alt="Outlier — Think Different. Beat the Crowd."></a>
</p>
<p align="center">
  <a href="https://outlier-lac.vercel.app">Play Live</a> ·
  <a href="docs/adr/">Architecture ADRs</a> ·
  <a href="https://github.com/gestama04/outlier">View Source</a>
</p>

## Overview

Outlier asks players to give an open-ended answer to a prompt such as “Name a board game.” A valid answer scores more when fewer players choose it: the aim is to beat the **< 10%** Outlier threshold. In live multiplayer, if players submit answers that resolve to the same canonical answer, they trigger a **CLASH** and each receives 0 points for that round.

The application combines:

- Bilingual Portuguese and English UX, with a catalog of 60+ synchronized challenge themes.
- Daily Mode with idempotent anonymous-player submissions, token-based persistence, and streak tracking.
- Real-time rooms with four-character codes, Socket.IO transport, and Redis-backed ephemeral state.
- Three-layer answer validation: deterministic catalog matching, cached decisions, and an optional AI judge.
- Bayesian-smoothed rarity scoring based on the valid crowd submissions and catalog priors.
- Paper Light and Studio Dark themes, plus a standalone-capable PWA manifest.
- CI checks and automated Vitest and Playwright coverage.

## Game Modes

### Daily Mode (`/daily`)

One challenge is shared per UTC day. Portuguese and English use the same challenge, with localized prompts and answer catalogs. Each anonymous player can submit once; repeat requests return the original stored evaluation rather than changing the crowd count. Daily results include streak statistics, a Top-5 crowd breakdown, a shareable result card that omits the answer, and a countdown to the next UTC reset.

### Live Multiplayer Rooms (`/rooms`)

Players create or join rooms using a four-character code. Hosts choose 3, 5, 7, or 10 rounds and a 20, 30, or 45-second timer. The server owns room state and round deadlines; clients receive synchronized presence, reconnect into their existing player identity, and see answers only at the per-round reveal. A canonical-answer collision produces a **CLASH (0 pts)** for every player in that collision. Matches finish with a podium and can be rematched in the same room.

## Core Engineering & Scoring Engine

### Three-layer hybrid answer validation

1. **Deterministic matching:** Local normalization and catalog matching run without a network or model call. Input is normalized with Unicode NFC, locale-specific leading articles and punctuation are handled, and an NFD-derived lookup key makes matching diacritic-insensitive. Exact and alias matches are followed by bounded Damerau–Levenshtein typo matching; ambiguous fuzzy matches are not guessed.
2. **Self-learning cache:** Previously validated answers and known invalid answers are stored with the challenge catalog in PostgreSQL. Redis caches AI decisions and applies per-player limits to uncached judge requests.
3. **Optional AI judge:** Unmatched answers can be evaluated server-side with structured JSON output, parsed against Zod schemas. Groq is preferred when configured, with Gemini as a fallback provider. Valid new answers and aliases are persisted to the catalog; rejected answers are retained as a negative cache. If providers are absent or unavailable, validation returns to the deterministic result.

### Bayesian-smoothed rarity scoring

Raw crowd percentages are unstable when a challenge has few submissions: a single answer can make early shares jump sharply. Outlier blends observed counts with catalog priors using Bayesian smoothing (default prior strength `alpha = 100`), giving early results a steadier estimate while still letting crowd data take over as submissions accumulate. Unseen valid answers receive a nonzero `OTHER` prior and a provisional score cap of 70.

Verdicts are **OUTLIER** below 10%, **UNCOMMON** from 10% to 14.9%, **COMMON** at 15% and above, and **INVALID** for rejected answers. In multiplayer, **CLASH** overrides a valid rarity result for colliding answers and awards 0 points.

## Architecture

```text
                       ┌─────────────────────────────┐
                       │ Next.js PWA                 │
                       │ Vercel · Web UI             │
                       └──────────────┬──────────────┘
                                      │ REST + Socket.IO
                                      ▼
                       ┌─────────────────────────────┐
                       │ Fastify API                 │
                       │ Render · validation/rooms   │
                       └───────┬─────────────┬───────┘
                               │             │
                ┌──────────────┘             └──────────────┐
                ▼                                           ▼
    ┌────────────────────────┐                 ┌────────────────────────┐
    │ Neon PostgreSQL        │                 │ Upstash Redis          │
    │ Drizzle ORM · catalog  │                 │ rooms · limits · cache │
    └────────────────────────┘                 └────────────────────────┘
                               │
                               ▼
                 ┌──────────────────────────────┐
                 │ Groq API → Gemini API        │
                 │ Optional AI answer judge     │
                 └──────────────────────────────┘
```

### Monorepo

```text
apps/
  web/                 Next.js application and PWA
  api/                 Fastify REST API and Socket.IO room server
packages/
  contracts/           Shared Zod schemas and TypeScript contracts
  game-engine/         Answer normalization, matching, and rarity scoring
  db/                  Drizzle schema, migrations, and challenge catalog
e2e/                   Deterministic Playwright end-to-end specs
docs/adr/              Architecture Decision Records
```

### Architecture Decision Records

- [0001 — Monorepo foundation](docs/adr/0001-architecture.md): workspace boundaries, runtime split, and durable versus ephemeral storage.
- [0002 — Deterministic validation and scoring](docs/adr/0002-deterministic-validation-and-scoring.md): catalog matching, negative caching, and Bayesian rarity estimates.
- [0003 — Daily mode identity and caching](docs/adr/0003-daily-mode-identity-and-caching.md): anonymous signed identity, idempotency, and daily result persistence.
- [0004 — Real-time multiplayer rooms](docs/adr/0004-realtime-multiplayer-rooms.md): Socket.IO transport, server-authoritative room lifecycle, reconnection, and clash scoring.
- [0005 — AI fallback judge and self-learning catalog](docs/adr/0005-ai-fallback-judge-and-self-learning-cache.md): provider fallback, bounded AI calls, and learned catalog entries.

## Cloud & Production Stack

| Area | Technologies |
| --- | --- |
| Frontend & PWA | Next.js 15, React 19, TypeScript, Tailwind CSS, Socket.IO client |
| Backend & real-time | Fastify 5, Socket.IO, TypeScript |
| Data & validation | PostgreSQL, Drizzle ORM, Redis, shared Zod contracts, deterministic game engine |
| AI validation | Groq primary provider when configured; Gemini fallback provider |
| Testing & CI/CD | Vitest, Playwright, GitHub Actions, pnpm, Turborepo |
| Production hosting | Vercel (web), Render (API), Neon (PostgreSQL), Upstash (Redis) |

## Testing & CI

Current automated test inventory:

- **Vitest: 148 tests** — 48 contracts, 51 game-engine, 2 database catalog, and 47 API tests.
- **Playwright: 2 end-to-end tests** — Daily submission and persisted result; two-player multiplayer covering non-colliding scores, a CLASH, final podium, and rematch.

The [GitHub Actions workflow](.github/workflows/ci.yml) runs `verify` for type checks, Vitest, and builds, followed by `e2e`. The E2E job uses PostgreSQL 17 and Redis 7 service containers, applies migrations and seed data, then runs the deterministic browser tests.

```bash
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
```

## Local Development & Environment Variables

Requirements: Node.js 22+, pnpm 12.31.0, and Docker with Docker Compose for local PostgreSQL 17 and Redis 7.

```bash
git clone https://github.com/gestama04/outlier.git
cd outlier
pnpm install
```

Copy `apps/api/.env.example` to `apps/api/.env` and `apps/web/.env.example` to `apps/web/.env.local`, then start local data services and initialize the database:

```bash
docker compose up -d
pnpm --filter @outlier/db db:migrate
pnpm --filter @outlier/db db:seed
pnpm dev
```

### `apps/api/.env`

| Variable | Local example | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://outlier:outlier_dev@localhost:5432/outlier` | PostgreSQL connection |
| `REDIS_URL` | `redis://127.0.0.1:6379` | Redis connection |
| `SESSION_SECRET` | `replace-with-a-long-random-secret` | Signs anonymous player identity; use a strong secret outside local development |
| `GROQ_API_KEY` | *(empty)* | Optional Groq judge credential |
| `GEMINI_API_KEY` | *(empty)* | Optional Gemini judge credential/fallback |

The API template also provides optional model, fallback-model, base-URL, and timeout settings. AI keys are not required locally: without provider credentials, the game runs using deterministic catalog validation.

### `apps/web/.env.local`

| Variable | Local example | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:3001` | API origin used by the web client |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Web origin used for metadata |

Never commit `.env` files, API keys, session secrets, or other credentials.

## License & Author

This repository is a portfolio project; no license is specified in the repository.

**Bernardo Silva**  
Software Engineer · Full-Stack · TypeScript · React / Next.js · React Native

- GitHub: [gestama04](https://github.com/gestama04)
- LinkedIn: [eng-bernardo-silva](https://www.linkedin.com/in/eng-bernardo-silva)
- Portfolio: [Currículo Digital](https://gestama04.github.io/CURRICULO-DIGITAL/)
- Live Demo: [outlier-lac.vercel.app](https://outlier-lac.vercel.app)
