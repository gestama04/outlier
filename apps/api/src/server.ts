import "dotenv/config";
import cors from "@fastify/cors";
import Fastify from "fastify";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Server } from "socket.io";
import Redis from "ioredis";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  AnswerEvaluationSchema,
  CreateRoomRequestSchema,
  DailyChallengeResponseSchema,
  DailyQuerySchema,
  DailySubmissionResultSchema,
  DailySubmitRequestSchema,
  RoomJoinSchema,
  RoomStateSchema
} from "@outlier/contracts";
import type {
  AnswerEvaluation,
  CrowdAnswerStat,
  DailySubmissionResult,
  Locale
} from "@outlier/contracts";
import { evaluateAnswer, scoreAnswer } from "@outlier/game-engine";
import type { ChallengeCatalogEntry } from "@outlier/game-engine";
import { createDb } from "@outlier/db/client";
import { createDefaultAiJudge } from "./ai-judge.js";
import type { AiJudge } from "./ai-judge.js";
import {
  createPostgresHybridAnswerCatalog,
  HybridAnswerValidator
} from "./hybrid-validator.js";
import type {
  AiJudgeCache,
  HybridAnswerCatalog
} from "./hybrid-validator.js";
import { createPostgresDailyStore } from "./daily-store.js";
import type {
  DailyChallenge,
  DailyStore,
  NewDailySubmission,
  StoredDailySubmission
} from "./daily-store.js";
import {
  RoomManager,
  createPostgresChallengeProvider
} from "./room-manager.js";
import { InMemoryRoomStore, RedisRoomStore } from "./room-store.js";
import type { ChallengeCatalogProvider, RoomStore } from "./room-store.js";

