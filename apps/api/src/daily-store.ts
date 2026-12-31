import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { ChallengeTypeSchema, LocaleSchema } from "@outlier/contracts";
import type { ChallengeType, Locale } from "@outlier/contracts";
import type { ChallengeCatalogEntry } from "@outlier/game-engine";
import { createDb } from "@outlier/db/client";
import type { DbConnection } from "@outlier/db/client";
import {
  answerAliases,
  canonicalAnswers,
  challengeAnswers,
  challenges,
  dailyChallenges,
  dailySubmissions,
  players
} from "@outlier/db/schema";
import type { DailySubmissionResult } from "@outlier/contracts";

export interface DailyChallenge {
  dailyChallengeId: string;
  challengeDate: string;
  locale: Locale;
  challengeId: string;
  prompt: string;
  type: ChallengeType;
}

export interface StoredDailySubmission {
  id: string;
  dailyChallengeId: string;
  playerId: string;
  requestId: string;
  rawText: string;
  normalizedText: string;
  canonicalAnswerId: string | null;
  valid: boolean;
  matchType: DailySubmissionResult["evaluation"]["matchType"];
  estimatedProbability: number;
  scoreAwarded: number;
  tier: DailySubmissionResult["evaluation"]["tier"];
  createdAt: Date;
}

export interface SubmissionStats {
  totalValidSubmissions: number;
  submissionCounts: Readonly<Record<string, number>>;
}

export interface PlayerDailyStats {
  currentStreak: number;
  bestStreak: number;
  totalPlayed: number;
}

export interface NewDailySubmission {
  dailyChallengeId: string;
  playerId: string;
  requestId: string;
  rawText: string;
  normalizedText: string;
  canonicalAnswerId: string | null;
  valid: boolean;
  matchType: DailySubmissionResult["evaluation"]["matchType"];
  estimatedProbability: number;
  scoreAwarded: number;
  tier: DailySubmissionResult["evaluation"]["tier"];
}

export interface DailyStore {
  ensurePlayer(tokenHash: string): Promise<string>;
  getOrCreateChallenge(date: string, locale: Locale): Promise<DailyChallenge | null>;
  getChallengeById(dailyChallengeId: string): Promise<DailyChallenge | null>;
  getCatalog(challengeId: string, locale: Locale): Promise<ChallengeCatalogEntry[]>;
  getSubmissionByRequest(
    playerId: string,
    requestId: string
  ): Promise<StoredDailySubmission | null>;
  getSubmissionForChallenge(
    playerId: string,
    dailyChallengeId: string
  ): Promise<StoredDailySubmission | null>;
  getSubmissionForDate(
    playerId: string,
    challengeDate: string
  ): Promise<StoredDailySubmission | null>;
  getStats(dailyChallengeId: string): Promise<SubmissionStats>;
  getPlayerStats(playerId: string, today: string): Promise<PlayerDailyStats>;
  saveSubmission(value: NewDailySubmission): Promise<StoredDailySubmission>;
  close?(): Promise<void>;
}

