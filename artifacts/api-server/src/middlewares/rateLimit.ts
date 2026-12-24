import type { Request, RequestHandler, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

interface RateLimitOptions {
  maxRequests: number;
  scope: string;
  windowMs: number;
}

export function createIpRateLimit({
  maxRequests,
  scope,
  windowMs,
}: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit: maxRequests,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) =>
      `${scope}:${ipKeyGenerator(req.ip || req.socket.remoteAddress || "unknown")}`,
    handler: createRateLimitHandler(windowMs),
  });
}

export function createUserRateLimit({
  maxRequests,
  scope,
  windowMs,
}: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit: maxRequests,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) => `${scope}:${(req as Request & { userId?: string }).userId ?? "unknown"}`,
    handler: createRateLimitHandler(windowMs),
  });
}

function createRateLimitHandler(windowMs: number) {
  return (req: Request, res: Response, _next: unknown) => {
    const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } })
      .rateLimit?.resetTime;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil(((resetTime?.getTime() ?? Date.now() + windowMs) - Date.now()) / 1_000),
    );
    res
      .status(429)
      .setHeader("Retry-After", String(retryAfterSeconds))
      .json({ error: "Too many requests. Please try again later." });
  };
}
