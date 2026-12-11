# The Interview Juggle

**Team:** Groot — Indian Institute of Information Technology Nagpur (Ansh Verma, Aditya Navtakke)  
**Area:** Hiring, recruitment operations  
**Pitch:** *"An `eve` agent that keeps 30 interviews a week on track, and gets panelists to send feedback a hiring manager can actually use."*

---

## Architecture

```mermaid
flowchart LR
  Slack["Slack Channel (/eve/v1/slack)\nHMAC-SHA256 verified"] --> Coord["Root Coordinator Agent\n(agent/agent.ts)"]
  HTTP["HTTP / Terminal Channel (/eve/v1/*)\nBearer / localDev Auth"] --> Coord

  Coord --> Sched["Subagent: scheduler\n(6 read/propose tools)"]
  Coord --> Coach["Subagent: feedback-coach\n(2 feedback tools)"]
  Coord --> Debrief["Subagent: debrief-writer\n(2 debrief tools)"]

  Coord --> Tools["15 Typed Zod Tools\n(RBAC + Invariants)"]
  Tools --> Approval["HITL Approval Gate\n(eve approval + Atomic DB Claim)"]
  Approval --> GCal["Google Calendar\nOpenAPI Connection + Retry"]
  Tools --> Repo["Repository Interface\n(SQLite local / MongoDB prod)"]

  Cron["4 Cron Schedules (Asia/Kolkata)\n09:00 Digest · Hourly Risks · Hourly Feedback · Fri 17:00 Summary"] --> Coord
  Cron --> SlackOut["Resilient Slack Sender\n(Backoff + Jitter + Idempotency)"]
```

---

## How the 5 `eve` Features Are Used

1. **Connections (`agent/connections/google-calendar.ts`):** Uses `defineOpenAPIConnection` for Google Calendar REST v3 (`listEvents`, `insertEvent`, `patchEvent`, `deleteEvent`). Reads run un-gated; writes are gated on coordinator approval. Explicit `CALENDAR_MODE=real|mock` switch with zero silent fallback.
2. **Schedules (`agent/schedules/*.ts`):** Four `defineSchedule` jobs with `timezone: "Asia/Kolkata"`:
   - `daily-digest.ts`: `0 9 * * *` coordinator risk digest + pending swap approval card
   - `hourly-risks.ts`: `0 * * * *` urgent RSVP/link/overlap alerts (hash-deduplicated)
   - `hourly-feedback.ts`: `0 * * * *` feedback request at `+0h`, reminders at `+4h`/`+24h`, coordinator escalation at `+48h` (never sends to cancelled interviews)
   - `weekly-summary.ts`: `0 17 * * 5` Monday–Sunday IST summary and Section 12.4 on-time metrics
3. **Channels (`agent/channels/slack.ts`, `agent/channels/eve.ts`):** `slackChannel` handles signed Slack mentions, DMs, threads, and interactive HITL cards; `eveChannel` secures HTTP/CLI routes with bearer auth and `localDev()`.
4. **Human-in-the-Loop (`agent/lib/tool-helpers.ts`, `src/services/coordinator-service.ts`):** Mutating tools (`apply_panelist_change`, `apply_reschedule`, `cancel_interview`, candidate `send_message`) combine `eve` native `approval` policies (`coordinatorApprovalPolicy`) with an atomic DB `Approval` state machine (`pending`, `rejected`, `expired`, `stale`, `executing`, `completed`, `failed_pending_retry`), 4h/start expiry, version checks, and single-winner claims.
5. **Subagents (`agent/subagents/{scheduler,feedback-coach,debrief-writer}/`):** Three isolated `defineAgent` specialists, each scoped to its own instructions and minimal tool subset.

---

## Setup & Local Demo

### Prerequisites
- Node.js `24+` (configured via `pnpm runtime`) and `pnpm` (`12.28.0`)

### 1. Configure Environment
```bash
cp .env.example .env
```
Set:
- `AI_GATEWAY_API_KEY` (or `EVE_MOCK_MODEL=1` for offline deterministic demo/testing)
- `GROQ_MAX_CONCURRENT_REQUESTS=2` to let independent Groq requests overlap (set to `1` if your account returns frequent rate limits; supported range is 1–4)
- `GROQ_MAX_PROMPT_TOKENS=5000` to bound each submitted prompt and drop the oldest complete chat turns when the prompt grows too large (set lower for stricter TPM limits)
- `DB_ADAPTER=sqlite` for local offline runs, or `DB_ADAPTER=mongodb` with `MONGODB_URI` & `MONGODB_DB_NAME`
- `SLACK_MODE=mock` (or `SLACK_MODE=real` + `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_COORDINATOR_CHANNEL_ID`)
- `CALENDAR_MODE=mock` (or `CALENDAR_MODE=real` + `GOOGLE_CALENDAR_OAUTH_TOKEN`)

The coordinator is instructed to keep replies brief and structured. The UI renders common Markdown formatting in assistant replies. Groq requests use a small configurable concurrency limit so independent work does not wait behind one global request queue; rate-limit responses are still retried with bounded backoff.

### Enabling live Slack and Google Calendar

Keep the modes set to `mock` until the corresponding account setup is complete. For live Slack:

