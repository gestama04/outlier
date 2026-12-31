import { describe, expect, it } from "vitest";
import {
  evaluateAnswer,
  normalizeAnswer,
  resolveAnswer,
  scoreAnswer,
  type ChallengeCatalogEntry
} from "./index.js";

const catalog: ChallengeCatalogEntry[] = [
  {
    canonicalAnswerId: "france",
    displayName: "France",
    aliases: ["French Republic"],
    valid: true,
    priorWeight: 70
  },
  {
    canonicalAnswerId: "portugal",
    displayName: "Portugal",
    aliases: ["Portuguese Republic"],
    valid: true,
    priorWeight: 30
  }
];

describe("normalizeAnswer", () => {
  it.each([
    ["o gato", "pt", "gato"],
    ["a casa", "pt", "casa"],
    ["os cães", "pt", "cães"],
    ["as flores", "pt", "flores"],
    ["um livro", "pt", "livro"],
    ["uma maçã", "pt", "maçã"],
    ["uns amigos", "pt", "amigos"],
    ["umas árvores", "pt", "árvores"]
  ] as const)("removes Portuguese article from %s", (raw, locale, expected) => {
    expect(normalizeAnswer(raw, locale).normalized).toBe(expected);
  });

  it.each([
    ["the dog", "dog"],
    ["a dog", "dog"],
    ["an apple", "apple"]
  ])("removes English article from %s", (raw, expected) => {
    expect(normalizeAnswer(raw, "en").normalized).toBe(expected);
  });

  it("keeps a diacritic in the normalized value but removes it from the lookup key", () => {
    expect(normalizeAnswer("  AÇÃO  ", "pt")).toEqual({
      normalized: "ação",
      lookupKey: "acao"
    });
  });

  it("normalizes decomposed Unicode to NFC", () => {
    expect(normalizeAnswer("cafe\u0301", "pt")).toEqual({
      normalized: "café",
      lookupKey: "cafe"
    });
  });

  it("trims, lowercases, collapses spaces, and strips edge punctuation", () => {
    expect(normalizeAnswer("  !!!  THE   RED fox?!  ", "en")).toEqual({
      normalized: "red fox",
      lookupKey: "red fox"
    });
  });

  it("does not remove an article that is not the first token", () => {
    expect(normalizeAnswer("rock and the roll", "en").normalized).toBe(
      "rock and the roll"
    );
  });

  it("preserves single-token inputs that match an article (e.g. chemical symbols)", () => {
    expect(normalizeAnswer("O", "pt").normalized).toBe("o");
    expect(normalizeAnswer("Os", "pt").normalized).toBe("os");
    expect(normalizeAnswer("a", "en").normalized).toBe("a");
  });
});

