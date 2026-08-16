import { hash, verify } from "@node-rs/argon2";

const MIN_LENGTH = 12;
const MAX_LENGTH = 128;

const BLOCKLIST = new Set([
  "password",
  "password123",
  "changeme",
  "changeme123",
  "admin",
  "admin123",
  "qwerty",
  "qwerty123",
  "12345678",
  "123456789",
  "letmein",
  "letmein123",
  "welcome",
  "welcome123",
]);

export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export function verifyPassword(hashValue: string, password: string): Promise<boolean> {
  return verify(hashValue, password);
}

export interface PasswordStrength {
  ok: boolean;
  reason?: string;
}

export function isStrongPassword(password: string): PasswordStrength {
  if (typeof password !== "string" || password.length === 0) {
    return { ok: false, reason: "Password is required." };
  }
  if (password.length < MIN_LENGTH) {
    return {
      ok: false,
      reason: `Password must be at least ${MIN_LENGTH} characters. Longer passphrases are encouraged.`,
    };
  }
  if (password.length > MAX_LENGTH) {
    return { ok: false, reason: `Password must be at most ${MAX_LENGTH} characters.` };
  }
  const lower = password.toLowerCase();
  if (BLOCKLIST.has(lower)) {
    return { ok: false, reason: "That password is too weak. Choose a longer, unique passphrase." };
  }
  if (/^(.)\1+$/.test(lower)) {
    return { ok: false, reason: "That password is too weak. Choose a longer, unique passphrase." };
  }
  if (hasSequentialRun(lower)) {
    return { ok: false, reason: "That password is too weak. Choose a longer, unique passphrase." };
  }
  return { ok: true };
}

function hasSequentialRun(s: string): boolean {
  let run = 1;
  for (let i = 1; i < s.length; i++) {
    const prev = s.charCodeAt(i - 1);
    const cur = s.charCodeAt(i);
    if (cur === prev + 1) {
      run += 1;
      if (run >= 4) return true;
    } else {
      run = 1;
    }
  }
  return false;
}