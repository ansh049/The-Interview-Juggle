import { fetchWithRetry, type RetryOptions } from "./retry.js";

export type IntegrationMode = "real" | "mock";

export interface CalendarEventRecord {
  readonly id: string;
  readonly summary: string;
  readonly start: string;
  readonly end: string;
  readonly attendees: readonly string[];
  readonly meetingLink?: string;
}

export interface UpsertCalendarEventInput {
  readonly idempotencyKey: string;
  readonly eventId?: string;
  readonly summary: string;
  readonly start: string;
  readonly end: string;
  readonly attendees: readonly string[];
  readonly description?: string;
}

export interface CalendarAdapter {
  readonly mode: IntegrationMode;
  listEvents(params: { timeMin: string; timeMax: string }): Promise<CalendarEventRecord[]>;
  upsertEvent(input: UpsertCalendarEventInput): Promise<{ eventId: string; mode: IntegrationMode }>;
  cancelEvent(input: { idempotencyKey: string; eventId: string }): Promise<{ cancelled: true; mode: IntegrationMode }>;
}

export function resolveCalendarMode(): IntegrationMode {
  const raw = (process.env.CALENDAR_MODE ?? "mock").trim().toLowerCase();
  if (raw === "real" || raw === "mock") {
    return raw;
  }
  throw new Error(`Invalid CALENDAR_MODE "${raw}". Expected "real" or "mock".`);
}

export class MockCalendarAdapter implements CalendarAdapter {
  readonly mode: IntegrationMode = "mock";
  private readonly events = new Map<string, CalendarEventRecord>();
  private readonly idempotencyResults = new Map<string, { eventId: string }>();

  constructor(initialEvents: readonly CalendarEventRecord[] = []) {
    for (const evt of initialEvents) {
      this.events.set(evt.id, evt);
    }
  }

  async listEvents(params: { timeMin: string; timeMax: string }): Promise<CalendarEventRecord[]> {
    const minMs = Date.parse(params.timeMin);
    const maxMs = Date.parse(params.timeMax);
    return [...this.events.values()].filter((evt) => {
      const startMs = Date.parse(evt.start);
      const endMs = Date.parse(evt.end);
      return endMs > minMs && startMs < maxMs;
    });
  }

  async upsertEvent(
    input: UpsertCalendarEventInput,
  ): Promise<{ eventId: string; mode: IntegrationMode }> {
    const existing = this.idempotencyResults.get(input.idempotencyKey);
    if (existing) {
      return { eventId: existing.eventId, mode: "mock" };
    }
    const eventId = input.eventId ?? `mock-gcal-${this.events.size + 1}`;
    this.events.set(eventId, {
      id: eventId,
      summary: input.summary,
      start: input.start,
      end: input.end,
      attendees: [...input.attendees],
      meetingLink: `https://meet.example.test/${eventId}`,
    });
    this.idempotencyResults.set(input.idempotencyKey, { eventId });
    return { eventId, mode: "mock" };
  }

  async cancelEvent(input: {
    idempotencyKey: string;
    eventId: string;
  }): Promise<{ cancelled: true; mode: IntegrationMode }> {
    this.events.delete(input.eventId);
    return { cancelled: true, mode: "mock" };
  }
}

export class GoogleCalendarRealAdapter implements CalendarAdapter {
  readonly mode: IntegrationMode = "real";
  private readonly calendarId: string;
  private readonly oauthToken: string;
  private readonly fetchImpl: typeof fetch;
  private readonly retryOptions: RetryOptions;

  constructor(options: {
    calendarId?: string;
    oauthToken?: string;
    fetchImpl?: typeof fetch;
    retryOptions?: RetryOptions;
  } = {}) {
    const token = (options.oauthToken ?? process.env.GOOGLE_CALENDAR_OAUTH_TOKEN ?? "").trim();
    if (!token) {
      throw new Error(
        "CALENDAR_MODE=real requires GOOGLE_CALENDAR_OAUTH_TOKEN (no silent fallback to mock).",
      );
    }
    this.oauthToken = token;
    this.calendarId = options.calendarId ?? process.env.GOOGLE_CALENDAR_ID ?? "primary";
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.retryOptions = options.retryOptions ?? {};
  }

  async listEvents(params: { timeMin: string; timeMax: string }): Promise<CalendarEventRecord[]> {
    const qs = new URLSearchParams({
      timeMin: params.timeMin,
      timeMax: params.timeMax,
      singleEvents: "true",
      orderBy: "startTime",
    });
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      this.calendarId,
    )}/events?${qs.toString()}`;
    const res = await fetchWithRetry(
      this.fetchImpl,
      url,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.oauthToken}`,
          Accept: "application/json",
        },
      },
      this.retryOptions,
    );
    const data = (await res.json()) as {
      items?: Array<{
        id?: string;
        summary?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
        attendees?: Array<{ email?: string }>;
        hangoutLink?: string;
      }>;
    };
    return (data.items ?? []).map((item) => ({
      id: item.id ?? "",
      summary: item.summary ?? "(untitled)",
      start: item.start?.dateTime ?? item.start?.date ?? "",
      end: item.end?.dateTime ?? item.end?.date ?? "",
      attendees: (item.attendees ?? []).map((a) => a.email ?? "").filter(Boolean),
      meetingLink: item.hangoutLink,
    }));
  }

  async upsertEvent(
    input: UpsertCalendarEventInput,
  ): Promise<{ eventId: string; mode: IntegrationMode }> {
    const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      this.calendarId,
    )}/events`;
    const isPatch = Boolean(input.eventId);
    const url = isPatch ? `${base}/${encodeURIComponent(input.eventId!)}` : base;
    const res = await fetchWithRetry(
      this.fetchImpl,
      url,
      {
        method: isPatch ? "PATCH" : "POST",
        headers: {
          Authorization: `Bearer ${this.oauthToken}`,
          "Content-Type": "application/json",
          "X-Idempotency-Key": input.idempotencyKey,
        },
        body: JSON.stringify({
          summary: input.summary,
          description: input.description,
          start: { dateTime: input.start },
          end: { dateTime: input.end },
          attendees: input.attendees.map((email) => ({ email })),
        }),
      },
      this.retryOptions,
    );
    const body = (await res.json()) as { id?: string };
    if (!body.id) {
      throw new Error("Google Calendar response did not include an event id.");
    }
    return { eventId: body.id, mode: "real" };
  }

  async cancelEvent(input: {
    idempotencyKey: string;
    eventId: string;
  }): Promise<{ cancelled: true; mode: IntegrationMode }> {
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      this.calendarId,
    )}/events/${encodeURIComponent(input.eventId)}`;
    await fetchWithRetry(
      this.fetchImpl,
      url,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${this.oauthToken}`,
          "X-Idempotency-Key": input.idempotencyKey,
        },
      },
      this.retryOptions,
    );
    return { cancelled: true, mode: "real" };
  }
}

export function createCalendarAdapter(
  mode: IntegrationMode = resolveCalendarMode(),
): CalendarAdapter {
  if (mode === "real") {
    return new GoogleCalendarRealAdapter();
  }
  return new MockCalendarAdapter();
}