const DEVELOPMENT_SESSION_SECRET = "outlier-local-development-session-secret";
const CACHE_PREFIX = "outlier:v1:";
const DEFAULT_WEB_ORIGIN = "http://localhost:3000";
const RATE_LIMIT_SCRIPT = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return count
`;

function configuredWebOrigins(): string[] {
  const origins = (process.env.WEB_ORIGIN ?? DEFAULT_WEB_ORIGIN)
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  return origins.length > 0 ? origins : [DEFAULT_WEB_ORIGIN];
}
export interface RateLimiter {
  consume(identityHash: string): Promise<boolean>;
}

export interface CatalogCache {
  getOrLoad(
    key: string,
    loader: () => Promise<ChallengeCatalogEntry[]>
  ): Promise<ChallengeCatalogEntry[]>;
  invalidate?(key: string): Promise<void>;
}

export interface ServerDependencies {
  store: DailyStore;
  rateLimiter: RateLimiter;
  catalogCache: CatalogCache;
  sessionSecret?: string;
  now?: () => Date;
  close?: () => Promise<void>;
  roomStore?: RoomStore;
  challengeProvider?: ChallengeCatalogProvider;
  hybridCatalog?: HybridAnswerCatalog;
  aiJudge?: AiJudge;
  aiJudgeCache?: AiJudgeCache;
  hybridValidator?: HybridAnswerValidator;
}

function createProductionDependencies(): ServerDependencies {
  if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET must be configured in production");
  }
  const databaseUrl = process.env.DATABASE_URL ??
    "postgresql://outlier:outlier_dev@localhost:5432/outlier";
  const database = createDb(databaseUrl);
  const store = createPostgresDailyStore(database);
  const hybridCatalog = createPostgresHybridAnswerCatalog(database);
  const redis = new Redis(
    process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    {
      lazyConnect: true,
      maxRetriesPerRequest: process.env.NODE_ENV === "test" ? 1 : 3,
      ...(process.env.NODE_ENV === "test" ? {} : { keepAlive: 30000 }),
      retryStrategy: (times) =>
        process.env.NODE_ENV === "test" ? null : Math.min(times * 250, 5000)
    }
  );
  redis.on("error", (error) => {
    console.warn("Redis connection error", error.message);
  });

  return {
    store,
    hybridCatalog,
    aiJudge: createDefaultAiJudge(),
    challengeProvider: createPostgresChallengeProvider(database),
    roomStore: new RedisRoomStore(process.env.REDIS_URL),
    aiJudgeCache: {
      async get(key) {
        return redis.get(key);
      },
      async set(key, value, ttlSeconds) {
        await redis.set(key, value, "EX", ttlSeconds);
      },
      async consume(playerId) {
        const count = await redis.eval(
          RATE_LIMIT_SCRIPT,
          1,
          `${CACHE_PREFIX}ai-judge-rate:${playerId}`,
          600
        );
        return Number(count) <= 15;
      }
    },
    sessionSecret: process.env.SESSION_SECRET ?? DEVELOPMENT_SESSION_SECRET,
    rateLimiter: {
      async consume(identityHash) {
        const count = await redis.eval(
          RATE_LIMIT_SCRIPT,
          1,
          `${CACHE_PREFIX}rate:${identityHash}`,
          60
        );
        return Number(count) <= 20;
      }
    },
    catalogCache: {
      async getOrLoad(key, loader) {
        try {
          const cached = await redis.get(key);
          if (cached) {
            const parsed: unknown = JSON.parse(cached);
            if (isCatalog(parsed)) {
              return parsed;
            }
            console.warn("Daily catalog cache entry was invalid; using Postgres");
          }
        } catch (error) {
          console.warn("Daily catalog cache read failed; using Postgres", error);
        }
        const catalog = await loader();
        try {
          await redis.set(key, JSON.stringify(catalog), "EX", 300);
        } catch (error) {
          console.warn("Daily catalog cache write failed", error);
        }
        return catalog;
      },
      async invalidate(key) {
        try {
          await redis.del(key);
        } catch (error) {
          console.warn("Daily catalog cache invalidation failed", error);
        }
      }
    },
    async close() {
      redis.disconnect();
      await database.close();
    }
  };
}

function isCatalog(value: unknown): value is ChallengeCatalogEntry[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        typeof entry.canonicalAnswerId === "string" &&
        typeof entry.displayName === "string" &&
        Array.isArray(entry.aliases) &&
        entry.aliases.every((alias: unknown) => typeof alias === "string") &&
        typeof entry.valid === "boolean" &&
        typeof entry.priorWeight === "number"
    )
  );
}

function createPlayerToken(secret: string): string {
  const playerId = randomUUID();
  const signature = createHmac("sha256", secret)
    .update(playerId)
    .digest("base64url");
  return `${playerId}.${signature}`;
}

function verifyPlayerToken(token: string, secret: string): boolean {
  const [playerId, signature, extra] = token.split(".");
  if (
    extra !== undefined ||
    !playerId ||
    !signature ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      playerId
    )
  ) {
    return false;
  }
  const expected = createHmac("sha256", secret).update(playerId).digest();
  const actual = Buffer.from(signature, "base64url");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function readCookie(
  cookieHeader: string | undefined,
  name: string
): string | null {
  if (!cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(value.join("="));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function getUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getChallengeNumber(date: string): number {
  const launch = Date.parse("2026-12-01T00:00:00Z");
  const current = Date.parse(`${date}T00:00:00Z`);
  return Math.max(
    1,
    Math.floor((current - launch) / 86_400_000) + 1
  );
}

function createCrowdComparison(
  catalog: ChallengeCatalogEntry[],
  stats: Awaited<ReturnType<DailyStore["getStats"]>>,
  playerCanonicalAnswerId: string | null = null
): CrowdAnswerStat[] {
  return catalog
    .filter((entry) => entry.valid)
    .map((entry) => ({
      displayName: entry.displayName,
      canonicalAnswerId: entry.canonicalAnswerId,
      ...scoreAnswer({
        valid: true,
        canonicalAnswerId: entry.canonicalAnswerId,
        count: stats.submissionCounts[entry.canonicalAnswerId] ?? 0,
        totalValidSubmissions: stats.totalValidSubmissions,
        priorCatalog: catalog
      })
    }))
    .sort(
      (left, right) =>
        right.estimatedProbability - left.estimatedProbability ||
        left.displayName.localeCompare(right.displayName)
    )
    .slice(0, 5)
    .map((entry) => ({
      displayName: entry.displayName,
      canonicalAnswerId: entry.canonicalAnswerId,
      estimatedProbability: entry.estimatedProbability,
      tier: entry.tier,
      isPlayerAnswer: entry.canonicalAnswerId === playerCanonicalAnswerId
    }));
}

function createShareText(
  score: number,
  estimatedProbability: number,
  tier: string,
  challengeNumber: number,
  locale: Locale
): string {
  const tierEmoji =
    tier === "OUTLIER" ? "🟡" :
    tier === "UNCOMMON" ? "🟢" :
    tier === "COMMON" ? "⚪" : "🔴";
  return locale === "pt"
    ? `Outlier #${challengeNumber} · ${tierEmoji} ${tier === "OUTLIER" ? "OUTLIER" : tier === "UNCOMMON" ? "INVULGAR" : tier === "COMMON" ? "COMUM" : "INVÁLIDA"}\n${score}/100 (${(estimatedProbability * 100).toFixed(1).replace(".", ",")}% da multidão)\nConsegues pensar fora da caixa?`
    : `Outlier #${challengeNumber} · ${tierEmoji} ${tier}\n${score}/100 (${(estimatedProbability * 100).toFixed(1)}% of the crowd)\nCan you beat the crowd?`;
}

