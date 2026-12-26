import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "./server.js";

describe("API routes", () => {
  let app: ReturnType<typeof createServer> | undefined;

  beforeEach(async () => {
    app = createServer();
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
});
