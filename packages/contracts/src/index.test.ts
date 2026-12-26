import { describe, expect, it } from "vitest";
import { RoomJoinSchema, RoundSubmitSchema } from "./index.js";

describe("RoomJoinSchema", () => {
  it("accepts a room code and trims a valid nickname", () => {
    expect(
      RoomJoinSchema.parse({ roomCode: "ABCD", nickname: "  Alex  " })
    ).toEqual({ roomCode: "ABCD", nickname: "Alex" });
  });

  it.each([
    { roomCode: "abcD", nickname: "Alex" },
    { roomCode: "ABCDE", nickname: "Alex" },
    { roomCode: "ABCD", nickname: " A " },
    { roomCode: "ABCD", nickname: "x".repeat(21) }
  ])("rejects invalid room join data", (value) => {
    expect(RoomJoinSchema.safeParse(value).success).toBe(false);
  });
});

describe("RoundSubmitSchema", () => {
  const validSubmission = {
    roomId: "550e8400-e29b-41d4-a716-446655440000",
    roundId: "550e8400-e29b-41d4-a716-446655440001",
    requestId: "550e8400-e29b-41d4-a716-446655440002",
    answer: "  answer  "
  };

  it("accepts UUID identifiers and trims the answer", () => {
    expect(RoundSubmitSchema.parse(validSubmission)).toEqual({
      ...validSubmission,
      answer: "answer"
    });
  });

  it.each([
    { ...validSubmission, roomId: "not-a-uuid" },
    { ...validSubmission, roundId: "not-a-uuid" },
    { ...validSubmission, requestId: "not-a-uuid" },
    { ...validSubmission, answer: "   " },
    { ...validSubmission, answer: "x".repeat(101) }
  ])("rejects invalid round submission data", (value) => {
    expect(RoundSubmitSchema.safeParse(value).success).toBe(false);
  });
});
