import { describe, expect, it } from "vitest";
import { bearerAuth } from "../agent/channels/eve.js";
import { DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { buildSeedFixture } from "../src/seed/fixture.js";

describe("Step 9: HTTP route authentication and security hardening", () => {
  it("rejects invalid bearer tokens with 401 and authenticates valid tokens", async () => {
    const prevToken = process.env.EVE_HTTP_BEARER_TOKEN;
    const prevDev = process.env.EVE_DEV;
    process.env.EVE_HTTP_BEARER_TOKEN = "super-secret-token";
    delete process.env.EVE_DEV;

    try {
      // Missing auth header skips to localDev(), which returns null outside EVE_DEV=1
      const noAuthReq = new Request("http://localhost/eve/v1/session", { method: "POST" });
      expect(await bearerAuth(noAuthReq)).toBeNull();

      // Wrong bearer token throws 401 UnauthenticatedError
      const badAuthReq = new Request("http://localhost/eve/v1/session", {
        method: "POST",
        headers: { authorization: "Bearer wrong-token" },
      });
      await expect(bearerAuth(badAuthReq)).rejects.toMatchObject({ status: 401 });

      // Valid bearer token returns verified principal
      const goodAuthReq = new Request("http://localhost/eve/v1/session", {
        method: "POST",
        headers: {
          authorization: "Bearer super-secret-token",
          "x-caller-id": "hm-1",
          "x-caller-role": "hiring_manager",
        },
      });
      const result = await bearerAuth(goodAuthReq);
      expect(result).toMatchObject({
        authenticator: "bearer",
        principalId: "hm-1",
        principalType: "user",
      });
    } finally {
      if (prevToken === undefined) delete process.env.EVE_HTTP_BEARER_TOKEN;
      else process.env.EVE_HTTP_BEARER_TOKEN = prevToken;
      if (prevDev === undefined) delete process.env.EVE_DEV;
      else process.env.EVE_DEV = prevDev;
    }
  });

  it("validates seed contains only fictional @example.test emails", () => {
    const seed = buildSeedFixture(new FixedClock(DEFAULT_DEMO_CLOCK_ISO));
    for (const p of seed.people) {
      expect(p.email.endsWith("@example.test")).toBe(true);
    }
    for (const c of seed.candidates) {
      expect(c.email.endsWith("@example.test")).toBe(true);
    }
  });
});
