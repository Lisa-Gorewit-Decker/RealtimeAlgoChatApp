import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { Request, Response, NextFunction } from "express";
import express from "express";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mockStream = vi.hoisted(() => vi.fn());
const mockLoggerError = vi.hoisted(() => vi.fn());

vi.mock("@workspace/integrations-anthropic-ai", () => ({
  anthropic: { messages: { stream: mockStream } },
}));

vi.mock("../middlewares/requireAuth", () => ({
  requireAuth: (
    req: Request & { userId?: string },
    _res: Response,
    next: NextFunction,
  ) => {
    req.userId = "user-ada";
    next();
  },
}));

vi.mock("../lib/logger", () => ({
  logger: { error: mockLoggerError },
}));

import aiRouter from "./ai.js";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/", aiRouter);
  server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected TCP server");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.close();
  await once(server, "close");
});

beforeEach(() => {
  mockStream.mockReset();
  mockLoggerError.mockReset();
});

describe("AI assistant route", () => {
  it("sends a generic stream error and keeps upstream details in server logs", async () => {
    mockStream.mockImplementation(() => ({
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new Error("private upstream diagnostic")),
      }),
    }));

    const response = await fetch(`${baseUrl}/code-assist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Help" }] }),
    });
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain("AI service error");
    expect(body).not.toContain("private upstream diagnostic");
    expect(mockLoggerError).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error), userId: "user-ada" }),
      "AI code-assist request failed",
    );
  });

  it("aborts the upstream stream after the client disconnects", async () => {
    let upstreamSignal: AbortSignal | undefined;
    mockStream.mockImplementation(
      (_params: unknown, options: { signal: AbortSignal }) => {
        upstreamSignal = options.signal;
        return {
          [Symbol.asyncIterator]: () => ({
            next: async (): Promise<IteratorResult<never>> => {
              await new Promise<void>((resolve) => {
                if (options.signal.aborted) resolve();
                else
                  options.signal.addEventListener("abort", () => resolve(), {
                    once: true,
                  });
              });
              return { done: true, value: undefined };
            },
          }),
        };
      },
    );

    const response = await fetch(`${baseUrl}/code-assist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Help" }] }),
    });
    await response.body?.cancel();

    await vi.waitFor(() => expect(upstreamSignal?.aborted).toBe(true));
  });
});
