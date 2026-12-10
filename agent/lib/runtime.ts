import "dotenv/config";
import type { SessionAuthContext } from "eve/context";
import { createClockFromEnv, DEFAULT_DEMO_CLOCK_ISO, FixedClock, type Clock } from "../../src/clock.js";
import { createRepository } from "../../src/db/factory.js";
import type { Repository } from "../../src/db/repository.js";
import { DomainError, type Person } from "../../src/domain/schemas.js";
import { createCalendarAdapter } from "../../src/integrations/calendar.js";
import { createSlackSender } from "../../src/integrations/slack-notify.js";
import { CoordinatorService } from "../../src/services/coordinator-service.js";

let cachedRepoPromise: Promise<Repository> | null = null;

export async function getRepository(): Promise<Repository> {
  if (!cachedRepoPromise) {
    cachedRepoPromise = createRepository();
  }
  return cachedRepoPromise;
}

export function getClock(): Clock {
  if (process.env.REFERENCE_CLOCK_ISO?.trim()) {
    return createClockFromEnv();
  }
  return new FixedClock(DEFAULT_DEMO_CLOCK_ISO);
}

export async function getCoordinatorService(): Promise<{
  service: CoordinatorService;
  repo: Repository;
  clock: Clock;
}> {
  const repo = await getRepository();
  const clock = getClock();
  const calendar = createCalendarAdapter();
  const slack = createSlackSender();
  return {
    service: new CoordinatorService({ repo, clock, calendar, slack }),
    repo,
    clock,
  };
}

/**
 * Resolves the authenticated caller strictly from verified `SessionAuthContext`,
 * never from LLM tool arguments.
 */
export async function resolveAuthenticatedCaller(
  repo: Repository,
  auth: SessionAuthContext | null | undefined,
): Promise<Person> {
  if (!auth) {
    throw new DomainError("UNAUTHORIZED", "Authenticated session caller is required.");
  }

  // Scheduled app turns act as the system coordinator
  if (
    auth.authenticator === "app" &&
    auth.principalId === "eve:app" &&
    auth.principalType === "runtime"
  ) {
    const coord = await repo.getPerson("coord-1");
    if (!coord) {
      throw new DomainError("NOT_FOUND", "System coordinator coord-1 is not seeded.");
    }
    return coord;
  }

  // Slack webhook callers map via Slack user_id -> Person.slackId
  if (auth.authenticator === "slack-webhook") {
    const slackUserId =
      typeof auth.attributes?.user_id === "string" ? auth.attributes.user_id : null;
    if (!slackUserId) {
      throw new DomainError("UNAUTHORIZED", "Slack caller missing user_id attribute.");
    }
    const person = await repo.getPersonBySlackId(slackUserId);
    if (!person) {
      throw new DomainError(
        "FORBIDDEN",
        `Slack user ${slackUserId} is not registered in Interview Juggle.`,
      );
    }
    return person;
  }

  // Bearer-authenticated HTTP callers
  if (auth.authenticator === "bearer") {
    const personId =
      typeof auth.attributes?.personId === "string" ? auth.attributes.personId : auth.principalId;
    const person = await repo.getPerson(personId);
    if (!person) {
      throw new DomainError("FORBIDDEN", `Caller ${personId} is not registered.`);
    }
    return person;
  }

  // Local dev / eval fallback ONLY when eve localDev() admitted the request
  if (auth.authenticator === "local-dev" || auth.principalId === "local-dev") {
    const devCallerId = process.env.EVE_DEV_CALLER_ID?.trim() || "coord-1";
    const person = await repo.getPerson(devCallerId);
    if (!person) {
      throw new DomainError("NOT_FOUND", `Local dev caller ${devCallerId} not found.`);
    }
    return person;
  }

  throw new DomainError("UNAUTHORIZED", `Unsupported authenticator: ${auth.authenticator}`);
}

export function isCoordinatorSlackPrincipal(
  repo: Repository,
  auth: SessionAuthContext | null | undefined,
): Promise<boolean> {
  return resolveAuthenticatedCaller(repo, auth)
    .then((p) => p.active && p.kind === "coordinator")
    .catch(() => false);
}
