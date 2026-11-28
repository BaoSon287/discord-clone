import type { RequestHandler } from "express";
import { AppError } from "../../core/errors/app-error.js";
import { membershipActor } from "./membership.controller.js";

const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 12;
const MAX_TRACKED_ACCOUNTS = 10_000;

export function createJoinRateLimit(now: () => number = () => performance.now()): RequestHandler {
  const attempts = new Map<string, number[]>();

  return (_req, res, next) => {
    const actor = membershipActor(res);
    const timestamp = now();
    const cutoff = timestamp - WINDOW_MS;
    // Entries are ordered by most recent accepted attempt. Remove idle accounts from the front.
    for (const [account, history] of attempts) {
      if (history[history.length - 1]! > cutoff) break;
      attempts.delete(account);
    }

    const history = attempts.get(actor)?.filter((attempt) => attempt > cutoff) ?? [];
    let retryAt = history.length >= MAX_ATTEMPTS ? history[0] : undefined;
    if (history.length === 0 && attempts.size >= MAX_TRACKED_ACCOUNTS) {
      retryAt = attempts.values().next().value?.at(-1);
    }
    if (retryAt !== undefined) {
      res.set("Retry-After", String(Math.ceil((retryAt + WINDOW_MS - timestamp) / 1000)));
      next(new AppError(429, "Quá nhiều lần thử tham gia. Vui lòng thử lại sau"));
      return;
    }
    history.push(timestamp);
    attempts.delete(actor);
    attempts.set(actor, history);
    next();
  };
}
