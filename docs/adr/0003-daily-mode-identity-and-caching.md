# ADR 0003: Daily mode identity and caching

## Status

Accepted

## Context

Daily mode must let players start without an account while preventing duplicate
daily submissions and keeping scores consistent after the crowd changes.

## Decision

The API issues a signed anonymous player token in an HTTP-only cookie and
`x-player-token` response header. The token is verified with an HMAC-SHA256
signature using `SESSION_SECRET`; only its SHA-256 hash is persisted as the
player identity. Production requires an explicit session secret.

Submissions are idempotent by both `(daily challenge, player)` and
`(player, request ID)`. The first accepted submission stores its evaluation,
probability, score, and tier; later attempts return that frozen evaluation
without counting the player again.

Redis enforces the per-player submission limit with a Lua script that performs
`INCR` and sets the expiry only on the first increment. Daily challenge catalog
metadata is cached briefly under the `outlier:v1:` prefix. Cache failures are
logged and fall back to PostgreSQL; rate-limiter failures fail closed.

## Consequences

Players can play immediately and retain progress across refreshes, while
database uniqueness protects against concurrent duplicate submissions. Scores
remain reproducible for each player even as later submissions change the
crowd, and Redis outages do not make the daily challenge unavailable.