export function createPostgresDailyStore(
  connection: string | DbConnection
): DailyStore {
  const ownsConnection = typeof connection === "string";
  const { db, close } = ownsConnection ? createDb(connection) : connection;

  async function findChallenge(
    dailyChallengeId: string
  ): Promise<DailyChallenge | null> {
    const [row] = await db
      .select({
        dailyChallengeId: dailyChallenges.id,
        challengeDate: dailyChallenges.challengeDate,
        locale: dailyChallenges.locale,
        challengeId: challenges.id,
        prompt: challenges.prompt,
        type: challenges.type
      })
      .from(dailyChallenges)
      .innerJoin(challenges, eq(dailyChallenges.challengeId, challenges.id))
      .where(eq(dailyChallenges.id, dailyChallengeId))
      .limit(1);

    return row
      ? {
          ...row,
          locale: LocaleSchema.parse(row.locale),
          type: ChallengeTypeSchema.parse(row.type)
        }
      : null;
  }

  async function findSubmission(
    where: ReturnType<typeof and>
  ): Promise<StoredDailySubmission | null> {
    const [row] = await db
      .select()
      .from(dailySubmissions)
      .where(where)
      .limit(1);
    return row
      ? {
          ...row,
          matchType: row.matchType as StoredDailySubmission["matchType"],
          tier: row.tier as StoredDailySubmission["tier"]
        }
      : null;
  }

  return {
    async ensurePlayer(tokenHash) {
      await db
        .insert(players)
        .values({ anonymousTokenHash: tokenHash })
        .onConflictDoNothing({ target: players.anonymousTokenHash });
      const [player] = await db
        .select({ id: players.id })
        .from(players)
        .where(eq(players.anonymousTokenHash, tokenHash))
        .limit(1);
      if (!player) {
        throw new Error("Unable to resolve anonymous player");
      }
      return player.id;
    },

    async getOrCreateChallenge(date, locale) {
      const existing = await db
        .select({ id: dailyChallenges.id })
        .from(dailyChallenges)
        .where(
          and(
            eq(dailyChallenges.challengeDate, date),
            eq(dailyChallenges.locale, locale)
          )
        )
        .limit(1);
      if (existing[0]) {
        return findChallenge(existing[0].id);
      }

      const candidates = await db
        .select({ id: challenges.id, slug: challenges.slug })
        .from(challenges)
        .where(
          and(eq(challenges.active, true))
        )
        .orderBy(asc(challenges.slug));
      if (candidates.length === 0) {
        return null;
      }
      const slugs = [
        ...new Map(
          candidates
            .filter(
              (candidate) =>
                candidate.slug !== null && candidate.slug.trim() !== ""
            )
            .map((candidate) => [candidate.slug!, candidate])
        ).keys()
      ].sort();
      if (slugs.length === 0) {
        return null;
      }
      const hash = createHash("sha256").update(date).digest();
      const selected =
        slugs[hash.readUInt32BE(0) % slugs.length]!;
      const localized = candidates.find(
        (candidate) => candidate.slug === selected
      );
      if (!localized) {
        return null;
      }
      const [selectedChallenge] = await db
        .select({ id: challenges.id })
        .from(challenges)
        .where(
          and(
            eq(challenges.slug, selected),
            eq(challenges.locale, locale),
            eq(challenges.active, true)
          )
        )
        .limit(1);
      if (!selectedChallenge) {
        return null;
      }
      await db
        .insert(dailyChallenges)
        .values({
          id: randomUUID(),
          challengeDate: date,
          locale,
          challengeId: selectedChallenge.id
        })
        .onConflictDoNothing({
          target: [dailyChallenges.challengeDate, dailyChallenges.locale]
        });
      const [dailyChallenge] = await db
        .select({ id: dailyChallenges.id })
        .from(dailyChallenges)
        .where(
          and(
            eq(dailyChallenges.challengeDate, date),
            eq(dailyChallenges.locale, locale)
          )
        )
        .limit(1);
      return dailyChallenge ? findChallenge(dailyChallenge.id) : null;
    },

    getChallengeById: findChallenge,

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

    getSubmissionByRequest(playerId, requestId) {
      return findSubmission(
        and(
          eq(dailySubmissions.playerId, playerId),
          eq(dailySubmissions.requestId, requestId)
        )
      );
    },

    getSubmissionForChallenge(playerId, dailyChallengeId) {
      return findSubmission(
        and(
          eq(dailySubmissions.playerId, playerId),
          eq(dailySubmissions.dailyChallengeId, dailyChallengeId)
        )
      );
    },

    async getSubmissionForDate(playerId, challengeDate) {
      const [row] = await db
        .select({
          id: dailySubmissions.id,
          dailyChallengeId: dailySubmissions.dailyChallengeId,
          playerId: dailySubmissions.playerId,
          requestId: dailySubmissions.requestId,
          rawText: dailySubmissions.rawText,
          normalizedText: dailySubmissions.normalizedText,
          canonicalAnswerId: dailySubmissions.canonicalAnswerId,
          valid: dailySubmissions.valid,
          matchType: dailySubmissions.matchType,
          estimatedProbability: dailySubmissions.estimatedProbability,
          scoreAwarded: dailySubmissions.scoreAwarded,
          tier: dailySubmissions.tier,
          createdAt: dailySubmissions.createdAt
        })
        .from(dailySubmissions)
        .innerJoin(
          dailyChallenges,
          eq(dailySubmissions.dailyChallengeId, dailyChallenges.id)
        )
        .where(
          and(
            eq(dailySubmissions.playerId, playerId),
            eq(dailyChallenges.challengeDate, challengeDate)
          )
        )
        .limit(1);
      return row
        ? {
            ...row,
            matchType: row.matchType as StoredDailySubmission["matchType"],
            tier: row.tier as StoredDailySubmission["tier"]
          }
        : null;
    },

    async getStats(dailyChallengeId) {
      const rows = await db
        .select({
          canonicalAnswerId: dailySubmissions.canonicalAnswerId,
          count: sql<number>`count(*)::int`
        })
        .from(dailySubmissions)
        .where(
          and(
            eq(dailySubmissions.dailyChallengeId, dailyChallengeId),
            eq(dailySubmissions.valid, true)
          )
        )
        .groupBy(dailySubmissions.canonicalAnswerId);
      const submissionCounts: Record<string, number> = {};
      let totalValidSubmissions = 0;
      for (const row of rows) {
        totalValidSubmissions += row.count;
        if (row.canonicalAnswerId) {
          submissionCounts[row.canonicalAnswerId] = row.count;
        }
      }
      return { totalValidSubmissions, submissionCounts };
    },

    async getPlayerStats(playerId, today) {
      const rows = await db
        .select({ challengeDate: dailyChallenges.challengeDate })
        .from(dailySubmissions)
        .innerJoin(
          dailyChallenges,
          eq(dailySubmissions.dailyChallengeId, dailyChallenges.id)
        )
        .where(eq(dailySubmissions.playerId, playerId));
      const uniqueDates = [
        ...new Set(rows.map((row) => row.challengeDate))
      ].sort();
      const totalPlayed = uniqueDates.length;
      if (totalPlayed === 0) {
        return { currentStreak: 0, bestStreak: 0, totalPlayed: 0 };
      }
      let bestStreak = 0;
      let run = 0;
      let previous: string | null = null;
      for (const date of uniqueDates) {
        if (previous) {
          const gap =
            (Date.parse(`${date}T00:00:00Z`) -
              Date.parse(`${previous}T00:00:00Z`)) /
            86_400_000;
          run = gap === 1 ? run + 1 : 1;
        } else {
          run = 1;
        }
        bestStreak = Math.max(bestStreak, run);
        previous = date;
      }
      const todayTime = Date.parse(`${today}T00:00:00Z`);
      const latest = uniqueDates[uniqueDates.length - 1]!;
      const latestGap =
        (todayTime - Date.parse(`${latest}T00:00:00Z`)) / 86_400_000;
      let currentStreak = 0;
      if (latestGap === 0 || latestGap === 1) {
        currentStreak = 1;
        for (let index = uniqueDates.length - 2; index >= 0; index -= 1) {
          const gap =
            (Date.parse(`${uniqueDates[index + 1]}T00:00:00Z`) -
              Date.parse(`${uniqueDates[index]}T00:00:00Z`)) /
            86_400_000;
          if (gap === 1) {
            currentStreak += 1;
          } else {
            break;
          }
        }
      }
      return { currentStreak, bestStreak, totalPlayed };
    },

    async saveSubmission(value) {
      await db
        .insert(dailySubmissions)
        .values(value)
        .onConflictDoNothing();
      const byRequest = await findSubmission(
        and(
          eq(dailySubmissions.playerId, value.playerId),
          eq(dailySubmissions.requestId, value.requestId)
        )
      );
      if (byRequest) {
        return byRequest;
      }
      const byDailyChallenge = await findSubmission(
        and(
          eq(dailySubmissions.playerId, value.playerId),
          eq(dailySubmissions.dailyChallengeId, value.dailyChallengeId)
        )
      );
      if (!byDailyChallenge) {
        throw new Error("Unable to resolve saved daily submission");
      }
      return byDailyChallenge;
    },

    ...(ownsConnection ? { close } : {})
  };
}
