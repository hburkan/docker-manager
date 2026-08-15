export type ErrorCode =
  | "DOCKER_UNAVAILABLE"
  | "CONTAINER_NOT_FOUND"
  | "IMAGE_NOT_FOUND"
  | "VOLUME_NOT_FOUND"
  | "NETWORK_NOT_FOUND"
  | "BAD_REQUEST"
  | "METHOD_NOT_ALLOWED"
  | "MUTATION_NOT_ALLOWED"
  | "INTERNAL_ERROR";

export class DockerProviderError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly detail: unknown;

  constructor(code: ErrorCode, message: string, detail?: unknown, status = 500) {
    super(message);
    this.name = "DockerProviderError";
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export function notFoundError(kind: string, id: string): DockerProviderError {
  return new DockerProviderError(
    "CONTAINER_NOT_FOUND",
    `The ${kind} "${id}" no longer exists.`,
    undefined,
    404
  );
}

export function isNotFound(e: unknown): boolean {
  return e instanceof DockerProviderError && e.status === 404;
}