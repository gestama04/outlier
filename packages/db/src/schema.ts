import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from "drizzle-orm/pg-core";

export const challenges = pgTable(
  "challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: varchar("slug", { length: 80 }),
    prompt: text("prompt").notNull(),
    locale: varchar("locale", { length: 10 }).notNull(),
    type: varchar("type", { length: 20 }).notNull().default("closed"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull()
  },
  (table) => [
    uniqueIndex("challenges_slug_locale_unique").on(table.slug, table.locale)
  ]
);

export const canonicalAnswers = pgTable("canonical_answers", {
  id: uuid("id").defaultRandom().primaryKey(),
  text: text("text").notNull(),
  normalizedText: text("normalized_text").notNull(),
  source: varchar("source", { length: 20 }).notNull().default("seed"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull()
});

export const answerAliases = pgTable(
  "answer_aliases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    canonicalAnswerId: uuid("canonical_answer_id")
      .notNull()
      .references(() => canonicalAnswers.id, { onDelete: "cascade" }),
    locale: varchar("locale", { length: 10 }).notNull(),
    text: text("text").notNull(),
    normalizedText: text("normalized_text").notNull()
  },
  (table) => [
    uniqueIndex("answer_aliases_canonical_locale_normalized_unique").on(
      table.canonicalAnswerId,
      table.locale,
      table.normalizedText
    )
  ]
);

export const challengeAnswers = pgTable(
  "challenge_answers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenges.id, { onDelete: "cascade" }),
    canonicalAnswerId: uuid("canonical_answer_id")
      .notNull()
      .references(() => canonicalAnswers.id, { onDelete: "cascade" }),
    valid: boolean("valid").notNull().default(true),
    priorWeight: doublePrecision("prior_weight").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull()
  },
  (table) => [
    index("challenge_answers_challenge_id_idx").on(table.challengeId),
    uniqueIndex("challenge_answers_challenge_canonical_unique").on(
      table.challengeId,
      table.canonicalAnswerId
    )
  ]
);

export const players = pgTable("players", {
  id: uuid("id").defaultRandom().primaryKey(),
  anonymousTokenHash: text("anonymous_token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull()
});

export const dailyChallenges = pgTable(
  "daily_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    challengeDate: varchar("challenge_date", { length: 10 }).notNull(),
    locale: varchar("locale", { length: 10 }).notNull(),
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenges.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull()
  },
  (table) => [
    uniqueIndex("daily_challenges_date_locale_unique").on(
      table.challengeDate,
      table.locale
    )
  ]
);

export const dailySubmissions = pgTable(
  "daily_submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    dailyChallengeId: uuid("daily_challenge_id")
      .notNull()
      .references(() => dailyChallenges.id),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    requestId: uuid("request_id").notNull(),
    rawText: text("raw_text").notNull(),
    normalizedText: text("normalized_text").notNull(),
    canonicalAnswerId: uuid("canonical_answer_id").references(
      () => canonicalAnswers.id
    ),
    valid: boolean("valid").notNull(),
    matchType: varchar("match_type", { length: 20 }).notNull(),
    estimatedProbability: doublePrecision("estimated_probability").notNull(),
    scoreAwarded: integer("score_awarded").notNull(),
    tier: varchar("tier", { length: 20 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull()
  },
  (table) => [
    uniqueIndex("daily_submissions_challenge_player_unique").on(
      table.dailyChallengeId,
      table.playerId
    ),
    uniqueIndex("daily_submissions_player_request_unique").on(
      table.playerId,
      table.requestId
    )
  ]
);
