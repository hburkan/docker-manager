# Docker Manager — Authentication Operations

Operations guide for the V2 authentication layer. See `docs/IMPLEMENTATION.md` for the design and
`docs/V2-AUTH-PLAN.md` for the implementation plan.

## First boot

1. Copy `.env.example` to `.env.local`.
2. Set a strong admin passphrase (12+ characters):

   ```bash
   DOCKER_MANAGER_ADMIN_EMAIL=admin@example.com
   DOCKER_MANAGER_ADMIN_PASSWORD=<a-long-random-passphrase>
   ```

3. Start the app. The first time it runs against an empty database it creates the admin account and
   records an `ADMIN_BOOTSTRAPPED` audit event.
4. Sign in at `/login`, then change the password from **Settings** if you want a per-user secret.

**If the bootstrap env vars are missing** on an empty database, logins return the generic
`Invalid email or password.` and the server logs a clear `[auth]` message telling you what to set.
Set the variables and restart — no other state is required.

> The bootstrap variables are **only** read when the database has no admin yet. Changing them later
> does nothing; the existing account always wins. There is intentionally no registration flow.

## Environment reference

| Variable                     | Default                | Notes                                        |
| ---------------------------- | ---------------------- | -------------------------------------------- |
| `DOCKER_MANAGER_ADMIN_EMAIL` | — *(required)*         | First-boot admin email.                      |
| `DOCKER_MANAGER_ADMIN_PASSWORD` | — *(required)*      | First-boot admin password (12+ chars).       |
| `SESSION_TTL_HOURS`          | `24`                   | Session lifetime; sliding while active.      |
| `SESSION_COOKIE_NAME`        | `dm_session`           | Cookie name.                                 |
| `DATABASE_PATH`              | `data/docker-manager.db` | SQLite file (users, sessions, audit log).  |
| `LOGIN_MAX_ATTEMPTS`         | `5`                    | Failed logins before lockout (per IP+email). |
| `LOGIN_RATE_WINDOW_MS`       | `900000`               | Rate window.                                 |
| `LOGIN_LOCKOUT_MS`           | `900000`               | Lockout duration.                            |
| `GOOGLE_AUTH_ENABLED`        | `false`                | Enables "Continue with Google" sign-in.      |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | — *(required to enable)* | OAuth 2.0 credentials from Google Cloud Console. |
| `GOOGLE_REDIRECT_URI`        | — *(required to enable)* | Must match the Authorized redirect URI exactly. |
| `GOOGLE_ALLOWED_EMAILS`      | —                      | Comma-separated emails allowed to sign in.   |
| `GOOGLE_ALLOWED_DOMAINS`     | —                      | Comma-separated domains allowed to sign in.  |
| `DOCKER_MANAGER_CREDENTIAL_KEY` | — *(required for TLS)* | Encrypts remote Docker server credentials at rest (V3). |

## Google sign-in (OAuth/OIDC)

"Continue with Google" is an optional second sign-in path (password login is unchanged). It uses a
standard Authorization Code flow against Google's OIDC endpoints (`openid-client`); there is no
separate session system — a successful Google login issues the exact same `dm_session` cookie.

### Enabling

1. In Google Cloud Console create an **OAuth 2.0 Client ID** (Web application).
2. Add the **Authorized redirect URI** — it must equal `GOOGLE_REDIRECT_URI` exactly
   (e.g. `http://localhost:3000/api/auth/google/callback`).
3. Configure the environment (see the table above) and restart:

   ```bash
   GOOGLE_AUTH_ENABLED=true
   GOOGLE_CLIENT_ID=….apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=…
   GOOGLE_REDIRECT_URI=http://localhost:3000/api/auth/google/callback
   GOOGLE_ALLOWED_EMAILS=admin@example.com
   ```

   The button appears on `/login` only when `GOOGLE_AUTH_ENABLED=true` **and** client
   id/secret/redirect URI are all present.

### Access policy

- The Google account must have a **verified email** (`email_verified`), and its email must be in
  `GOOGLE_ALLOWED_EMAILS` **or** its domain in `GOOGLE_ALLOWED_DOMAINS`.
