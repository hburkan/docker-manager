import { describe, expect, it } from "vitest";
import { verifySameOrigin } from "./csrf";

function makeRequest(origin: string | null, host = "localhost:3000"): Request {
  const headers: Record<string, string> = { host };
  if (origin) headers.origin = origin;
  return new Request("http://localhost:3000/api/auth/login", { method: "POST", headers });
}

describe("verifySameOrigin", () => {
  it("accepts requests with a matching origin", () => {
    expect(verifySameOrigin(makeRequest("http://localhost:3000"))).toBe(true);
  });

  it("rejects a cross-origin request", () => {
    expect(verifySameOrigin(makeRequest("https://evil.example"))).toBe(false);
    expect(verifySameOrigin(makeRequest("https://localhost:3000.evil.example"))).toBe(false);
  });

  it("rejects a malformed origin", () => {
    expect(verifySameOrigin(makeRequest("not a url"))).toBe(false);
  });

  it("rejects a matching origin when there is no host header", () => {
    const request = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    request.headers.delete("host");
    expect(verifySameOrigin(request)).toBe(false);
  });

  it("accepts requests without an origin header (same-site clients)", () => {
    expect(verifySameOrigin(makeRequest(null))).toBe(true);
  });

  it("compares the default port correctly", () => {
    expect(verifySameOrigin(makeRequest("http://localhost", "localhost"))).toBe(true);
  });
});