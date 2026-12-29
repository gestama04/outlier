import { challengeData } from "../packages/db/src/catalog/index.js";

export function getValidAnswersForPrompt(promptText: string): string[] {
  for (const challenge of challengeData) {
    for (const locale of ["en", "pt"] as const) {
      const localized = challenge[locale];
      if (localized.prompt !== promptText) continue;

      const answers = localized.answers
        .filter((answer) => answer.valid)
        .map((answer) => answer.text);
      if (answers.length === 0) {
        throw new Error(`No valid catalog answers found for prompt: ${promptText}`);
      }
      return answers;
    }
  }

  throw new Error(`No catalog challenge found for prompt: ${promptText}`);
}
