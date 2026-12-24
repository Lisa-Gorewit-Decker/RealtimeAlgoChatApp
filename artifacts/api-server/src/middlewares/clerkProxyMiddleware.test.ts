import type { IncomingHttpHeaders } from "node:http";
import type { Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./clerkProxyMiddleware";

function request(headers: IncomingHttpHeaders) {
  return { headers };
}

describe("getClerkProxyHost", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses forwarded hosts only when they match a configured domain", () => {
    vi.stubEnv("REPLIT_DOMAINS", "studio.example.test,preview.example.test");

    expect(
      getClerkProxyHost(
        request({
          "x-forwarded-host": "studio.example.test, attacker.example.test",
        }),
      ),
    ).toBe("studio.example.test");
    expect(
      getClerkProxyHost(
        request({ "x-forwarded-host": "attacker.example.test" }),
      ),
    ).toBe("studio.example.test");
  });

  it("uses an allowed Host header or the first configured domain as a fallback", () => {
    vi.stubEnv("REPLIT_DOMAINS", "studio.example.test,preview.example.test");

    expect(getClerkProxyHost(request({ host: "preview.example.test" }))).toBe(
      "preview.example.test",
    );
    expect(getClerkProxyHost(request({ host: "attacker.example.test" }))).toBe(
      "studio.example.test",
    );
  });

  it("returns undefined when no public domain is configured", () => {
    vi.stubEnv("REPLIT_DOMAINS", "");
    vi.stubEnv("REPLIT_DEV_DOMAIN", "");
    vi.stubEnv("REPLIT_EXPO_DEV_DOMAIN", "");
    vi.stubEnv("REPLIT_INTERNAL_APP_DOMAIN", "");

    expect(
      getClerkProxyHost(
        request({ "x-forwarded-host": "attacker.example.test" }),
      ),
    ).toBe(undefined);
  });

  it("fails closed if production proxying has no configured public domain", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CLERK_SECRET_KEY", "test-secret");
    vi.stubEnv("REPLIT_DOMAINS", "");
    vi.stubEnv("REPLIT_DEV_DOMAIN", "");
    vi.stubEnv("REPLIT_EXPO_DEV_DOMAIN", "");
    vi.stubEnv("REPLIT_INTERNAL_APP_DOMAIN", "");
    const response = {
      status: vi.fn(),
      json: vi.fn(),
    } as unknown as Response;
    vi.mocked(response.status).mockReturnValue(response);
    vi.mocked(response.json).mockReturnValue(response);
    const next = vi.fn();

    clerkProxyMiddleware()(
      { headers: { host: "attacker.example.test" } } as Request,
      response,
      next,
    );

    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json).toHaveBeenCalledWith({
      error: "Clerk proxy public domain is not configured.",
    });
    expect(next).not.toHaveBeenCalled();
  });
});
