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

const mockSelect = vi.hoisted(() => vi.fn());

vi.mock("@workspace/db", () => ({
  db: { select: mockSelect },
  roomsTable: { id: "room-id" },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(() => ({})),
  isNull: vi.fn(() => ({})),
  count: vi.fn(),
  max: vi.fn(),
}));

vi.mock("../middlewares/requireAuth", () => ({
  requireAuth: (
    req: Request & { userId?: string },
    _res: Response,
    next: NextFunction,
  ) => {
    req.userId = "admin-1";
    next();
  },
}));

vi.mock("../socket", () => ({
  setRoomActiveForModeration: vi.fn(),
}));

import adminRouter from "./admin.js";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use("/", adminRouter);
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
  process.env["ADMIN_USER_IDS"] = "admin-1";
  mockSelect.mockReset().mockReturnValue({
    from: () => ({ where: async () => [] }),
  });
});

describe("admin room routes", () => {
  it("returns 404 instead of reporting success when reactivating a missing room", async () => {
    const response = await fetch(`${baseUrl}/rooms/missing-room/reactivate`, {
      method: "PATCH",
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Room not found" });
  });
});
