import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Locale } from "@outlier/contracts";
import { normalizeAnswer } from "@outlier/game-engine";
import type { ChallengeCatalogEntry } from "@outlier/game-engine";
import { GeminiAiJudge, GroqAiJudge } from "./ai-judge.js";
import type { AiJudge, AiJudgeDecision } from "./ai-judge.js";
import {
  HybridAnswerValidator,
  type AiJudgeCache,
  type HybridAnswerCatalog,
  type HybridValidationRequest
} from "./hybrid-validator.js";

class MemoryHybridCatalog implements HybridAnswerCatalog {
  private readonly entries = new Map<string, ChallengeCatalogEntry[]>();

  constructor(initial: ChallengeCatalogEntry[]) {
    this.entries.set("challenge", structuredClone(initial));
  }

  async getCatalog(challengeId: string, _locale: Locale) {
    return structuredClone(this.entries.get(challengeId) ?? []);
  }

  async addAlias(
    canonicalAnswerId: string,
    locale: Locale,
    alias: string
  ): Promise<void> {
    const entry = this.entries
      .get("challenge")
      ?.find((candidate) => candidate.canonicalAnswerId === canonicalAnswerId);
    if (!entry) throw new Error("Missing canonical answer");
    const normalized = normalizeAnswer(alias, locale).normalized;
    if (
      !entry.aliases.some(
        (existing) => normalizeAnswer(existing, locale).normalized === normalized
      )
    ) {
      entry.aliases.push(alias);
    }
  }

  async addAiAnswer(input: {
    challengeId: string;
    locale: Locale;
    normalizedText: string;
    displayName: string;
    priorWeight: number;
    valid: boolean;
  }) {
    const entries = this.entries.get(input.challengeId) ?? [];
    const existing = entries.find((entry) =>
      [entry.displayName, ...entry.aliases].some(
        (text) =>
          normalizeAnswer(text, input.locale).normalized === input.normalizedText
      )
    );
    if (existing) return existing.canonicalAnswerId;
    const displayNormalized = normalizeAnswer(
      input.displayName,
      input.locale
    ).normalized;
    entries.push({
      canonicalAnswerId: randomUUID(),
      displayName: input.displayName,
      aliases:
        input.valid && displayNormalized !== input.normalizedText
          ? [input.normalizedText]
          : [],
      valid: input.valid,
      priorWeight: input.priorWeight
    });
    this.entries.set(input.challengeId, entries);
    return entries[entries.length - 1]!.canonicalAnswerId;
  }
}

class MemoryAiJudgeCache implements AiJudgeCache {
  private readonly values = new Map<string, string>();
  private readonly calls = new Map<string, number>();
  allowed = true;

  async get(key: string) {
    return this.values.get(key) ?? null;
  }

  async set(key: string, value: string) {
    this.values.set(key, value);
  }

  async consume(playerId: string) {
    this.calls.set(playerId, (this.calls.get(playerId) ?? 0) + 1);
    return this.allowed;
  }
}

const existingId = "550e8400-e29b-41d4-a716-446655440020";
const baseCatalog: ChallengeCatalogEntry[] = [
  {
    canonicalAnswerId: existingId,
    displayName: "Guitarra portuguesa",
    aliases: [],
    valid: true,
    priorWeight: 60
  }
];

function request(
  catalog: ChallengeCatalogEntry[] = baseCatalog,
  rawText = "unlisted answer"
): HybridValidationRequest {
  return {
    challengeId: "challenge",
    locale: "pt",
    prompt: "Name an instrument",
    challengeType: "closed",
    playerId: "player",
    rawText,
    catalog
  };
}

function decision(
  overrides: Partial<AiJudgeDecision>
): AiJudgeDecision {
  return {
    decision: "invalid",
    matchedCanonicalId: null,
    canonicalDisplayName: null,
    estimatedPriorTier: null,
    reason: "not relevant",
    ...overrides
  };
}

