import { expect, test } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";
import { getValidAnswersForPrompt } from "./catalog-helper.js";

async function submitAnswer(page: Page, answer: string): Promise<void> {
  await page.getByPlaceholder("Your answer").fill(answer);
  await page.getByRole("button", { name: "Lock in answer" }).click();
}

async function waitForReveal(page: Page): Promise<void> {
  await expect(page.getByText("THE REVEAL", { exact: true })).toBeVisible();
}

function getAnswers(prompt: string): string[] {
  const answers = getValidAnswersForPrompt(prompt);
  if (answers.length < 2) {
    throw new Error(`Expected at least two valid answers for prompt: ${prompt}`);
  }
  return answers;
}

test("two players complete a three-round match and rematch", async ({ browser }) => {
  let hostContext: BrowserContext | undefined;
  let guestContext: BrowserContext | undefined;
  try {
    hostContext = await browser.newContext();
    guestContext = await browser.newContext();
    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    await hostPage.goto("/rooms");
    const createRoomForm = hostPage.locator("form").filter({
      has: hostPage.getByRole("heading", { name: "Create Room" })
    });
    await createRoomForm.getByLabel("Nickname").fill("HostOne");
    await hostPage.getByLabel("Language").selectOption("en");
    await hostPage.getByLabel("Rounds").selectOption("3");
    await hostPage.getByRole("button", { name: "Create Room" }).click();
    await expect(hostPage).toHaveURL(/\/rooms\/[A-Z2-9]{4}$/);

    const roomCode = new URL(hostPage.url()).pathname.split("/").at(-1);
    if (!roomCode) throw new Error("Room code was not present in the host URL");

    await guestPage.goto("/rooms");
    const joinRoomForm = guestPage.locator("form").filter({
      has: guestPage.getByRole("heading", { name: "Join Room" })
    });
    await joinRoomForm.getByLabel("Room code").fill(roomCode);
    await joinRoomForm.getByLabel("Nickname").fill("GuestTwo");
    await guestPage.getByRole("button", { name: "Join" }).click();
    await expect(guestPage).toHaveURL(`/rooms/${roomCode}`);

    for (const page of [hostPage, guestPage]) {
      await expect(page.getByText("Players · 2/12")).toBeVisible();
      await expect(page.getByText("● online", { exact: true })).toHaveCount(2);
    }

    await hostPage.getByRole("button", { name: "Start Game" }).click();

    const roundOnePrompt = await hostPage.getByRole("heading", { level: 1 }).innerText();
    const roundOneAnswers = getAnswers(roundOnePrompt);
    await expect(guestPage.getByRole("heading", { level: 1 })).toHaveText(roundOnePrompt);
    await submitAnswer(hostPage, roundOneAnswers[0]!);
    await submitAnswer(guestPage, roundOneAnswers.at(-1)!);
    await Promise.all([waitForReveal(hostPage), waitForReveal(guestPage)]);
    for (const [page, nickname, tier] of [
      [hostPage, "HostOne", "COMMON"],
      [guestPage, "GuestTwo", "OUTLIER"]
    ] as const) {
      const entry = page.locator("article").filter({ hasText: nickname });
      await expect(entry).toBeVisible();
      await expect(entry.getByText(/^\+\d+$/)).toBeVisible();
      await expect(entry.getByText(tier, { exact: true })).toBeVisible();
    }
    await hostPage.getByRole("button", { name: "Next Round" }).click();

    await Promise.all([
      hostPage.getByPlaceholder("Your answer").waitFor(),
      guestPage.getByPlaceholder("Your answer").waitFor()
    ]);
    const roundTwoPrompt = await hostPage.getByRole("heading", { level: 1 }).innerText();
    const roundTwoAnswer = getAnswers(roundTwoPrompt)[1]!;
    await expect(guestPage.getByRole("heading", { level: 1 })).toHaveText(roundTwoPrompt);
    await submitAnswer(hostPage, roundTwoAnswer);
    await submitAnswer(guestPage, roundTwoAnswer);
    await Promise.all([waitForReveal(hostPage), waitForReveal(guestPage)]);
    for (const page of [hostPage, guestPage]) {
      await expect(page.getByText("CLASH · 0 pts", { exact: true })).toHaveCount(2);
    }
    await hostPage.getByRole("button", { name: "Next Round" }).click();

    await Promise.all([
      hostPage.getByPlaceholder("Your answer").waitFor(),
      guestPage.getByPlaceholder("Your answer").waitFor()
    ]);
    const roundThreePrompt = await hostPage.getByRole("heading", { level: 1 }).innerText();
    const roundThreeAnswers = getAnswers(roundThreePrompt);
    await expect(guestPage.getByRole("heading", { level: 1 })).toHaveText(roundThreePrompt);
    await submitAnswer(hostPage, roundThreeAnswers[0]!);
    await submitAnswer(guestPage, roundThreeAnswers[1]!);
    await Promise.all([waitForReveal(hostPage), waitForReveal(guestPage)]);
    await hostPage.getByRole("button", { name: "See Final Podium" }).click();

    for (const page of [hostPage, guestPage]) {
      await expect(page.getByRole("heading", { name: "Podium" })).toBeVisible();
      await expect(page.getByText(/1\. (HostOne|GuestTwo)/)).toBeVisible();
      await expect(page.getByText(/2\. (HostOne|GuestTwo)/)).toBeVisible();
    }

    await hostPage.getByRole("button", { name: "Play Again" }).click();
    await expect(hostPage.getByRole("button", { name: "Start Game" })).toBeVisible();
    await expect(guestPage.getByText("Waiting for host to start…")).toBeVisible();
    for (const page of [hostPage, guestPage]) {
      await expect(page.getByText("Players · 2/12")).toBeVisible();
    }
  } finally {
    await Promise.all([hostContext?.close(), guestContext?.close()]);
  }
});
