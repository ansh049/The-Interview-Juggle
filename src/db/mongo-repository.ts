import { randomUUID } from "node:crypto";
import { MongoClient, type ClientSession, type Collection, type Db, type Document } from "mongodb";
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

function stripMongoId<T>(doc: (T & { _id?: unknown }) | null): T | null {
  if (!doc) return null;
  const { _id: _ignored, ...rest } = doc;
  return rest as T;
}

function stripMongoIds<T>(docs: Array<T & { _id?: unknown }>): T[] {
  return docs.map((d) => {
    const { _id: _ignored, ...rest } = d;
    return rest as T;
  });
}

export class MongoRepository implements Repository {
  private readonly uri: string;
  private readonly dbName: string;
  private client: MongoClient | null = null;
  private db: Db | null = null;

  constructor(
    uri: string = process.env.MONGODB_URI ?? "",
    dbName: string = process.env.MONGODB_DB_NAME ?? "interview_juggle",
  ) {
    if (!uri.trim()) {
      throw new DomainError(
        "INTEGRATION_ERROR",
        "DB_ADAPTER=mongodb requires MONGODB_URI to be configured.",
      );
    }
    this.uri = uri;
    this.dbName = dbName;
  }

  private database(): Db {
    if (!this.db) {
      throw new Error("MongoRepository not initialized. Call init() first.");
    }
    return this.db;
  }

  private col<T extends Document>(name: string): Collection<T> {
    return this.database().collection<T>(name);
  }

