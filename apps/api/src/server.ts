import cors from "@fastify/cors";
import Fastify from "fastify";
import { Server } from "socket.io";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { RoomJoinSchema } from "@outlier/contracts";

export function createServer() {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  void app.register(cors, { origin: true });

  app.get("/health", async () => ({ status: "ok" }));

  app.post("/rooms/validate", async (request, reply) => {
    const result = RoomJoinSchema.safeParse(request.body);

    if (!result.success) {
      return reply.code(400).send({ error: "Invalid room join data" });
    }

    return { valid: true, data: result.data };
  });

  const io = new Server(app.server, {
    cors: {
      origin: process.env.WEB_ORIGIN ?? "http://localhost:3000"
    }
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
