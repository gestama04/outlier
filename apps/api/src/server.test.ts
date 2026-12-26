import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Locale } from "@outlier/contracts";
import type { ChallengeCatalogEntry } from "@outlier/game-engine";
import { createServer } from "./server.js";
import type { ServerDependencies } from "./server.js";
import type {
  DailyChallenge,
  DailyStore,
  NewDailySubmission,
  StoredDailySubmission
} from "./daily-store.js";

const testDate = "2025-01-02";
const challengeId = "550e8400-e29b-41d4-a716-446655440010";
const dailyId = "550e8400-e29b-41d4-a716-446655440011";
const catalog: ChallengeCatalogEntry[] = [
  {
    canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440020",
    displayName: "Common answer",
    aliases: [],
    valid: true,
    priorWeight: 60
  },
  {
    canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440021",
    displayName: "Middle answer",
    aliases: [],
    valid: true,
    priorWeight: 20
  },
  {
    canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440022",
    displayName: "Rare answer",
    aliases: [],
    valid: true,
    priorWeight: 1
  },
  {
    canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440023",
    displayName: "Invalid answer",
    aliases: [],
    valid: false,
    priorWeight: 0
  }
];

class MemoryDailyStore implements DailyStore {
  private readonly players = new Map<string, string>();
  private readonly submissions: StoredDailySubmission[] = [];
  private readonly challenges = new Map<string, DailyChallenge>();

  async ensurePlayer(tokenHash: string): Promise<string> {
    let playerId = this.players.get(tokenHash);
    if (!playerId) {
      playerId = randomUUID();
      this.players.set(tokenHash, playerId);
    }
    return playerId;
  }

  async getOrCreateChallenge(date: string, locale: Locale) {
    const key = `${date}:${locale}`;
    let challenge = this.challenges.get(key);
    if (!challenge) {
      challenge = {
        dailyChallengeId: dailyId,
        challengeDate: date,
        locale,
        challengeId,
        prompt: locale === "pt" ? "Nomeia uma resposta" : "Name an answer",
        type: "closed"
      };
      this.challenges.set(key, challenge);
      this.challenges.set(dailyId, challenge);
    }
    return challenge;
  }

  async getChallengeById(id: string) {
    return this.challenges.get(id) ?? null;
  }

  async getCatalog() {
    return catalog;
  }

  async getSubmissionByRequest(playerId: string, requestId: string) {
    return (
      this.submissions.find(
        (submission) =>
          submission.playerId === playerId &&
          submission.requestId === requestId
      ) ?? null
    );
  }

  async getSubmissionForChallenge(playerId: string, targetDailyId: string) {
    return (
      this.submissions.find(
        (submission) =>
          submission.playerId === playerId &&
          submission.dailyChallengeId === targetDailyId
      ) ?? null
    );
  }

  async getStats(targetDailyId: string) {
    const counts: Record<string, number> = {};
    for (const submission of this.submissions) {
      if (
        submission.dailyChallengeId === targetDailyId &&
        submission.valid &&
        submission.canonicalAnswerId
      ) {
        counts[submission.canonicalAnswerId] =
          (counts[submission.canonicalAnswerId] ?? 0) + 1;
      }
    }
    return {
      totalValidSubmissions: Object.values(counts).reduce(
        (total, count) => total + count,
        0
      ),
      submissionCounts: counts
    };
  }

  async saveSubmission(value: NewDailySubmission) {
    const existing =
      (await this.getSubmissionByRequest(value.playerId, value.requestId)) ??
      (await this.getSubmissionForChallenge(
        value.playerId,
        value.dailyChallengeId
      ));
    if (existing) {
      return existing;
    }
    const submission: StoredDailySubmission = {
      ...value,
      id: randomUUID(),
      createdAt: new Date("2025-01-02T12:00:00.000Z")
    };
    this.submissions.push(submission);
    return submission;
  }
}

function createMemoryRateLimiter(limit = 20) {
  const counts = new Map<string, number>();
  return {
    async consume(identityHash: string) {
      const count = (counts.get(identityHash) ?? 0) + 1;
      counts.set(identityHash, count);
      return count <= limit;
    }
  };
}

function createTestDependencies(
  store = new MemoryDailyStore(),
  rateLimiter = createMemoryRateLimiter()
): ServerDependencies {
  return {
    store,
    rateLimiter,
    catalogCache: { getOrLoad: (_key, loader) => loader() },
    sessionSecret: "test-session-secret",
    now: () => new Date(`${testDate}T12:00:00.000Z`)
  };
}