- If **both** lists are empty, Google sign-in fails closed — nobody is authorized. Configure at
  least one list before relying on it.
- Google accounts are **never auto-created**. On first successful sign-in the identity is linked to
  an existing Docker Manager user with the same email (`user_identities` table, keyed by Google's
  stable `sub`). Unknown accounts are rejected with a generic error — the app never reveals whether
  an account exists.
- Disabled users are rejected; the existing `disabled` flag and every audit event apply equally.

### Security notes

- State and nonce are generated server-side and stored in a short-lived (10 min) `HttpOnly`,
  `SameSite=Lax` cookie scoped to `/api/auth/google`. `SameSite=Lax` (not Strict) is required so the
  cookie survives the top-level redirect back from Google; the state value is validated on the
  callback, which is what prevents CSRF-style attacks on the callback.
- The ID token's signature, issuer, audience, expiry, and nonce are validated by `openid-client`;
  the app additionally requires `email_verified`. `state` must match the cookie.
- **No Google tokens are stored.** The app needs no Google APIs, so access/refresh tokens are
  discarded after validation; only `sub`, the verified email, and the link to the local user are
  persisted.
- The client secret never appears in logs, responses, or audit metadata. Failures only record safe
  labels (`invalid_state`, `invalid_callback`, `unverified_email`, `not_allowed`, `unknown_user`,
  `disabled_user`).

### Troubleshooting

| Symptom | Likely cause / fix |
| ------- | ------------------ |
| No "Continue with Google" button on `/login` | `GOOGLE_AUTH_ENABLED` is false, or a client id/secret/redirect URI is missing. |
| Clicking the button returns to `/login?google=error` | Check `audit_logs` for `GOOGLE_LOGIN_FAILURE`/`GOOGLE_LOGIN_REJECTED` metadata — the reason label tells you why (unverified email, not allowed, unknown user, …). |
| Google shows "redirect_uri_mismatch" | `GOOGLE_REDIRECT_URI` does not exactly match the Authorized redirect URI in Cloud Console. |
| A Google account that should sign in is rejected | Its verified email is not in the allow-lists, or there is no Docker Manager account with that email. |

## Multi-server authorization (V3)

The V3 multi-server layer (`/servers/[serverId]/…`, `/api/servers…`) reuses the V2 session model and
adds **server management** as an admin-only concern:

- **Roles** — both `admin` and `viewer` can list servers and view server-scoped data. Only `admin`
  can create, update, delete, enable/disable, or test servers. Viewers get a read-only list with no
  action buttons.
- **Order of checks** — every server-scoped path authorizes **before** any credential decryption or
  Docker connection: `requirePageAuth` / `requireAdmin` first, then `resolveServerProvider`
  (load row → fail if disabled → decrypt). Disabled servers fail with `SERVER_DISABLED` (403)
  without ever touching the Docker daemon.
- **CSRF** — server management mutations (`POST/PATCH/DELETE /api/servers…`) require
  `requireSameOrigin`, exactly like the V2 state-changing endpoints.
- **Audit events** — server lifecycle adds: `SERVER_CREATED`, `SERVER_UPDATED`, `SERVER_DELETED`,
  `SERVER_ENABLED`, `SERVER_DISABLED`, and `SERVER_CONNECTION_TESTED`. Metadata is limited to safe
  labels (`server_id`, `server_name`, `connection_type`, `result`) — never credentials or PEMs.

See `docs/MULTI-SERVER.md` for the full operations guide.

## What every sign-in does

- **Rate limiting** — a sliding in-memory window tracks failures per IP and per email. After
  `LOGIN_MAX_ATTEMPTS` failures a combination is locked for `LOGIN_LOCKOUT_MS` (the API returns
  `429 RATE_LIMITED` with a `Retry-After` header). Success resets the counters.
- **No enumeration** — a missing account, a disabled account, and a wrong password all produce the
  same `401 Invalid email or password.`.
- **Session** — an `HttpOnly`, `SameSite=Strict` cookie is set (also `Secure` in production). The
  raw token never touches the database; only its SHA-256 hash is stored. Sessions slide while used
  and expire after `SESSION_TTL_HOURS`.

