import { createServer as createHttpServer } from "node:http";
import { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { Server as SocketIOServer } from "socket.io";
import { io as createSocketClient, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createPlayerToken, RoomManager } from "./room-manager.js";
import { InMemoryRoomStore } from "./room-store.js";

type Ack = { ok: true; room: { currentRound: number; totalRounds: number; prompt: string | null } } | { ok: false; error: string };

describe("multiplayer rooms", () => {
  let client: Socket | undefined;
  let manager: RoomManager | undefined;
  let io: SocketIOServer | undefined;

  afterEach(async () => {
    client?.disconnect();
    client = undefined;
    await manager?.close();
    manager = undefined;
    if (io) {
      await new Promise<void>((resolve) => io!.close(() => resolve()));
      io = undefined;
    }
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
});
