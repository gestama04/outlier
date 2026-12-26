# ADR 0001: Monorepo foundation

## Status

Accepted

## Context

The application needs a shared foundation for its web interface, real-time API, validation contracts, and persistence layer. The first release also needs a clear boundary between durable data and short-lived multiplayer state.

## Decision

The repository uses pnpm workspaces and Turborepo to manage the `apps/*` applications and `packages/*` shared packages. TypeScript is configured in strict mode, and shared request validation schemas live in `packages/contracts`.

The runtime is split into two processes: a Next.js application serves the web experience, while a Fastify API hosts HTTP endpoints and Socket.IO connections. PostgreSQL, accessed through Drizzle ORM, stores durable application data. Redis is reserved for ephemeral state such as active rooms and transient player presence.

## Consequences

The web and API applications can be developed and deployed independently while sharing validated contracts. Persistent domain data remains in PostgreSQL, and short-lived multiplayer state can use Redis without coupling it to the relational schema.
