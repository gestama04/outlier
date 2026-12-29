import { expect, test } from "@playwright/test";
import { getValidAnswersForPrompt } from "./catalog-helper.js";

test("daily challenge is answerable once and its result persists", async ({ page }) => {
  const manifestResponse = await page.request.get("/manifest.webmanifest");
  expect(manifestResponse.status()).toBe(200);
  await expect(manifestResponse).toBeOK();
  await expect(manifestResponse.json()).resolves.toMatchObject({ short_name: "Outlier" });

  await page.goto("/");
  await page.getByRole("link", { name: /Play Today's Daily/ }).click();
  await expect(page).toHaveURL(/\/daily\?locale=en$/);

  const prompt = await page.getByRole("heading", { level: 1 }).innerText();
  const answers = getValidAnswersForPrompt(prompt);
  const answer = answers.at(-1);
  if (!answer) throw new Error(`No valid answer found for prompt: ${prompt}`);

  await page.getByPlaceholder("Your answer").fill(answer);
  await page.getByRole("button", { name: "Lock in answer" }).click();

  const verdictTier = page.getByText(/^(OUTLIER|UNCOMMON|COMMON)$/).first();
  const score = page.getByText("/ 100", { exact: true });
  const crowdHeading = page.getByRole("heading", { name: "The Crowd" });
  const answerSummary = page.getByText(`You wrote “${answer}”`);
  await expect(verdictTier).toBeVisible();
  await expect(score).toBeVisible();
  await expect(crowdHeading).toBeVisible();
  await expect(answerSummary).toBeVisible();

  const shareText = page.locator("p.font-mono.whitespace-pre-line");
  await expect(shareText).toBeVisible();
  await expect.poll(() => shareText.innerText()).not.toContain(answer);

  await page.reload();
  await expect(verdictTier).toBeVisible();
  await expect(score).toBeVisible();
  await expect(crowdHeading).toBeVisible();
  await expect(answerSummary).toBeVisible();
  await expect(shareText).toBeVisible();
  await expect.poll(() => shareText.innerText()).not.toContain(answer);
  await expect(page.getByRole("button", { name: "Lock in answer" })).toHaveCount(0);
});
