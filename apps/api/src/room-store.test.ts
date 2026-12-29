import Redis from "ioredis";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RedisRoomStore } from "./room-store.js";

describe("RedisRoomStore", () => {
  let redis: Redis | undefined;
  let store: RedisRoomStore | undefined;

  afterEach(async () => {
    await store?.close();
    store = undefined;
    redis = undefined;
  });

  it("resumes Redis access after the connection becomes ready again", async () => {
    redis = new Redis("redis://127.0.0.1:6379", { lazyConnect: true });
    const get = vi.spyOn(redis, "get");
    const expire = vi.spyOn(redis, "expire").mockResolvedValue(1);
    const room = {
      state: { code: "RECOVER" },
      challenges: [],
      challengeIndex: 0,
      submissions: {}
    };
    get.mockResolvedValue(JSON.stringify(room));
    store = new RedisRoomStore(undefined, redis);

    redis.emit("error", new Error("connection dropped"));
    await expect(store.get("RECOVER")).resolves.toBeNull();
    expect(get).not.toHaveBeenCalled();

    redis.emit("ready");
    await expect(store.get("RECOVER")).resolves.toEqual(room);
    expect(get).toHaveBeenCalledWith("outlier:v1:room:RECOVER");
    expect(expire).toHaveBeenCalledWith("outlier:v1:room:RECOVER", 7200);
  });
});
