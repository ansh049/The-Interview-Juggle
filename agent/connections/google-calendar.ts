import { defineOpenAPIConnection } from "eve/connections";

const googleCalendarOpenApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Google Calendar API v3",
    version: "3.0.0",
  },
  servers: [{ url: "https://www.googleapis.com/calendar/v3" }],
  paths: {
    "/calendars/{calendarId}/events": {
      get: {
        operationId: "listEvents",
        summary: "List upcoming calendar events for conflict and availability checks.",
        parameters: [
          { name: "calendarId", in: "path", required: true, schema: { type: "string" } },
          { name: "timeMin", in: "query", required: false, schema: { type: "string" } },
          { name: "timeMax", in: "query", required: false, schema: { type: "string" } },
          { name: "singleEvents", in: "query", required: false, schema: { type: "boolean" } },
          { name: "orderBy", in: "query", required: false, schema: { type: "string" } },
        ],
        responses: {
          "200": {
            description: "List of events",
            content: { "application/json": { schema: { type: "object" } } },
          },
        },
      },
      post: {
        operationId: "insertEvent",
        summary: "Create a Google Calendar event.",
        parameters: [
          { name: "calendarId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object" } } },
        },
        responses: {
          "200": {
            description: "Created event",
            content: { "application/json": { schema: { type: "object" } } },
          },
        },
      },
    },
    "/calendars/{calendarId}/events/{eventId}": {
      patch: {
        operationId: "patchEvent",
        summary: "Update an existing Google Calendar event.",
        parameters: [
          { name: "calendarId", in: "path", required: true, schema: { type: "string" } },
          { name: "eventId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object" } } },
        },
        responses: {
          "200": {
            description: "Updated event",
            content: { "application/json": { schema: { type: "object" } } },
          },
        },
      },
      delete: {
        operationId: "deleteEvent",
        summary: "Delete a Google Calendar event.",
        parameters: [
          { name: "calendarId", in: "path", required: true, schema: { type: "string" } },
          { name: "eventId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "204": { description: "Deleted" },
        },
      },
    },
  },
} as const;

export default defineOpenAPIConnection({
  spec: googleCalendarOpenApiSpec,
  baseUrl: "https://www.googleapis.com/calendar/v3",
  description:
    "Google Calendar REST v3 connection. Reads calendar events directly; all calendar mutations require coordinator approval.",
  auth: {
    principalType: "app",
    getToken: async () => {
      const mode = process.env.CALENDAR_MODE ?? "mock";
      if (mode !== "real") {
        throw new Error(
          "Google Calendar connection is disabled in CALENDAR_MODE=mock. Switch CALENDAR_MODE=real with GOOGLE_CALENDAR_OAUTH_TOKEN to execute live calls.",
        );
      }
      const token = process.env.GOOGLE_CALENDAR_OAUTH_TOKEN?.trim();
      if (!token) {
        throw new Error(
          "CALENDAR_MODE=real requires GOOGLE_CALENDAR_OAUTH_TOKEN (no silent fallback to mock).",
        );
      }
      return { token };
    },
  },
  operations: {
    allow: ["listEvents", "insertEvent", "patchEvent", "deleteEvent"],
  },
  approval: ({ toolName }) => {
    if (toolName === "google-calendar__listEvents") {
      return "not-applicable";
    }
    return "user-approval";
  },
});
