import { createHash } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import { normalizeAnswer } from "@outlier/game-engine";
import type { Locale } from "@outlier/contracts";
import {
  answerAliases,
  canonicalAnswers,
  challengeAnswers,
  challenges
} from "./schema.js";
import { challengeData } from "./catalog/index.js";

function stableUuid(value: string): string {
  const bytes = createHash("sha256").update(`outlier-seed:${value}`).digest();
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const locales: Locale[] = ["pt", "en"];
const challengeRows: (typeof challenges.$inferInsert)[] = [];
const canonicalAnswerRows: (typeof canonicalAnswers.$inferInsert)[] = [];
const aliasRows: (typeof answerAliases.$inferInsert)[] = [];
const challengeAnswerRows: (typeof challengeAnswers.$inferInsert)[] = [];
const curatedAnswerMatches: Array<{
  challengeId: string;
  locale: Locale;
  normalizedText: string;
}> = [];
const batchSize = 500;

function* batches<T>(rows: T[], size: number): Generator<T[]> {
  for (let index = 0; index < rows.length; index += size) {
    yield rows.slice(index, index + size);
  }
}

for (const definition of challengeData) {
  for (const locale of locales) {
    const localized = definition[locale];
    const challengeId = stableUuid(`challenge:${definition.key}:${locale}`);
    challengeRows.push({
      id: challengeId,
      slug: definition.key,
      prompt: localized.prompt,
      locale,
      type: definition.type,
      active: true
    });

    const calibratedWeights = [
      400, 350, 150, 120, 100, 80, 65, 50, 40, 32, 27, 23,
      20, 17, 15, 13, 11, 9, 8, 7, 6, 5, 4, 3, 2
    ];
    for (const [answerIndex, answer] of localized.answers.entries()) {
      const normalizedText = normalizeAnswer(answer.text, locale).normalized;
      const canonicalAnswerId = stableUuid(
        `answer:${definition.key}:${locale}:${normalizedText}`
      );
      canonicalAnswerRows.push({
        id: canonicalAnswerId,
        text: answer.text,
        normalizedText
      });

      const aliasByNormalized = new Map<string, string>();
      for (const text of [answer.text, ...(answer.aliases ?? [])]) {
        const normalizedAlias = normalizeAnswer(text, locale).normalized;
        if (normalizedAlias && !aliasByNormalized.has(normalizedAlias)) {
          aliasByNormalized.set(normalizedAlias, text);
        }
      }
      for (const [normalizedAlias, text] of aliasByNormalized) {
        curatedAnswerMatches.push({
          challengeId,
          locale,
          normalizedText: normalizedAlias
        });
        aliasRows.push({
          id: stableUuid(
            `alias:${canonicalAnswerId}:${locale}:${normalizedAlias}`
          ),
          canonicalAnswerId,
          locale,
          text,
          normalizedText: normalizedAlias
        });
      }

      challengeAnswerRows.push({
        id: stableUuid(`challenge-answer:${challengeId}:${canonicalAnswerId}`),
        challengeId,
        canonicalAnswerId,
        valid: answer.valid,
        priorWeight: answer.valid ? (calibratedWeights[answerIndex] ?? 12) : 0
      });
    }
  }
}

async function seed(): Promise<void> {
  const connection = postgres(
    process.env.DATABASE_URL ??
      "postgresql://outlier:outlier_dev@localhost:5432/outlier"
  );
  const db = drizzle(connection);

  try {
    await db.transaction(async (transaction) => {
      const curatedAnswers = sql.join(
        curatedAnswerMatches.map(
          ({ challengeId, locale, normalizedText }) =>
            sql`(${challengeId}::uuid, ${locale}, ${normalizedText})`
        ),
        sql`, `
      );
      await transaction.execute(sql`
        WITH curated_answers(challenge_id, locale, normalized_text) AS (
          VALUES ${curatedAnswers}
        ),
        stale_ai_challenge_answers AS (
          SELECT challenge_answer.id, challenge_answer.canonical_answer_id
          FROM challenge_answers AS challenge_answer
          JOIN challenges AS challenge
            ON challenge.id = challenge_answer.challenge_id
          JOIN canonical_answers AS ai_answer
            ON ai_answer.id = challenge_answer.canonical_answer_id
          JOIN curated_answers AS curated
            ON curated.challenge_id = challenge.id
           AND curated.locale = challenge.locale
           AND curated.normalized_text = ai_answer.normalized_text
          WHERE ai_answer.source = 'ai'
        ),
        deleted_challenge_answers AS (
          DELETE FROM challenge_answers AS challenge_answer
          USING stale_ai_challenge_answers AS stale
          WHERE challenge_answer.id = stale.id
          RETURNING challenge_answer.canonical_answer_id
        )
        DELETE FROM canonical_answers AS ai_answer
        USING (
          SELECT DISTINCT canonical_answer_id
          FROM deleted_challenge_answers
        ) AS stale
        WHERE ai_answer.source = 'ai'
          AND ai_answer.id = stale.canonical_answer_id
          AND NOT EXISTS (
            SELECT 1 FROM daily_submissions AS submission
            WHERE submission.canonical_answer_id = ai_answer.id
          )
          AND NOT EXISTS (
            SELECT 1 FROM challenge_answers AS challenge_answer
            WHERE challenge_answer.canonical_answer_id = ai_answer.id
              AND NOT EXISTS (
                SELECT 1 FROM stale_ai_challenge_answers AS stale_answer
                WHERE stale_answer.id = challenge_answer.id
              )
          )
      `);
      for (const batch of batches(challengeRows, batchSize)) {
        await transaction
          .insert(challenges)
          .values(batch)
          .onConflictDoUpdate({
            target: challenges.id,
            set: {
              slug: sql`excluded.slug`,
              prompt: sql`excluded.prompt`,
              locale: sql`excluded.locale`,
              type: sql`excluded.type`,
              active: sql`excluded.active`
            }
          });
      }
      for (const batch of batches(canonicalAnswerRows, batchSize)) {
        await transaction
          .insert(canonicalAnswers)
          .values(batch)
          .onConflictDoUpdate({
            target: canonicalAnswers.id,
            set: {
              text: sql`excluded.text`,
              normalizedText: sql`excluded.normalized_text`
            }
          });
      }
      for (const batch of batches(aliasRows, batchSize)) {
        await transaction
          .insert(answerAliases)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              answerAliases.canonicalAnswerId,
              answerAliases.locale,
              answerAliases.normalizedText
            ],
            set: {
              text: sql`excluded.text`
            }
          });
      }
      for (const batch of batches(challengeAnswerRows, batchSize)) {
        await transaction
          .insert(challengeAnswers)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              challengeAnswers.challengeId,
              challengeAnswers.canonicalAnswerId
            ],
            set: {
              valid: sql`excluded.valid`,
              priorWeight: sql`excluded.prior_weight`
            }
          });
      }
    });
    console.log(
      `Seeded ${challengeRows.length} localized challenges and ${challengeAnswerRows.length} challenge answers.`
    );
  } finally {
    await connection.end();
  }
}

await seed();
