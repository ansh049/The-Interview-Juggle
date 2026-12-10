import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import type { Clock } from "../clock.js";
import {
  DomainError,
  type AlertState,
  type Approval,
  type ApprovalStatus,
  type Assignment,
  type AuditLog,
  type Candidate,
  type Feedback,
  type Interview,
  type InterviewStatus,
  type Person,
  type Reminder,
  type Role,
  type RsvpStatus,
} from "../domain/schemas.js";
import { assertApprovalExecutable, deriveInterviewStatus } from "../domain/transitions.js";
import type { Repository, SeedPayload } from "./repository.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function resolveMigrationPath(): string {
  const candidates = [
    resolve(__dirname, "migrations", "001_init.sql"),
    resolve(process.cwd(), "src", "db", "migrations", "001_init.sql"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
}

function parseJson<T>(raw: string): T {
  return JSON.parse(raw) as T;
}

export class SqliteRepository implements Repository {
  private readonly dbPath: string;
  private db: DatabaseSync | null = null;

  constructor(dbPath: string = process.env.SQLITE_PATH ?? "./data/interview-juggle.db") {
    this.dbPath = dbPath;
  }

  private conn(): DatabaseSync {
    if (!this.db) {
      throw new Error("SqliteRepository not initialized. Call init() first.");
    }
    return this.db;
  }

  async init(): Promise<void> {
    if (this.db) return;
    if (this.dbPath !== ":memory:") {
      mkdirSync(dirname(resolve(this.dbPath)), { recursive: true });
    }
    const db = new DatabaseSync(this.dbPath);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA busy_timeout = 5000;");
    const sql = readFileSync(resolveMigrationPath(), "utf8");
    db.exec(sql);
    this.db = db;
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  private runImmediateTx<T>(fn: (db: DatabaseSync) => T): T {
    const db = this.conn();
    db.exec("BEGIN IMMEDIATE;");
    try {
      const result = fn(db);
      db.exec("COMMIT;");
      return result;
    } catch (err) {
      try {
        db.exec("ROLLBACK;");
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  private insertAudit(db: DatabaseSync, entry: AuditLog): void {
    db.prepare(
      `INSERT INTO audit_logs (id, actor, action, target, before_json, after_json, time)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      entry.id,
      entry.actor,
      entry.action,
      entry.target,
      entry.before === null ? null : JSON.stringify(entry.before),
      entry.after === null ? null : JSON.stringify(entry.after),
      entry.time,
    );
  }

  async resetWithSeed(seed: SeedPayload): Promise<void> {
    this.runImmediateTx((db) => {
      db.exec(`
        DELETE FROM alert_states;
        DELETE FROM audit_logs;
        DELETE FROM approvals;
        DELETE FROM reminders;
        DELETE FROM feedback;
        DELETE FROM assignments;
        DELETE FROM interviews;
        DELETE FROM candidates;
        DELETE FROM people;
        DELETE FROM roles;
      `);

      const insertRole = db.prepare(
        `INSERT INTO roles (id, title, hiring_manager_id, competencies_json) VALUES (?, ?, ?, ?)`,
      );
      for (const r of seed.roles) {
        insertRole.run(r.id, r.title, r.hiringManagerId, JSON.stringify(r.competencies));
      }

      const insertPerson = db.prepare(
        `INSERT INTO people (id, name, email, slack_id, kind, active, competency_ids_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const p of seed.people) {
        insertPerson.run(
          p.id,
          p.name,
          p.email,
          p.slackId ?? null,
          p.kind,
          p.active ? 1 : 0,
          JSON.stringify(p.competencyIds),
        );
      }

      const insertCandidate = db.prepare(
        `INSERT INTO candidates (id, name, email, role_id, stage) VALUES (?, ?, ?, ?, ?)`,
      );
      for (const c of seed.candidates) {
        insertCandidate.run(c.id, c.name, c.email, c.roleId, c.stage);
      }

      const insertInterview = db.prepare(
        `INSERT INTO interviews (id, candidate_id, role_id, round, start_utc, end_utc, meeting_link, calendar_event_id, status, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const i of seed.interviews) {
        insertInterview.run(
          i.id,
          i.candidateId,
          i.roleId,
          i.round,
          i.start,
          i.end,
          i.meetingLink ?? null,
          i.calendarEventId ?? null,
          i.status,
          i.version,
        );
      }

      const insertAssignment = db.prepare(
        `INSERT INTO assignments (id, interview_id, person_id, rsvp, focus_competency_ids_json) VALUES (?, ?, ?, ?, ?)`,
      );
      for (const a of seed.assignments) {
        insertAssignment.run(
          a.id,
          a.interviewId,
          a.personId,
          a.rsvp,
          JSON.stringify(a.focusCompetencyIds),
        );
      }

      const insertFeedback = db.prepare(
        `INSERT INTO feedback (id, interview_id, panelist_id, raw_text, ratings_json, strengths_json, concerns_json, recommendation, explanation, flags_json, status, follow_up_rounds, confirmed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const f of seed.feedbacks) {
        insertFeedback.run(
          f.id,
          f.interviewId,
          f.panelistId,
          f.rawText,
          JSON.stringify(f.ratings),
          JSON.stringify(f.strengths),
          JSON.stringify(f.concerns),
          f.recommendation,
          f.explanation ?? null,
          JSON.stringify(f.flags),
          f.status,
          f.followUpRounds,
          f.confirmedAt ?? null,
          f.updatedAt,
        );
      }

      const insertReminder = db.prepare(
        `INSERT INTO reminders (id, unique_key, interview_id, person_id, type, status, attempts, next_retry_at, last_error, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const rem of seed.reminders) {
        insertReminder.run(
          rem.id,
          rem.uniqueKey,
          rem.interviewId,
          rem.personId,
          rem.type,
          rem.status,
          rem.attempts,
          rem.nextRetryAt ?? null,
          rem.lastError ?? null,
          rem.updatedAt,
        );
      }

      const insertApproval = db.prepare(
        `INSERT INTO approvals (id, idempotency_key, action, interview_id, interview_version, proposed_changes_json, reason, notify_targets_json, requested_by, status, expires_at, decided_by, decided_at, execution_error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const ap of seed.approvals) {
        insertApproval.run(
          ap.id,
          ap.idempotencyKey,
          ap.action,
          ap.interviewId,
          ap.interviewVersion,
          JSON.stringify(ap.proposedChanges),
          ap.reason,
          JSON.stringify(ap.notifyTargets),
          ap.requestedBy,
          ap.status,
          ap.expiresAt,
          ap.decidedBy ?? null,
          ap.decidedAt ?? null,
          ap.executionError ?? null,
          ap.createdAt,
        );
      }

      for (const log of seed.auditLogs) {
        this.insertAudit(db, log);
      }
    });
  }

  private mapRole(row: Record<string, unknown>): Role {
    return {
      id: row.id as string,
      title: row.title as string,
      hiringManagerId: row.hiring_manager_id as string,
      competencies: parseJson(row.competencies_json as string),
    };
  }

  private mapPerson(row: Record<string, unknown>): Person {
    return {
      id: row.id as string,
      name: row.name as string,
      email: row.email as string,
      slackId: (row.slack_id as string | null) ?? null,
      kind: row.kind as Person["kind"],
      active: (row.active as number) === 1,
      competencyIds: parseJson(row.competency_ids_json as string),
    };
  }

  private mapCandidate(row: Record<string, unknown>): Candidate {
    return {
      id: row.id as string,
      name: row.name as string,
      email: row.email as string,
      roleId: row.role_id as string,
      stage: row.stage as Candidate["stage"],
    };
  }

  private mapInterview(row: Record<string, unknown>): Interview {
    return {
      id: row.id as string,
      candidateId: row.candidate_id as string,
      roleId: row.role_id as string,
      round: row.round as string,
      start: row.start_utc as string,
      end: row.end_utc as string,
      meetingLink: (row.meeting_link as string | null) ?? null,
      calendarEventId: (row.calendar_event_id as string | null) ?? null,
      status: row.status as Interview["status"],
      version: row.version as number,
    };
  }

  private mapAssignment(row: Record<string, unknown>): Assignment {
    return {
      id: row.id as string,
      interviewId: row.interview_id as string,
      personId: row.person_id as string,
      rsvp: row.rsvp as Assignment["rsvp"],
      focusCompetencyIds: parseJson(row.focus_competency_ids_json as string),
    };
  }

  private mapFeedback(row: Record<string, unknown>): Feedback {
    return {
      id: row.id as string,
      interviewId: row.interview_id as string,
      panelistId: row.panelist_id as string,
      rawText: row.raw_text as string,
      ratings: parseJson(row.ratings_json as string),
      strengths: parseJson(row.strengths_json as string),
      concerns: parseJson(row.concerns_json as string),
      recommendation: (row.recommendation as Feedback["recommendation"]) ?? null,
      explanation: (row.explanation as string | null) ?? null,
      flags: parseJson(row.flags_json as string),
      status: row.status as Feedback["status"],
      followUpRounds: row.follow_up_rounds as number,
      confirmedAt: (row.confirmed_at as string | null) ?? null,
      updatedAt: row.updated_at as string,
    };
  }

  private mapReminder(row: Record<string, unknown>): Reminder {
    return {
      id: row.id as string,
      uniqueKey: row.unique_key as string,
      interviewId: row.interview_id as string,
      personId: row.person_id as string,
      type: row.type as string,
      status: row.status as Reminder["status"],
      attempts: row.attempts as number,
      nextRetryAt: (row.next_retry_at as string | null) ?? null,
      lastError: (row.last_error as string | null) ?? null,
      updatedAt: row.updated_at as string,
    };
  }

  private mapApproval(row: Record<string, unknown>): Approval {
    return {
      id: row.id as string,
      idempotencyKey: row.idempotency_key as string,
      action: row.action as Approval["action"],
      interviewId: row.interview_id as string,
      interviewVersion: row.interview_version as number,
      proposedChanges: parseJson(row.proposed_changes_json as string),
      reason: row.reason as string,
      notifyTargets: parseJson(row.notify_targets_json as string),
      requestedBy: row.requested_by as string,
      status: row.status as Approval["status"],
      expiresAt: row.expires_at as string,
      decidedBy: (row.decided_by as string | null) ?? null,
      decidedAt: (row.decided_at as string | null) ?? null,
      executionError: (row.execution_error as string | null) ?? null,
      createdAt: row.created_at as string,
    };
  }

  async listRoles(): Promise<Role[]> {
    const rows = this.conn().prepare(`SELECT * FROM roles ORDER BY id`).all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRole(r));
  }

  async getRole(roleId: string): Promise<Role | null> {
    const row = this.conn().prepare(`SELECT * FROM roles WHERE id = ?`).get(roleId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRole(row) : null;
  }

  async listPeople(): Promise<Person[]> {
    const rows = this.conn().prepare(`SELECT * FROM people ORDER BY id`).all() as Record<string, unknown>[];
    return rows.map((r) => this.mapPerson(r));
  }

  async getPerson(personId: string): Promise<Person | null> {
    const row = this.conn().prepare(`SELECT * FROM people WHERE id = ?`).get(personId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapPerson(row) : null;
  }

  async getPersonBySlackId(slackId: string): Promise<Person | null> {
    const row = this.conn().prepare(`SELECT * FROM people WHERE slack_id = ?`).get(slackId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapPerson(row) : null;
  }

  async listCandidates(): Promise<Candidate[]> {
    const rows = this.conn().prepare(`SELECT * FROM candidates ORDER BY id`).all() as Record<string, unknown>[];
    return rows.map((r) => this.mapCandidate(r));
  }

  async getCandidate(candidateId: string): Promise<Candidate | null> {
    const row = this.conn().prepare(`SELECT * FROM candidates WHERE id = ?`).get(candidateId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapCandidate(row) : null;
  }

  async listInterviews(): Promise<Interview[]> {
    const rows = this.conn().prepare(`SELECT * FROM interviews ORDER BY start_utc, id`).all() as Record<string, unknown>[];
    return rows.map((r) => this.mapInterview(r));
  }

  async getInterview(interviewId: string): Promise<Interview | null> {
    const row = this.conn().prepare(`SELECT * FROM interviews WHERE id = ?`).get(interviewId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapInterview(row) : null;
  }

  async listAssignments(interviewId?: string): Promise<Assignment[]> {
    const rows = (
      interviewId
        ? this.conn().prepare(`SELECT * FROM assignments WHERE interview_id = ? ORDER BY id`).all(interviewId)
        : this.conn().prepare(`SELECT * FROM assignments ORDER BY id`).all()
    ) as Record<string, unknown>[];
    return rows.map((r) => this.mapAssignment(r));
  }

  async listFeedbacks(interviewId?: string): Promise<Feedback[]> {
    const rows = (
      interviewId
        ? this.conn().prepare(`SELECT * FROM feedback WHERE interview_id = ? ORDER BY id`).all(interviewId)
        : this.conn().prepare(`SELECT * FROM feedback ORDER BY id`).all()
    ) as Record<string, unknown>[];
    return rows.map((r) => this.mapFeedback(r));
  }

  async getFeedback(interviewId: string, panelistId: string): Promise<Feedback | null> {
    const row = this.conn()
      .prepare(`SELECT * FROM feedback WHERE interview_id = ? AND panelist_id = ?`)
      .get(interviewId, panelistId) as Record<string, unknown> | undefined;
    return row ? this.mapFeedback(row) : null;
  }

  async listReminders(interviewId?: string): Promise<Reminder[]> {
    const rows = (
      interviewId
        ? this.conn().prepare(`SELECT * FROM reminders WHERE interview_id = ? ORDER BY id`).all(interviewId)
        : this.conn().prepare(`SELECT * FROM reminders ORDER BY id`).all()
    ) as Record<string, unknown>[];
    return rows.map((r) => this.mapReminder(r));
  }

  async listApprovals(interviewId?: string): Promise<Approval[]> {
    const rows = (
      interviewId
        ? this.conn().prepare(`SELECT * FROM approvals WHERE interview_id = ? ORDER BY created_at`).all(interviewId)
        : this.conn().prepare(`SELECT * FROM approvals ORDER BY created_at`).all()
    ) as Record<string, unknown>[];
    return rows.map((r) => this.mapApproval(r));
  }

  async getApproval(approvalId: string): Promise<Approval | null> {
    const row = this.conn().prepare(`SELECT * FROM approvals WHERE id = ?`).get(approvalId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapApproval(row) : null;
  }

  async getApprovalByIdempotencyKey(idempotencyKey: string): Promise<Approval | null> {
    const row = this.conn()
      .prepare(`SELECT * FROM approvals WHERE idempotency_key = ?`)
      .get(idempotencyKey) as Record<string, unknown> | undefined;
    return row ? this.mapApproval(row) : null;
  }

  async listAuditLogs(target?: string): Promise<AuditLog[]> {
    const rows = (
      target
        ? this.conn().prepare(`SELECT * FROM audit_logs WHERE target = ? ORDER BY time, id`).all(target)
        : this.conn().prepare(`SELECT * FROM audit_logs ORDER BY time, id`).all()
    ) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r.id as string,
      actor: r.actor as string,
      action: r.action as string,
      target: r.target as string,
      before: r.before_json ? parseJson(r.before_json as string) : null,
      after: r.after_json ? parseJson(r.after_json as string) : null,
      time: r.time as string,
    }));
  }

  async getAlertState(dedupKey: string): Promise<AlertState | null> {
    const row = this.conn()
      .prepare(`SELECT * FROM alert_states WHERE dedup_key = ?`)
      .get(dedupKey) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      dedupKey: row.dedup_key as string,
      payloadHash: row.payload_hash as string,
      lastSentAt: row.last_sent_at as string,
    };
  }

  async respondToAssignment(params: {
    interviewId: string;
    personId: string;
    rsvp: RsvpStatus;
    actor: string;
    clock: Clock;
  }): Promise<{ interview: Interview; assignment: Assignment }> {
    return this.runImmediateTx((db) => {
      const ivRow = db.prepare(`SELECT * FROM interviews WHERE id = ?`).get(params.interviewId) as
        | Record<string, unknown>
        | undefined;
      if (!ivRow) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      const beforeInterview = this.mapInterview(ivRow);
      if (beforeInterview.status === "cancelled" || beforeInterview.status === "completed") {
        throw new DomainError(
          "INVARIANT_VIOLATION",
          `Cannot respond to assignment on ${beforeInterview.status} interview ${beforeInterview.id}.`,
        );
      }

      const asgRow = db
        .prepare(`SELECT * FROM assignments WHERE interview_id = ? AND person_id = ?`)
        .get(params.interviewId, params.personId) as Record<string, unknown> | undefined;
      if (!asgRow) {
        throw new DomainError(
          "NOT_FOUND",
          `Assignment for ${params.personId} on ${params.interviewId} not found.`,
        );
      }
      const beforeAsg = this.mapAssignment(asgRow);
      const afterAsg: Assignment = { ...beforeAsg, rsvp: params.rsvp };

      db.prepare(`UPDATE assignments SET rsvp = ? WHERE id = ?`).run(params.rsvp, beforeAsg.id);

      const allAsgs = (
        db.prepare(`SELECT * FROM assignments WHERE interview_id = ?`).all(params.interviewId) as Record<
          string,
          unknown
        >[]
      ).map((r) => this.mapAssignment(r));

      const nextStatus = deriveInterviewStatus(beforeInterview, allAsgs, params.clock);
      const nextVersion = beforeInterview.version + 1;
      db.prepare(`UPDATE interviews SET status = ?, version = ? WHERE id = ?`).run(
        nextStatus,
        nextVersion,
        beforeInterview.id,
      );

      const afterInterview: Interview = {
        ...beforeInterview,
        status: nextStatus,
        version: nextVersion,
      };

      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: "assignment.rsvp",
        target: `${beforeInterview.id}:${params.personId}`,
        before: { interview: beforeInterview, assignment: beforeAsg },
        after: { interview: afterInterview, assignment: afterAsg },
        time: params.clock.nowIso(),
      });

      return { interview: afterInterview, assignment: afterAsg };
    });
  }

  async syncTimeDrivenTransitions(params: {
    actor: string;
    clock: Clock;
  }): Promise<Interview[]> {
    return this.runImmediateTx((db) => {
      const ivRows = db.prepare(`SELECT * FROM interviews ORDER BY id`).all() as Record<
        string,
        unknown
      >[];
      const asgRows = db.prepare(`SELECT * FROM assignments`).all() as Record<string, unknown>[];
      const asgs = asgRows.map((r) => this.mapAssignment(r));
      const updated: Interview[] = [];

      for (const row of ivRows) {
        const before = this.mapInterview(row);
        if (before.status === "cancelled") continue;
        const derived = deriveInterviewStatus(before, asgs, params.clock);
        if (derived !== before.status) {
          const after: Interview = { ...before, status: derived, version: before.version + 1 };
          db.prepare(`UPDATE interviews SET status = ?, version = ? WHERE id = ?`).run(
            after.status,
            after.version,
            after.id,
          );
          this.insertAudit(db, {
            id: `audit-${randomUUID()}`,
            actor: params.actor,
            action: "interview.time_transition",
            target: after.id,
            before,
            after,
            time: params.clock.nowIso(),
          });
          updated.push(after);
        }
      }
      return updated;
    });
  }

  async upsertFeedback(params: {
    feedback: Feedback;
    actor: string;
    clock: Clock;
  }): Promise<Feedback> {
    return this.runImmediateTx((db) => {
      const existingRow = db
        .prepare(`SELECT * FROM feedback WHERE interview_id = ? AND panelist_id = ?`)
        .get(params.feedback.interviewId, params.feedback.panelistId) as
        | Record<string, unknown>
        | undefined;
      const before = existingRow ? this.mapFeedback(existingRow) : null;
      const persisted: Feedback = {
        ...params.feedback,
        id: before ? before.id : params.feedback.id,
        // Preserve original rawText once stored unless caller explicitly submits fresh rawText
        rawText: before ? before.rawText : params.feedback.rawText,
        updatedAt: params.clock.nowIso(),
      };

      if (before) {
        db.prepare(
          `UPDATE feedback
           SET ratings_json = ?, strengths_json = ?, concerns_json = ?, recommendation = ?, explanation = ?, flags_json = ?, status = ?, follow_up_rounds = ?, confirmed_at = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          JSON.stringify(persisted.ratings),
          JSON.stringify(persisted.strengths),
          JSON.stringify(persisted.concerns),
          persisted.recommendation,
          persisted.explanation ?? null,
          JSON.stringify(persisted.flags),
          persisted.status,
          persisted.followUpRounds,
          persisted.confirmedAt ?? null,
          persisted.updatedAt,
          persisted.id,
        );
      } else {
        db.prepare(
          `INSERT INTO feedback (id, interview_id, panelist_id, raw_text, ratings_json, strengths_json, concerns_json, recommendation, explanation, flags_json, status, follow_up_rounds, confirmed_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          persisted.id,
          persisted.interviewId,
          persisted.panelistId,
          persisted.rawText,
          JSON.stringify(persisted.ratings),
          JSON.stringify(persisted.strengths),
          JSON.stringify(persisted.concerns),
          persisted.recommendation,
          persisted.explanation ?? null,
          JSON.stringify(persisted.flags),
          persisted.status,
          persisted.followUpRounds,
          persisted.confirmedAt ?? null,
          persisted.updatedAt,
        );
      }

      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: before ? "feedback.updated" : "feedback.created",
        target: `${persisted.interviewId}:${persisted.panelistId}`,
        before,
        after: persisted,
        time: params.clock.nowIso(),
      });

      return persisted;
    });
  }

  async createApproval(params: {
    approval: Approval;
    actor: string;
    clock: Clock;
  }): Promise<Approval> {
    return this.runImmediateTx((db) => {
      const existing = db
        .prepare(`SELECT * FROM approvals WHERE idempotency_key = ?`)
        .get(params.approval.idempotencyKey) as Record<string, unknown> | undefined;
      if (existing) {
        return this.mapApproval(existing);
      }
      const ap = params.approval;
      db.prepare(
        `INSERT INTO approvals (id, idempotency_key, action, interview_id, interview_version, proposed_changes_json, reason, notify_targets_json, requested_by, status, expires_at, decided_by, decided_at, execution_error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        ap.id,
        ap.idempotencyKey,
        ap.action,
        ap.interviewId,
        ap.interviewVersion,
        JSON.stringify(ap.proposedChanges),
        ap.reason,
        JSON.stringify(ap.notifyTargets),
        ap.requestedBy,
        ap.status,
        ap.expiresAt,
        ap.decidedBy ?? null,
        ap.decidedAt ?? null,
        ap.executionError ?? null,
        ap.createdAt,
      );
      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: "approval.created",
        target: ap.id,
        before: null,
        after: ap,
        time: params.clock.nowIso(),
      });
      return ap;
    });
  }

  async decideAndClaimApproval(params: {
    approvalId: string;
    decision: "approve" | "reject";
    decidedBy: string;
    clock: Clock;
  }): Promise<{ approval: Approval; interview: Interview }> {
    const txResult = this.runImmediateTx<{
      terminalError?: DomainError;
      approval?: Approval;
      interview?: Interview;
    }>((db) => {
      const apRow = db.prepare(`SELECT * FROM approvals WHERE id = ?`).get(params.approvalId) as
        | Record<string, unknown>
        | undefined;
      if (!apRow) {
        throw new DomainError("NOT_FOUND", `Approval ${params.approvalId} not found.`);
      }
      const before = this.mapApproval(apRow);

      const ivRow = db.prepare(`SELECT * FROM interviews WHERE id = ?`).get(before.interviewId) as
        | Record<string, unknown>
        | undefined;
      if (!ivRow) {
        throw new DomainError("NOT_FOUND", `Interview ${before.interviewId} not found.`);
      }
      const interview = this.mapInterview(ivRow);

      if (params.decision === "reject") {
        if (before.status !== "pending") {
          throw new DomainError(
            "CONFLICT",
            `Approval ${before.id} cannot be rejected from state ${before.status}.`,
          );
        }
        const rejected: Approval = {
          ...before,
          status: "rejected",
          decidedBy: params.decidedBy,
          decidedAt: params.clock.nowIso(),
        };
        db.prepare(
          `UPDATE approvals SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'`,
        ).run("rejected", rejected.decidedBy ?? null, rejected.decidedAt ?? null, rejected.id);
        this.insertAudit(db, {
          id: `audit-${randomUUID()}`,
          actor: params.decidedBy,
          action: "approval.rejected",
          target: rejected.id,
          before,
          after: rejected,
          time: params.clock.nowIso(),
        });
        return { approval: rejected, interview };
      }

      // Check expiry & staleness and persist terminal status before throwing
      if (params.clock.nowMs() >= Date.parse(before.expiresAt) && before.status === "pending") {
        db.prepare(`UPDATE approvals SET status = 'expired' WHERE id = ?`).run(before.id);
        this.insertAudit(db, {
          id: `audit-${randomUUID()}`,
          actor: params.decidedBy,
          action: "approval.expired",
          target: before.id,
          before,
          after: { ...before, status: "expired" },
          time: params.clock.nowIso(),
        });
        return {
          terminalError: new DomainError(
            "EXPIRED",
            `Approval ${before.id} expired at ${before.expiresAt}.`,
          ),
        };
      }
      if (before.interviewVersion !== interview.version && before.status === "pending") {
        db.prepare(`UPDATE approvals SET status = 'stale' WHERE id = ?`).run(before.id);
        this.insertAudit(db, {
          id: `audit-${randomUUID()}`,
          actor: params.decidedBy,
          action: "approval.stale",
          target: before.id,
          before,
          after: { ...before, status: "stale" },
          time: params.clock.nowIso(),
        });
        return {
          terminalError: new DomainError(
            "STALE_VERSION",
            `Approval ${before.id} is stale (expected v${before.interviewVersion}, current v${interview.version}).`,
          ),
        };
      }

      assertApprovalExecutable({ approval: before, interview, clock: params.clock });

      const claim = db
        .prepare(
          `UPDATE approvals SET status = 'executing', decided_by = ?, decided_at = ?
           WHERE id = ? AND status IN ('pending', 'approved', 'failed_pending_retry')`,
        )
        .run(params.decidedBy, params.clock.nowIso(), before.id);

      if (claim.changes !== 1) {
        throw new DomainError("CONFLICT", `Approval ${before.id} was already claimed.`);
      }

      const executing: Approval = {
        ...before,
        status: "executing",
        decidedBy: params.decidedBy,
        decidedAt: params.clock.nowIso(),
      };
      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.decidedBy,
        action: "approval.executing",
        target: executing.id,
        before,
        after: executing,
        time: params.clock.nowIso(),
      });

      return { approval: executing, interview };
    });

    if (txResult.terminalError) {
      throw txResult.terminalError;
    }
    return { approval: txResult.approval!, interview: txResult.interview! };
  }

  async finalizeApprovalExecution(params: {
    approvalId: string;
    status: Extract<ApprovalStatus, "completed" | "failed_pending_retry">;
    executionError?: string | null;
    actor: string;
    clock: Clock;
  }): Promise<Approval> {
    return this.runImmediateTx((db) => {
      const row = db.prepare(`SELECT * FROM approvals WHERE id = ?`).get(params.approvalId) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        throw new DomainError("NOT_FOUND", `Approval ${params.approvalId} not found.`);
      }
      const before = this.mapApproval(row);
      const after: Approval = {
        ...before,
        status: params.status,
        executionError: params.executionError ?? null,
      };
      db.prepare(`UPDATE approvals SET status = ?, execution_error = ? WHERE id = ?`).run(
        after.status,
        after.executionError ?? null,
        after.id,
      );
      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: `approval.${params.status}`,
        target: after.id,
        before,
        after,
        time: params.clock.nowIso(),
      });
      return after;
    });
  }

  async applyPanelistSwap(params: {
    interviewId: string;
    expectedVersion: number;
    fromPersonId: string;
    toPersonId: string;
    actor: string;
    clock: Clock;
  }): Promise<{ interview: Interview; removedAssignment: Assignment; addedAssignment: Assignment }> {
    return this.runImmediateTx((db) => {
      const ivRow = db.prepare(`SELECT * FROM interviews WHERE id = ?`).get(params.interviewId) as
        | Record<string, unknown>
        | undefined;
      if (!ivRow) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      const beforeInterview = this.mapInterview(ivRow);
      if (beforeInterview.version !== params.expectedVersion) {
        throw new DomainError(
          "STALE_VERSION",
          `Interview ${beforeInterview.id} version mismatch: expected ${params.expectedVersion}, got ${beforeInterview.version}.`,
        );
      }

      const oldAsgRow = db
        .prepare(`SELECT * FROM assignments WHERE interview_id = ? AND person_id = ?`)
        .get(params.interviewId, params.fromPersonId) as Record<string, unknown> | undefined;
      if (!oldAsgRow) {
        throw new DomainError(
          "NOT_FOUND",
          `Assignment for ${params.fromPersonId} on ${params.interviewId} not found.`,
        );
      }
      const removedAssignment = this.mapAssignment(oldAsgRow);

      db.prepare(`DELETE FROM assignments WHERE id = ?`).run(removedAssignment.id);

      const addedAssignment: Assignment = {
        id: `asg-${randomUUID()}`,
        interviewId: params.interviewId,
        personId: params.toPersonId,
        rsvp: "pending",
        focusCompetencyIds: removedAssignment.focusCompetencyIds,
      };
      db.prepare(
        `INSERT INTO assignments (id, interview_id, person_id, rsvp, focus_competency_ids_json) VALUES (?, ?, ?, ?, ?)`,
      ).run(
        addedAssignment.id,
        addedAssignment.interviewId,
        addedAssignment.personId,
        addedAssignment.rsvp,
        JSON.stringify(addedAssignment.focusCompetencyIds),
      );

      const allAsgs = (
        db.prepare(`SELECT * FROM assignments WHERE interview_id = ?`).all(params.interviewId) as Record<
          string,
          unknown
        >[]
      ).map((r) => this.mapAssignment(r));
      const nextStatus = deriveInterviewStatus(beforeInterview, allAsgs, params.clock);
      const nextVersion = beforeInterview.version + 1;

      db.prepare(`UPDATE interviews SET status = ?, version = ? WHERE id = ?`).run(
        nextStatus,
        nextVersion,
        beforeInterview.id,
      );
      const afterInterview: Interview = {
        ...beforeInterview,
        status: nextStatus,
        version: nextVersion,
      };

      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: "interview.panelist_swapped",
        target: beforeInterview.id,
        before: { interview: beforeInterview, assignment: removedAssignment },
        after: { interview: afterInterview, assignment: addedAssignment },
        time: params.clock.nowIso(),
      });

      return { interview: afterInterview, removedAssignment, addedAssignment };
    });
  }

  async applyReschedule(params: {
    interviewId: string;
    expectedVersion: number;
    newStart: string;
    newEnd: string;
    newStatus?: InterviewStatus;
    calendarEventId?: string | null;
    meetingLink?: string | null;
    actor: string;
    clock: Clock;
  }): Promise<Interview> {
    return this.runImmediateTx((db) => {
      const ivRow = db.prepare(`SELECT * FROM interviews WHERE id = ?`).get(params.interviewId) as
        | Record<string, unknown>
        | undefined;
      if (!ivRow) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      const before = this.mapInterview(ivRow);
      if (before.version !== params.expectedVersion) {
        throw new DomainError(
          "STALE_VERSION",
          `Interview ${before.id} version mismatch: expected ${params.expectedVersion}, got ${before.version}.`,
        );
      }

      // Reset active assignees to pending on reschedule
      db.prepare(`UPDATE assignments SET rsvp = 'pending' WHERE interview_id = ? AND rsvp != 'declined'`).run(
        before.id,
      );

      const nextStatus = params.newStatus ?? "scheduled";
      const nextVersion = before.version + 1;
      const nextLink = params.meetingLink !== undefined ? params.meetingLink : before.meetingLink;
      const nextCalId =
        params.calendarEventId !== undefined ? params.calendarEventId : before.calendarEventId;

      db.prepare(
        `UPDATE interviews SET start_utc = ?, end_utc = ?, status = ?, version = ?, meeting_link = ?, calendar_event_id = ? WHERE id = ?`,
      ).run(
        params.newStart,
        params.newEnd,
        nextStatus,
        nextVersion,
        nextLink ?? null,
        nextCalId ?? null,
        before.id,
      );

      const after: Interview = {
        ...before,
        start: params.newStart,
        end: params.newEnd,
        status: nextStatus,
        version: nextVersion,
        meetingLink: nextLink ?? null,
        calendarEventId: nextCalId ?? null,
      };

      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: "interview.rescheduled",
        target: after.id,
        before,
        after,
        time: params.clock.nowIso(),
      });

      return after;
    });
  }

  async applyCancelInterview(params: {
    interviewId: string;
    expectedVersion: number;
    actor: string;
    clock: Clock;
  }): Promise<Interview> {
    return this.runImmediateTx((db) => {
      const ivRow = db.prepare(`SELECT * FROM interviews WHERE id = ?`).get(params.interviewId) as
        | Record<string, unknown>
        | undefined;
      if (!ivRow) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      const before = this.mapInterview(ivRow);
      if (before.version !== params.expectedVersion) {
        throw new DomainError(
          "STALE_VERSION",
          `Interview ${before.id} version mismatch: expected ${params.expectedVersion}, got ${before.version}.`,
        );
      }

      const after: Interview = {
        ...before,
        status: "cancelled",
        version: before.version + 1,
      };

      db.prepare(`UPDATE interviews SET status = 'cancelled', version = ? WHERE id = ?`).run(
        after.version,
        after.id,
      );
      db.prepare(
        `UPDATE reminders SET status = 'cancelled', updated_at = ? WHERE interview_id = ? AND status = 'queued'`,
      ).run(params.clock.nowIso(), after.id);

      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: "interview.cancelled",
        target: after.id,
        before,
        after,
        time: params.clock.nowIso(),
      });

      return after;
    });
  }

  async updateInterviewMeetingLink(params: {
    interviewId: string;
    expectedVersion: number;
    meetingLink: string;
    calendarEventId?: string | null;
    actor: string;
    clock: Clock;
  }): Promise<Interview> {
    return this.runImmediateTx((db) => {
      const ivRow = db.prepare(`SELECT * FROM interviews WHERE id = ?`).get(params.interviewId) as
        | Record<string, unknown>
        | undefined;
      if (!ivRow) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      const before = this.mapInterview(ivRow);
      if (before.version !== params.expectedVersion) {
        throw new DomainError(
          "STALE_VERSION",
          `Interview ${before.id} version mismatch.`,
        );
      }
      const after: Interview = {
        ...before,
        meetingLink: params.meetingLink,
        calendarEventId:
          params.calendarEventId !== undefined ? params.calendarEventId : before.calendarEventId,
        version: before.version + 1,
      };
      db.prepare(
        `UPDATE interviews SET meeting_link = ?, calendar_event_id = ?, version = ? WHERE id = ?`,
      ).run(after.meetingLink ?? null, after.calendarEventId ?? null, after.version, after.id);
      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: "interview.meeting_link_updated",
        target: after.id,
        before,
        after,
        time: params.clock.nowIso(),
      });
      return after;
    });
  }

  async upsertReminder(params: {
    reminder: Reminder;
    actor: string;
    clock: Clock;
  }): Promise<Reminder> {
    return this.runImmediateTx((db) => {
      const existing = db
        .prepare(`SELECT * FROM reminders WHERE unique_key = ?`)
        .get(params.reminder.uniqueKey) as Record<string, unknown> | undefined;
      const before = existing ? this.mapReminder(existing) : null;
      const persisted: Reminder = {
        ...params.reminder,
        id: before ? before.id : params.reminder.id,
        updatedAt: params.clock.nowIso(),
      };
      if (before) {
        db.prepare(
          `UPDATE reminders SET status = ?, attempts = ?, next_retry_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
        ).run(
          persisted.status,
          persisted.attempts,
          persisted.nextRetryAt ?? null,
          persisted.lastError ?? null,
          persisted.updatedAt,
          persisted.id,
        );
      } else {
        db.prepare(
          `INSERT INTO reminders (id, unique_key, interview_id, person_id, type, status, attempts, next_retry_at, last_error, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          persisted.id,
          persisted.uniqueKey,
          persisted.interviewId,
          persisted.personId,
          persisted.type,
          persisted.status,
          persisted.attempts,
          persisted.nextRetryAt ?? null,
          persisted.lastError ?? null,
          persisted.updatedAt,
        );
      }
      this.insertAudit(db, {
        id: `audit-${randomUUID()}`,
        actor: params.actor,
        action: before ? "reminder.updated" : "reminder.created",
        target: persisted.uniqueKey,
        before,
        after: persisted,
        time: params.clock.nowIso(),
      });
      return persisted;
    });
  }

  async cancelQueuedRemindersForInterview(params: {
    interviewId: string;
    actor: string;
    clock: Clock;
  }): Promise<number> {
    return this.runImmediateTx((db) => {
      const res = db
        .prepare(
          `UPDATE reminders SET status = 'cancelled', updated_at = ? WHERE interview_id = ? AND status = 'queued'`,
        )
        .run(params.clock.nowIso(), params.interviewId);
      const count = Number(res.changes ?? 0);
      if (count > 0) {
        this.insertAudit(db, {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: "reminder.cancelled_for_interview",
          target: params.interviewId,
          before: { queuedCount: count },
          after: { status: "cancelled" },
          time: params.clock.nowIso(),
        });
      }
      return count;
    });
  }

  async upsertAlertState(state: AlertState): Promise<void> {
    this.conn()
      .prepare(
        `INSERT INTO alert_states (dedup_key, payload_hash, last_sent_at)
         VALUES (?, ?, ?)
         ON CONFLICT(dedup_key) DO UPDATE SET payload_hash = excluded.payload_hash, last_sent_at = excluded.last_sent_at`,
      )
      .run(state.dedupKey, state.payloadHash, state.lastSentAt);
  }

  async appendAuditLog(entry: AuditLog): Promise<void> {
    this.insertAudit(this.conn(), entry);
  }
}

