export class ServerError extends Error {
  readonly code: string;
  readonly status: number;
  readonly detail?: string;

  constructor(message: string, code: string, status: number, detail?: string) {
    super(message);
    this.name = "ServerError";
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export function serverNotFoundError(): ServerError {
  return new ServerError("Server not found.", "SERVER_NOT_FOUND", 404);
}

export function serverDisabledError(): ServerError {
  return new ServerError("Server is disabled.", "SERVER_DISABLED", 403);
}

export function serverValidationError(msg: string): ServerError {
  return new ServerError(msg, "SERVER_VALIDATION", 400);
}

export function credentialKeyMissingError(): ServerError {
  return new ServerError(
    "DOCKER_MANAGER_CREDENTIAL_KEY is not set.",
    "CREDENTIAL_KEY_MISSING",
    500
  );
}

export function credentialsRequiredError(): ServerError {
  return new ServerError(
    "Server credentials are required for this connection type.",
    "SERVER_CREDENTIALS_REQUIRED",
    500
  );
}

export function serverAdminRequiredError(): ServerError {
  return new ServerError(
    "Administrator role required.",
    "SERVER_ADMIN_REQUIRED",
    403
  );
}