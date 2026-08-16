import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ContainerDetail } from "./container-detail";
import { normalizeContainerInspect } from "@/lib/docker/normalize";
import { MOCK_RAW_CONTAINERS } from "@/lib/docker/mock-data";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("next/link", () => ({
  default: ({ children, ...props }: Record<string, unknown>) => {
    const LinkMock = ({ href }: { href?: unknown }) => (
      <a {...(typeof href === "string" ? { href } : {})}>{children as React.ReactNode}</a>
    );
    return <LinkMock {...(props as object)} />;
  },
}));

const container = normalizeContainerInspect(MOCK_RAW_CONTAINERS[0]);

describe("ContainerDetail", () => {
  it("renders the read-only tabbed detail without a serverId (legacy fallback)", () => {
    const html = renderToStaticMarkup(<ContainerDetail container={container} />);
    expect(html).toContain("Overview");
    expect(html).toContain("Stats");
    expect(html).toContain("Logs");
    expect(html).toContain("Read-only mode");
  });

  it("renders Stats and Logs tabs when scoped to a serverId", () => {
    const html = renderToStaticMarkup(<ContainerDetail container={container} serverId="srv_123" />);
    expect(html).toContain("Stats");
    expect(html).toContain("Logs");
  });
});