1. Create/install a Slack app in the target workspace and grant its bot `chat:write` scope. Add the bot to the coordinator channel.
2. Copy the bot user OAuth token, app signing secret, and coordinator channel ID into `.env` as `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, and `SLACK_COORDINATOR_CHANNEL_ID`.
3. To receive Slack mentions and DMs, enable the Slack Events API, subscribe to `app_mention` and `message.im`, and point its request URL at the deployed `slack` channel endpoint. Slack must be able to reach that URL.
4. Set `SLACK_MODE=real`.

For live Google Calendar:

1. Enable the Google Calendar API and create an OAuth access token with the `https://www.googleapis.com/auth/calendar.events` scope for the account that owns or can edit the target calendar.
2. Set `CALENDAR_MODE=real`, put the access token in `GOOGLE_CALENDAR_OAUTH_TOKEN`, and set `GOOGLE_CALENDAR_ID` to `primary` or the target calendar's ID.
3. This app consumes an access token; it does not run an OAuth login or refresh-token flow. Replace the token after it expires.

Verify the setup with `pnpm exec tsx scripts/verify-connections.ts`. In real mode this sends a test message to the configured Slack channel and reads the next seven days of Google Calendar events. It does not create or update calendar events. Do not run `pnpm run demo` with live credentials unless you want the demo flow to post messages and perform its approved calendar actions against the connected services.

### 2. One-Command Demo (Reset + End-to-End Flow)
```bash
pnpm run demo
```
This resets the database to the deterministic 30-interview fixture anchored to `2026-12-10T06:30:00.000Z` (Thursday `12:00 IST`), verifies the exact 7 expected risk IDs, posts the 09:00 IST digest + approval card, approves the `int-02` backup swap (`pan-3 -> pan-4`), runs `feedback-coach` on `"Seemed good, 7/10"`, and outputs the `int-08` source-cited debrief.

### 3. Verification Commands
```bash
pnpm run typecheck
pnpm test
pnpm run eval          # with EVE_MOCK_MODEL=1 or AI_GATEWAY_API_KEY
pnpm run build         # eve build
pnpm exec tsx scripts/verify-connections.ts
pnpm exec tsx scripts/verify-mongo.ts
```

---

## Deployment (Vercel + MongoDB)
1. Link and configure your Vercel project:
   ```bash
   pnpm exec eve link
   ```
2. Set production environment variables in Vercel: `DB_ADAPTER=mongodb`, `MONGODB_URI`, `MONGODB_DB_NAME`, `EVE_HTTP_BEARER_TOKEN`, `SLACK_MODE=real`, `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_COORDINATOR_CHANNEL_ID`, `CALENDAR_MODE=real`, `GOOGLE_CALENDAR_OAUTH_TOKEN`.
3. Deploy:
   ```bash
   pnpm exec eve deploy
   ```

---

## Known Limitations & Integration Verification Status
- **Database choice:** Per user requirement, production persistence uses **MongoDB** (`src/db/mongo-repository.ts`) alongside durable **SQLite** (`src/db/sqlite-repository.ts`), replacing PostgreSQL from the initial draft spec.
- **External live connections:** Live `AI_GATEWAY_API_KEY`, live Slack (`SLACK_MODE=real`), live Google Calendar (`CALENDAR_MODE=real`), and live Atlas `MONGODB_URI` calls depend on your `.env` credentials and network access; automated offline tests verify mocked adapters, signature rejection (`401`), retry/backoff, and SQLite transaction/concurrency behavior (`MongoRepository` parity runs automatically when `TEST_MONGODB_URI` is set).
- **Applicant tracker:** Explicitly mocked via `src/integrations/ats.ts`.

---

## 3-Minute Demo Script

1. **Hook (15s):**  
   *"In hiring and recruitment operations, a single coordinator juggling 30 interviews a week loses hours chasing RSVPs, last-minute panelist declines, and vague feedback like 'Seemed good, 7/10'. We built **The Interview Juggle** on `eve` to catch every scheduling risk before it breaks and coach panelists into evidence-backed debriefs."*
2. **Reset & Risk Report (45s):**  
   Run `pnpm run demo` (or trigger `daily-digest` in Slack). Point out the 09:00 IST digest listing the **exact 7 risks** out of 30 interviews (pending RSVP <24h, declined with backup, declined without backup, panelist overlap, missing meeting link, overdue >24h feedback, and `"Seemed good, 7/10"` `needs_detail`), while clean interviews and cancelled `int-09` stay noise-free.
3. **Decline & Approval Card (45s):**  
   Show the Slack approval card for `int-02` (`Before: pan-3 declined` → `After: pan-4 pending`, `Reason`, `Will notify: pan-3, pan-4`, `Expires: +4h`). Emphasize that nothing changes before coordinator approval, double/stale/expired/unauthorized approvals fail, and calendar failures transition safely to `failed_pending_retry`.
4. **Feedback Coaching (45s):**  
   Show `feedback-coach` on `int-07` (`pan-4`'s `"Seemed good, 7/10"`): raw text stays preserved, protected-attribute remarks are flagged and excluded, and the coach asks at most 2 targeted questions per turn (max 2 rounds) before finalizing on confirmation.
5. **Balanced Debrief (30s):**  
   Show `debrief-writer` on `int-08` (`pan-1` `strong_yes` vs `pan-2` `no`): views appear side-by-side with explicit `sourceFeedbackIds` for every agreement/disagreement—never ranking candidates or making an automated hire/no-hire decision.