describe("resolveAnswer", () => {
  it("matches an exact normalized canonical name", () => {
    expect(resolveAnswer("France", "en", catalog)).toMatchObject({
      matched: true,
      canonicalAnswerId: "france",
      matchType: "exact"
    });
  });

  it("matches an exact alias", () => {
    expect(resolveAnswer("French Republic", "en", catalog)).toMatchObject({
      canonicalAnswerId: "france",
      matchType: "exact"
    });
  });

  it("matches diacritic-insensitively without altering display spelling", () => {
    const entries = [
      {
        canonicalAnswerId: "sao-paulo",
        displayName: "São Paulo",
        aliases: [],
        valid: true,
        priorWeight: 1
      }
    ];
    expect(resolveAnswer("Sao Paulo", "pt", entries)).toMatchObject({
      displayName: "São Paulo",
      matchType: "normalized"
    });
  });

  it.each([
    ["frnace", "france"],
    ["portugla", "portugal"],
    ["frnace!", "france"]
  ])("fuzzy-matches a one-edit typo %s", (raw, canonicalAnswerId) => {
    expect(resolveAnswer(raw, "en", catalog)).toMatchObject({
      canonicalAnswerId,
      matchType: "fuzzy"
    });
  });

  it("supports adjacent transpositions in a fuzzy match", () => {
    expect(resolveAnswer("portuagl", "en", catalog)).toMatchObject({
      canonicalAnswerId: "portugal",
      matchType: "fuzzy"
    });
  });

  it("allows distance two for sufficiently long strings", () => {
    const entries = [
      {
        canonicalAnswerId: "switzerland",
        displayName: "Switzerland",
        aliases: [],
        valid: true,
        priorWeight: 1
      }
    ];
    expect(resolveAnswer("switzxrlanx", "en", entries)).toMatchObject({
      canonicalAnswerId: "switzerland",
      matchType: "fuzzy"
    });
  });

  it("supports unrestricted transposition distances", () => {
    const entries = [
      {
        canonicalAnswerId: "transposed",
        displayName: "abcdefabc",
        aliases: [],
        valid: true,
        priorWeight: 1
      }
    ];
    expect(resolveAnswer("abcdefca", "en", entries)).toMatchObject({
      canonicalAnswerId: "transposed",
      matchType: "fuzzy"
    });
  });

  it("does not fuzzy-match short input strings", () => {
    expect(resolveAnswer("fran", "en", catalog).matchType).toBe("none");
  });

  it("does not fuzzy-match short catalog candidates", () => {
    const entries = [
      {
        canonicalAnswerId: "cat",
        displayName: "cat",
        aliases: [],
        valid: true,
        priorWeight: 1
      }
    ];
    expect(resolveAnswer("bat", "en", entries).matchType).toBe("none");
  });

  it("returns no match when equally close candidates have different identities", () => {
    const entries = [
      {
        canonicalAnswerId: "cat",
        displayName: "cat",
        aliases: [],
        valid: true,
        priorWeight: 1
      },
      {
        canonicalAnswerId: "cot",
        displayName: "cot",
        aliases: [],
        valid: true,
        priorWeight: 1
      }
    ];
    expect(resolveAnswer("cut", "en", entries).matchType).toBe("none");
  });

  it("does not treat tied aliases of the same answer as ambiguous", () => {
    const entries = [
      {
        canonicalAnswerId: "france",
        displayName: "France",
        aliases: ["Francia"],
        valid: true,
        priorWeight: 1
      }
    ];
    expect(resolveAnswer("frnce", "en", entries).canonicalAnswerId).toBe(
      "france"
    );
  });

  it("matches invalid catalog entries as a negative cache", () => {
    const entries = [
      {
        canonicalAnswerId: "invalid",
        displayName: "Atlantis",
        aliases: [],
        valid: false,
        priorWeight: 0
      }
    ];
    expect(resolveAnswer("Atlantis", "en", entries)).toMatchObject({
      matched: true,
      valid: false,
      canonicalAnswerId: "invalid",
      matchType: "exact"
    });
  });

  it("does not fuzzy-match a negative-cache entry", () => {
    const entries = [
      {
        canonicalAnswerId: "valid-answer",
        displayName: "Planet Venus",
        aliases: [],
        valid: true,
        priorWeight: 1
      },
      {
        canonicalAnswerId: "invalid-answer",
        displayName: "Planet Mars",
        aliases: [],
        valid: false,
        priorWeight: 0
      }
    ];

    expect(resolveAnswer("planet marz", "en", entries)).toMatchObject({
      matched: false,
      canonicalAnswerId: null,
      matchType: "none"
    });
  });

  it("matches negative-cache entries exactly and diacritic-insensitively", () => {
    const entries = [
      {
        canonicalAnswerId: "invalid-answer",
        displayName: "Açúcar",
        aliases: [],
        valid: false,
        priorWeight: 0
      }
    ];

    expect(resolveAnswer("Açúcar", "pt", entries)).toMatchObject({
      matched: true,
      valid: false,
      canonicalAnswerId: "invalid-answer",
      matchType: "exact"
    });
    expect(resolveAnswer("Acucar", "pt", entries)).toMatchObject({
      matched: true,
      valid: false,
      canonicalAnswerId: "invalid-answer",
      matchType: "normalized"
    });
  });

  it("returns none for unknown answers", () => {
    expect(resolveAnswer("planet mars", "en", catalog)).toMatchObject({
      matched: false,
      canonicalAnswerId: null,
      matchType: "none"
    });
  });

  it("does not guess between duplicate exact catalog identities", () => {
    expect(
      resolveAnswer(
        "France",
        "en",
        catalog.concat({
          canonicalAnswerId: "other-france",
          displayName: "France",
          aliases: [],
          valid: true,
          priorWeight: 1
        })
      ).matchType
    ).toBe("none");
  });
});

