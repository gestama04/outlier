import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from "drizzle-orm/pg-core";

export const challenges = pgTable("challenges", {
  id: uuid("id").defaultRandom().primaryKey(),
  prompt: text("prompt").notNull(),
  locale: varchar("locale", { length: 10 }).notNull(),
  type: varchar("type", { length: 20 }).notNull().default("closed"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull()
});

export const canonicalAnswers = pgTable("canonical_answers", {
  id: uuid("id").defaultRandom().primaryKey(),
  text: text("text").notNull(),
  normalizedText: text("normalized_text").notNull(),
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
    priorWeight: integer("prior_weight").notNull().default(1),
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
