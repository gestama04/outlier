import { z } from "zod";

export const RoomJoinSchema = z.object({
  roomCode: z.string().regex(/^[A-Z]{4}$/),
  nickname: z.string().trim().min(2).max(20)
});

export const RoundSubmitSchema = z.object({
  roomId: z.string().uuid(),
  roundId: z.string().uuid(),
  requestId: z.string().uuid(),
  answer: z.string().trim().min(1).max(100)
});

export type RoomJoin = z.infer<typeof RoomJoinSchema>;
export type RoundSubmit = z.infer<typeof RoundSubmitSchema>;
