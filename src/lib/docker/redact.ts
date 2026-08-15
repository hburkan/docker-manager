export const REDACTED = "********";

const SENSITIVE_PATTERN =
  /PASSWORD|PASS|SECRET|TOKEN|CREDENTIAL|PRIVATE|API[_]?KEY|ACCESS[_]?KEY|AUTH|DATABASE_URL|KEYS|_KEY/i;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_PATTERN.test(key);
}

export function redactValue(key: string, value: string): string {
  return isSensitiveKey(key) && value.length > 0 ? REDACTED : value;
}

export function redactRecord(record: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    out[key] = redactValue(key, value);
  }
  return out;
}

const TOKEN_PATTERN = /((?:--?[A-Za-z0-9_-]+|\b[A-Za-z_][A-Za-z0-9_]*)=)([^\s]+)/g;

export function redactSensitiveTokens(value: string | null): string | null {
  if (!value) return value;
  return value.replace(TOKEN_PATTERN, (match, keyPart: string) => {
    const key = keyPart.replace(/^-+/, "").replace(/=$/, "");
    return isSensitiveKey(key) ? `${keyPart}${REDACTED}` : match;
  });
}