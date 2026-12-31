import { createServer as createHttpServer } from "node:http";
import { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { Server as SocketIOServer } from "socket.io";
import { io as createSocketClient, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Locale, RoomState } from "@outlier/contracts";
import type { ChallengeCatalogEntry } from "@outlier/game-engine";
import type { DailyStore } from "./daily-store.js";
import { createPlayerToken, RoomManager } from "./room-manager.js";
import { InMemoryRoomStore } from "./room-store.js";
import type { AiJudge, AiJudgeDecision } from "./ai-judge.js";
import { createServer } from "./server.js";
import {
  HybridAnswerValidator,
  type AiJudgeCache,
  type HybridAnswerCatalog
} from "./hybrid-validator.js";

type Ack = { ok: true; room: RoomState } | { ok: false; error: string };

describe("multiplayer rooms", () => {
  let client: Socket | undefined;
  let guestClient: Socket | undefined;
  let manager: RoomManager | undefined;
  let io: SocketIOServer | undefined;
  let api: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    client?.disconnect();
    client = undefined;
    guestClient?.disconnect();
    guestClient = undefined;
    await manager?.close();
    manager = undefined;
    if (io) {
      await new Promise<void>((resolve) => io!.close(() => resolve()));
      io = undefined;
    }
    await api?.close();
    api = undefined;
  });

  it("refreshes a tampered session token and joins a room with the new token", async () => {
    const secret = "room-session-test-secret";
    const roomStore = new InMemoryRoomStore();
    const dailyStore: DailyStore = {
      async ensurePlayer() {
        return randomUUID();
      },
      async getOrCreateChallenge() {
        return null;
      },
      async getChallengeById() {
        return null;
      },
      async getCatalog() {
        return [];
      },
      async getSubmissionByRequest() {
        return null;
      },
      async getSubmissionForChallenge() {
        return null;
      },
      async getSubmissionForDate() {
        return null;
      },
      async getStats() {
        return { totalValidSubmissions: 0, submissionCounts: {} };
      },
      async getPlayerStats() {
        return { currentStreak: 0, bestStreak: 0, totalPlayed: 0 };
      },
      async saveSubmission(submission) {
        return { ...submission, id: randomUUID(), createdAt: new Date() };
      }
    };
    api = createServer({
      store: dailyStore,
      rateLimiter: { async consume() { return true; } },
      catalogCache: { async getOrLoad(_key, loader) { return loader(); } },
      sessionSecret: secret,
      roomStore,
      challengeProvider: { async load() { return []; } }
    });
    await api.listen({ host: "127.0.0.1", port: 0 });
    const address = api.server.address() as AddressInfo;
    const hostToken = createPlayerToken(secret);
    const createdRoom = await api.inject({
      method: "POST",
      url: "/rooms",
      headers: { "x-player-token": hostToken },
      payload: {
        nickname: "Host",
        locale: "en",
        totalRounds: 1,
        roundDurationSec: 15
      }
    });
    expect(createdRoom.statusCode).toBe(200);
    const code = createdRoom.json<{ code: string }>().code;

    const invalidToken = `${createPlayerToken(secret)}.tampered`;
    const session = await api.inject({
      method: "POST",
      url: "/rooms/session",
      headers: { "x-player-token": invalidToken }
    });
    expect(session.statusCode).toBe(200);
    const freshToken = session.json<{ playerToken: string }>().playerToken;
    expect(freshToken).not.toBe(invalidToken);
    expect(session.headers["x-player-token"]).toBe(freshToken);

    client = createSocketClient(`http://127.0.0.1:${address.port}`, {
      auth: { playerToken: freshToken },
      transports: ["websocket"]
    });
    await new Promise<void>((resolve, reject) => {
      client!.once("connect", resolve);
      client!.once("connect_error", reject);
    });
    const joined = await new Promise<Ack>((resolve) => {
      client!.emit("room:join", { code, nickname: "Guest" }, resolve);
    });
    expect(joined.ok).toBe(true);
  });

  it("uses distinct prompts across rounds and caps rounds to available challenges", async () => {
    const secret = "room-test-secret";
    const store = new InMemoryRoomStore();
    const httpServer = createHttpServer();
    io = new SocketIOServer(httpServer);
    manager = new RoomManager(io, {
      store,
      sessionSecret: secret,
      provider: {
        async load() {
          return ["Prompt one", "Prompt two", "Prompt three"].map((prompt, index) => ({
            id: `550e8400-e29b-41d4-a716-44665544010${index}`,
            prompt,
            catalog: []
          }));
        }
      }
    });

    await new Promise<void>((resolve, reject) => {
      httpServer.listen(0, "127.0.0.1", resolve);
      httpServer.once("error", reject);
    });
    const address = httpServer.address() as AddressInfo;
    const hostPlayerId = randomUUID();
    const room = await manager.createRoom({
      nickname: "Host",
      totalRounds: 5,
      roundDurationSec: 15
    }, hostPlayerId);
    room.state.players.push({
      playerId: randomUUID(),
      nickname: "Guest",
      connected: true,
      isHost: false,
      score: 0,
      hasSubmitted: false
    });
    await store.set(room);

    client = createSocketClient(`http://127.0.0.1:${address.port}`, {
      auth: { playerToken: createPlayerToken(secret, hostPlayerId) },
      transports: ["websocket"]
    });
    await new Promise<void>((resolve, reject) => {
      client!.once("connect", resolve);
      client!.once("connect_error", reject);
    });

    function emitAck(event: "room:start" | "room:submit" | "room:next", payload: object) {
      return new Promise<Ack>((resolve) => {
        client!.emit(event, payload, (ack: Ack) => resolve(ack));
      });
    }

    const started = await emitAck("room:start", { code: room.state.code });
    expect(started.ok).toBe(true);
    if (!started.ok) throw new Error(started.error);
    expect(started.room.totalRounds).toBe(3);

    const prompts: string[] = [];
    for (let round = 1; round <= started.room.totalRounds; round += 1) {
      const current = await store.get(room.state.code);
      expect(current?.state.currentRound).toBe(round);
      prompts.push(current!.state.prompt!);
      if (round === started.room.totalRounds) continue;

      current!.state.players.find((player) => player.nickname === "Guest")!.hasSubmitted = true;
      await store.set(current!);
      const submitted = await emitAck("room:submit", {
        code: room.state.code,
        round,
        answer: "anything"
      });
      expect(submitted.ok).toBe(true);
      const advanced = await emitAck("room:next", { code: room.state.code });
      expect(advanced.ok).toBe(true);
    }

    expect(new Set(prompts).size).toBe(prompts.length);
  });

  it("reveals immediately when the only remaining connected player has submitted", async () => {
    const secret = "room-disconnect-test-secret";
    const store = new InMemoryRoomStore();
    const httpServer = createHttpServer();
    io = new SocketIOServer(httpServer);
    manager = new RoomManager(io, {
      store,
      sessionSecret: secret,
      provider: {
        async load() {
          return [{
            id: "550e8400-e29b-41d4-a716-446655440035",
            prompt: "Name an instrument",
            catalog: []
          }];
        }
      }
    });
    await new Promise<void>((resolve, reject) => {
      httpServer.listen(0, "127.0.0.1", resolve);
      httpServer.once("error", reject);
    });
    const address = httpServer.address() as AddressInfo;
    const hostPlayerId = randomUUID();
    const guestPlayerId = randomUUID();
    const room = await manager.createRoom({
      nickname: "Host",
      totalRounds: 1,
      roundDurationSec: 90
    }, hostPlayerId);
    client = createSocketClient(`http://127.0.0.1:${address.port}`, {
      auth: { playerToken: createPlayerToken(secret, hostPlayerId) },
      transports: ["websocket"]
    });
    guestClient = createSocketClient(`http://127.0.0.1:${address.port}`, {
      auth: { playerToken: createPlayerToken(secret, guestPlayerId) },
      transports: ["websocket"]
    });
    await Promise.all([client, guestClient].map((socket) =>
      new Promise<void>((resolve, reject) => {
        socket!.once("connect", resolve);
        socket!.once("connect_error", reject);
      })
    ));

    function emitAck(socket: Socket, event: string, payload: object) {
      return new Promise<Ack>((resolve) => {
        socket.emit(event, payload, resolve);
      });
    }

    expect((await emitAck(client, "room:join", {
      code: room.state.code,
      nickname: "Host"
    })).ok).toBe(true);
    expect((await emitAck(guestClient, "room:join", {
      code: room.state.code,
      nickname: "Guest"
    })).ok).toBe(true);
    expect((await emitAck(client, "room:start", {
      code: room.state.code
    })).ok).toBe(true);
    const submitted = await emitAck(guestClient, "room:submit", {
      code: room.state.code,
      round: 1,
      answer: "Charango"
    });
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) throw new Error(submitted.error);
    expect(submitted.room.phase).toBe("ANSWERING");

    client.disconnect();
    await vi.waitFor(async () => {
      const current = await store.get(room.state.code);
      expect(current?.state.phase).toBe("REVEAL");
    });
    const revealed = await store.get(room.state.code);
    expect(revealed?.state.reveal).toContainEqual(
      expect.objectContaining({
        playerId: guestPlayerId,
        rawText: "Charango"
      })
    );
  });

  it("resolves AI aliases before checking multiplayer clashes", async () => {
    const secret = "room-ai-test-secret";
    const canonicalAnswerId = "550e8400-e29b-41d4-a716-446655440030";
    const initialCatalog: ChallengeCatalogEntry[] = [{
      canonicalAnswerId,
      displayName: "Guitarra portuguesa",
      aliases: [],
      valid: true,
      priorWeight: 10
    }, {
      canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440032",
      displayName: "Guitarra-portuguesa",
      aliases: [],
      valid: true,
      priorWeight: 10
    }];
    const catalogStore: HybridAnswerCatalog = {
      async getCatalog(_challengeId: string, _locale: Locale) {
        return structuredClone(initialCatalog);
      },
      async addAlias(_canonicalAnswerId, _locale, alias) {
        initialCatalog[0]!.aliases.push(alias);
      },
      async addAiAnswer() {
        return canonicalAnswerId;
      }
    };
    const judge: AiJudge = {
      judge: vi.fn().mockResolvedValue({
        decision: "match_existing",
        matchedCanonicalId: canonicalAnswerId,
        canonicalDisplayName: null,
        estimatedPriorTier: null,
        reason: "spelling variation"
      })
    };
    const cacheValues = new Map<string, string>();
    const aiCache: AiJudgeCache = {
      async get(key) {
        return cacheValues.get(key) ?? null;
      },
      async set(key, value) {
        cacheValues.set(key, value);
      },
      async consume() {
        return true;
      }
    };
    const hybridValidator = new HybridAnswerValidator(
      catalogStore,
      judge,
      aiCache
    );
    const store = new InMemoryRoomStore();
    const httpServer = createHttpServer();
    io = new SocketIOServer(httpServer);
    manager = new RoomManager(io, {
      store,
      sessionSecret: secret,
      hybridValidator,
      provider: {
        async load() {
          return [{
            id: "550e8400-e29b-41d4-a716-446655440031",
            prompt: "Name a musical instrument",
            type: "closed",
            catalog: structuredClone(initialCatalog)
          }];
        }
      }
    });

    await new Promise<void>((resolve, reject) => {
      httpServer.listen(0, "127.0.0.1", resolve);
      httpServer.once("error", reject);
    });
    const address = httpServer.address() as AddressInfo;
    const hostPlayerId = randomUUID();
    const guestPlayerId = randomUUID();
    const room = await manager.createRoom({
      nickname: "Host",
      locale: "pt",
      totalRounds: 1,
      roundDurationSec: 90
    }, hostPlayerId);
    client = createSocketClient(`http://127.0.0.1:${address.port}`, {
      auth: { playerToken: createPlayerToken(secret, hostPlayerId) },
      transports: ["websocket"]
    });
    guestClient = createSocketClient(`http://127.0.0.1:${address.port}`, {
      auth: { playerToken: createPlayerToken(secret, guestPlayerId) },
      transports: ["websocket"]
    });
    await Promise.all([client, guestClient].map((socket) =>
      new Promise<void>((resolve, reject) => {
        socket!.once("connect", resolve);
        socket!.once("connect_error", reject);
      })
    ));

    function emitAck(socket: Socket, event: string, payload: object) {
      return new Promise<{ ok: boolean; room?: RoomState; error?: string }>(
        (resolve) => socket.emit(event, payload, resolve)
      );
    }

    expect((await emitAck(client, "room:join", {
      code: room.state.code,
      nickname: "Host"
    })).ok).toBe(true);
    expect((await emitAck(guestClient, "room:join", {
      code: room.state.code,
      nickname: "Guest"
    })).ok).toBe(true);
    expect((await emitAck(client, "room:start", {
      code: room.state.code
    })).ok).toBe(true);
    expect((await emitAck(client, "room:submit", {
      code: room.state.code,
      round: 1,
      answer: "Guitarra portuguesa"
    })).ok).toBe(true);
    const reveal = await emitAck(guestClient, "room:submit", {
      code: room.state.code,
      round: 1,
      answer: "guitarraportuguesa"
    });

    expect(reveal.ok).toBe(true);
    expect(reveal.room?.phase).toBe("REVEAL");
    expect(reveal.room?.reveal).toHaveLength(2);
    expect(reveal.room?.reveal?.every((entry) => entry.collided)).toBe(true);
    expect(reveal.room?.reveal?.every((entry) => entry.roundScore === 0)).toBe(true);
    expect(
      new Set(reveal.room?.reveal?.map((entry) => entry.canonicalAnswerId)).size
    ).toBe(1);
    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it("does not reveal or score twice when the timer races final AI validation", async () => {
    const secret = "room-timer-race-secret";
    const initialCatalog: ChallengeCatalogEntry[] = [{
      canonicalAnswerId: "550e8400-e29b-41d4-a716-446655440040",
      displayName: "Guitar",
      aliases: [],
      valid: true,
      priorWeight: 1
    }];
    const catalogStore: HybridAnswerCatalog = {
      async getCatalog() {
        return structuredClone(initialCatalog);
      },
      async addAlias() {},
      async addAiAnswer(input) {
        const canonicalAnswerId = randomUUID();
        initialCatalog.push({
          canonicalAnswerId,
          displayName: input.displayName,
          aliases: [input.normalizedText],
          valid: input.valid,
          priorWeight: input.priorWeight
        });
        return canonicalAnswerId;
      }
    };
    let resolveJudgement!: (decision: AiJudgeDecision | null) => void;
    let notifyJudgeStarted!: () => void;
    const judgeStarted = new Promise<void>((resolve) => {
      notifyJudgeStarted = resolve;
    });
    const judge: AiJudge = {
      judge: vi.fn(() => {
        notifyJudgeStarted();
        return new Promise((resolve) => {
          resolveJudgement = resolve;
        });
      })
    };
    const aiCache: AiJudgeCache = {
      async get() {
        return null;
      },
      async set() {},
      async consume() {
        return true;
      }
    };
    const store = new InMemoryRoomStore();
    const httpServer = createHttpServer();
    io = new SocketIOServer(httpServer);
    manager = new RoomManager(io, {
      store,
      sessionSecret: secret,
      hybridValidator: new HybridAnswerValidator(catalogStore, judge, aiCache),
      provider: {
        async load() {
          return [{
            id: "550e8400-e29b-41d4-a716-446655440041",
            prompt: "Name an instrument",
            type: "closed",
            catalog: structuredClone(initialCatalog)
          }];
        }
      }
    });
    await new Promise<void>((resolve, reject) => {
      httpServer.listen(0, "127.0.0.1", resolve);
      httpServer.once("error", reject);
    });
    const address = httpServer.address() as AddressInfo;
    const hostPlayerId = randomUUID();
    const guestPlayerId = randomUUID();
    const room = await manager.createRoom({
      nickname: "Host",
      totalRounds: 1,
      roundDurationSec: 15
    }, hostPlayerId);
    client = createSocketClient(`http://127.0.0.1:${address.port}`, {
      auth: { playerToken: createPlayerToken(secret, hostPlayerId) },
      transports: ["websocket"]
    });
    guestClient = createSocketClient(`http://127.0.0.1:${address.port}`, {
      auth: { playerToken: createPlayerToken(secret, guestPlayerId) },
      transports: ["websocket"]
    });
    await Promise.all([client, guestClient].map((socket) =>
      new Promise<void>((resolve, reject) => {
        socket!.once("connect", resolve);
        socket!.once("connect_error", reject);
      })
    ));

    function emitAck(socket: Socket, event: string, payload: object) {
      return new Promise<Ack>((resolve) => {
        socket.emit(event, payload, resolve);
      });
    }

    const actualSetTimeout = globalThis.setTimeout;
    let timerCallback: (() => void) | undefined;
    let roundTimer: ReturnType<typeof setTimeout> | undefined;
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout").mockImplementation(
      (callback, delay, ...args) => {
        const timer = actualSetTimeout(callback, delay, ...args);
        if (typeof delay === "number" && delay >= 14_000 && delay <= 15_000) {
          timerCallback = () => callback();
          roundTimer = timer;
        }
        return timer;
      }
    );

    try {
      expect((await emitAck(client, "room:join", {
        code: room.state.code,
        nickname: "Host"
      })).ok).toBe(true);
      expect((await emitAck(guestClient, "room:join", {
        code: room.state.code,
        nickname: "Guest"
      })).ok).toBe(true);
      expect((await emitAck(client, "room:start", {
        code: room.state.code
      })).ok).toBe(true);
      expect(timerCallback).toBeDefined();
      expect((await emitAck(client, "room:submit", {
        code: room.state.code,
        round: 1,
        answer: "Guitar"
      })).ok).toBe(true);

      const finalSubmission = emitAck(guestClient, "room:submit", {
        code: room.state.code,
        round: 1,
        answer: "Charango"
      });
      await judgeStarted;
      timerCallback!();
      resolveJudgement!({
        decision: "new_valid",
        matchedCanonicalId: null,
        canonicalDisplayName: "Charango",
        estimatedPriorTier: "OUTLIER",
        reason: "valid instrument"
      });
      expect((await finalSubmission).room.phase).toBe("REVEAL");
      await new Promise<void>((resolve) => setImmediate(resolve));

      const revealed = await store.get(room.state.code);
      const guest = revealed?.state.players.find(
        (player) => player.playerId === guestPlayerId
      );
      const guestReveal = revealed?.state.reveal?.find(
        (entry) => entry.playerId === guestPlayerId
      );
      expect(revealed?.state.phase).toBe("REVEAL");
      expect(guestReveal?.valid).toBe(true);
      expect(guest?.score).toBe(guestReveal?.roundScore);
      expect(judge.judge).toHaveBeenCalledTimes(1);
    } finally {
      setTimeoutSpy.mockRestore();
      if (roundTimer) clearTimeout(roundTimer);
    }
  });
});
