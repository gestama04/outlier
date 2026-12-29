import Redis from "ioredis";
import type {
  ChallengeType,
  Locale,
  RoomState
} from "@outlier/contracts";
import type { ChallengeCatalogEntry } from "@outlier/game-engine";

export interface RoomChallenge {
  id: string;
  prompt: string;
  catalog: ChallengeCatalogEntry[];
  type?: ChallengeType;
}

export interface ChallengeCatalogProvider {
  load(locale: Locale): Promise<RoomChallenge[]>;
  close?(): Promise<void>;
}

export interface StoredRoom {
  state: RoomState;
  challenges: RoomChallenge[];
  challengeIndex: number;
  submissions: Record<string, Record<number, string>>;
}

export interface RoomStore {
  get(code: string): Promise<StoredRoom | null>;
  set(room: StoredRoom): Promise<void>;
  delete(code: string): Promise<void>;
  close?(): Promise<void>;
}

export class InMemoryRoomStore implements RoomStore {
  private readonly rooms = new Map<string, StoredRoom>();

  async get(code: string): Promise<StoredRoom | null> {
    return this.rooms.get(code) ?? null;
  }

  async set(room: StoredRoom): Promise<void> {
    this.rooms.set(room.state.code, structuredClone(room));
  }

  async delete(code: string): Promise<void> {
    this.rooms.delete(code);
  }
}

export class RedisRoomStore implements RoomStore {
  private readonly memory = new InMemoryRoomStore();
  private readonly redis: Redis;
  private redisAvailable = true;

  constructor(
    url = process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    redis = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: process.env.NODE_ENV === "test" ? 1 : 3,
      ...(process.env.NODE_ENV === "test" ? {} : { keepAlive: 30000 }),
      retryStrategy: (times) =>
        process.env.NODE_ENV === "test" ? null : Math.min(times * 250, 5000)
    })
  ) {
    this.redis = redis;
    this.redis.on("error", () => {
      this.redisAvailable = false;
    });
    this.redis.on("ready", () => {
      this.redisAvailable = true;
    });
  }

  async get(code: string): Promise<StoredRoom | null> {
    if (this.redisAvailable) {
      try {
        const value = await this.redis.get(`outlier:v1:room:${code}`);
        if (value) {
          await this.redis.expire(`outlier:v1:room:${code}`, 7200);
          return JSON.parse(value) as StoredRoom;
        }
      } catch {
        this.redisAvailable = false;
      }
    }
    return this.memory.get(code);
  }

  async set(room: StoredRoom): Promise<void> {
    if (this.redisAvailable) {
      try {
        await this.redis.set(
          `outlier:v1:room:${room.state.code}`,
          JSON.stringify(room),
          "EX",
          7200
        );
      } catch {
        this.redisAvailable = false;
      }
    }
    await this.memory.set(room);
  }

  async delete(code: string): Promise<void> {
    if (this.redisAvailable) {
      try {
        await this.redis.del(`outlier:v1:room:${code}`);
      } catch {
        this.redisAvailable = false;
      }
    }
    await this.memory.delete(code);
  }

  async close(): Promise<void> {
    this.redis.disconnect();
  }
}
