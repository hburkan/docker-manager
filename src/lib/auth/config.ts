export interface AuthConfig {
  sessionTtlMs: number;
  sessionCookieName: string;
  databasePath: string;
  adminEmail: string | null;
  adminPassword: string | null;
  loginMaxAttempts: number;
  loginWindowMs: number;
  loginLockoutMs: number;
  googleAuthEnabled: boolean;
  googleClientId: string | null;
  googleClientSecret: string | null;
  googleRedirectUri: string | null;
  googleAllowedEmails: string[];
  googleAllowedDomains: string[];
  credentialKey: string | null;
}

export const DEFAULT_SESSION_TTL_HOURS = 24;
export const DEFAULT_LOGIN_MAX_ATTEMPTS = 5;
export const DEFAULT_LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const DEFAULT_LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

export function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value === null || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

function parseCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
}

export function getAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const ttlHours = parsePositiveInt(env.SESSION_TTL_HOURS, DEFAULT_SESSION_TTL_HOURS);
  return {
    sessionTtlMs: ttlHours * 60 * 60 * 1000,
    sessionCookieName: env.SESSION_COOKIE_NAME?.trim() || "dm_session",
    databasePath: env.DATABASE_PATH?.trim() || "data/docker-manager.db",
    adminEmail: env.DOCKER_MANAGER_ADMIN_EMAIL?.trim() || null,
    adminPassword: env.DOCKER_MANAGER_ADMIN_PASSWORD || null,
    loginMaxAttempts: parsePositiveInt(env.LOGIN_MAX_ATTEMPTS, DEFAULT_LOGIN_MAX_ATTEMPTS),
    loginWindowMs: parsePositiveInt(env.LOGIN_RATE_WINDOW_MS, DEFAULT_LOGIN_WINDOW_MS),
    loginLockoutMs: parsePositiveInt(env.LOGIN_LOCKOUT_MS, DEFAULT_LOGIN_LOCKOUT_MS),
    googleAuthEnabled: env.GOOGLE_AUTH_ENABLED?.trim().toLowerCase() === "true",
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() || null,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET?.trim() || null,
    googleRedirectUri: env.GOOGLE_REDIRECT_URI?.trim() || null,
    googleAllowedEmails: parseCsv(env.GOOGLE_ALLOWED_EMAILS),
    googleAllowedDomains: parseCsv(env.GOOGLE_ALLOWED_DOMAINS),
    credentialKey: env.DOCKER_MANAGER_CREDENTIAL_KEY?.trim() || null,
  };
}