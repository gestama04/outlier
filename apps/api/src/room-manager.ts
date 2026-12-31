import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import { Server, type Socket } from "socket.io";
import {
  CreateRoomRequestSchema,
  JoinRoomPayloadSchema,
  RoomStateSchema,
  SubmitRoomAnswerPayloadSchema
} from "@outlier/contracts";
import type {
  ChallengeType,
  Locale,
  RoomRevealEntry,
  RoomState
} from "@outlier/contracts";
import { evaluateAnswer } from "@outlier/game-engine";
import type { ChallengeCatalogEntry } from "@outlier/game-engine";
import { eq, and, inArray, isNotNull, ne } from "drizzle-orm";
import { createDb } from "@outlier/db/client";
import type { DbConnection } from "@outlier/db/client";
import {
  answerAliases,
  canonicalAnswers,
  challengeAnswers,
  challenges
} from "@outlier/db/schema";
import type {
  ChallengeCatalogProvider,
  RoomChallenge,
  RoomStore,
  StoredRoom
} from "./room-store.js";
import type { HybridAnswerValidator } from "./hybrid-validator.js";

export interface RoomManagerOptions {
  store: RoomStore;
  provider: ChallengeCatalogProvider;
  sessionSecret: string;
  hybridValidator?: HybridAnswerValidator;
}

type Ack = (response: { ok: true; room: RoomState } | { ok: false; error: string }) => void;
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function publicState(room: StoredRoom, now = new Date()): RoomState {
  const state = RoomStateSchema.parse({
    ...room.state,
    serverNow: now.toISOString()
  });
  return state;
}

function shuffle<T>(values: T[]): T[] {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other]!, copy[index]!];
  }
  return copy;
}

export function verifyPlayerToken(token: string, secret: string): boolean {
  const [playerId, signature, extra] = token.split(".");
  if (!playerId || !signature || extra !== undefined) return false;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(playerId)) return false;
  const expected = createHmac("sha256", secret).update(playerId).digest();
  const actual = Buffer.from(signature, "base64url");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createPlayerToken(secret: string, playerId = randomUUID()): string {
  const signature = createHmac("sha256", secret).update(playerId).digest("base64url");
  return `${playerId}.${signature}`;
}

export function createPostgresChallengeProvider(
  connection: string | DbConnection
): ChallengeCatalogProvider {
  const ownsConnection = typeof connection === "string";
  const { db, close } = ownsConnection ? createDb(connection) : connection;
  return {
    async load(locale) {
      const challengeRows = await db
        .select({
          id: challenges.id,
          prompt: challenges.prompt,
          type: challenges.type
        })
        .from(challenges)
        .where(and(
          eq(challenges.active, true),
          eq(challenges.locale, locale),
          isNotNull(challenges.slug),
          ne(challenges.slug, "")
        ));
      if (challengeRows.length === 0) return [];

      const answerRows = await db
        .select({
          challengeId: challengeAnswers.challengeId,
          canonicalAnswerId: canonicalAnswers.id,
          displayName: canonicalAnswers.text,
          valid: challengeAnswers.valid,
          priorWeight: challengeAnswers.priorWeight
        })
        .from(challengeAnswers)
        .innerJoin(canonicalAnswers, eq(challengeAnswers.canonicalAnswerId, canonicalAnswers.id))
        .where(inArray(challengeAnswers.challengeId, challengeRows.map((challenge) => challenge.id)));
      const answerIds = [...new Set(answerRows.map((answer) => answer.canonicalAnswerId))];
      const aliases = answerIds.length === 0
        ? []
        : await db
          .select({
            canonicalAnswerId: answerAliases.canonicalAnswerId,
            text: answerAliases.text
          })
          .from(answerAliases)
          .where(and(
            eq(answerAliases.locale, locale),
            inArray(answerAliases.canonicalAnswerId, answerIds)
          ));
      const aliasesByAnswer = new Map<string, string[]>();
      for (const alias of aliases) {
        const values = aliasesByAnswer.get(alias.canonicalAnswerId) ?? [];
        values.push(alias.text);
        aliasesByAnswer.set(alias.canonicalAnswerId, values);
      }
      const answersByChallenge = new Map<string, ChallengeCatalogEntry[]>();
      for (const answer of answerRows) {
        const catalog = answersByChallenge.get(answer.challengeId) ?? [];
        catalog.push({
          canonicalAnswerId: answer.canonicalAnswerId,
          displayName: answer.displayName,
          aliases: aliasesByAnswer.get(answer.canonicalAnswerId) ?? [],
          valid: answer.valid,
          priorWeight: answer.priorWeight
        });
        answersByChallenge.set(answer.challengeId, catalog);
      }
      return challengeRows.map((challenge) => ({
        id: challenge.id,
        prompt: challenge.prompt,
        type: challenge.type as ChallengeType,
        catalog: answersByChallenge.get(challenge.id) ?? []
      }));
    },
    ...(ownsConnection ? { close } : {})
  };
}

