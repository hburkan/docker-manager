import { describe, expect, it } from "vitest";
import { LoginRateLimiter } from "./rate-limit";

const CONFIG = { maxAttempts: 5, windowMs: 60_000, lockoutMs: 60_000 };

function makeLimiter() {
  let t = 0;
  const limiter = new LoginRateLimiter(CONFIG, () => t);
  return { limiter, advance: (ms: number) => (t += ms) };
}

describe("LoginRateLimiter", () => {
  it("allows attempts below the threshold", () => {
    const { limiter } = makeLimiter();
    expect(limiter.check("a").allowed).toBe(true);
    for (let i = 0; i < 4; i++) {
      expect(limiter.recordFailure("a").allowed).toBe(true);
    }
    expect(limiter.check("a").attemptsRemaining).toBe(1);
  });

  it("blocks once the threshold is reached", () => {
    const { limiter } = makeLimiter();
    for (let i = 0; i < 5; i++) {
      limiter.recordFailure("a");
    }
    const result = limiter.recordFailure("a");
    expect(result.allowed).toBe(false);
    expect(result.attemptsRemaining).toBe(0);
    expect(result.retryAfterMs).toBeGreaterThan(0);
  });

  it("reports lockout duration with retryAfterMs", () => {
    const { limiter, advance } = makeLimiter();
    for (let i = 0; i < 5; i++) {
      limiter.recordFailure("a");
    }
    expect(limiter.check("a").allowed).toBe(false);
    advance(CONFIG.lockoutMs + 1);
    expect(limiter.check("a").allowed).toBe(true);
  });

  it("resets after a successful login", () => {
    const { limiter } = makeLimiter();
    for (let i = 0; i < 5; i++) {
      limiter.recordFailure("a");
    }
    expect(limiter.check("a").allowed).toBe(false);
    limiter.reset("a");
    expect(limiter.check("a").allowed).toBe(true);
  });

  it("expires failures outside the window", () => {
    const { limiter, advance } = makeLimiter();
    for (let i = 0; i < 4; i++) {
      limiter.recordFailure("a");
    }
    expect(limiter.check("a").allowed).toBe(true);
    advance(CONFIG.windowMs + 1);
    expect(limiter.check("a").attemptsRemaining).toBe(CONFIG.maxAttempts);
    expect(limiter.check("a").allowed).toBe(true);
  });

  it("keys are isolated from each other", () => {
    const { limiter } = makeLimiter();
    for (let i = 0; i < 5; i++) {
      limiter.recordFailure("ip-a");
    }
    expect(limiter.check("ip-b").allowed).toBe(true);
  });

  it("prune removes stale entries", () => {
    const { limiter, advance } = makeLimiter();
    limiter.recordFailure("a");
    advance(CONFIG.windowMs + 1);
    limiter.prune();
    expect(limiter.check("a").attemptsRemaining).toBe(CONFIG.maxAttempts);
  });
});