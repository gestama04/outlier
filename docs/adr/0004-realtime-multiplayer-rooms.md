# ADR 0004: Real-Time Multiplayer Rooms

## Status

Accepted

## Context

Outlier needs short, ephemeral multiplayer matches while preserving the existing signed anonymous identity and deterministic answer engine. The room protocol must remain separate from daily submissions but reuse the same challenge catalog, Zod contracts, and rarity scoring.

## Decision

### Transport

Fastify continues to own HTTP routes and the existing Next.js API origin. Socket.IO attaches to `fastify.server`, using the same allowed web origin and credentials. Socket events and HTTP bodies use shared Zod schemas from `@outlier/contracts`; every Socket.IO ack returns either a room state or a structured error.

### State and persistence

Room state is server-authoritative. Redis stores ephemeral rooms under `outlier:v1:room:{code}` with a 2-hour sliding TTL. `RedisRoomStore` mirrors writes to an in-memory fallback and falls back cleanly if Redis is unavailable. Vitest uses `InMemoryRoomStore` by default. Challenge loading is abstracted behind `ChallengeCatalogProvider`, allowing seeded Postgres data in production and deterministic fixtures in tests.

### Room lifecycle

The room state machine is `LOBBY -> ANSWERING -> REVEAL -> FINISHED`. The host starts a match, and the server draws distinct challenges and assigns a round deadline. The server owns countdown timers and the reveal transition. The same answer is not accepted twice for a player/round, and submissions are excluded from state broadcasts until reveal.

### Reconnect and identity

Anonymous identity is the existing signed `x-player-token` value. Joining with a valid token restores the same UUID in a room after refresh or reconnect instead of creating duplicate players. Disconnection keeps the player in the room as offline. A host disconnect is followed by automatic host migration to the next connected player.

### Collision scoring

If two or more players resolve to the same canonical answer in a round, that answer is marked `CLASH` and every participating player receives 0 points for the round, regardless of its global rarity. Non-colliding valid answers retain their engine-evaluated score. Only clients receive the final reveal payload; live answering state exposes submission flags, never answer text.