function toSubmissionResult(
  submission: StoredDailySubmission,
  challenge: DailyChallenge,
  catalog: ChallengeCatalogEntry[],
  stats: Awaited<ReturnType<DailyStore["getStats"]>>,
  playerStats: Awaited<ReturnType<DailyStore["getPlayerStats"]>>,
  challengeNumber: number,
  shareLocale: Locale = challenge.locale
): DailySubmissionResult {
  const matched = submission.canonicalAnswerId !== null;
  const displayName = matched
    ? catalog.find(
        (entry) => entry.canonicalAnswerId === submission.canonicalAnswerId
      )?.displayName ?? null
    : null;
  const evaluation: AnswerEvaluation = AnswerEvaluationSchema.parse({
    rawText: submission.rawText,
    normalizedText: submission.normalizedText,
    matched,
    valid: submission.valid,
    canonicalAnswerId: submission.canonicalAnswerId,
    displayName,
    matchType: submission.matchType,
    estimatedProbability: submission.estimatedProbability,
    score: submission.scoreAwarded,
    tier: submission.tier
  });
  return DailySubmissionResultSchema.parse({
    id: submission.id,
    dailyChallengeId: submission.dailyChallengeId,
    evaluation,
    crowdComparison: createCrowdComparison(
      catalog,
      stats,
      submission.canonicalAnswerId
    ),
    totalValidSubmissions: stats.totalValidSubmissions,
    submittedAt: submission.createdAt.toISOString(),
    shareText: createShareText(
      submission.scoreAwarded,
      submission.estimatedProbability,
      submission.tier,
      challengeNumber,
      shareLocale
    ),
    challengeNumber,
    playerStats
  });
}