describe("scoreAnswer", () => {
  const priors = [
    { canonicalAnswerId: "common", valid: true, priorWeight: 90 },
    { canonicalAnswerId: "rare", valid: true, priorWeight: 10 },
    { canonicalAnswerId: "invalid", valid: false, priorWeight: 100 }
  ];

  it("uses a 100-submission prior to smooth cold-start probabilities", () => {
    const score = scoreAnswer({
      valid: true,
      canonicalAnswerId: "common",
      count: 0,
      totalValidSubmissions: 0,
      priorCatalog: priors
    });
    expect(score.estimatedProbability).toBeCloseTo(0.855);
    expect(score.tier).toBe("COMMON");
  });

  it("normalizes prior weights and reserves mass for unseen answers", () => {
    const score = scoreAnswer({
      valid: true,
      canonicalAnswerId: "rare",
      count: 0,
      totalValidSubmissions: 0,
      priorCatalog: priors
    });
    expect(score.estimatedProbability).toBeCloseTo(0.095);
  });

  it("uses residual OTHER mass for an unseen valid answer", () => {
    const score = scoreAnswer({
      valid: true,
      canonicalAnswerId: null,
      count: 0,
      totalValidSubmissions: 0,
      priorCatalog: priors
    });
    expect(score.estimatedProbability).toBeCloseTo(0.05);
    expect(score.score).toBe(70);
  });

  it("uses residual mass when an unseen answer has an unlisted identity", () => {
    const score = scoreAnswer({
      valid: true,
      canonicalAnswerId: "unlisted-answer",
      count: 0,
      totalValidSubmissions: 0,
      priorCatalog: priors
    });
    expect(score.estimatedProbability).toBeCloseTo(0.05);
    expect(score.score).toBe(70);
  });

  it("caps unseen valid answers at 70", () => {
    expect(
      scoreAnswer({
        valid: true,
        canonicalAnswerId: null,
        count: 0,
        totalValidSubmissions: 0,
        priorCatalog: priors
      }).score
    ).toBe(70);
    expect(
      scoreAnswer({
        valid: true,
        canonicalAnswerId: null,
        count: 0,
        totalValidSubmissions: 10_000,
        priorCatalog: priors
      }).score
    ).toBe(70);
  });

  it("gives invalid answers zero score and the INVALID tier", () => {
    expect(
      scoreAnswer({
        valid: false,
        canonicalAnswerId: null,
        count: 0,
        totalValidSubmissions: 0,
        priorCatalog: priors
      })
    ).toEqual({ estimatedProbability: 0, score: 0, tier: "INVALID" });
  });

  it.each([
    [0.05, "OUTLIER"],
    [0.099, "OUTLIER"],
    [0.10, "UNCOMMON"],
    [0.149, "UNCOMMON"],
    [0.15, "COMMON"]
  ] as const)("classifies probability %s as %s", (otherPriorMass, tier) => {
    const score = scoreAnswer({
      valid: true,
      canonicalAnswerId: null,
      count: 0,
      totalValidSubmissions: 0,
      priorCatalog: [],
      otherPriorMass
    });
    expect(score.tier).toBe(tier);
  });

  it("calculates score with the calibrated power curve", () => {
    const score = scoreAnswer({
      valid: true,
      canonicalAnswerId: "rare",
      count: 0,
      totalValidSubmissions: 0,
      priorCatalog: priors
    });
    expect(score.score).toBe(
      Math.max(
        1,
        Math.min(
          100,
          Math.round(100 * Math.pow(1 - score.estimatedProbability, 3.4))
        )
      )
    );
  });

  it.each([
    [0.013, 96],
    [0.05, 84],
    [0.1, 70],
    [0.15, 58]
  ])("scores a known answer at probability %s with the calibrated curve", (probability, expected) => {
    const score = scoreAnswer({
      valid: true,
      canonicalAnswerId: "known",
      count: 0,
      totalValidSubmissions: 0,
      priorCatalog: [
        { canonicalAnswerId: "known", valid: true, priorWeight: probability },
        {
          canonicalAnswerId: "other",
          valid: true,
          priorWeight: 0.95 - probability
        }
      ]
    });
    expect(score.estimatedProbability).toBeCloseTo(probability);
    expect(score.score).toBe(expected);
  });

  it("keeps a valid answer at the minimum score for very high probability", () => {
    const score = scoreAnswer({
      valid: true,
      canonicalAnswerId: null,
      count: 0,
      totalValidSubmissions: 0,
      priorCatalog: [],
      otherPriorMass: 0.99
    });
    expect(score.score).toBe(1);
  });

  it("validates smoothing inputs instead of producing invalid probabilities", () => {
    expect(() =>
      scoreAnswer({
        valid: true,
        canonicalAnswerId: null,
        count: 2,
        totalValidSubmissions: 1,
        priorCatalog: priors
      })
    ).toThrow(RangeError);
  });
});

describe("evaluateAnswer", () => {
  it("combines normalization, catalog resolution, and scoring", () => {
    expect(
      evaluateAnswer("  FRANCE! ", "en", catalog, {
        totalValidSubmissions: 100,
        submissionCounts: { france: 10 }
      })
    ).toMatchObject({
      normalizedText: "france",
      matched: true,
      valid: true,
      canonicalAnswerId: "france",
      matchType: "exact"
    });
  });

  it("keeps an invalid cached answer invalid", () => {
    expect(
      evaluateAnswer(
        "Atlantis",
        "en",
        [
          {
            canonicalAnswerId: "atlantis",
            displayName: "Atlantis",
            aliases: [],
            valid: false,
            priorWeight: 0
          }
        ]
      )
    ).toMatchObject({
      matched: true,
      valid: false,
      score: 0,
      tier: "INVALID"
    });
  });

  it("can score an explicitly valid unmatched answer with the residual prior", () => {
    expect(
      evaluateAnswer("A new response", "en", catalog, {
        unmatchedValid: true
      })
    ).toMatchObject({
      matched: false,
      valid: true,
      canonicalAnswerId: null,
      estimatedProbability: 0.05,
      score: 70
    });
  });

  it("treats unmatched answers as invalid unless explicitly allowed", () => {
    expect(evaluateAnswer("A new response", "en", catalog)).toMatchObject({
      matched: false,
      valid: false,
      score: 0,
      tier: "INVALID"
    });
  });
});
