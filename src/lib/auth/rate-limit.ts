export interface RateLimitConfig {
  maxAttempts: number;
  windowMs: number;
  lockoutMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number | null;
  attemptsRemaining: number;
}

interface Entry {
  failures: number[];
  lockedUntil: number;
}

export class LoginRateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly lockoutMs: number;
  private readonly now: () => number;

  constructor(config: RateLimitConfig, now: () => number = Date.now) {
    this.maxAttempts = config.maxAttempts;
    this.windowMs = config.windowMs;
    this.lockoutMs = config.lockoutMs;
    this.now = now;
  }

  check(key: string): RateLimitResult {
    const t = this.now();
    this.prune();
    const entry = this.entries.get(key);

    if (entry && entry.lockedUntil > t) {
      return {
        allowed: false,
        retryAfterMs: entry.lockedUntil - t,
        attemptsRemaining: 0,
      };
    }

    const recent = entry
      ? entry.failures.filter((f) => t - f < this.windowMs)
      : [];
    if (recent.length >= this.maxAttempts) {
      return {
        allowed: false,
        retryAfterMs: this.lockoutMs,
        attemptsRemaining: 0,
      };
    }
    return {
      allowed: true,
      retryAfterMs: null,
      attemptsRemaining: this.maxAttempts - recent.length,
    };
  }

  recordFailure(key: string): RateLimitResult {
    const t = this.now();
    const entry = this.entries.get(key) ?? { failures: [], lockedUntil: 0 };
    entry.failures = [...entry.failures.filter((f) => t - f < this.windowMs), t];
    if (entry.failures.length >= this.maxAttempts) {
      entry.lockedUntil = t + this.lockoutMs;
    }
    this.entries.set(key, entry);
    return this.check(key);
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  prune(): void {
    const t = this.now();
    for (const [key, entry] of this.entries) {
      entry.failures = entry.failures.filter((f) => t - f < this.windowMs);
      if (entry.failures.length === 0 && entry.lockedUntil <= t) {
        this.entries.delete(key);
      }
    }
  }
}