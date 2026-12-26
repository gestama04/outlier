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

export type Locale = z.infer<typeof LocaleSchema>;
export type ChallengeType = z.infer<typeof ChallengeTypeSchema>;
export type RarityTier = z.infer<typeof RarityTierSchema>;
export type AnswerMatchType = z.infer<typeof AnswerMatchTypeSchema>;
export type RoomJoin = z.infer<typeof RoomJoinSchema>;
export type RoundSubmit = z.infer<typeof RoundSubmitSchema>;
export type AnswerEvaluation = z.infer<typeof AnswerEvaluationSchema>;