describe("API routes", () => {
  let app: ReturnType<typeof createServer> | undefined;
  let store: MemoryDailyStore;

  beforeEach(async () => {
    store = new MemoryDailyStore();
    app = createServer(createTestDependencies(store));
    await app.ready();
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  function getApp() {
    if (!app) {
      throw new Error("Server is not initialized");
    }
    return app;
  }

  async function getDaily(locale = "en") {
    const response = await getApp().inject({
      method: "GET",
      url: `/daily?locale=${locale}`
    });
    expect(response.statusCode).toBe(200);
    const token = response.headers["x-player-token"];
    expect(typeof token).toBe("string");
    return { response, token: token as string };
  }

  async function submit(
    token: string,
    answer: string,
    requestId = randomUUID()
  ) {
    return getApp().inject({
      method: "POST",
      url: "/daily/submit",
      headers: { "x-player-token": token },
      payload: { dailyChallengeId: dailyId, answer, requestId }
    });
  }

  it("reports a healthy status", async () => {
    const response = await getApp().inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("validates room join data through the shared contract", async () => {
    const response = await getApp().inject({
      method: "POST",
      url: "/rooms/validate",
      payload: { roomCode: "ABCD", nickname: "  Alex  " }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      valid: true,
      data: { roomCode: "ABCD", nickname: "Alex" }
    });
  });

  it("rejects invalid room join data", async () => {
    const response = await getApp().inject({
      method: "POST",
      url: "/rooms/validate",
      payload: { roomCode: "AB1D", nickname: "Alex" }
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "Invalid room join data" });
  });

  it("returns today's localized challenge and issues a signed player identity", async () => {
    const { response, token } = await getDaily("pt");
    expect(response.json()).toMatchObject({
      dailyChallengeId: dailyId,
      challengeDate: testDate,
      locale: "pt",
      prompt: "Nomeia uma resposta",
      existingSubmission: null
    });
    expect(token).toMatch(/^[0-9a-f-]+\.[\w-]+$/);
    expect(response.headers["set-cookie"]).toContain("outlier_player=");
    expect(response.headers["access-control-expose-headers"]).toContain(
      "x-player-token"
    );
  });

  it("exposes the player token to the configured web origin", async () => {
    const response = await getApp().inject({
      method: "GET",
      url: "/daily",
      headers: { origin: "http://localhost:3000" }
    });
    expect(response.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000"
    );
    expect(response.headers["access-control-expose-headers"]).toContain(
      "x-player-token"
    );
  });

  it.each([
    ["Common answer", "COMMON", true],
    ["Middle answer", "UNCOMMON", true],
    ["Rare answer", "OUTLIER", true],
    ["Invalid answer", "INVALID", false]
  ] as const)(
    "evaluates a %s answer as %s",
    async (answer, tier, valid) => {
      const { token } = await getDaily();
      const response = await submit(token, answer);
      expect(response.statusCode).toBe(200);
      expect(response.json().evaluation).toMatchObject({
        displayName: answer,
        tier,
        valid
      });
      expect(response.json().shareText).not.toContain(answer);
      expect(response.json().id).toBeDefined();
    }
  );

  it("rejects invalid submissions and reports completed daily runs on reload", async () => {
    const { response: initial, token } = await getDaily();
    const invalid = await submit(token, "  ");
    expect(invalid.statusCode).toBe(400);

    const first = await submit(token, "Rare answer");
    const reloaded = await getApp().inject({
      method: "GET",
      url: "/daily",
      headers: {
        cookie: String(initial.headers["set-cookie"]).split(";")[0]
      }
    });
    expect(reloaded.json().existingSubmission).toMatchObject({
      id: first.json().id,
      evaluation: { score: first.json().evaluation.score }
    });
  });

  it("marks answers outside the catalog as invalid", async () => {
    const { token } = await getDaily();
    const response = await submit(token, "Something made up");
    expect(response.json().evaluation).toMatchObject({
      matched: false,
      canonicalAnswerId: null,
      tier: "INVALID",
      valid: false
    });
  });

  it("returns the frozen submission for a repeated request id", async () => {
    const { token } = await getDaily();
    const requestId = randomUUID();
    const first = await submit(token, "Rare answer", requestId);
    const replay = await submit(token, "Common answer", requestId);
    expect(replay.json().id).toBe(first.json().id);
    expect(replay.json().evaluation).toEqual(first.json().evaluation);
  });

  it("keeps the first result when the player submits again with a new request id", async () => {
    const { token } = await getDaily();
    const first = await submit(token, "Rare answer");
    const second = await submit(token, "Common answer");
    expect(second.json().id).toBe(first.json().id);
    expect(second.json().evaluation).toEqual(first.json().evaluation);
  });

  it("does not recalculate the saved score after new crowd submissions", async () => {
    const { token } = await getDaily();
    const first = await submit(token, "Rare answer");
    const other = await getApp().inject({ method: "GET", url: "/daily" });
    const otherToken = other.headers["x-player-token"] as string;
    await submit(otherToken, "Common answer");
    const replay = await submit(token, "Common answer");
    expect(replay.json().evaluation.score).toBe(first.json().evaluation.score);
    expect(replay.json().evaluation.estimatedProbability).toBe(
      first.json().evaluation.estimatedProbability
    );
  });

  it("enforces the rate limit per player identity", async () => {
    const rateLimiter = createMemoryRateLimiter(1);
    const limitedApp = createServer(createTestDependencies(store, rateLimiter));
    await limitedApp.ready();
    try {
      const challenge = await limitedApp.inject({
        method: "GET",
        url: "/daily"
      });
      const token = challenge.headers["x-player-token"] as string;
      const payload = {
        dailyChallengeId: dailyId,
        answer: "Rare answer",
        requestId: randomUUID()
      };
      const first = await limitedApp.inject({
        method: "POST",
        url: "/daily/submit",
        headers: { "x-player-token": token },
        payload
      });
      const second = await limitedApp.inject({
        method: "POST",
        url: "/daily/submit",
        headers: { "x-player-token": token },
        payload: { ...payload, requestId: randomUUID() }
      });
      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(429);
    } finally {
      await limitedApp.close();
    }
  });
});