export class RoomManager {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly socketPlayers = new Map<string, { code: string; playerId: string }>();
  private readonly roomLocks = new Map<string, Promise<void>>();
  private closed = false;

  constructor(
    private readonly io: Server,
    private readonly options: RoomManagerOptions
  ) {
    io.on("connection", (socket) => this.onConnection(socket));
  }

  async createRoom(input: unknown, playerId: string): Promise<StoredRoom> {
    const settings = CreateRoomRequestSchema.parse(input);
    let code = "";
    do {
      code = Array.from({ length: 4 }, () =>
        ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)]
      ).join("");
    } while (await this.options.store.get(code));

    const room: StoredRoom = {
      state: {
        code,
        phase: "LOBBY",
        hostPlayerId: playerId,
        settings,
        players: [{
          playerId,
          nickname: settings.nickname,
          connected: true,
          isHost: true,
          score: 0,
          hasSubmitted: false
        }],
        currentRound: 0,
        totalRounds: settings.totalRounds,
        prompt: null,
        roundEndsAt: null,
        reveal: null,
        serverNow: new Date().toISOString()
      },
      challenges: [],
      challengeIndex: 0,
      submissions: {}
    };
    await this.options.store.set(room);
    return room;
  }

  async getRoom(code: string): Promise<StoredRoom | null> {
    return this.options.store.get(code.toUpperCase());
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    await Promise.all(this.roomLocks.values());
    await this.options.provider.close?.();
    await this.options.store.close?.();
  }

  private async withRoomLock<T>(code: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.roomLocks.get(code) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queued = previous.then(() => current);
    this.roomLocks.set(code, queued);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.roomLocks.get(code) === queued) {
        this.roomLocks.delete(code);
      }
    }
  }

  private playerIdFor(socket: Socket): string | null {
    const token = typeof socket.handshake.auth.playerToken === "string"
      ? socket.handshake.auth.playerToken
      : null;
    if (!token || !verifyPlayerToken(token, this.options.sessionSecret)) return null;
    return token.split(".")[0] ?? null;
  }

  private onConnection(socket: Socket): void {
    const authenticatedPlayerId = this.playerIdFor(socket);
    socket.on("room:join", async (payload: unknown, acknowledge?: Ack) => {
      if (!authenticatedPlayerId) {
        acknowledge?.({ ok: false, error: "INVALID_PLAYER_TOKEN" });
        return;
      }
      const parsed = JoinRoomPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        acknowledge?.({ ok: false, error: "INVALID_ROOM_JOIN" });
        return;
      }
      await this.withRoomLock(parsed.data.code, async () => {
        const room = await this.options.store.get(parsed.data.code);
        if (!room) {
          acknowledge?.({ ok: false, error: "ROOM_NOT_FOUND" });
          return;
        }
        let player = room.state.players.find((entry) => entry.playerId === authenticatedPlayerId);
        if (!player) {
          if (room.state.phase !== "LOBBY") {
            acknowledge?.({ ok: false, error: "ROOM_IN_PROGRESS" });
            return;
          }
          if (room.state.players.length >= 12) {
            acknowledge?.({ ok: false, error: "ROOM_FULL" });
            return;
          }
          player = {
            playerId: authenticatedPlayerId,
            nickname: parsed.data.nickname,
            connected: true,
            isHost: false,
            score: 0,
            hasSubmitted: false
          };
          room.state.players.push(player);
        } else {
          player.connected = true;
          player.nickname = parsed.data.nickname;
        }
        await socket.join(parsed.data.code);
        this.socketPlayers.set(socket.id, { code: parsed.data.code, playerId: authenticatedPlayerId });
        await this.options.store.set(room);
        this.broadcast(room);
        acknowledge?.({ ok: true, room: publicState(room) });
      });
    });

    socket.on("room:leave", async (payload: unknown, acknowledge?: Ack) => {
      if (!authenticatedPlayerId) {
        acknowledge?.({ ok: false, error: "INVALID_PLAYER_TOKEN" });
        return;
      }
      const code = typeof payload === "object" && payload !== null && "code" in payload
        ? String((payload as { code: unknown }).code).trim().toUpperCase()
        : "";
      await this.withRoomLock(code, async () => {
        const room = await this.options.store.get(code);
        if (!room) {
          acknowledge?.({ ok: false, error: "ROOM_NOT_FOUND" });
          return;
        }
        await this.leaveRoom(socket, room, authenticatedPlayerId, true);
        await socket.leave(code);
        acknowledge?.({ ok: true, room: publicState(room) });
      });
    });

    socket.on("disconnect", () => {
      const mapping = this.socketPlayers.get(socket.id);
      this.socketPlayers.delete(socket.id);
      if (!mapping) return;
      void this.disconnectPlayer(mapping.code, mapping.playerId);
    });

    socket.on("room:start", async (payload: unknown, acknowledge?: Ack) => {
      const code = typeof payload === "object" && payload !== null && "code" in payload
        ? String((payload as { code: unknown }).code).trim().toUpperCase()
        : "";
      await this.withRoomLock(code, async () => {
        const room = await this.options.store.get(code);
        if (!room) {
          acknowledge?.({ ok: false, error: "ROOM_NOT_FOUND" });
          return;
        }
        if (room.state.hostPlayerId !== authenticatedPlayerId) {
          acknowledge?.({ ok: false, error: "HOST_ONLY" });
          return;
        }
        if (room.state.phase !== "LOBBY") {
          acknowledge?.({ ok: false, error: "ROOM_NOT_IN_LOBBY" });
          return;
        }
        if (room.state.players.filter((player) => player.connected).length < 2) {
          acknowledge?.({ ok: false, error: "NEED_TWO_PLAYERS" });
          return;
        }
        const challenges = await this.options.provider.load(room.state.settings.locale);
        if (challenges.length === 0) {
          acknowledge?.({ ok: false, error: "NO_CHALLENGES" });
          return;
        }
        const shuffled = shuffle(challenges);
        room.state.totalRounds = Math.min(room.state.settings.totalRounds, shuffled.length);
        room.state.settings.totalRounds = room.state.totalRounds;
        room.challenges = shuffled.slice(0, room.state.totalRounds);
        room.challengeIndex = 0;
        room.submissions = {};
        await this.startRound(room);
        acknowledge?.({ ok: true, room: publicState(room) });
      });
    });

    socket.on("room:submit", async (payload: unknown, acknowledge?: Ack) => {
      const parsed = SubmitRoomAnswerPayloadSchema.safeParse(payload);
      if (!parsed.success || !authenticatedPlayerId) {
        acknowledge?.({ ok: false, error: "INVALID_ROOM_ANSWER" });
        return;
      }
      await this.withRoomLock(parsed.data.code, async () => {
        const room = await this.options.store.get(parsed.data.code);
        if (!room) {
          acknowledge?.({ ok: false, error: "ROOM_NOT_FOUND" });
          return;
        }
        if (room.state.phase !== "ANSWERING" || parsed.data.round !== room.state.currentRound) {
          acknowledge?.({ ok: false, error: "ROUND_NOT_ACTIVE" });
          return;
        }
        const player = room.state.players.find((entry) => entry.playerId === authenticatedPlayerId);
        if (!player || !player.connected) {
          acknowledge?.({ ok: false, error: "PLAYER_NOT_IN_ROOM" });
          return;
        }
        if (!player.hasSubmitted) {
          player.hasSubmitted = true;
          room.submissions[authenticatedPlayerId] ??= {};
          room.submissions[authenticatedPlayerId]![room.state.currentRound] = parsed.data.answer;
          await this.options.store.set(room);
          this.broadcast(room);
        }
        if (room.state.players.filter((entry) => entry.connected).every((entry) => entry.hasSubmitted)) {
          await this.reveal(room, room.state.currentRound);
        }
        acknowledge?.({ ok: true, room: publicState(room) });
      });
    });

    socket.on("room:next", async (payload: unknown, acknowledge?: Ack) => {
      const code = typeof payload === "object" && payload !== null && "code" in payload
        ? String((payload as { code: unknown }).code).trim().toUpperCase()
        : "";
      await this.withRoomLock(code, async () => {
        const room = await this.options.store.get(code);
        if (!room) {
          acknowledge?.({ ok: false, error: "ROOM_NOT_FOUND" });
          return;
        }
        if (room.state.hostPlayerId !== authenticatedPlayerId) {
          acknowledge?.({ ok: false, error: "HOST_ONLY" });
          return;
        }
        if (room.state.phase !== "REVEAL") {
          acknowledge?.({ ok: false, error: "NOT_IN_REVEAL" });
          return;
        }
        if (room.state.currentRound >= room.state.totalRounds) {
          room.state.phase = "FINISHED";
          room.state.roundEndsAt = null;
          room.state.prompt = null;
          await this.options.store.set(room);
          this.broadcast(room);
        } else {
          room.challengeIndex += 1;
          await this.startRound(room);
        }
        acknowledge?.({ ok: true, room: publicState(room) });
      });
    });

    socket.on("room:rematch", async (payload: unknown, acknowledge?: Ack) => {
      const code = typeof payload === "object" && payload !== null && "code" in payload
        ? String((payload as { code: unknown }).code).trim().toUpperCase()
        : "";
      await this.withRoomLock(code, async () => {
        const room = await this.options.store.get(code);
        if (!room) {
          acknowledge?.({ ok: false, error: "ROOM_NOT_FOUND" });
          return;
        }
        if (room.state.hostPlayerId !== authenticatedPlayerId) {
          acknowledge?.({ ok: false, error: "HOST_ONLY" });
          return;
        }
        if (room.state.phase !== "FINISHED") {
          acknowledge?.({ ok: false, error: "NOT_FINISHED" });
          return;
        }
        for (const player of room.state.players) {
          player.score = 0;
          player.hasSubmitted = false;
        }
        room.state.phase = "LOBBY";
        room.state.currentRound = 0;
        room.state.prompt = null;
        room.state.roundEndsAt = null;
        room.state.reveal = null;
        room.submissions = {};
        await this.options.store.set(room);
        this.broadcast(room);
        acknowledge?.({ ok: true, room: publicState(room) });
      });
    });
  }

  private async disconnectPlayer(code: string, playerId: string): Promise<void> {
    await this.withRoomLock(code, async () => {
      const stillConnected = [...this.socketPlayers.values()].some(
        (mapping) => mapping.code === code && mapping.playerId === playerId
      );
      if (stillConnected) return;
      const room = await this.options.store.get(code);
      if (!room) return;
      await this.leaveRoom(null, room, playerId, false);
    });
  }

  private async leaveRoom(
    socket: Socket | null,
    room: StoredRoom,
    playerId: string,
    removeInLobby: boolean
  ): Promise<void> {
    const player = room.state.players.find((entry) => entry.playerId === playerId);
    if (!player) return;
    if (room.state.phase === "LOBBY" && removeInLobby) {
      room.state.players = room.state.players.filter((entry) => entry.playerId !== playerId);
    } else {
      player.connected = false;
    }
    this.migrateHost(room);
    await this.options.store.set(room);
    this.broadcast(room);
    if (room.state.phase === "ANSWERING") {
      const connectedPlayers = room.state.players.filter(
        (entry) => entry.connected
      );
      if (
        connectedPlayers.length > 0 &&
        connectedPlayers.every((entry) => entry.hasSubmitted)
      ) {
        await this.reveal(room, room.state.currentRound);
      }
    }
  }

  private migrateHost(room: StoredRoom): void {
    const host = room.state.players.find((entry) => entry.playerId === room.state.hostPlayerId);
    if (host?.connected) return;
    for (const player of room.state.players) player.isHost = false;
    const next = room.state.players.find((entry) => entry.connected);
    if (next) {
      next.isHost = true;
      room.state.hostPlayerId = next.playerId;
    } else if (room.state.players[0]) {
      room.state.players[0].isHost = true;
      room.state.hostPlayerId = room.state.players[0].playerId;
    }
  }

  private async startRound(room: StoredRoom): Promise<void> {
    room.state.phase = "ANSWERING";
    room.state.currentRound += 1;
    const challenge = room.challenges[room.challengeIndex];
    if (!challenge) throw new Error("No room challenge is available");
    room.state.prompt = challenge.prompt;
    room.state.reveal = null;
    room.state.roundEndsAt = new Date(
      Date.now() + room.state.settings.roundDurationSec * 1000
    ).toISOString();
    for (const player of room.state.players) player.hasSubmitted = false;
    await this.options.store.set(room);
    this.broadcast(room);
    this.setRoundTimer(
      room.state.code,
      room.state.currentRound,
      room.state.roundEndsAt
    );
  }

  private setRoundTimer(code: string, round: number, roundEndsAt: string | null): void {
    const previous = this.timers.get(code);
    if (previous) clearTimeout(previous);
    this.timers.delete(code);
    if (this.closed || !roundEndsAt) return;
    const delay = Date.parse(roundEndsAt) - Date.now();
    const timer = setTimeout(() => {
      if (this.timers.get(code) === timer) this.timers.delete(code);
      if (this.closed) return;
      void this.withRoomLock(code, async () => {
        if (this.closed) return;
        const room = await this.options.store.get(code);
        if (!room) return;
        await this.reveal(room, round);
      });
    }, Math.max(0, delay));
    this.timers.set(code, timer);
  }

  private async reveal(room: StoredRoom, round: number): Promise<void> {
    if (
      this.closed ||
      room.state.phase !== "ANSWERING" ||
      room.state.currentRound !== round
    ) {
      return;
    }
    const challenge = room.challenges[room.challengeIndex];
    if (!challenge) return;
    const previous = this.timers.get(room.state.code);
    if (previous) clearTimeout(previous);
    this.timers.delete(room.state.code);

    const resolvedWithCatalog = await Promise.all(room.state.players.map(async (player): Promise<{
      entry: RoomRevealEntry;
      catalog: ChallengeCatalogEntry[];
    }> => {
      const rawText = room.submissions[player.playerId]?.[room.state.currentRound] ?? "";
      if (!rawText) {
        return {
          entry: {
            playerId: player.playerId,
            nickname: player.nickname,
            rawText: "",
            valid: false,
            canonicalAnswerId: null,
            displayName: null,
            matchType: "none",
            estimatedProbability: 0,
            tier: "INVALID",
            collided: false,
            collidedWith: [],
            roundScore: 0
          } satisfies RoomRevealEntry,
          catalog: challenge.catalog
        };
      }
      const result = this.options.hybridValidator
        ? await this.options.hybridValidator.validate({
            challengeId: challenge.id,
            locale: room.state.settings.locale,
            prompt: challenge.prompt,
            challengeType: challenge.type === "closed" ? "closed" : "open",
            playerId: player.playerId,
            rawText,
            catalog: challenge.catalog
          })
        : {
            evaluation: evaluateAnswer(
              rawText,
              room.state.settings.locale,
              challenge.catalog
            ),
            catalog: challenge.catalog
          };
      const evaluation = result.evaluation;
      return {
        entry: {
          playerId: player.playerId,
          nickname: player.nickname,
          rawText,
          valid: evaluation.valid,
          canonicalAnswerId: evaluation.canonicalAnswerId,
          displayName: evaluation.displayName,
          matchType: evaluation.matchType,
          estimatedProbability: evaluation.estimatedProbability,
          tier: evaluation.tier,
          collided: false,
          collidedWith: [],
          roundScore: evaluation.score
        } satisfies RoomRevealEntry,
        catalog: result.catalog
      };
    }));

    const mergedCatalog = new Map<string, ChallengeCatalogEntry>();
    for (const result of resolvedWithCatalog) {
      for (const answer of result.catalog) {
        const existing = mergedCatalog.get(answer.canonicalAnswerId);
        mergedCatalog.set(
          answer.canonicalAnswerId,
          existing
            ? {
                ...answer,
                aliases: [...new Set([...existing.aliases, ...answer.aliases])]
              }
            : answer
        );
      }
    }
    challenge.catalog = [...mergedCatalog.values()];
    const entries = resolvedWithCatalog.map(({ entry }) => entry);
    const canonicalCounts: Record<string, number> = {};
    for (const entry of entries) {
      if (entry.valid && entry.canonicalAnswerId) {
        canonicalCounts[entry.canonicalAnswerId] =
          (canonicalCounts[entry.canonicalAnswerId] ?? 0) + 1;
      }
    }

    for (const entry of entries) {
      if (!entry.valid || !entry.canonicalAnswerId) continue;
      if (canonicalCounts[entry.canonicalAnswerId]! < 2) continue;
      entry.collided = true;
      entry.roundScore = 0;
      entry.collidedWith = entries
        .filter((other) =>
          other.playerId !== entry.playerId &&
          other.valid &&
          other.canonicalAnswerId === entry.canonicalAnswerId
        )
        .map((other) => other.nickname);
    }

    for (const entry of entries) {
      const player = room.state.players.find((candidate) => candidate.playerId === entry.playerId);
      if (player) player.score += entry.roundScore;
    }
    entries.sort((left, right) => {
      const rank = (entry: RoomRevealEntry) =>
        entry.collided || entry.tier === "INVALID"
          ? 0
          : entry.tier === "COMMON" ? 1
          : entry.tier === "UNCOMMON" ? 2
          : 3;
      return rank(left) - rank(right);
    });
    room.state.phase = "REVEAL";
    room.state.roundEndsAt = null;
    room.state.reveal = entries;
    await this.options.store.set(room);
    this.broadcast(room);
  }

  private broadcast(room: StoredRoom): void {
    this.io.to(room.state.code).emit("room:state", publicState(room));
  }
}
