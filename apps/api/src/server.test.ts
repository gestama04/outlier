import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@outlier/contracts";
import { normalizeAnswer } from "@outlier/game-engine";
import type { ChallengeCatalogEntry } from "@outlier/game-engine";
import type { AiJudge, AiJudgeDecision } from "./ai-judge.js";
import { createPlayerToken } from "./room-manager.js";
import { createServer } from "./server.js";
import type { ServerDependencies } from "./server.js";
import type {
  AiJudgeCache,
  HybridAnswerCatalog
} from "./hybrid-validator.js";
import type {
  DailyChallenge,
  DailyStore,
  NewDailySubmission,
  StoredDailySubmission
} from "./daily-store.js";

const testDate = "2025-01-02";
const challengeId = "550e8400-e29b-41d4-a716-446655440010";
const dailyId = "550e8400-e29b-41d4-a716-446655440011";
const dailyPtId = "550e8400-e29b-41d4-a716-446655440012";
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
    priorWeight: 10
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

class MemoryDailyStore implements DailyStore, HybridAnswerCatalog {
  private readonly players = new Map<string, string>();
  private readonly submissions: StoredDailySubmission[] = [];
  private readonly challenges = new Map<string, DailyChallenge>();
  private readonly answerCatalog = structuredClone(catalog);

