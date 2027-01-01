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

const expandedCatalogSlugs = new Set([
  "superhero",
  "animated-film",
  "famous-singer-or-band",
  "famous-television-series",
  "fairy-tale",
  "video-game-character",
  "famous-film-director",
  "musical-genre",
  "fictional-villain",
  "mythological-creature",
  "world-landmark",
  "airport-item",
  "currency",
  "famous-mountain-range",
  "us-state",
  "european-river",
  "mode-of-transport",
  "hotel-amenity",
  "capital-city-in-americas",
  "famous-desert",
  "programming-language",
  "messaging-app",
  "car-brand",
  "phone-app",
  "computer-hardware-component",
  "office-supply",
  "household-chore",
  "room-in-a-house",
  "piece-of-furniture",
  "winter-clothing",
  "ice-cream-flavor",
  "pizza-topping",
  "dessert-or-pastry",
  "hot-or-cold-drink",
  "school-subject",
  "body-part-or-organ",
  "weather-phenomenon",
  "common-fear",
  "classroom-item",
  "toolbox-item"
]);

describe("challenge catalog", () => {
  it("contains at least 100 unique kebab-case bilingual slugs", () => {
    const slugs = challengeData.map((challenge) => challenge.key);

    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs.length).toBeGreaterThanOrEqual(100);
    expect(challengeData.filter((challenge) => expandedCatalogSlugs.has(challenge.key))).toHaveLength(40);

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
        if (expandedCatalogSlugs.has(challenge.key)) {
          expect(validAnswers, `${challenge.key} (${locale}) valid answers`).toHaveLength(15);
        }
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
            if (
              existingIndex !== undefined &&
              (existingIndex !== answerIndex || expandedCatalogSlugs.has(challenge.key))
            ) {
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