export function createServer(dependencies?: ServerDependencies) {
  const deps = dependencies ?? createProductionDependencies();
  const secret = deps.sessionSecret ?? DEVELOPMENT_SESSION_SECRET;
  const now = deps.now ?? (() => new Date());
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
    trustProxy: true
  });
  const hybridValidator =
    deps.hybridValidator ??
    (deps.hybridCatalog && deps.aiJudgeCache
      ? new HybridAnswerValidator(
          deps.hybridCatalog,
          deps.aiJudge ?? createDefaultAiJudge(),
          deps.aiJudgeCache
        )
      : undefined);

  void app.register(cors, {
    origin: configuredWebOrigins(),
    credentials: true,
    allowedHeaders: ["content-type", "x-player-token"],
    exposedHeaders: ["x-player-token"]
  });

  async function resolvePlayer(
    request: FastifyRequest,
    reply: FastifyReply,
    forceNewToken = false
  ): Promise<{ playerId: string; identityHash: string; playerToken: string }> {
    const headerToken = request.headers["x-player-token"];
    const token =
      (typeof headerToken === "string" ? headerToken : null) ??
      readCookie(request.headers.cookie, "outlier_player");
    const isValid =
      !forceNewToken && token !== null && verifyPlayerToken(token, secret);
    const playerToken = isValid ? token : createPlayerToken(secret);
    const identityHash = createHash("sha256").update(playerToken).digest("hex");
    const playerId = await deps.store.ensurePlayer(identityHash);

    if (!isValid) {
      reply.header("x-player-token", playerToken);
      const secure = request.protocol === "https" ? "; Secure" : "";
      reply.header(
        "set-cookie",
        `outlier_player=${encodeURIComponent(playerToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`
      );
    }
    return { playerId, identityHash, playerToken };
  }

  async function loadCatalog(
    challenge: DailyChallenge
  ): Promise<ChallengeCatalogEntry[]> {
    const key = catalogCacheKey(challenge);
    return deps.catalogCache.getOrLoad(key, () =>
      deps.store.getCatalog(challenge.challengeId, challenge.locale)
    );
  }

  function catalogCacheKey(challenge: DailyChallenge): string {
    return `${CACHE_PREFIX}daily:${challenge.challengeDate}:${challenge.locale}:catalog`;
  }

  app.get("/health", async () => ({ status: "ok" }));

  app.post("/rooms/validate", async (request, reply) => {
    const result = RoomJoinSchema.safeParse(request.body);

    if (!result.success) {
      return reply.code(400).send({ error: "Invalid room join data" });
    }

    return { valid: true, data: result.data };
  });

  app.get("/daily", async (request, reply) => {
    const query = DailyQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "Invalid daily query" });
    }
    const challengeDate = getUtcDate(now());
    const challenge = await deps.store.getOrCreateChallenge(
      challengeDate,
      query.data.locale
    );
    if (!challenge) {
      return reply.code(503).send({ error: "No daily challenge is available" });
    }
    const { playerId } = await resolvePlayer(request, reply);
    const stats = await deps.store.getStats(challenge.dailyChallengeId);
    const existing =
      (await deps.store.getSubmissionForChallenge(
        playerId,
        challenge.dailyChallengeId
      )) ??
      (await deps.store.getSubmissionForDate(playerId, challengeDate));
    const playerStats = await deps.store.getPlayerStats(playerId, challengeDate);
    const challengeNumber = getChallengeNumber(challengeDate);
    const existingChallenge = existing
      ? existing.dailyChallengeId === challenge.dailyChallengeId
        ? challenge
        : await deps.store.getChallengeById(existing.dailyChallengeId)
      : null;
    if (existing && !existingChallenge) {
      throw new Error("Saved submission references a missing daily challenge");
    }
    const existingStats = existingChallenge
      ? existingChallenge.dailyChallengeId === challenge.dailyChallengeId
        ? stats
        : await deps.store.getStats(existingChallenge.dailyChallengeId)
      : null;
    const existingSubmission = existing && existingChallenge && existingStats
      ? toSubmissionResult(
          existing,
          existingChallenge,
          await loadCatalog(existingChallenge),
          existingStats,
          playerStats,
          challengeNumber,
          query.data.locale
        )
      : null;

    return DailyChallengeResponseSchema.parse({
      dailyChallengeId: challenge.dailyChallengeId,
      challengeDate: challenge.challengeDate,
      locale: challenge.locale,
      prompt: challenge.prompt,
      type: challenge.type,
      totalValidSubmissions: Math.max(
        stats.totalValidSubmissions,
        existingStats?.totalValidSubmissions ?? 0
      ),
      challengeNumber,
      playerStats,
      existingSubmission
    });
  });

  app.post("/daily/submit", async (request, reply) => {
    const body = DailySubmitRequestSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: "Invalid daily submission" });
    }
    const today = getUtcDate(now());
    const challenge = await deps.store.getChallengeById(
      body.data.dailyChallengeId
    );
    if (!challenge || challenge.challengeDate !== today) {
      return reply.code(400).send({ error: "Daily challenge is not available" });
    }
    const { playerId, identityHash } = await resolvePlayer(request, reply);
    let allowed: boolean;
    try {
      allowed = await deps.rateLimiter.consume(identityHash);
    } catch (error) {
      request.log.error({ err: error }, "Daily submission rate limiter failed");
      return reply.code(503).send({ error: "Daily submissions are unavailable" });
    }
    if (!allowed) {
      return reply.code(429).send({ error: "Daily submission limit reached" });
    }

    let catalog = await loadCatalog(challenge);
    let submission =
      (await deps.store.getSubmissionByRequest(playerId, body.data.requestId)) ??
      (await deps.store.getSubmissionForChallenge(
        playerId,
        challenge.dailyChallengeId
      )) ??
      (await deps.store.getSubmissionForDate(playerId, today));
    if (!submission) {
      const stats = await deps.store.getStats(challenge.dailyChallengeId);
      const evaluationOptions = {
          totalValidSubmissions: stats.totalValidSubmissions,
          submissionCounts: stats.submissionCounts
      };
      let evaluation: AnswerEvaluation;
      if (hybridValidator) {
        const validation = await hybridValidator.validate({
          challengeId: challenge.challengeId,
          locale: challenge.locale,
          prompt: challenge.prompt,
          challengeType: challenge.type === "closed" ? "closed" : "open",
          playerId,
          rawText: body.data.answer,
          catalog,
          evaluationOptions,
          invalidateCatalog: () =>
            deps.catalogCache.invalidate?.(catalogCacheKey(challenge)) ??
            Promise.resolve()
        });
        evaluation = validation.evaluation;
        catalog = validation.catalog;
      } else {
        evaluation = evaluateAnswer(
          body.data.answer,
          challenge.locale,
          catalog,
          evaluationOptions
        );
      }
      if (evaluation.valid) {
        const adjustedCounts = { ...stats.submissionCounts };
        if (evaluation.canonicalAnswerId) {
          adjustedCounts[evaluation.canonicalAnswerId] =
            (adjustedCounts[evaluation.canonicalAnswerId] ?? 0) + 1;
        }
        const wasAiLearned = evaluation.matchType === "ai_learned";
        const adjustedEvaluation = evaluateAnswer(
          body.data.answer,
          challenge.locale,
          catalog,
          {
            totalValidSubmissions: stats.totalValidSubmissions + 1,
            submissionCounts: adjustedCounts
          }
        );
        evaluation = wasAiLearned
          ? { ...adjustedEvaluation, matchType: "ai_learned" }
          : adjustedEvaluation;
      }
      const newSubmission: NewDailySubmission = {
        dailyChallengeId: challenge.dailyChallengeId,
        playerId,
        requestId: body.data.requestId,
        rawText: evaluation.rawText,
        normalizedText: evaluation.normalizedText,
        canonicalAnswerId: evaluation.canonicalAnswerId,
        valid: evaluation.valid,
        matchType: evaluation.matchType,
        estimatedProbability: evaluation.estimatedProbability,
        scoreAwarded: evaluation.score,
        tier: evaluation.tier
      };
      submission = await deps.store.saveSubmission(newSubmission);
    }
    const stats = await deps.store.getStats(submission.dailyChallengeId);
    const submissionChallenge =
      submission.dailyChallengeId === challenge.dailyChallengeId
        ? challenge
        : await deps.store.getChallengeById(submission.dailyChallengeId);
    if (!submissionChallenge) {
      throw new Error("Saved submission references a missing daily challenge");
    }
    const playerStats = await deps.store.getPlayerStats(
      playerId,
      today
    );
    const challengeNumber = getChallengeNumber(today);
    return toSubmissionResult(
      submission,
      submissionChallenge,
      await loadCatalog(submissionChallenge),
      stats,
      playerStats,
      challengeNumber,
      challenge.locale
    );
  });

  const io = new Server(app.server, {
    cors: {
      origin: configuredWebOrigins(),
      credentials: true,
      methods: ["GET", "POST"]
    }
  });
  const roomStore = deps.roomStore ?? new InMemoryRoomStore();
  const challengeProvider = deps.challengeProvider ?? createPostgresChallengeProvider(
    process.env.DATABASE_URL ??
      "postgresql://outlier:outlier_dev@localhost:5432/outlier"
  );
  const roomManager = new RoomManager(io, {
    store: roomStore,
    provider: challengeProvider,
    sessionSecret: secret,
    hybridValidator
  });

  app.post("/rooms/session", async (request, reply) => {
    const { force } = request.query as { force?: string };
    const { playerToken } = await resolvePlayer(request, reply, force === "1");
    return { playerToken };
  });

  app.post("/rooms", async (request, reply) => {
    const parsed = CreateRoomRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid room creation data" });
    }
    const { playerToken } = await resolvePlayer(request, reply);
    const playerId = playerToken.split(".")[0];
    if (!playerId) {
      return reply.code(500).send({ error: "Unable to issue player identity" });
    }
    const room = await roomManager.createRoom(parsed.data, playerId);
    return reply.send({
      code: room.state.code,
      room: RoomStateSchema.parse({ ...room.state, serverNow: new Date().toISOString() })
    });
  });

  app.get("/rooms/:code", async (request, reply) => {
    const code = String((request.params as { code: string }).code).trim().toUpperCase();
    const room = await roomManager.getRoom(code);
    if (!room) return reply.code(404).send({ exists: false, code, phase: null, playerCount: 0, locale: null });
    return {
      exists: true,
      code,
      phase: room.state.phase,
      playerCount: room.state.players.filter((player) => player.connected).length,
      locale: room.state.settings.locale
    };
  });

  app.addHook("onClose", async () => {
    await roomManager.close();
    await deps.close?.();
    io.close();
  });

  io.on("connection", (socket) => {
    socket.on("ping:client", (acknowledge?: (response: {
      message: string;
      serverTime: number;
    }) => void) => {
      acknowledge?.({ message: "pong", serverTime: Date.now() });
    });
  });

  return app;
}

async function start() {
  const app = createServer();

  try {
    await app.listen({
      host: process.env.HOST ?? "0.0.0.0",
      port: Number(process.env.PORT ?? 3001)
    });
  } catch (error) {
    app.log.error(error);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void start();
}
