import { and, eq, inArray, or, sql } from "drizzle-orm";
import { createDb } from "@outlier/db/client";
import type { DbConnection } from "@outlier/db/client";
import {
  answerAliases,
  canonicalAnswers,
  challengeAnswers
} from "@outlier/db/schema";
import { normalizeAnswer, evaluateAnswer } from "@outlier/game-engine";
import type {
  ChallengeCatalogEntry,
  EvaluateAnswerOptions
} from "@outlier/game-engine";
import type { Locale } from "@outlier/contracts";
import { z } from "zod";
import type { AiJudge, AiJudgeDecision } from "./ai-judge.js";

const CachedDecisionSchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("match_existing"),
    matchedCanonicalId: z.string().trim().min(1),
    canonicalDisplayName: z.null(),
    estimatedPriorTier: z.null(),
    reason: z.string()
  }),
  z.object({
    decision: z.literal("new_valid"),
    matchedCanonicalId: z.null(),
    canonicalDisplayName: z.string().trim().min(1),
    estimatedPriorTier: z.enum(["COMMON", "UNCOMMON", "OUTLIER"]),
    reason: z.string()
  }),
  z.object({
    decision: z.literal("invalid"),
    matchedCanonicalId: z.null(),
    canonicalDisplayName: z.null(),
    estimatedPriorTier: z.null(),
    reason: z.string()
  })
]);

export interface HybridAnswerCatalog {
  getCatalog(challengeId: string, locale: Locale): Promise<ChallengeCatalogEntry[]>;
  addAlias(
    canonicalAnswerId: string,
    locale: Locale,
    alias: string
  ): Promise<void>;
  addAiAnswer(input: {
    challengeId: string;
    locale: Locale;
    normalizedText: string;
    displayName: string;
    priorWeight: number;
    valid: boolean;
  }): Promise<string>;
  close?(): Promise<void>;
}

export interface AiJudgeCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  consume(playerId: string): Promise<boolean>;
}

export interface HybridValidationRequest {
  challengeId: string;
  locale: Locale;
  prompt: string;
  challengeType: "open" | "closed";
  playerId: string;
  rawText: string;
  catalog: ChallengeCatalogEntry[];
  evaluationOptions?: EvaluateAnswerOptions;
  invalidateCatalog?: () => Promise<void>;
}

export interface HybridValidationResult {
  evaluation: ReturnType<typeof evaluateAnswer>;
  catalog: ChallengeCatalogEntry[];
}

const CACHE_TTL_SECONDS = 24 * 60 * 60;

function priorWeightForTier(
  tier: NonNullable<AiJudgeDecision["estimatedPriorTier"]>,
  catalog: ChallengeCatalogEntry[]
): number {
  const validWeight = catalog.reduce(
    (total, entry) => total + (entry.valid ? entry.priorWeight : 0),
    0
  );
  const totalValidWeight = validWeight > 0 ? validWeight : 100;
  const proportion =
    tier === "COMMON" ? 0.23 : tier === "UNCOMMON" ? 0.145 : 0.016;
  return Number((totalValidWeight * proportion).toFixed(2));
}

function fallback(
  rawText: string,
  locale: Locale,
  catalog: ChallengeCatalogEntry[],
  options?: EvaluateAnswerOptions
): HybridValidationResult {
  return { evaluation: evaluateAnswer(rawText, locale, catalog, options), catalog };
}

export class HybridAnswerValidator {
  private readonly inFlight = new Map<
    string,
    Promise<HybridValidationResult>
  >();

  constructor(
    private readonly catalogStore: HybridAnswerCatalog,
    private readonly aiJudge: AiJudge,
    private readonly cache: AiJudgeCache
  ) {}

  validate(request: HybridValidationRequest): Promise<HybridValidationResult> {
    const initial = evaluateAnswer(
      request.rawText,
      request.locale,
      request.catalog,
      request.evaluationOptions
    );
    if (initial.matchType !== "none") {
      return Promise.resolve({ evaluation: initial, catalog: request.catalog });
    }

    const normalizedText = initial.normalizedText;
    if (normalizedText.length < 2 || normalizedText.length > 60) {
      return Promise.resolve({ evaluation: initial, catalog: request.catalog });
    }

    const inFlightKey = `${request.challengeId}:${normalizedText}`;
    const existing = this.inFlight.get(inFlightKey);
    if (existing) return existing;

    const validation = this.validateUnmatched(request, initial);
    this.inFlight.set(inFlightKey, validation);
    void validation.then(
      () => this.inFlight.delete(inFlightKey),
      () => this.inFlight.delete(inFlightKey)
    );
    return validation;
  }