function createValidator(
  catalog: MemoryHybridCatalog,
  judge: AiJudge,
  cache = new MemoryAiJudgeCache()
) {
  return {
    validator: new HybridAnswerValidator(catalog, judge, cache),
    cache
  };
}

describe("HybridAnswerValidator", () => {
  it("degrades without an API key", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const judge = new GeminiAiJudge("");
      await expect(
        judge.judge({
          locale: "en",
          prompt: "Name an instrument",
          challengeType: "closed",
          playerAnswer: "charango",
          canonicalAnswers: []
        })
      ).resolves.toBeNull();
    } finally {
      warn.mockRestore();
    }
  });

  it("never invokes AI for deterministic valid or negative-cache matches", async () => {
    const negative = {
      canonicalAnswerId: randomUUID(),
      displayName: "Known invalid",
      aliases: [],
      valid: false,
      priorWeight: 0
    };
    const catalog = new MemoryHybridCatalog([...baseCatalog, negative]);
    const judge: AiJudge = { judge: vi.fn() };
    const { validator } = createValidator(catalog, judge);

    const valid = await validator.validate(request(baseCatalog, "Guitarra portuguesa"));
    const invalid = await validator.validate(
      request([...baseCatalog, negative], "Known invalid")
    );

    expect(valid.evaluation.valid).toBe(true);
    expect(invalid.evaluation.valid).toBe(false);
    expect(judge.judge).not.toHaveBeenCalled();
  });

  it("learns an existing alias and resolves the next submission deterministically", async () => {
    const catalog = new MemoryHybridCatalog([
      ...baseCatalog,
      {
        canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440024",
        displayName: "Guitarra-portuguesa",
        aliases: [],
        valid: true,
        priorWeight: 10
      }
    ]);
    const judge: AiJudge = {
      judge: vi.fn().mockResolvedValue(
        decision({
          decision: "match_existing",
          matchedCanonicalId: existingId
        })
      )
    };
    const { validator } = createValidator(catalog, judge);

    const initialCatalog = await catalog.getCatalog("challenge", "pt");
    const first = await validator.validate(
      request(initialCatalog, "guitarraportuguesa")
    );
    const second = await validator.validate(
      request(first.catalog, "guitarraportuguesa")
    );

    expect(first.evaluation.canonicalAnswerId).toBe(existingId);
    expect(first.catalog[0]?.aliases).toContain("guitarraportuguesa");
    expect(second.evaluation.canonicalAnswerId).toBe(existingId);
    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it("applies normalized Groq matches despite irrelevant metadata and long reasons", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  decision: "match_existing",
                  matchedCanonicalId: existingId,
                  canonicalDisplayName: "Irrelevant model metadata",
                  estimatedPriorTier: "COMMON",
                  reason: "r".repeat(250)
                })
              }
            }
          ]
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const catalog = new MemoryHybridCatalog(baseCatalog);
      const { validator } = createValidator(
        catalog,
        new GroqAiJudge("test-api-key")
      );

      const result = await validator.validate(request(baseCatalog, "charango"));

      expect(result.evaluation.valid).toBe(true);
      expect(result.catalog[0]?.aliases).toContain("charango");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("persists new valid answers with an outlier prior and a real score", async () => {
    const catalog = new MemoryHybridCatalog(baseCatalog);
    const judge: AiJudge = {
      judge: vi.fn().mockResolvedValue(
        decision({
          decision: "new_valid",
          canonicalDisplayName: "Charango",
          estimatedPriorTier: "OUTLIER"
        })
      )
    };
    const { validator } = createValidator(catalog, judge);

    const first = await validator.validate(request(baseCatalog, "charango"));
    const second = await validator.validate(
      request(first.catalog, "Charango")
    );

    expect(first.evaluation).toMatchObject({
      valid: true,
      matchType: "ai_learned",
      tier: "OUTLIER"
    });
    expect(first.evaluation.score).toBeGreaterThan(0);
    expect(first.catalog.find((answer) => answer.displayName === "Charango"))
      .toMatchObject({ valid: true, priorWeight: 0.96 });
    expect(second.evaluation.valid).toBe(true);
    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it("scales an uncommon learned prior to the valid catalog weight", async () => {
    const catalog = new MemoryHybridCatalog(baseCatalog);
    const judge: AiJudge = {
      judge: vi.fn().mockResolvedValue(
        decision({
          decision: "new_valid",
          canonicalDisplayName: "Charango",
          estimatedPriorTier: "UNCOMMON"
        })
      )
    };
    const { validator } = createValidator(catalog, judge);

    const result = await validator.validate(request(baseCatalog, "charango"));

    expect(result.catalog.find((answer) => answer.displayName === "Charango"))
      .toMatchObject({ valid: true, priorWeight: 7.5 });
    expect(result.evaluation.tier).toBe("UNCOMMON");
    expect(result.evaluation.estimatedProbability).toBeGreaterThan(0.1);
    expect(result.evaluation.estimatedProbability).toBeLessThan(0.11);
  });

  it("keeps a learned common answer common in a high-weight catalog", async () => {
    const highWeightCatalog = [{ ...baseCatalog[0]!, priorWeight: 1500 }];
    const catalog = new MemoryHybridCatalog(highWeightCatalog);
    const judge: AiJudge = {
      judge: vi.fn().mockResolvedValue(
        decision({
          decision: "new_valid",
          canonicalDisplayName: "Charango",
          estimatedPriorTier: "COMMON"
        })
      )
    };
    const { validator } = createValidator(catalog, judge);

    const result = await validator.validate(
      request(highWeightCatalog, "charango")
    );

    expect(result.catalog.find((answer) => answer.displayName === "Charango"))
      .toMatchObject({ valid: true, priorWeight: 345 });
    expect(result.evaluation).toMatchObject({
      valid: true,
      matchType: "ai_learned",
      tier: "COMMON"
    });
    expect(result.evaluation.estimatedProbability).toBeGreaterThanOrEqual(0.15);
  });

  it("persists invalid answers so repeated submissions bypass AI", async () => {
    const catalog = new MemoryHybridCatalog(baseCatalog);
    const judge: AiJudge = {
      judge: vi.fn().mockResolvedValue(decision({ decision: "invalid" }))
    };
    const { validator } = createValidator(catalog, judge);

    const first = await validator.validate(request(baseCatalog, "nonsenseword"));
    const second = await validator.validate(
      request(first.catalog, "nonsenseword")
    );

    expect(first.evaluation.tier).toBe("INVALID");
    expect(second.evaluation.valid).toBe(false);
    expect(first.catalog.some((answer) => !answer.valid)).toBe(true);
    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it("does not cache a decision with an unknown canonical answer ID", async () => {
    const catalog = new MemoryHybridCatalog(baseCatalog);
    const judge: AiJudge = {
      judge: vi.fn().mockResolvedValue(
        decision({
          decision: "match_existing",
          matchedCanonicalId: "unknown-canonical-id"
        })
      )
    };
    const cache = new MemoryAiJudgeCache();
    const set = vi.spyOn(cache, "set");
    const { validator } = createValidator(catalog, judge, cache);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    try {
      const result = await validator.validate(request(baseCatalog, "charango"));
      expect(result.evaluation.valid).toBe(false);
      expect(set).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("falls back to deterministic invalid when AI throws or the AI budget is exhausted", async () => {
    const catalog = new MemoryHybridCatalog(baseCatalog);
    const failingJudge: AiJudge = {
      judge: vi.fn().mockRejectedValue(new Error("network failure"))
    };
    const { validator, cache } = createValidator(catalog, failingJudge);

    const failed = await validator.validate(request(baseCatalog, "unknown one"));
    expect(failed.evaluation.valid).toBe(false);

    cache.allowed = false;
    const limited = await validator.validate(request(baseCatalog, "unknown two"));
    expect(limited.evaluation.valid).toBe(false);
    expect(failingJudge.judge).toHaveBeenCalledTimes(1);
  });
});
