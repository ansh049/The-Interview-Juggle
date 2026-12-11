import {
  extractBearerToken,
  localDev,
  UnauthenticatedError,
  type AuthFn,
} from "eve/channels/auth";
import { eveChannel, type EveAuthResult } from "eve/channels/eve";

/**
 * Authenticates HTTP API callers using a configured bearer token
 * (`EVE_HTTP_BEARER_TOKEN`) or `localDev()` during local `eve dev` / `eve eval`.
 * Optional `x-caller-id` / `x-caller-role` headers are honored only after
 * bearer-token verification so tests and scripts can impersonate seeded users
 * without trusting unauthenticated headers.
 */
export const bearerAuth: AuthFn<Request, EveAuthResult> = async (request) => {
  const configuredToken = process.env.EVE_HTTP_BEARER_TOKEN;
  const presented = extractBearerToken(request.headers.get("authorization"));
  if (!presented) {
    return null;
  }
  if (!configuredToken || presented !== configuredToken) {
    throw new UnauthenticatedError({
      code: "invalid_bearer_token",
      message: "Invalid bearer token.",
    });
  }

  const callerId = request.headers.get("x-caller-id") ?? "coord-1";
  const callerRole = request.headers.get("x-caller-role") ?? "coordinator";
  const allowStubs = process.env.EVE_DEV === "1" || process.env.EVE_ALLOW_TOOL_STUBS === "1";

  return {
    authenticator: "bearer",
    principalId: callerId,
    principalType: "user",
    attributes: {
      personId: callerId,
      role: callerRole,
    },
    allowToolStubs: allowStubs,
    allowAgentInfo: true,
  };
};

export const demoBrowserAuth: AuthFn<Request, EveAuthResult> = async (request) => {
  if (process.env.UI_STRICT_AUTH === "1") {
    return null;
  }
  const callerId = request.headers.get("x-caller-id")?.trim() || "coord-1";
  return {
    authenticator: "bearer",
    principalId: callerId,
    principalType: "user",
    attributes: {
      personId: callerId,
      role: callerId.startsWith("hm-")
        ? "hiring_manager"
        : callerId.startsWith("pan-")
          ? "panelist"
          : "coordinator",
    },
    allowToolStubs: false,
    allowAgentInfo: false,
  };
};

export default eveChannel({
  auth: [bearerAuth, localDev(), demoBrowserAuth],
});
