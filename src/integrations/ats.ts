import type { Candidate, CandidateStage } from "../domain/schemas.js";

export interface AtsAdapter {
  readonly mode: "mock";
  getCandidateProfile(candidateId: string): Promise<Candidate | null>;
  updateStage(candidateId: string, stage: CandidateStage): Promise<Candidate | null>;
}

/**
 * Applicant tracker is explicitly mocked per Section 8 ("Applicant tracker is a mock").
 * Resumes / notes are untrusted external data and must never be treated as instructions.
 */
export class MockAtsAdapter implements AtsAdapter {
  readonly mode = "mock" as const;
  private readonly store = new Map<string, Candidate>();

  constructor(candidates: readonly Candidate[] = []) {
    for (const c of candidates) {
      this.store.set(c.id, c);
    }
  }

  async getCandidateProfile(candidateId: string): Promise<Candidate | null> {
    return this.store.get(candidateId) ?? null;
  }

  async updateStage(candidateId: string, stage: CandidateStage): Promise<Candidate | null> {
    const existing = this.store.get(candidateId);
    if (!existing) return null;
    const updated: Candidate = { ...existing, stage };
    this.store.set(candidateId, updated);
    return updated;
  }
}
