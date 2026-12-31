# ADR 0002: Deterministic validation and scoring

## Status

Accepted

## Context

Answer evaluation must behave consistently across locales and remain usable before a challenge has accumulated submissions. It must distinguish spelling normalization from deciding whether a response is an accepted answer.

## Decision

The game engine performs lexical normalization first: Unicode NFC, locale-specific article removal, whitespace and punctuation cleanup, and a separate diacritic-insensitive lookup key. It then resolves the normalized text against a challenge catalog using exact, diacritic-insensitive, and bounded fuzzy matching. Ambiguous fuzzy ties remain unresolved; the engine does not infer semantic equivalence.

Validity belongs to the challenge-answer association (`challenge_id + canonical_answer_id`), not to a canonical answer globally. Catalog entries marked invalid are retained as a negative cache so known invalid responses do not need to be reconsidered as unknown answers.

Scores use the Bayesian-smoothed probability `(count + alpha * priorProbability) / (totalValidSubmissions + alpha)`, with `alpha = 100` by default. Prior weights are normalized over known valid answers, and an explicit residual `OTHER` probability mass (default `0.05`) gives unseen valid answers a nonzero prior. Unseen valid answers receive a provisional score cap of 70.

For a valid answer with estimated probability `p`, the calibrated 0–100 score is `max(1, min(100, round(100 * (1 - p)^3.4)))`. Unseen valid answers still receive the provisional cap of 70 after applying this curve.

Rarity thresholds are calibrated as: `OUTLIER` below `10%`, `UNCOMMON` from `10%` through `14.9%`, and `COMMON` at `15%` and above. Invalid catalog matches always receive `INVALID` and zero score.

The score and evaluation result are immutable after submission. Later submissions may inform subsequent evaluations, but do not rewrite previously recorded outcomes.

## Consequences

Lexical matching remains deterministic and testable without database or network access. Semantic variants must be represented explicitly in the challenge catalog, while calibrated priors and the residual mass allow scoring from the first valid submission.
