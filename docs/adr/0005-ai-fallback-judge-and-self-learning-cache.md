# ADR 0005: AI fallback judge and self-learning catalog

## Status

Accepted

## Context

Outlier's answer validation needs to accept legitimate spelling variants and
creative answers without making game requests depend on an external model.
Every AI decision must also be bounded by a short timeout and protected from
repeated or abusive calls.

## Decision

Answer validation has three layers:

1. The game engine first resolves deterministic exact, normalized, and fuzzy
   matches. Curated answers use the default `seed` source; persisted invalid
   answers are returned as deterministic negative-cache matches.
2. Only unmatched, normalized answers between 2 and 60 characters may reach
   the AI judge. Redis caches decisions for 24 hours and limits each player to
   15 uncached judge calls per 10 minutes.
3. Gemini may map an answer to a verified existing valid canonical answer,
   add a new valid canonical answer, or mark it invalid. Database writes use
   `answer_aliases` and `challenge_answers`; learned canonical answers carry
   `source = 'ai'`. A transaction-scoped lock prevents concurrent duplicate
   learned answers for the same challenge and normalized text.

The provider chain prefers Groq, when `GROQ_API_KEY` is configured, using
`GROQ_MODEL` or `openai/gpt-oss-120b`, then the fallback model
`openai/gpt-oss-20b`, and `GROQ_BASE_URL` or
`https://api.groq.com/openai/v1`. A failed, timed-out, rate-limited, or invalid
Groq response falls through to Gemini when `GEMINI_API_KEY` is set. The judge
provides canonical answers with short numeric indexes and resolves the selected
index back to its catalog ID after parsing the response.
Gemini uses `GEMINI_MODEL` or `gemini-3.5-flash-lite`, then tries the ordered
comma-separated models in `GEMINI_FALLBACK_MODELS` (default
`gemini-3.1-flash-lite`) during transient failures. Transient 503, 429,
unavailable, and timeout failures move to the next Gemini model; the final
configured Gemini model is retried once. If no provider key is configured or
all configured providers fail, validation uses the deterministic Layer 1/2
result.

The Gemini and Groq prompts explicitly treat player content inside
`<player_answer>...</player_answer>` as untrusted data. XML delimiter characters
from player text are escaped. The model receives only valid canonical answers,
the locale, prompt, and the closed/open challenge classification. Responses
must be JSON and pass runtime Zod validation; a model-proposed existing ID is
also checked against the supplied valid catalog.

Both providers use `AI_JUDGE_TIMEOUT_MS`, falling back to
`GEMINI_TIMEOUT_MS` and then 8 seconds, for each request. Missing credentials,
timeouts, quota/network errors, malformed output, or exhausted Redis budgets
return the deterministic Layer 1/2 result. AI explanations are internal and
are not returned to players.

The same validator is used by Daily Mode and room reveals. Multiplayer answers
are resolved concurrently before canonical-ID collision detection, so aliases
and simultaneously learned answers participate in the normal clash rules.

## Consequences

- Valid and invalid judgments are persisted in the challenge catalog, so later
  submissions normally avoid an AI request.
- Redis is an optimization and budget gate; if it is unavailable, the system
  safely falls back to deterministic validation rather than spending uncapped
  model quota.
- The database remains authoritative for learned answers. Catalog cache
  entries are invalidated after learning or alias persistence.
- New valid answers receive Bayesian probabilities and scores based on their
  estimated prior tier rather than a fixed AI award.
