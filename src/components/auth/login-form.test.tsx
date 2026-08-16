import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LoginForm } from "./login-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));

describe("LoginForm", () => {
  it("does not render the Google button when Google sign-in is disabled", () => {
    const html = renderToStaticMarkup(<LoginForm />);
    expect(html).not.toContain("Continue with Google");
    expect(html).not.toContain("/api/auth/google/start");
  });

  it("renders the Google button when Google sign-in is enabled", () => {
    const html = renderToStaticMarkup(<LoginForm googleEnabled />);
    expect(html).toContain("Continue with Google");
    expect(html).toContain('href="/api/auth/google/start"');
  });

  it("shows a generic error after a failed Google callback", () => {
    const html = renderToStaticMarkup(<LoginForm googleEnabled googleError />);
    expect(html).toContain("Google sign-in failed. Please try again.");
  });
});