  async init(): Promise<void> {
    if (this.db) return;
    const client = new MongoClient(this.uri, {
      serverSelectionTimeoutMS: 10_000,
    });
    await client.connect();
    this.client = client;
    this.db = client.db(this.dbName);

    await Promise.all([
      this.col("roles").createIndex({ id: 1 }, { unique: true }),
      this.col("people").createIndex({ id: 1 }, { unique: true }),
      this.col("people").createIndex({ email: 1 }, { unique: true }),
      this.col("people").createIndex({ slackId: 1 }, { unique: true, sparse: true }),
      this.col("candidates").createIndex({ id: 1 }, { unique: true }),
      this.col("interviews").createIndex({ id: 1 }, { unique: true }),
      this.col("assignments").createIndex({ id: 1 }, { unique: true }),
      this.col("assignments").createIndex({ interviewId: 1, personId: 1 }, { unique: true }),
      this.col("feedback").createIndex({ id: 1 }, { unique: true }),
      this.col("feedback").createIndex({ interviewId: 1, panelistId: 1 }, { unique: true }),
      this.col("reminders").createIndex({ id: 1 }, { unique: true }),
      this.col("reminders").createIndex({ uniqueKey: 1 }, { unique: true }),
      this.col("approvals").createIndex({ id: 1 }, { unique: true }),
      this.col("approvals").createIndex({ idempotencyKey: 1 }, { unique: true }),
      this.col("audit_logs").createIndex({ id: 1 }, { unique: true }),
      this.col("alert_states").createIndex({ dedupKey: 1 }, { unique: true }),
    ]);
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.db = null;
    }
  }

  /**
   * Executes operations inside a MongoDB session transaction when supported by the
   * deployment (Atlas / replica set). If running on a standalone mongod without
   * replica-set transactions, falls back to sequential execution while relying on
   * atomic `findOneAndUpdate` preconditions (`version`, `status`).
   */
  private async runTx<T>(fn: (session?: ClientSession) => Promise<T>): Promise<T> {
    if (!this.client) {
      throw new Error("MongoRepository not initialized. Call init() first.");
    }
    const session = this.client.startSession();
    try {
      let result!: T;
      try {
        await session.withTransaction(async () => {
          result = await fn(session);
        });
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes("Transaction numbers are only allowed on a replica set") ||
          msg.includes("Sessions are not supported")
        ) {
          return await fn(undefined);
        }
        throw err;
      }
    } finally {
      await session.endSession();
    }
  }

  async resetWithSeed(seed: SeedPayload): Promise<void> {
    await Promise.all([
      this.col("alert_states").deleteMany({}),
      this.col("audit_logs").deleteMany({}),
      this.col("approvals").deleteMany({}),
      this.col("reminders").deleteMany({}),
      this.col("feedback").deleteMany({}),
      this.col("assignments").deleteMany({}),
      this.col("interviews").deleteMany({}),
      this.col("candidates").deleteMany({}),
      this.col("people").deleteMany({}),
      this.col("roles").deleteMany({}),
    ]);

    if (seed.roles.length > 0) await this.col<Role>("roles").insertMany([...seed.roles]);
    if (seed.people.length > 0) {
      const normalizedPeople = seed.people.map((p) => {
        const copy: Record<string, unknown> = { ...p };
        if (copy.slackId === null || copy.slackId === undefined) {
          delete copy.slackId;
        }
        return copy;
      });
      await this.col("people").insertMany(normalizedPeople);
    }
    if (seed.candidates.length > 0) {
      await this.col<Candidate>("candidates").insertMany([...seed.candidates]);
    }
    if (seed.interviews.length > 0) {
      await this.col<Interview>("interviews").insertMany([...seed.interviews]);
    }
    if (seed.assignments.length > 0) {
      await this.col<Assignment>("assignments").insertMany([...seed.assignments]);
    }
    if (seed.feedbacks.length > 0) {
      await this.col<Feedback>("feedback").insertMany([...seed.feedbacks]);
    }
    if (seed.reminders.length > 0) {
      await this.col<Reminder>("reminders").insertMany([...seed.reminders]);
    }
    if (seed.approvals.length > 0) {
      await this.col<Approval>("approvals").insertMany([...seed.approvals]);
    }
    if (seed.auditLogs.length > 0) {
      await this.col<AuditLog>("audit_logs").insertMany([...seed.auditLogs]);
    }
  }

  async listRoles(): Promise<Role[]> {
    return stripMongoIds(await this.col<Role>("roles").find({}).sort({ id: 1 }).toArray());
  }

  async getRole(roleId: string): Promise<Role | null> {
    return stripMongoId(await this.col<Role>("roles").findOne({ id: roleId }));
  }

  async listPeople(): Promise<Person[]> {
    const docs = stripMongoIds(await this.col<Person>("people").find({}).sort({ id: 1 }).toArray());
    return docs.map((p) => ({ ...p, slackId: p.slackId ?? null }));
  }

  async getPerson(personId: string): Promise<Person | null> {
    const doc = stripMongoId(await this.col<Person>("people").findOne({ id: personId }));
    return doc ? { ...doc, slackId: doc.slackId ?? null } : null;
  }

  async getPersonBySlackId(slackId: string): Promise<Person | null> {
    const doc = stripMongoId(await this.col<Person>("people").findOne({ slackId }));
    return doc ? { ...doc, slackId: doc.slackId ?? null } : null;
  }

  async listCandidates(): Promise<Candidate[]> {
    return stripMongoIds(await this.col<Candidate>("candidates").find({}).sort({ id: 1 }).toArray());
  }

  async getCandidate(candidateId: string): Promise<Candidate | null> {
    return stripMongoId(await this.col<Candidate>("candidates").findOne({ id: candidateId }));
  }

  async listInterviews(): Promise<Interview[]> {
    return stripMongoIds(
      await this.col<Interview>("interviews").find({}).sort({ start: 1, id: 1 }).toArray(),
    );
  }

  async getInterview(interviewId: string): Promise<Interview | null> {
    return stripMongoId(await this.col<Interview>("interviews").findOne({ id: interviewId }));
  }

  async listAssignments(interviewId?: string): Promise<Assignment[]> {
    const filter = interviewId ? { interviewId } : {};
    return stripMongoIds(await this.col<Assignment>("assignments").find(filter).sort({ id: 1 }).toArray());
  }

  async listFeedbacks(interviewId?: string): Promise<Feedback[]> {
    const filter = interviewId ? { interviewId } : {};
    return stripMongoIds(await this.col<Feedback>("feedback").find(filter).sort({ id: 1 }).toArray());
  }

  async getFeedback(interviewId: string, panelistId: string): Promise<Feedback | null> {
    return stripMongoId(
      await this.col<Feedback>("feedback").findOne({ interviewId, panelistId }),
    );
  }

  async listReminders(interviewId?: string): Promise<Reminder[]> {
    const filter = interviewId ? { interviewId } : {};
    return stripMongoIds(await this.col<Reminder>("reminders").find(filter).sort({ id: 1 }).toArray());
  }

  async listApprovals(interviewId?: string): Promise<Approval[]> {
    const filter = interviewId ? { interviewId } : {};
    return stripMongoIds(
      await this.col<Approval>("approvals").find(filter).sort({ createdAt: 1 }).toArray(),
    );
  }

  async getApproval(approvalId: string): Promise<Approval | null> {
    return stripMongoId(await this.col<Approval>("approvals").findOne({ id: approvalId }));
  }

  async getApprovalByIdempotencyKey(idempotencyKey: string): Promise<Approval | null> {
    return stripMongoId(
      await this.col<Approval>("approvals").findOne({ idempotencyKey }),
    );
  }

  async listAuditLogs(target?: string): Promise<AuditLog[]> {
    const filter = target ? { target } : {};
    return stripMongoIds(
      await this.col<AuditLog>("audit_logs").find(filter).sort({ time: 1, id: 1 }).toArray(),
    );
  }

  async getAlertState(dedupKey: string): Promise<AlertState | null> {
    return stripMongoId(await this.col<AlertState>("alert_states").findOne({ dedupKey }));
  }

  async respondToAssignment(params: {
    interviewId: string;
    personId: string;
    rsvp: RsvpStatus;
    actor: string;
    clock: Clock;
  }): Promise<{ interview: Interview; assignment: Assignment }> {
    return this.runTx(async (session) => {
      const beforeInterview = stripMongoId(
        await this.col<Interview>("interviews").findOne({ id: params.interviewId }, { session }),
      );
      if (!beforeInterview) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      if (beforeInterview.status === "cancelled" || beforeInterview.status === "completed") {
        throw new DomainError(
          "INVARIANT_VIOLATION",
          `Cannot respond to assignment on ${beforeInterview.status} interview ${beforeInterview.id}.`,
        );
      }

      const beforeAsg = stripMongoId(
        await this.col<Assignment>("assignments").findOne(
          { interviewId: params.interviewId, personId: params.personId },
          { session },
        ),
      );
      if (!beforeAsg) {
        throw new DomainError(
          "NOT_FOUND",
          `Assignment for ${params.personId} on ${params.interviewId} not found.`,
        );
      }

      const afterAsg: Assignment = { ...beforeAsg, rsvp: params.rsvp };
      await this.col<Assignment>("assignments").updateOne(
        { id: beforeAsg.id },
        { $set: { rsvp: params.rsvp } },
        { session },
      );

      const allAsgs = stripMongoIds(
        await this.col<Assignment>("assignments")
          .find({ interviewId: params.interviewId }, { session })
          .toArray(),
      );
      const nextStatus = deriveInterviewStatus(beforeInterview, allAsgs, params.clock);
      const nextVersion = beforeInterview.version + 1;

      const updatedIv = stripMongoId(
        await this.col<Interview>("interviews").findOneAndUpdate(
          { id: beforeInterview.id, version: beforeInterview.version },
          { $set: { status: nextStatus, version: nextVersion } },
          { returnDocument: "after", session },
        ),
      );
      if (!updatedIv) {
        throw new DomainError("STALE_VERSION", `Concurrent update on ${beforeInterview.id}.`);
      }

      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: "assignment.rsvp",
          target: `${beforeInterview.id}:${params.personId}`,
          before: { interview: beforeInterview, assignment: beforeAsg },
          after: { interview: updatedIv, assignment: afterAsg },
          time: params.clock.nowIso(),
        },
        { session },
      );

      return { interview: updatedIv, assignment: afterAsg };
    });
  }

  async syncTimeDrivenTransitions(params: {
    actor: string;
    clock: Clock;
  }): Promise<Interview[]> {
    return this.runTx(async (session) => {
      const ivs = stripMongoIds(
        await this.col<Interview>("interviews").find({}, { session }).sort({ id: 1 }).toArray(),
      );
      const asgs = stripMongoIds(
        await this.col<Assignment>("assignments").find({}, { session }).toArray(),
      );
      const updated: Interview[] = [];

      for (const before of ivs) {
        if (before.status === "cancelled") continue;
        const derived = deriveInterviewStatus(before, asgs, params.clock);
        if (derived !== before.status) {
          const after = stripMongoId(
            await this.col<Interview>("interviews").findOneAndUpdate(
              { id: before.id, version: before.version },
              { $set: { status: derived, version: before.version + 1 } },
              { returnDocument: "after", session },
            ),
          );
          if (after) {
            await this.col<AuditLog>("audit_logs").insertOne(
              {
                id: `audit-${randomUUID()}`,
                actor: params.actor,
                action: "interview.time_transition",
                target: after.id,
                before,
                after,
                time: params.clock.nowIso(),
              },
              { session },
            );
            updated.push(after);
          }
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
    return this.runTx(async (session) => {
      const before = stripMongoId(
        await this.col<Feedback>("feedback").findOne(
          { interviewId: params.feedback.interviewId, panelistId: params.feedback.panelistId },
          { session },
        ),
      );
      const persisted: Feedback = {
        ...params.feedback,
        id: before ? before.id : params.feedback.id,
        rawText: before ? before.rawText : params.feedback.rawText,
        updatedAt: params.clock.nowIso(),
      };

      if (before) {
        await this.col<Feedback>("feedback").replaceOne({ id: before.id }, persisted, { session });
      } else {
        await this.col<Feedback>("feedback").insertOne(persisted, { session });
      }

      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: before ? "feedback.updated" : "feedback.created",
          target: `${persisted.interviewId}:${persisted.panelistId}`,
          before,
          after: persisted,
          time: params.clock.nowIso(),
        },
        { session },
      );

      return persisted;
    });
  }

  async createApproval(params: {
    approval: Approval;
    actor: string;
    clock: Clock;
  }): Promise<Approval> {
    return this.runTx(async (session) => {
      const existing = stripMongoId(
        await this.col<Approval>("approvals").findOne(
          { idempotencyKey: params.approval.idempotencyKey },
          { session },
        ),
      );
      if (existing) return existing;

      await this.col<Approval>("approvals").insertOne(params.approval, { session });
      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: "approval.created",
          target: params.approval.id,
          before: null,
          after: params.approval,
          time: params.clock.nowIso(),
        },
        { session },
      );
      return params.approval;
    });
  }

  async decideAndClaimApproval(params: {
    approvalId: string;
    decision: "approve" | "reject";
    decidedBy: string;
    clock: Clock;
  }): Promise<{ approval: Approval; interview: Interview }> {
    const txResult = await this.runTx<{
      terminalError?: DomainError;
      approval?: Approval;
      interview?: Interview;
    }>(async (session) => {
      const before = stripMongoId(
        await this.col<Approval>("approvals").findOne({ id: params.approvalId }, { session }),
      );
      if (!before) {
        throw new DomainError("NOT_FOUND", `Approval ${params.approvalId} not found.`);
      }
      const interview = stripMongoId(
        await this.col<Interview>("interviews").findOne({ id: before.interviewId }, { session }),
      );
      if (!interview) {
        throw new DomainError("NOT_FOUND", `Interview ${before.interviewId} not found.`);
      }

      if (params.decision === "reject") {
        const rejected = stripMongoId(
          await this.col<Approval>("approvals").findOneAndUpdate(
            { id: before.id, status: "pending" },
            {
              $set: {
                status: "rejected",
                decidedBy: params.decidedBy,
                decidedAt: params.clock.nowIso(),
              },
            },
            { returnDocument: "after", session },
          ),
        );
        if (!rejected) {
          throw new DomainError(
            "CONFLICT",
            `Approval ${before.id} cannot be rejected from state ${before.status}.`,
          );
        }
        await this.col<AuditLog>("audit_logs").insertOne(
          {
            id: `audit-${randomUUID()}`,
            actor: params.decidedBy,
            action: "approval.rejected",
            target: rejected.id,
            before,
            after: rejected,
            time: params.clock.nowIso(),
          },
          { session },
        );
        return { approval: rejected, interview };
      }

      if (params.clock.nowMs() >= Date.parse(before.expiresAt) && before.status === "pending") {
        await this.col<Approval>("approvals").updateOne(
          { id: before.id },
          { $set: { status: "expired" } },
          { session },
        );
        return {
          terminalError: new DomainError(
            "EXPIRED",
            `Approval ${before.id} expired at ${before.expiresAt}.`,
          ),
        };
      }
      if (before.interviewVersion !== interview.version && before.status === "pending") {
        await this.col<Approval>("approvals").updateOne(
          { id: before.id },
          { $set: { status: "stale" } },
          { session },
        );
        return {
          terminalError: new DomainError(
            "STALE_VERSION",
            `Approval ${before.id} is stale (expected v${before.interviewVersion}, current v${interview.version}).`,
          ),
        };
      }

      assertApprovalExecutable({ approval: before, interview, clock: params.clock });

      const executing = stripMongoId(
        await this.col<Approval>("approvals").findOneAndUpdate(
          { id: before.id, status: { $in: ["pending", "approved", "failed_pending_retry"] } },
          {
            $set: {
              status: "executing",
              decidedBy: params.decidedBy,
              decidedAt: params.clock.nowIso(),
            },
          },
          { returnDocument: "after", session },
        ),
      );
      if (!executing) {
        throw new DomainError("CONFLICT", `Approval ${before.id} was already claimed.`);
      }

      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.decidedBy,
          action: "approval.executing",
          target: executing.id,
          before,
          after: executing,
          time: params.clock.nowIso(),
        },
        { session },
      );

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
    return this.runTx(async (session) => {
      const before = stripMongoId(
        await this.col<Approval>("approvals").findOne({ id: params.approvalId }, { session }),
      );
      if (!before) {
        throw new DomainError("NOT_FOUND", `Approval ${params.approvalId} not found.`);
      }
      const after = stripMongoId(
        await this.col<Approval>("approvals").findOneAndUpdate(
          { id: params.approvalId },
          {
            $set: {
              status: params.status,
              executionError: params.executionError ?? null,
            },
          },
          { returnDocument: "after", session },
        ),
      );
      if (!after) {
        throw new DomainError("NOT_FOUND", `Approval ${params.approvalId} not found.`);
      }
      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: `approval.${params.status}`,
          target: after.id,
          before,
          after,
          time: params.clock.nowIso(),
        },
        { session },
      );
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
    return this.runTx(async (session) => {
      const beforeInterview = stripMongoId(
        await this.col<Interview>("interviews").findOne({ id: params.interviewId }, { session }),
      );
      if (!beforeInterview) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      if (beforeInterview.version !== params.expectedVersion) {
        throw new DomainError(
          "STALE_VERSION",
          `Interview ${beforeInterview.id} version mismatch: expected ${params.expectedVersion}, got ${beforeInterview.version}.`,
        );
      }

      const removedAssignment = stripMongoId(
        await this.col<Assignment>("assignments").findOneAndDelete(
          { interviewId: params.interviewId, personId: params.fromPersonId },
          { session },
        ),
      );
      if (!removedAssignment) {
        throw new DomainError(
          "NOT_FOUND",
          `Assignment for ${params.fromPersonId} on ${params.interviewId} not found.`,
        );
      }

      const addedAssignment: Assignment = {
        id: `asg-${randomUUID()}`,
        interviewId: params.interviewId,
        personId: params.toPersonId,
        rsvp: "pending",
        focusCompetencyIds: removedAssignment.focusCompetencyIds,
      };
      await this.col<Assignment>("assignments").insertOne(addedAssignment, { session });

      const allAsgs = stripMongoIds(
        await this.col<Assignment>("assignments")
          .find({ interviewId: params.interviewId }, { session })
          .toArray(),
      );
      const nextStatus = deriveInterviewStatus(beforeInterview, allAsgs, params.clock);
      const nextVersion = beforeInterview.version + 1;

      const afterInterview = stripMongoId(
        await this.col<Interview>("interviews").findOneAndUpdate(
          { id: beforeInterview.id, version: params.expectedVersion },
          { $set: { status: nextStatus, version: nextVersion } },
          { returnDocument: "after", session },
        ),
      );
      if (!afterInterview) {
        throw new DomainError("STALE_VERSION", `Concurrent update on ${beforeInterview.id}.`);
      }

      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: "interview.panelist_swapped",
          target: beforeInterview.id,
          before: { interview: beforeInterview, assignment: removedAssignment },
          after: { interview: afterInterview, assignment: addedAssignment },
          time: params.clock.nowIso(),
        },
        { session },
      );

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
    return this.runTx(async (session) => {
      const before = stripMongoId(
        await this.col<Interview>("interviews").findOne({ id: params.interviewId }, { session }),
      );
      if (!before) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      if (before.version !== params.expectedVersion) {
        throw new DomainError(
          "STALE_VERSION",
          `Interview ${before.id} version mismatch: expected ${params.expectedVersion}, got ${before.version}.`,
        );
      }

      await this.col<Assignment>("assignments").updateMany(
        { interviewId: before.id, rsvp: { $ne: "declined" } },
        { $set: { rsvp: "pending" } },
        { session },
      );

      const nextStatus = params.newStatus ?? "scheduled";
      const nextVersion = before.version + 1;
      const nextLink = params.meetingLink !== undefined ? params.meetingLink : before.meetingLink;
      const nextCalId =
        params.calendarEventId !== undefined ? params.calendarEventId : before.calendarEventId;

      const after = stripMongoId(
        await this.col<Interview>("interviews").findOneAndUpdate(
          { id: before.id, version: params.expectedVersion },
          {
            $set: {
              start: params.newStart,
              end: params.newEnd,
              status: nextStatus,
              version: nextVersion,
              meetingLink: nextLink ?? null,
              calendarEventId: nextCalId ?? null,
            },
          },
          { returnDocument: "after", session },
        ),
      );
      if (!after) {
        throw new DomainError("STALE_VERSION", `Concurrent update on ${before.id}.`);
      }

      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: "interview.rescheduled",
          target: after.id,
          before,
          after,
          time: params.clock.nowIso(),
        },
        { session },
      );
      return after;
    });
  }

  async applyCancelInterview(params: {
    interviewId: string;
    expectedVersion: number;
    actor: string;
    clock: Clock;
  }): Promise<Interview> {
    return this.runTx(async (session) => {
      const before = stripMongoId(
        await this.col<Interview>("interviews").findOne({ id: params.interviewId }, { session }),
      );
      if (!before) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      const after = stripMongoId(
        await this.col<Interview>("interviews").findOneAndUpdate(
          { id: before.id, version: params.expectedVersion },
          { $set: { status: "cancelled", version: before.version + 1 } },
          { returnDocument: "after", session },
        ),
      );
      if (!after) {
        throw new DomainError(
          "STALE_VERSION",
          `Interview ${before.id} version mismatch: expected ${params.expectedVersion}, got ${before.version}.`,
        );
      }

      await this.col<Reminder>("reminders").updateMany(
        { interviewId: after.id, status: "queued" },
        { $set: { status: "cancelled", updatedAt: params.clock.nowIso() } },
        { session },
      );

      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: "interview.cancelled",
          target: after.id,
          before,
          after,
          time: params.clock.nowIso(),
        },
        { session },
      );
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
    return this.runTx(async (session) => {
      const before = stripMongoId(
        await this.col<Interview>("interviews").findOne({ id: params.interviewId }, { session }),
      );
      if (!before) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      const after = stripMongoId(
        await this.col<Interview>("interviews").findOneAndUpdate(
          { id: before.id, version: params.expectedVersion },
          {
            $set: {
              meetingLink: params.meetingLink,
              calendarEventId:
                params.calendarEventId !== undefined
                  ? params.calendarEventId
                  : (before.calendarEventId ?? null),
              version: before.version + 1,
            },
          },
          { returnDocument: "after", session },
        ),
      );
      if (!after) {
        throw new DomainError("STALE_VERSION", `Interview ${before.id} version mismatch.`);
      }

      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: "interview.meeting_link_updated",
          target: after.id,
          before,
          after,
          time: params.clock.nowIso(),
        },
        { session },
      );
      return after;
    });
  }

  async upsertReminder(params: {
    reminder: Reminder;
    actor: string;
    clock: Clock;
  }): Promise<Reminder> {
    return this.runTx(async (session) => {
      const before = stripMongoId(
        await this.col<Reminder>("reminders").findOne(
          { uniqueKey: params.reminder.uniqueKey },
          { session },
        ),
      );
      const persisted: Reminder = {
        ...params.reminder,
        id: before ? before.id : params.reminder.id,
        updatedAt: params.clock.nowIso(),
      };
      if (before) {
        await this.col<Reminder>("reminders").replaceOne({ id: before.id }, persisted, { session });
      } else {
        await this.col<Reminder>("reminders").insertOne(persisted, { session });
      }
      await this.col<AuditLog>("audit_logs").insertOne(
        {
          id: `audit-${randomUUID()}`,
          actor: params.actor,
          action: before ? "reminder.updated" : "reminder.created",
          target: persisted.uniqueKey,
          before,
          after: persisted,
          time: params.clock.nowIso(),
        },
        { session },
      );
      return persisted;
    });
  }

  async cancelQueuedRemindersForInterview(params: {
    interviewId: string;
    actor: string;
    clock: Clock;
  }): Promise<number> {
    return this.runTx(async (session) => {
      const res = await this.col<Reminder>("reminders").updateMany(
        { interviewId: params.interviewId, status: "queued" },
        { $set: { status: "cancelled", updatedAt: params.clock.nowIso() } },
        { session },
      );
      if (res.modifiedCount > 0) {
        await this.col<AuditLog>("audit_logs").insertOne(
          {
            id: `audit-${randomUUID()}`,
            actor: params.actor,
            action: "reminder.cancelled_for_interview",
            target: params.interviewId,
            before: { queuedCount: res.modifiedCount },
            after: { status: "cancelled" },
            time: params.clock.nowIso(),
          },
          { session },
        );
      }
      return res.modifiedCount;
    });
  }

  async upsertAlertState(state: AlertState): Promise<void> {
    await this.col<AlertState>("alert_states").updateOne(
      { dedupKey: state.dedupKey },
      { $set: state },
      { upsert: true },
    );
  }

  async appendAuditLog(entry: AuditLog): Promise<void> {
    await this.col<AuditLog>("audit_logs").insertOne(entry);
  }
}