  seedPlayDate(playerId: string, date: string) {
    const existing = this.submissions.find((submission) => submission.playerId === playerId);
    const base = existing ?? {
      id: randomUUID(),
      dailyChallengeId: dailyId,
      playerId,
      requestId: randomUUID(),
      rawText: "Rare answer",
      normalizedText: "rare answer",
      canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440022",
      valid: true,
      matchType: "exact" as const,
      estimatedProbability: 0.05,
      scoreAwarded: 70,
      tier: "OUTLIER" as const,
      createdAt: new Date(`${date}T12:00:00.000Z`)
    };
    this.submissions.push({ ...base, id: randomUUID(), createdAt: new Date(`${date}T12:00:00.000Z`) });
  }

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
      const localizedDailyId = locale === "pt" ? dailyPtId : dailyId;
      challenge = {
        dailyChallengeId: localizedDailyId,
        challengeDate: date,
        locale,
        challengeId,
        prompt: "Name an answer",
        type: "closed"
      };
      this.challenges.set(key, challenge);
      this.challenges.set(localizedDailyId, challenge);
    }
    return challenge;
  }

  async getChallengeById(id: string) {
    return this.challenges.get(id) ?? null;
  }

  async getCatalog(challengeId?: string, _locale?: Locale) {
    if (challengeId && challengeId !== "550e8400-e29b-41d4-a716-446655440010") {
      return [];
    }
    return structuredClone(this.answerCatalog);
  }

  async addAlias(
    canonicalAnswerId: string,
    locale: Locale,
    alias: string
  ) {
    const entry = this.answerCatalog.find(
      (candidate) => candidate.canonicalAnswerId === canonicalAnswerId
    );
    if (!entry) throw new Error("Missing canonical answer");
    const normalized = normalizeAnswer(alias, locale).normalized;
    if (
      !entry.aliases.some(
        (value) => normalizeAnswer(value, locale).normalized === normalized
      )
    ) {
      entry.aliases.push(alias);
    }
  }

  async addAiAnswer(input: {
    challengeId: string;
    locale: Locale;
    normalizedText: string;
    displayName: string;
    priorWeight: number;
    valid: boolean;
  }) {
    const existing = this.answerCatalog.find((entry) =>
      [entry.displayName, ...entry.aliases].some(
        (value) =>
          normalizeAnswer(value, input.locale).normalized === input.normalizedText
      )
    );
    if (existing) return existing.canonicalAnswerId;
    const id = randomUUID();
    const normalizedDisplay = normalizeAnswer(
      input.displayName,
      input.locale
    ).normalized;
    this.answerCatalog.push({
      canonicalAnswerId: id,
      displayName: input.displayName,
      aliases:
        input.valid && normalizedDisplay !== input.normalizedText
          ? [input.normalizedText]
          : [],
      valid: input.valid,
      priorWeight: input.priorWeight
    });
    return id;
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

  async getSubmissionForDate(playerId: string, challengeDate: string) {
    const challengeIds = new Set(
      [...this.challenges.values()]
        .filter((challenge) => challenge.challengeDate === challengeDate)
        .map((challenge) => challenge.dailyChallengeId)
    );
    return (
      this.submissions.find(
        (submission) =>
          submission.playerId === playerId &&
          challengeIds.has(submission.dailyChallengeId)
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

  async getPlayerStats(playerId: string, today: string) {
    const dates = [
      ...new Set(
        this.submissions
          .filter((submission) => submission.playerId === playerId)
          .map((submission) => submission.createdAt.toISOString().slice(0, 10))
      )
    ].sort();
    let currentStreak = 0;
    let bestStreak = 0;
    let run = 0;
    let previous: string | null = null;
    for (const date of dates) {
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
    if (dates.length > 0) {
      const latest = dates[dates.length - 1]!;
      const gap =
        (Date.parse(`${today}T00:00:00Z`) -
          Date.parse(`${latest}T00:00:00Z`)) /
        86_400_000;
      if (gap === 0 || gap === 1) {
        currentStreak = 1;
        for (let index = dates.length - 2; index >= 0; index -= 1) {
          const consecutive =
            (Date.parse(`${dates[index + 1]}T00:00:00Z`) -
              Date.parse(`${dates[index]}T00:00:00Z`)) /
            86_400_000;
          if (consecutive === 1) currentStreak += 1;
          else break;
        }
      }
    }
    return {
      currentStreak,
      bestStreak,
      totalPlayed: dates.length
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

function createMemoryAiJudgeCache(): AiJudgeCache {
  const values = new Map<string, string>();
  const counts = new Map<string, number>();
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
    async consume(playerId) {
      const count = (counts.get(playerId) ?? 0) + 1;
      counts.set(playerId, count);
      return count <= 15;
    }
  };
}

function createTestDependencies(
  store = new MemoryDailyStore(),
  rateLimiter = createMemoryRateLimiter(),
  aiJudge?: AiJudge
): ServerDependencies {
  return {
    store,
    rateLimiter,
    catalogCache: { getOrLoad: (_key, loader) => loader() },
    sessionSecret: "test-session-secret",
    now: () => new Date(`${testDate}T12:00:00.000Z`),
    ...(aiJudge
      ? {
          hybridCatalog: store,
          aiJudge,
          aiJudgeCache: createMemoryAiJudgeCache()
        }
      : {})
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

  async function getDaily(locale = "en", authToken?: string) {
    const response = await getApp().inject({
      method: "GET",
      url: `/daily?locale=${locale}`,
      ...(authToken ? { headers: { "x-player-token": authToken } } : {})
    });
    expect(response.statusCode).toBe(200);
    const issuedToken = response.headers["x-player-token"] ?? authToken;
    expect(typeof issuedToken).toBe("string");
    return { response, token: issuedToken as string };
  }

  async function submit(
    token: string,
    answer: string,
    requestId = randomUUID(),
    targetDailyId = dailyId
  ) {
    return getApp().inject({
      method: "POST",
      url: "/daily/submit",
      headers: { "x-player-token": token },
      payload: { dailyChallengeId: targetDailyId, answer, requestId }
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

  it("preserves cookie-authenticated identity when creating a room", async () => {
    const playerToken = createPlayerToken("test-session-secret");
    const response = await getApp().inject({
      method: "POST",
      url: "/rooms",
      headers: {
        cookie: `outlier_player=${encodeURIComponent(playerToken)}`
      },
      payload: {
        nickname: "Cookie Player",
        locale: "en",
        totalRounds: 1,
        roundDurationSec: 15
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-player-token"]).toBeUndefined();
    expect(response.json().room.hostPlayerId).toBe(playerToken.split(".")[0]);
  });

  it("returns today's localized challenge and issues a signed player identity", async () => {
    const { response, token } = await getDaily("pt");
    expect(response.json()).toMatchObject({
      dailyChallengeId: dailyPtId,
      challengeDate: testDate,
      locale: "pt",
      prompt: "Name an answer",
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

  it("allows comma-separated web origins", async () => {
    const previousOrigin = process.env.WEB_ORIGIN;
    process.env.WEB_ORIGIN = "http://localhost:3000, https://web.example";
    const configuredApp = createServer(createTestDependencies(new MemoryDailyStore()));
    try {
      await configuredApp.ready();
      const response = await configuredApp.inject({
        method: "GET",
        url: "/health",
        headers: { origin: "https://web.example" }
      });
      expect(response.headers["access-control-allow-origin"]).toBe(
        "https://web.example"
      );
    } finally {
      await configuredApp.close();
      if (previousOrigin === undefined) {
        delete process.env.WEB_ORIGIN;
      } else {
        process.env.WEB_ORIGIN = previousOrigin;
      }
    }
  });

  it("marks cookies Secure when HTTPS is forwarded by the proxy", async () => {
    const response = await getApp().inject({
      method: "GET",
      url: "/daily",
      headers: { "x-forwarded-proto": "https" }
    });

    expect(response.headers["set-cookie"]).toContain("; Secure");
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

  it("uses the mocked AI judge to learn a valid daily answer and reuse it", async () => {
    const judge: AiJudge = {
      judge: vi.fn().mockResolvedValue({
        decision: "new_valid",
        matchedCanonicalId: null,
        canonicalDisplayName: "Charango",
        estimatedPriorTier: "OUTLIER",
        reason: "valid instrument"
      } satisfies AiJudgeDecision)
    };
    const aiApp = createServer(createTestDependencies(store, undefined, judge));
    await aiApp.ready();
    try {
      const firstChallenge = await aiApp.inject({ method: "GET", url: "/daily" });
      const firstToken = firstChallenge.headers["x-player-token"] as string;
      const first = await aiApp.inject({
        method: "POST",
        url: "/daily/submit",
        headers: { "x-player-token": firstToken },
        payload: {
          dailyChallengeId: dailyId,
          answer: "charango",
          requestId: randomUUID()
        }
      });
      expect(first.statusCode).toBe(200);
      expect(first.json().evaluation).toMatchObject({
        valid: true,
        matchType: "ai_learned",
        tier: "OUTLIER"
      });
      expect(first.json().evaluation.score).toBeGreaterThan(0);

      const secondChallenge = await aiApp.inject({ method: "GET", url: "/daily" });
      const secondToken = secondChallenge.headers["x-player-token"] as string;
      const second = await aiApp.inject({
        method: "POST",
        url: "/daily/submit",
        headers: { "x-player-token": secondToken },
        payload: {
          dailyChallengeId: dailyId,
          answer: "Charango",
          requestId: randomUUID()
        }
      });
      expect(second.statusCode).toBe(200);
      expect(second.json().evaluation.valid).toBe(true);
      expect(judge.judge).toHaveBeenCalledTimes(1);
    } finally {
      await aiApp.close();
    }
  });

  it("keeps daily submission graceful when the judge fails", async () => {
    const judge: AiJudge = {
      judge: vi.fn().mockRejectedValue(new Error("timeout"))
    };
    const aiApp = createServer(createTestDependencies(store, undefined, judge));
    await aiApp.ready();
    try {
      const challenge = await aiApp.inject({ method: "GET", url: "/daily" });
      const response = await aiApp.inject({
        method: "POST",
        url: "/daily/submit",
        headers: {
          "x-player-token": challenge.headers["x-player-token"] as string
        },
        payload: {
          dailyChallengeId: dailyId,
          answer: "unlisted thing",
          requestId: randomUUID()
        }
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().evaluation).toMatchObject({
        valid: false,
        tier: "INVALID",
        canonicalAnswerId: null
      });
    } finally {
      await aiApp.close();
    }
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

  it("returns the same daily concept for PT and EN", async () => {
    const pt = await getDaily("pt");
    const en = await getDaily("en");
    expect(pt.response.json().prompt).toBe(en.response.json().prompt);
    expect(pt.response.json().challengeDate).toBe(en.response.json().challengeDate);
  });

  it("keeps the first daily submission when switching locale on the same UTC date", async () => {
    const pt = await getDaily("pt");
    const first = await submit(
      pt.token,
      "Rare answer",
      randomUUID(),
      dailyPtId
    );
    const en = await getDaily("en", pt.token);

    expect(en.response.json().existingSubmission).toMatchObject({
      id: first.json().id,
      dailyChallengeId: dailyPtId,
      evaluation: {
        rawText: "Rare answer",
        displayName: "Rare answer"
      }
    });
    expect(en.response.json().existingSubmission.shareText).toContain(
      "of the crowd"
    );
    expect(en.response.json().totalValidSubmissions).toBeGreaterThanOrEqual(1);
    expect(
      en.response.json().existingSubmission.crowdComparison.some(
        (row: { isPlayerAnswer: boolean }) => row.isPlayerAnswer
      )
    ).toBe(true);

    const second = await submit(
      pt.token,
      "Common answer",
      randomUUID(),
      dailyId
    );
    expect(second.statusCode).toBe(200);
    expect(second.json().id).toBe(first.json().id);
    expect(second.json().evaluation.rawText).toBe("Rare answer");
  });

  it("matches the player card probability to the matching crowd row", async () => {
    const { token } = await getDaily("en");
    const submitted = await submit(token, "Common answer");
    const playerRow = submitted.json().crowdComparison.find(
      (row: { isPlayerAnswer?: boolean }) => row.isPlayerAnswer
    );
    expect(playerRow.estimatedProbability).toBe(
      submitted.json().evaluation.estimatedProbability
    );
  });

  it("computes first play and consecutive streaks, then resets after a missed day", async () => {
    const { token } = await getDaily("en");
    const first = await submit(token, "Rare answer");
    expect(first.json().playerStats).toMatchObject({
      currentStreak: 1,
      bestStreak: 1,
      totalPlayed: 1
    });
    const identityHash = createHash("sha256").update(token).digest("hex");
    const playerId = await store.ensurePlayer(identityHash);
    store.seedPlayDate(playerId, "2025-01-01");
    const consecutive = await store.getPlayerStats(playerId, "2025-01-02");
    expect(consecutive.currentStreak).toBe(2);
    expect(consecutive.bestStreak).toBe(2);
    store.seedPlayDate(playerId, "2025-01-04");
    const reset = await store.getPlayerStats(playerId, "2025-01-06");
    expect(reset.currentStreak).toBe(0);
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
