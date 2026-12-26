import { describe, expect, it } from "vitest";
import {
  AnswerEvaluationSchema,
  AnswerMatchTypeSchema,
  ChallengeTypeSchema,
  LocaleSchema,
  RarityTierSchema,
  RoomJoinSchema,
  RoundSubmitSchema
} from "./index.js";

describe("shared evaluation schemas", () => {
  it.each(["pt", "en"])("accepts locale %s", (locale) => {
    expect(LocaleSchema.parse(locale)).toBe(locale);
  });

  it("rejects unsupported locales", () => {
    expect(LocaleSchema.safeParse("es").success).toBe(false);
  });

  it.each(["closed", "semi_open", "creative"])(
    "accepts challenge type %s",
    (challengeType) => {
      expect(ChallengeTypeSchema.parse(challengeType)).toBe(challengeType);
    }
  );

  it("rejects unsupported challenge types", () => {
    expect(ChallengeTypeSchema.safeParse("open").success).toBe(false);
  });

  it.each(["OUTLIER", "UNCOMMON", "COMMON", "INVALID"])(
    "accepts rarity tier %s",
    (tier) => {
      expect(RarityTierSchema.parse(tier)).toBe(tier);
    }
  );

  it("rejects unsupported rarity tiers", () => {
    expect(RarityTierSchema.safeParse("RARE").success).toBe(false);
  });

  it.each(["exact", "normalized", "fuzzy", "none"])(
    "accepts match type %s",
    (matchType) => {
      expect(AnswerMatchTypeSchema.parse(matchType)).toBe(matchType);
    }
  );

  it("rejects unsupported match types", () => {
    expect(AnswerMatchTypeSchema.safeParse("semantic").success).toBe(false);
  });

  const validEvaluation = {
    rawText: "  Lisbon ",
    normalizedText: "lisbon",
    matched: true,
    valid: true,
    canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440000",
    displayName: "Lisbon",
    matchType: "normalized",
    estimatedProbability: 0.05,
    score: 43,
    tier: "OUTLIER"
  };

  it("accepts a complete answer evaluation", () => {
    expect(AnswerEvaluationSchema.parse(validEvaluation)).toEqual(
      validEvaluation
    );
  });

  it("accepts unmatched answers with nullable catalog fields", () => {
    expect(
      AnswerEvaluationSchema.parse({
        ...validEvaluation,
        matched: false,
        valid: false,
        canonicalAnswerId: null,
        displayName: null,
        matchType: "none",
        estimatedProbability: 0,
        score: 0,
        tier: "INVALID"
      }).canonicalAnswerId
    ).toBeNull();
  });

  it.each([
    { score: -1 },
    { score: 101 },
    { score: 1.5 },
    { estimatedProbability: -0.01 },
    { estimatedProbability: 1.01 },
    { canonicalAnswerId: "not-a-uuid" },
    { matchType: "close" },
    { tier: "RARE" }
  ])("rejects an invalid evaluation field: %o", (override) => {
    expect(
      AnswerEvaluationSchema.safeParse({
        ...validEvaluation,
        ...override
      }).success
    ).toBe(false);
  });
});

describe("RoomJoinSchema", () => {
  it("accepts a room code and trims a valid nickname", () => {
    expect(
      RoomJoinSchema.parse({ roomCode: "ABCD", nickname: "  Alex  " })
    ).toEqual({ roomCode: "ABCD", nickname: "Alex" });
  });

  it.each([
    { roomCode: "abcD", nickname: "Alex" },
    { roomCode: "ABCDE", nickname: "Alex" },
    { roomCode: "ABCD", nickname: " A " },
    { roomCode: "ABCD", nickname: "x".repeat(21) }
  ])("rejects invalid room join data", (value) => {
    expect(RoomJoinSchema.safeParse(value).success).toBe(false);
  });
});

describe("RoundSubmitSchema", () => {
  const validSubmission = {
    roomId: "550e8400-e29b-41d4-a716-446655440000",
    roundId: "550e8400-e29b-41d4-a716-446655440001",
    requestId: "550e8400-e29b-41d4-a716-446655440002",
    answer: "  answer  "
  };

  it("accepts UUID identifiers and trims the answer", () => {
    expect(RoundSubmitSchema.parse(validSubmission)).toEqual({
      ...validSubmission,
      answer: "answer"
    });
  });

  it.each([
    { ...validSubmission, roomId: "not-a-uuid" },
    { ...validSubmission, roundId: "not-a-uuid" },
    { ...validSubmission, requestId: "not-a-uuid" },
    { ...validSubmission, answer: "   " },
    { ...validSubmission, answer: "x".repeat(101) }
  ])("rejects invalid round submission data", (value) => {
    expect(RoundSubmitSchema.safeParse(value).success).toBe(false);
  });
});
