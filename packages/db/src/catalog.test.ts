import { describe, expect, it } from "vitest";
import { normalizeAnswer } from "@outlier/game-engine";
import { challengeData } from "./catalog/index.js";

const legacySlugs = new Set([
  "european-landlocked-country",
  "flying-animal",
  "periodic-table-element",
  "kitchen-and-hospital",
  "string-musical-instrument",
  "sport-without-ball"
]);

describe("challenge catalog", () => {
  it("contains at least 60 unique kebab-case bilingual slugs", () => {
    const slugs = challengeData.map((challenge) => challenge.key);

    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs.length).toBeGreaterThanOrEqual(60);

    for (const challenge of challengeData) {
      expect(challenge.key).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(challenge.pt.prompt.trim()).not.toBe("");
      expect(challenge.en.prompt.trim()).not.toBe("");
    }
  });

  it("provides enough valid answers and negative traps without normalized collisions", () => {
    for (const challenge of challengeData) {
      for (const locale of ["pt", "en"] as const) {
        const localized = challenge[locale];
        const validAnswers = localized.answers.filter((answer) => answer.valid);
        const invalidAnswers = localized.answers.filter((answer) => !answer.valid);

        expect(validAnswers.length, `${challenge.key} (${locale}) valid answers`).toBeGreaterThanOrEqual(14);
        if (!legacySlugs.has(challenge.key)) {
          expect(validAnswers.length, `${challenge.key} (${locale}) valid answers`).toBeLessThanOrEqual(22);
        }
        expect(invalidAnswers, `${challenge.key} (${locale}) negative-cache traps`).toHaveLength(2);
        expect(localized.answers.slice(-2).every((answer) => !answer.valid)).toBe(true);
        expect(invalidAnswers.every((answer) => answer.priorWeight === 0)).toBe(true);

        const canonicalByNormalized = new Map<string, number>();
        const collisions: string[] = [];

        for (const [answerIndex, answer] of localized.answers.entries()) {
          for (const text of [answer.text, ...(answer.aliases ?? [])]) {
            const normalized = normalizeAnswer(text, locale).normalized;
            const existingIndex = canonicalByNormalized.get(normalized);
            if (existingIndex !== undefined && existingIndex !== answerIndex) {
              collisions.push(`${normalized}: answer ${existingIndex} and ${answerIndex}`);
            } else {
              canonicalByNormalized.set(normalized, answerIndex);
            }
          }
        }

        expect(collisions, `${challenge.key} (${locale}) normalized collisions`).toEqual([]);
      }
    }
  });
});