  private async validateUnmatched(
    request: HybridValidationRequest,
    initial: ReturnType<typeof evaluateAnswer>
  ): Promise<HybridValidationResult> {
    const normalizedText = initial.normalizedText;
    const cacheKey =
      `outlier:v1:ai-judge:${request.challengeId}:${normalizedText}`;

    let decision: AiJudgeDecision | null = null;
    try {
      const cached = await this.cache.get(cacheKey);
      if (cached !== null) {
        const parsed = CachedDecisionSchema.safeParse(JSON.parse(cached));
        if (parsed.success) {
          decision = parsed.data;
        } else {
          console.warn("AI judge cache entry was invalid", {
            challengeId: request.challengeId
          });
        }
      }
    } catch (error) {
      console.warn("AI judge cache read failed; using deterministic result", {
        challengeId: request.challengeId,
        error: error instanceof Error ? error.message : String(error)
      });
      return { evaluation: initial, catalog: request.catalog };
    }

    if (!decision) {
      let allowed: boolean;
      try {
        allowed = await this.cache.consume(request.playerId);
      } catch (error) {
        console.warn("AI judge rate limit failed; using deterministic result", {
          error: error instanceof Error ? error.message : String(error)
        });
        return { evaluation: initial, catalog: request.catalog };
      }
      if (!allowed) {
        return { evaluation: initial, catalog: request.catalog };
      }

      try {
        decision = await this.aiJudge.judge({
          locale: request.locale,
          prompt: request.prompt,
          challengeType: request.challengeType,
          playerAnswer: request.rawText,
          canonicalAnswers: request.catalog
            .filter((answer) => answer.valid)
            .map(({ canonicalAnswerId, displayName }) => ({
              id: canonicalAnswerId,
              displayName
            }))
        });
      } catch (error) {
        console.warn("AI judge failed; using deterministic result", {
          challengeId: request.challengeId,
          error: error instanceof Error ? error.message : String(error)
        });
        return { evaluation: initial, catalog: request.catalog };
      }
      if (!decision) {
        return { evaluation: initial, catalog: request.catalog };
      }
    }

    const parsedDecision = CachedDecisionSchema.safeParse(decision);
    if (!parsedDecision.success) {
      console.warn("AI judge returned a malformed decision", {
        challengeId: request.challengeId
      });
      return { evaluation: initial, catalog: request.catalog };
    }
    const application = await this.applyDecision(
      request,
      normalizedText,
      parsedDecision.data
    );
    if (application.applied) {
      try {
        await this.cache.set(
          cacheKey,
          JSON.stringify(parsedDecision.data),
          CACHE_TTL_SECONDS
        );
      } catch (error) {
        console.warn("AI judge cache write failed", {
          challengeId: request.challengeId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
    return application.result;
  }

  private async applyDecision(
    request: HybridValidationRequest,
    normalizedText: string,
    decision: AiJudgeDecision
  ): Promise<{ result: HybridValidationResult; applied: boolean }> {
    if (decision.decision === "match_existing") {
      const canonical = request.catalog.find(
        (answer) =>
          answer.valid &&
          answer.canonicalAnswerId === decision.matchedCanonicalId
      );
      if (!canonical) {
        console.warn("AI judge selected an unknown canonical answer", {
          challengeId: request.challengeId
        });
        return {
          result: fallback(
            request.rawText,
            request.locale,
            request.catalog,
            request.evaluationOptions
          ),
          applied: false
        };
      }
      await this.catalogStore.addAlias(
        canonical.canonicalAnswerId,
        request.locale,
        normalizedText
      );
    } else {
      const valid = decision.decision === "new_valid";
      const displayName = valid
        ? decision.canonicalDisplayName?.trim()
        : normalizedText;
      if (valid && (!displayName || !decision.estimatedPriorTier)) {
        console.warn("AI judge returned incomplete new-answer data", {
          challengeId: request.challengeId
        });
        return {
          result: fallback(
            request.rawText,
            request.locale,
            request.catalog,
            request.evaluationOptions
          ),
          applied: false
        };
      }
      await this.catalogStore.addAiAnswer({
        challengeId: request.challengeId,
        locale: request.locale,
        normalizedText,
        displayName: displayName ?? normalizedText,
        priorWeight:
          valid && decision.estimatedPriorTier
            ? priorWeightForTier(decision.estimatedPriorTier, request.catalog)
            : 0,
        valid
      });
    }

    await request.invalidateCatalog?.();
    const catalog = await this.catalogStore.getCatalog(
      request.challengeId,
      request.locale
    );
    const evaluated = evaluateAnswer(
      request.rawText,
      request.locale,
      catalog,
      request.evaluationOptions
    );
    const applied =
      decision.decision === "match_existing"
        ? evaluated.valid &&
          evaluated.canonicalAnswerId === decision.matchedCanonicalId
        : decision.decision === "new_valid"
          ? evaluated.valid
          : evaluated.matched && !evaluated.valid;
    if (!applied) {
      return {
        result: fallback(
          request.rawText,
          request.locale,
          request.catalog,
          request.evaluationOptions
        ),
        applied: false
      };
    }
    return {
      result: {
        evaluation:
          decision.decision === "new_valid" && evaluated.valid
            ? { ...evaluated, matchType: "ai_learned" }
            : evaluated,
        catalog
      },
      applied
    };
  }
}

export function createPostgresHybridAnswerCatalog(
  connection: string | DbConnection
): HybridAnswerCatalog {
  const ownsConnection = typeof connection === "string";
  const { db, close } = ownsConnection ? createDb(connection) : connection;

  return {
    async getCatalog(challengeId, locale) {
      const rows = await db
        .select({
          canonicalAnswerId: canonicalAnswers.id,
          displayName: canonicalAnswers.text,
          valid: challengeAnswers.valid,
          priorWeight: challengeAnswers.priorWeight
        })
        .from(challengeAnswers)
        .innerJoin(
          canonicalAnswers,
          eq(challengeAnswers.canonicalAnswerId, canonicalAnswers.id)
        )
        .where(eq(challengeAnswers.challengeId, challengeId));
      const answerIds = rows.map((row) => row.canonicalAnswerId);
      const aliases = answerIds.length
        ? await db
            .select({
              canonicalAnswerId: answerAliases.canonicalAnswerId,
              text: answerAliases.text
            })
            .from(answerAliases)
            .where(
              and(
                eq(answerAliases.locale, locale),
                inArray(answerAliases.canonicalAnswerId, answerIds)
              )
            )
        : [];
      const aliasesByAnswer = new Map<string, string[]>();
      for (const alias of aliases) {
        const values = aliasesByAnswer.get(alias.canonicalAnswerId) ?? [];
        values.push(alias.text);
        aliasesByAnswer.set(alias.canonicalAnswerId, values);
      }
      return rows.map((row) => ({
        ...row,
        aliases: aliasesByAnswer.get(row.canonicalAnswerId) ?? []
      }));
    },

    async addAlias(canonicalAnswerId, locale, alias) {
      const normalizedText = normalizeAnswer(alias, locale).normalized;
      if (!normalizedText) return;
      await db
        .insert(answerAliases)
        .values({
          canonicalAnswerId,
          locale,
          text: alias,
          normalizedText
        })
        .onConflictDoNothing({
          target: [
            answerAliases.canonicalAnswerId,
            answerAliases.locale,
            answerAliases.normalizedText
          ]
        });
    },

    async addAiAnswer(input) {
      const aliasNormalized = normalizeAnswer(input.displayName, input.locale).normalized;
      return db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select pg_advisory_xact_lock(
            hashtext(${input.challengeId}),
            hashtext(${input.normalizedText})
          )
        `);
        const [existing] = await transaction
          .select({ id: canonicalAnswers.id })
          .from(challengeAnswers)
          .innerJoin(
            canonicalAnswers,
            eq(challengeAnswers.canonicalAnswerId, canonicalAnswers.id)
          )
          .leftJoin(
            answerAliases,
            and(
              eq(answerAliases.canonicalAnswerId, canonicalAnswers.id),
              eq(answerAliases.locale, input.locale)
            )
          )
          .where(
            and(
              eq(challengeAnswers.challengeId, input.challengeId),
              or(
                eq(canonicalAnswers.normalizedText, input.normalizedText),
                eq(answerAliases.normalizedText, input.normalizedText)
              )
            )
          )
          .limit(1);
        if (existing) return existing.id;

        const [canonical] = await transaction
          .insert(canonicalAnswers)
          .values({
            text: input.displayName,
            normalizedText: aliasNormalized,
            source: "ai"
          })
          .returning({ id: canonicalAnswers.id });
        if (!canonical) {
          throw new Error("Unable to create AI-learned canonical answer");
        }
        await transaction.insert(challengeAnswers).values({
          challengeId: input.challengeId,
          canonicalAnswerId: canonical.id,
          valid: input.valid,
          priorWeight: input.priorWeight
        });
        if (input.valid && aliasNormalized !== input.normalizedText) {
          await transaction
            .insert(answerAliases)
            .values({
              canonicalAnswerId: canonical.id,
              locale: input.locale,
              text: input.normalizedText,
              normalizedText: input.normalizedText
            })
            .onConflictDoNothing({
              target: [
                answerAliases.canonicalAnswerId,
                answerAliases.locale,
                answerAliases.normalizedText
              ]
            });
        }
        return canonical.id;
      });
    },
    ...(ownsConnection ? { close } : {})
  };
}
