import type { Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIpRateLimit, createUserRateLimit } from "./rateLimit";

function createRequest(ip = "127.0.0.1", userId?: string): Request {
  return {
    ip,
    socket: { remoteAddress: ip },
    app: { get: () => false },
    userId,
  } as unknown as Request;
}

function createResponse() {
  const response = {
    status: vi.fn(),
    setHeader: vi.fn(),
    json: vi.fn(),
  } as unknown as Response;

  vi.mocked(response.status).mockReturnValue(response);
  vi.mocked(response.setHeader).mockReturnValue(response);
  vi.mocked(response.json).mockReturnValue(response);

  return response;
}

describe("createIpRateLimit", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enforces local request caps outside production", async () => {
    const rateLimit = createIpRateLimit({
      scope: "test-scope",
      windowMs: 60_000,
      maxRequests: 1,
    });
    const request = createRequest();
    const response = createResponse();
    const next = vi.fn();

    await rateLimit(request, response, next);
    await rateLimit(request, response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(response.status).toHaveBeenCalledWith(429);
    expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "60");
    expect(response.json).toHaveBeenCalledWith({
      error: "Too many requests. Please try again later.",
    });
  });

  it("enforces caps in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const rateLimit = createIpRateLimit({
      scope: "test-scope",
      windowMs: 60_000,
      maxRequests: 1,
    });
    const request = createRequest();
    const response = createResponse();
    const next = vi.fn();

    await rateLimit(request, response, next);
    await rateLimit(request, response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(response.status).toHaveBeenCalledWith(429);
    expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "60");
    expect(response.json).toHaveBeenCalledWith({
      error: "Too many requests. Please try again later.",
    });
  });

  it("keeps independent IPs in separate windows", async () => {
    const rateLimit = createIpRateLimit({
      scope: "test-scope",
      windowMs: 60_000,
      maxRequests: 1,
    });
    const next = vi.fn();

    await rateLimit(createRequest("127.0.0.1"), createResponse(), next);
    await rateLimit(createRequest("127.0.0.2"), createResponse(), next);

    expect(next).toHaveBeenCalledTimes(2);
  });

  it("keeps authenticated users in separate windows", async () => {
    const rateLimit = createUserRateLimit({
      scope: "test-user-scope",
      windowMs: 60_000,
      maxRequests: 1,
    });
    const next = vi.fn();
    const limitedResponse = createResponse();

    await rateLimit(createRequest("127.0.0.1", "user-a"), createResponse(), next);
    await rateLimit(createRequest("127.0.0.1", "user-a"), limitedResponse, next);
    await rateLimit(createRequest("127.0.0.1", "user-b"), createResponse(), next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(limitedResponse.status).toHaveBeenCalledWith(429);
  });
});
