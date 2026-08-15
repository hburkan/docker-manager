import { describe, expect, it } from "vitest";
import { apiOk, apiError, methodNotAllowed, handleProviderError } from "./api";
import { DockerProviderError, notFoundError } from "./docker/errors";

async function json(res: Response): Promise<unknown> {
  return res.json();
}

describe("apiOk", () => {
  it("wraps data with meta", async () => {
    const res = apiOk({ hello: 1 }, "mock");
    expect(res.status).toBe(200);
    const body = (await json(res)) as {
      data: unknown;
      meta: { timestamp: string; source: string };
    };
    expect(body.data).toEqual({ hello: 1 });
    expect(body.meta.source).toBe("mock");
    expect(body.meta.timestamp).toBeTruthy();
  });
});

describe("apiError", () => {
  it("builds an error envelope", async () => {
    const res = apiError("BAD_REQUEST", "nope", 400);
    expect(res.status).toBe(400);
    const body = (await json(res)) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toBe("nope");
  });
});

describe("methodNotAllowed", () => {
  it("returns 405 with the right code", async () => {
    const res = methodNotAllowed();
    expect(res.status).toBe(405);
    const body = (await json(res)) as { error: { code: string } };
    expect(body.error.code).toBe("METHOD_NOT_ALLOWED");
  });
});

describe("handleProviderError", () => {
  it("maps CONTAINER_NOT_FOUND to 404", async () => {
    const res = handleProviderError(notFoundError("container", "abc"));
    expect(res.status).toBe(404);
    const body = (await json(res)) as { error: { code: string } };
    expect(body.error.code).toBe("CONTAINER_NOT_FOUND");
  });

  it("maps DOCKER_UNAVAILABLE to 503", async () => {
    const res = handleProviderError(new DockerProviderError("DOCKER_UNAVAILABLE", "no daemon", undefined, 503));
    expect(res.status).toBe(503);
    const body = (await json(res)) as { error: { code: string } };
    expect(body.error.code).toBe("DOCKER_UNAVAILABLE");
  });

  it("falls back to 500 INTERNAL_ERROR for unknown errors", async () => {
    const res = handleProviderError(new Error("boom"));
    expect(res.status).toBe(500);
    const body = (await json(res)) as { error: { code: string } };
    expect(body.error.code).toBe("INTERNAL_ERROR");
  });

  it("sanitizes the Docker socket path out of error detail", async () => {
    const err = new DockerProviderError(
      "DOCKER_UNAVAILABLE",
      "no daemon",
      "connect EACCES /var/run/docker.sock",
      503
    );
    const res = handleProviderError(err);
    const body = (await json(res)) as { error: { detail?: string } };
    expect(body.error.detail).toBeTruthy();
    expect(body.error.detail).not.toContain("/var/run/docker.sock");
  });

  it("omits detail when none is present", async () => {
    const res = handleProviderError(notFoundError("container", "abc"));
    const body = (await json(res)) as { error: { detail?: string } };
    expect(body.error.detail).toBeUndefined();
  });
});