## Changing passwords

- Signed-in users change their own password under **Settings**.
- Changing the password re-hashes it (Argon2id), **signs out every other session**, and issues a new
  session for the current one. If a device is compromised, changing the password evicts it.
- There is no "forgot password" flow by design (no email service). To reset a lost password, stop
  the app and edit the database directly (see below) or wipe it and re-bootstrap.

## Managing users

There is intentionally no user-management UI. The data lives in SQLite:

```bash
sqlite3 data/docker-manager.db
```

Useful queries:

```sql
-- list users
SELECT id, email, role, disabled, created_at FROM users;

-- disable a user (sessions are rejected immediately; no password needed)
UPDATE users SET disabled = 1 WHERE email = 'someone@example.com';

-- re-enable
UPDATE users SET disabled = 0 WHERE email = 'someone@example.com';

-- reset a password (generate the hash yourself, e.g. with a small Node script using
-- @node-rs/argon2, then:)
UPDATE users SET password_hash = '....argon2id hash....', updated_at = datetime('now') WHERE email = '...';

-- force everyone out
DELETE FROM sessions;

-- view linked Google identities
SELECT u.email, i.provider, i.provider_subject, i.provider_email, i.created_at
FROM user_identities i JOIN users u ON u.id = i.user_id;

-- view the audit trail
SELECT event, user_id, created_at, metadata FROM audit_logs ORDER BY created_at DESC LIMIT 50;
```

## Backups

Everything that matters is in the SQLite database file (default `data/docker-manager.db`). Back it
up while the app is stopped, or use SQLite's online backup:

```bash
sqlite3 data/docker-manager.db ".backup 'backups/dm-$(date +%F).db'"
```

Restoring the file replaces accounts, sessions, and the audit log wholesale. Environment variables
only affect first boot, so restoring is safe as long as the DB itself is restored.

## Reverse proxy notes

- Terminate **TLS** at the proxy so the `Secure` cookie flag is meaningful. Forward `Host` and (if
  behind multiple hops) a trustworthy client IP so `x-forwarded-for` is set; otherwise login rate
  limiting collapses to a single bucket.
- Add a **CSP** at the proxy (the app self-hosts its fonts; `default-src 'self'` is enough).
- Keep `/api/*` rate-limited but allow headroom: the UI polls `/api/system` every 30s and
  stats/logs every 5s while a live view is open.
- Never proxy the Docker socket or expose a Docker API port.

## Troubleshooting

| Symptom | Likely cause / fix |
| ------- | ------------------ |
| Login always says "Invalid email or password." and the server logs "no admin configured" | Missing `DOCKER_MANAGER_ADMIN_EMAIL`/`DOCKER_MANAGER_ADMIN_PASSWORD` on an empty database. Set them and restart. |
| "Too many attempts" | You hit the rate limit. Wait `LOGIN_LOCKOUT_MS` (default 15 min) or restart the app to clear the in-memory limiter. |
| A device stays signed in after a password change | Expected — only the current session survives a password change; the changed password evicts the rest. |
| Sessions vanish after a restart | Not expected — sessions persist in SQLite. If they don't, check `DATABASE_PATH` points at the same file across runs. |
| Unauthenticated API calls get `401` JSON, but the page shows the login form | Correct: API routes reject with JSON; pages redirect to `/login` via the proxy. |

## Security model at a glance

- Sessions: random 32+ byte token, stored as SHA-256; cookie `HttpOnly` + `SameSite=Strict`.
- Passwords: Argon2id, minimum 12 chars, policy enforced at signup (bootstrap) and change.
- CSRF: `SameSite=Strict` + Origin/Host check on `logout` and `change-password`.
- Google OAuth: `openid-client` validates signature/iss/aud/exp/nonce; state + nonce cookie,
  `SameSite=Lax`; no Google tokens stored; allow-list policy; no auto account creation.
- Secrets never logged or returned: passwords, hashes, session tokens, cookies, auth headers,
  Google client secrets, OAuth codes/ID tokens.
- The Docker provider layer (and its secret redaction) is untouched by auth — redaction still
  applies to every container `env`/`label`/`command` value.