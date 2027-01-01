import { describe, expect, it } from "vitest";
import {
  AnswerEvaluationSchema,
  AnswerMatchTypeSchema,
  ChallengeTypeSchema,
  CrowdAnswerStatSchema,
  DailyChallengeResponseSchema,
  DailyQuerySchema,
  DailySubmissionResultSchema,
  DailySubmitRequestSchema,
  CreateRoomRequestSchema,
  JoinRoomPayloadSchema,
  LocaleSchema,
  RoomPhaseSchema,
  RoomPlayerSchema,
  RoomRevealEntrySchema,
  RoomStateSchema,
  RarityTierSchema,
  RoomSettingsSchema,
  RoomJoinSchema,
  RoundSubmitSchema
} from "./index.js";

describe("multiplayer room schemas", () => {
  it("validates room phases, settings, players, and state", () => {
    expect(RoomPhaseSchema.parse("LOBBY")).toBe("LOBBY");
    expect(CreateRoomRequestSchema.parse({ nickname: " Alex " })).toEqual({
      nickname: "Alex",
      locale: "en",
      totalRounds: 5,
      roundDurationSec: 30
    });
    expect(JoinRoomPayloadSchema.parse({ code: " abcd ", nickname: " Alex " })).toEqual({
      code: "ABCD",
      nickname: "Alex"
    });
  });

  it("allows up to twenty rounds for room settings and creation", () => {
    expect(RoomSettingsSchema.parse({ totalRounds: 20 }).totalRounds).toBe(20);
    expect(CreateRoomRequestSchema.parse({ nickname: "Alex", totalRounds: 20 }).totalRounds).toBe(20);
    expect(RoomSettingsSchema.safeParse({ totalRounds: 21 }).success).toBe(false);
    expect(CreateRoomRequestSchema.safeParse({ nickname: "Alex", totalRounds: 21 }).success).toBe(false);
  });

  it("accepts a complete authoritative room state", () => {
    const playerId = "550e8400-e29b-41d4-a716-446655440000";
    const state = {
      code: "AB2D",
      phase: "LOBBY",
      hostPlayerId: playerId,
      settings: { locale: "en", totalRounds: 5, roundDurationSec: 30 },
      players: [{ playerId, nickname: "Alex", connected: true, isHost: true, score: 0, hasSubmitted: false }],
      currentRound: 0,
      totalRounds: 5,
      prompt: null,
      roundEndsAt: null,
      reveal: null,
      serverNow: "2025-01-02T03:04:05.000Z"
    };
    expect(RoomStateSchema.parse(state)).toEqual(state);
  });
});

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

  it.each(["exact", "normalized", "alias", "fuzzy", "ai_learned", "none"])(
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
    expect(
      RoomJoinSchema.parse({ roomCode: "AB2D", nickname: "Alex" }).roomCode
    ).toBe("AB2D");
  });

  it.each([
    { roomCode: "abcD", nickname: "Alex" },
    { roomCode: "ABCDE", nickname: "Alex" },
    { roomCode: "AB1D", nickname: "Alex" },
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

  describe("daily mode schemas", () => {
    const dailyChallengeId = "550e8400-e29b-41d4-a716-446655440010";
    const submissionId = "550e8400-e29b-41d4-a716-446655440011";
    const validEvaluation = {
      rawText: "San Marino",
      normalizedText: "san marino",
      matched: true,
      valid: true,
      canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440012",
      displayName: "San Marino",
      matchType: "exact" as const,
      estimatedProbability: 0.04,
      score: 46,
      tier: "OUTLIER" as const
    };
    const validResult = {
      id: submissionId,
      dailyChallengeId,
      evaluation: validEvaluation,
      crowdComparison: [
        {
          displayName: "Switzerland",
          canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440013",
          estimatedProbability: 0.35,
          tier: "COMMON" as const,
          isPlayerAnswer: true
        }
      ],
      totalValidSubmissions: 12,
      submittedAt: "2025-01-02T03:04:05.000Z",
      shareText: "I beat the crowd!",
      challengeNumber: 26,
      playerStats: {
        currentStreak: 1,
        bestStreak: 3,
        totalPlayed: 4
      }
    };

    it("defaults daily queries to English and accepts Portuguese", () => {
      expect(DailyQuerySchema.parse({})).toEqual({ locale: "en" });
      expect(DailyQuerySchema.parse({ locale: "pt" })).toEqual({ locale: "pt" });
      expect(DailyQuerySchema.safeParse({ locale: "es" }).success).toBe(false);
    });

    it("trims and bounds daily submission answers", () => {
      expect(
        DailySubmitRequestSchema.parse({
          dailyChallengeId,
          requestId: submissionId,
          answer: "  San Marino  "
        }).answer
      ).toBe("San Marino");
      expect(
        DailySubmitRequestSchema.safeParse({
          dailyChallengeId,
          requestId: submissionId,
          answer: "  "
        }).success
      ).toBe(false);
      expect(
        DailySubmitRequestSchema.safeParse({
          dailyChallengeId,
          requestId: submissionId,
          answer: "x".repeat(101)
        }).success
      ).toBe(false);
    });

    it("validates crowd stat probabilities and rarity tiers", () => {
      expect(CrowdAnswerStatSchema.parse(validResult.crowdComparison[0])).toEqual(
        validResult.crowdComparison[0]
      );
      expect(
        CrowdAnswerStatSchema.safeParse({
          displayName: "Swiss",
          canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440013",
          estimatedProbability: 1.1,
          tier: "COMMON"
        }).success
      ).toBe(false);
    });

    it("accepts complete result and challenge response payloads", () => {
      expect(DailySubmissionResultSchema.parse(validResult)).toEqual(validResult);
      expect(
        DailyChallengeResponseSchema.parse({
          dailyChallengeId,
          challengeDate: "2025-01-02",
          locale: "en",
          prompt: "Name a landlocked European country",
          type: "closed",
          totalValidSubmissions: 12,
          challengeNumber: 26,
          playerStats: {
            currentStreak: 1,
            bestStreak: 3,
            totalPlayed: 4
          },
          existingSubmission: validResult
        }).existingSubmission
      ).toEqual(validResult);
    });

    it("rejects malformed daily response identifiers and dates", () => {
      expect(
        DailyChallengeResponseSchema.safeParse({
          dailyChallengeId: "bad-id",
          challengeDate: "2025/01/02",
          locale: "en",
          prompt: "Prompt",
          type: "closed",
          totalValidSubmissions: 0,
          challengeNumber: 26,
          playerStats: {
            currentStreak: 0,
            bestStreak: 0,
            totalPlayed: 0
          },
          existingSubmission: null
        }).success
      ).toBe(false);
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
