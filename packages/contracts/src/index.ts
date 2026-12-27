import { z } from "zod";

export const LocaleSchema = z.enum(["pt", "en"]);

export const ChallengeTypeSchema = z.enum([
  "closed",
  "semi_open",
  "creative"
]);

export const RarityTierSchema = z.enum([
  "OUTLIER",
  "UNCOMMON",
  "COMMON",
  "INVALID"
]);

export const AnswerMatchTypeSchema = z.enum([
  "exact",
  "normalized",
  "fuzzy",
  "none"
]);

export const RoomJoinSchema = z.object({
  roomCode: z.string().regex(/^[A-Z]{4}$/),
  nickname: z.string().trim().min(2).max(20)
});

export const RoundSubmitSchema = z.object({
  roomId: z.string().uuid(),
  roundId: z.string().uuid(),
  requestId: z.string().uuid(),
  answer: z.string().trim().min(1).max(100)
});

export const DailyQuerySchema = z.object({
  locale: LocaleSchema.default("en")
});

export const DailySubmitRequestSchema = z.object({
  dailyChallengeId: z.string().uuid(),
  answer: z.string().trim().min(1).max(100),
  requestId: z.string().uuid()
});

export const AnswerEvaluationSchema = z.object({
  rawText: z.string(),
  normalizedText: z.string(),
  matched: z.boolean(),
  valid: z.boolean(),
  canonicalAnswerId: z.string().uuid().nullable(),
  displayName: z.string().nullable(),
  matchType: AnswerMatchTypeSchema,
  estimatedProbability: z.number().min(0).max(1),
  score: z.number().int().min(0).max(100),
  tier: RarityTierSchema
});

export const CrowdAnswerStatSchema = z.object({
  displayName: z.string(),
  canonicalAnswerId: z.string().uuid(),
  estimatedProbability: z.number().min(0).max(1),
  tier: RarityTierSchema,
  isPlayerAnswer: z.boolean().optional()
});

export const PlayerDailyStatsSchema = z.object({
  currentStreak: z.number().int().nonnegative(),
  bestStreak: z.number().int().nonnegative(),
  totalPlayed: z.number().int().nonnegative()
});

export const DailySubmissionResultSchema = z.object({
  id: z.string().uuid(),
  dailyChallengeId: z.string().uuid(),
  evaluation: AnswerEvaluationSchema,
  crowdComparison: z.array(CrowdAnswerStatSchema),
  totalValidSubmissions: z.number().int().nonnegative(),
  submittedAt: z.string().datetime(),
  shareText: z.string(),
  challengeNumber: z.number().int().positive(),
  playerStats: PlayerDailyStatsSchema
});

export const DailyChallengeResponseSchema = z.object({
  dailyChallengeId: z.string().uuid(),
  challengeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  locale: LocaleSchema,
  prompt: z.string(),
  type: ChallengeTypeSchema,
  totalValidSubmissions: z.number().int().nonnegative(),
  challengeNumber: z.number().int().positive(),
  playerStats: PlayerDailyStatsSchema,
  existingSubmission: DailySubmissionResultSchema.nullable()
});

export type Locale = z.infer<typeof LocaleSchema>;
export type ChallengeType = z.infer<typeof ChallengeTypeSchema>;
export type RarityTier = z.infer<typeof RarityTierSchema>;
export type AnswerMatchType = z.infer<typeof AnswerMatchTypeSchema>;
export type RoomJoin = z.infer<typeof RoomJoinSchema>;
export type RoundSubmit = z.infer<typeof RoundSubmitSchema>;
export type DailyQuery = z.infer<typeof DailyQuerySchema>;
export type DailySubmitRequest = z.infer<typeof DailySubmitRequestSchema>;
export type AnswerEvaluation = z.infer<typeof AnswerEvaluationSchema>;
export type CrowdAnswerStat = z.infer<typeof CrowdAnswerStatSchema>;
export type PlayerDailyStats = z.infer<typeof PlayerDailyStatsSchema>;
export type DailySubmissionResult = z.infer<typeof DailySubmissionResultSchema>;
export type DailyChallengeResponse = z.infer<typeof DailyChallengeResponseSchema>;
