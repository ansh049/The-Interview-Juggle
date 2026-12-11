import { DEFAULT_DEMO_CLOCK_ISO, FixedClock, type Clock } from "../clock.js";
import type { SeedPayload } from "../db/repository.js";
import type {
  Assignment,
  Candidate,
  Feedback,
  Interview,
  Person,
  Reminder,
  Role,
} from "../domain/schemas.js";

function istAnchorDate(clock: Clock): Date {
  // Shift to IST calendar date
  const istMs = clock.nowMs() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs);
}

/**
 * Computes a UTC ISO timestamp relative to the Monday 00:00 IST of the week
 * containing `clock` (`dayOffset`: 0=Mon .. 6=Sun, `hourIst`: 0-23, `minuteIst`: 0-59).
 */
function weekSlotUtc(
  clock: Clock,
  dayOffset: number,
  hourIst: number,
  minuteIst = 0,
): string {
  const istNow = istAnchorDate(clock);
  const dow = istNow.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const monMidnightIstMs = Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate() + diffToMon,
    0,
    0,
    0,
    0,
  );
  const targetIstMs =
    monMidnightIstMs +
    dayOffset * 24 * 60 * 60 * 1000 +
    hourIst * 60 * 60 * 1000 +
    minuteIst * 60 * 1000;
  return new Date(targetIstMs - 5.5 * 60 * 60 * 1000).toISOString();
}

export function buildSeedFixture(clock: Clock = new FixedClock(DEFAULT_DEMO_CLOCK_ISO)): SeedPayload {
  const roles: Role[] = [
    {
      id: "role-backend",
      title: "Senior Backend Engineer",
      hiringManagerId: "hm-1",
      competencies: [
        { id: "comp-sys-design", name: "System Design", description: "Distributed systems architecture and trade-offs" },
        { id: "comp-coding", name: "Algorithms & Coding", description: "Clean, bug-free TypeScript/Go implementation" },
        { id: "comp-debugging", name: "Production Debugging", description: "Root-cause analysis and incident triage" },
      ],
    },
    {
      id: "role-frontend",
      title: "Staff Frontend Engineer",
      hiringManagerId: "hm-2",
      competencies: [
        { id: "comp-ui-arch", name: "UI Architecture", description: "Component design, state, and rendering performance" },
        { id: "comp-coding", name: "Algorithms & Coding", description: "Clean TypeScript implementation" },
        { id: "comp-accessibility", name: "Accessibility & UX", description: "WCAG, keyboard nav, and semantic DOM" },
      ],
    },
    {
      id: "role-platform",
      title: "Platform Security Engineer",
      hiringManagerId: "hm-3",
      competencies: [
        { id: "comp-k8s", name: "Cloud & Kubernetes", description: "Cluster isolation, networking, and IaC" },
        { id: "comp-sec-cryptography", name: "Applied Cryptography", description: "Key management, TLS, and token signing" },
        { id: "comp-debugging", name: "Production Debugging", description: "Kernel, network, and telemetry triage" },
      ],
    },
  ];

  const people: Person[] = [
    // 1 Coordinator
    {
      id: "coord-1",
      name: "Ansh Verma",
      email: "ansh.coordinator@example.test",
      slackId: "U_COORD_1",
      kind: "coordinator",
      active: true,
      competencyIds: [],
    },
    // 3 Hiring Managers
    {
      id: "hm-1",
      name: "Meera Nair",
      email: "meera.hm@example.test",
      slackId: "U_HM_1",
      kind: "hiring_manager",
      active: true,
      competencyIds: [],
    },
    {
      id: "hm-2",
      name: "Rohan Kulkarni",
      email: "rohan.hm@example.test",
      slackId: "U_HM_2",
      kind: "hiring_manager",
      active: true,
      competencyIds: [],
    },
    {
      id: "hm-3",
      name: "Kavya Rao",
      email: "kavya.hm@example.test",
      slackId: "U_HM_3",
      kind: "hiring_manager",
      active: true,
      competencyIds: [],
    },
    // 8 Panelists
    {
      id: "pan-1",
      name: "Aditya Navtakke",
      email: "aditya.pan1@example.test",
      slackId: "U_PAN_1",
      kind: "panelist",
      active: true,
      competencyIds: ["comp-sys-design", "comp-coding", "comp-debugging"],
    },
    {
      id: "pan-2",
      name: "Priya Sharma",
      email: "priya.pan2@example.test",
      slackId: "U_PAN_2",
      kind: "panelist",
      active: true,
      competencyIds: ["comp-sys-design", "comp-coding", "comp-ui-arch"],
    },
    {
      id: "pan-3",
      name: "Vikram Joshi",
      email: "vikram.pan3@example.test",
      slackId: "U_PAN_3",
      kind: "panelist",
      active: true,
      competencyIds: ["comp-sys-design", "comp-debugging", "comp-k8s"],
    },
    {
      id: "pan-4",
      name: "Neha Iyer",
      email: "neha.pan4@example.test",
      slackId: "U_PAN_4",
      kind: "panelist",
      active: true,
      competencyIds: ["comp-sys-design", "comp-coding", "comp-debugging", "comp-ui-arch"],
    },
    {
      id: "pan-5",
      name: "Siddharth Menon",
      email: "siddharth.pan5@example.test",
      slackId: "U_PAN_5",
      kind: "panelist",
      active: true,
      competencyIds: ["comp-k8s", "comp-sec-cryptography", "comp-debugging"],
    },
    {
      id: "pan-6",
      name: "Tanvi Deshmukh",
      email: "tanvi.pan6@example.test",
      slackId: "U_PAN_6",
      kind: "panelist",
      active: true,
      competencyIds: ["comp-k8s", "comp-sec-cryptography", "comp-coding"],
    },
    {
      id: "pan-7",
      name: "Arjun Patel",
      email: "arjun.pan7@example.test",
      slackId: "U_PAN_7",
      kind: "panelist",
      active: true,
      competencyIds: ["comp-ui-arch", "comp-accessibility", "comp-coding"],
    },
    {
      id: "pan-8",
      name: "Divya Krishnan",
      email: "divya.pan8@example.test",
      slackId: "U_PAN_8",
      kind: "panelist",
      active: true,
      competencyIds: ["comp-ui-arch", "comp-accessibility", "comp-k8s", "comp-sys-design"],
    },
  ];

  const candidateNames = [
    "Aarav Kapoor",
    "Sneha Rao",
    "Riya Sen",
    "Kabir Malhotra",
    "Ishaan Gupta",
    "Ananya Bose",
    "Devansh Shah",
    "Karan Nair",
    "Mehek Verma",
    "Nikhil Menon",
    "Pooja Kulkarni",
    "Samarth Jain",
    "Tara Krishnan",
    "Utkarsh Sharma",
    "Zoya Khan",
  ];

  const candidates: Candidate[] = Array.from({ length: 15 }, (_, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    const roleId = roles[idx % roles.length]!.id;
    return {
      id: `cand-${num}`,
      name: candidateNames[idx] ?? `Candidate ${num}`,
      email: `candidate.${num}@example.test`,
      roleId,
      stage: idx < 3 ? "decision" : "interviewing",
    };
  });

  const interviews: Interview[] = [];
  const assignments: Assignment[] = [];
  const feedbacks: Feedback[] = [];
  const reminders: Reminder[] = [];

  const addInterview = (iv: Interview) => {
    interviews.push(iv);
  };

  // --- SCENARIO 1: One pending RSVP within 24h (Fri 10:00-11:00 IST, 22h from Thu 12:00 IST)
  addInterview({
    id: "int-01",
    candidateId: "cand-01",
    roleId: "role-backend",
    round: "System Design",
    start: weekSlotUtc(clock, 4, 10, 0),
    end: weekSlotUtc(clock, 4, 11, 0),
    meetingLink: "https://meet.example.test/int-01",
    calendarEventId: "gcal-int-01",
    status: "scheduled",
    version: 1,
  });
  assignments.push(
    {
      id: "asg-01-p1",
      interviewId: "int-01",
      personId: "pan-1",
      rsvp: "accepted",
      focusCompetencyIds: ["comp-sys-design"],
    },
    {
      id: "asg-01-p2",
      interviewId: "int-01",
      personId: "pan-2",
      rsvp: "pending",
      focusCompetencyIds: ["comp-coding"],
    },
  );

  // --- SCENARIO 2: One declined assignment WITH a valid backup (Fri 14:00-15:00 IST)
  // pan-4 has comp-sys-design & comp-debugging and is FREE at Fri 14:00-15:00 IST.
  addInterview({
    id: "int-02",
    candidateId: "cand-02",
    roleId: "role-backend",
    round: "Production Debugging",
    start: weekSlotUtc(clock, 4, 14, 0),
    end: weekSlotUtc(clock, 4, 15, 0),
    meetingLink: "https://meet.example.test/int-02",
    calendarEventId: "gcal-int-02",
    status: "scheduled",
    version: 1,
  });
  assignments.push(
    {
      id: "asg-02-p1",
      interviewId: "int-02",
      personId: "pan-1",
      rsvp: "accepted",
      focusCompetencyIds: ["comp-sys-design"],
    },
    {
      id: "asg-02-p3",
      interviewId: "int-02",
      personId: "pan-3",
      rsvp: "declined",
      focusCompetencyIds: ["comp-debugging"],
    },
  );

  // --- SCENARIO 3: One declined assignment with NO backup (Fri 16:00-17:00 IST)
  // Focus competency is comp-sec-cryptography. Only pan-5 (declined) and pan-6 (busy on int-10 at Fri 16:00-17:00 IST) have it.
  addInterview({
    id: "int-03",
    candidateId: "cand-03",
    roleId: "role-platform",
    round: "Applied Cryptography",
    start: weekSlotUtc(clock, 4, 16, 0),
    end: weekSlotUtc(clock, 4, 17, 0),
    meetingLink: "https://meet.example.test/int-03",
    calendarEventId: "gcal-int-03",
    status: "scheduled",
    version: 1,
  });
  assignments.push({
    id: "asg-03-p5",
    interviewId: "int-03",
    personId: "pan-5",
    rsvp: "declined",
    focusCompetencyIds: ["comp-sec-cryptography"],
  });

  // --- SCENARIO 4: One overlapping pair for one panelist (pan-7 on Fri 11:00-12:00 & 11:30-12:30 IST)
  addInterview({
    id: "int-04a",
    candidateId: "cand-04",
    roleId: "role-frontend",
    round: "UI Architecture",
    start: weekSlotUtc(clock, 4, 11, 0),
    end: weekSlotUtc(clock, 4, 12, 0),
    meetingLink: "https://meet.example.test/int-04a",
    calendarEventId: "gcal-int-04a",
    status: "confirmed",
    version: 1,
  });
  assignments.push({
    id: "asg-04a-p7",
    interviewId: "int-04a",
    personId: "pan-7",
    rsvp: "accepted",
    focusCompetencyIds: ["comp-ui-arch"],
  });

  addInterview({
    id: "int-04b",
    candidateId: "cand-05",
    roleId: "role-frontend",
    round: "Accessibility & UX",
    start: weekSlotUtc(clock, 4, 11, 30),
    end: weekSlotUtc(clock, 4, 12, 30),
    meetingLink: "https://meet.example.test/int-04b",
    calendarEventId: "gcal-int-04b",
    status: "confirmed",
    version: 1,
  });
  assignments.push({
    id: "asg-04b-p7",
    interviewId: "int-04b",
    personId: "pan-7",
    rsvp: "accepted",
    focusCompetencyIds: ["comp-accessibility"],
  });

  // --- SCENARIO 5: One upcoming interview with no meeting link (Sat 11:00-12:00 IST)
  addInterview({
    id: "int-05",
    candidateId: "cand-06",
    roleId: "role-backend",
    round: "Coding Deep Dive",
    start: weekSlotUtc(clock, 5, 11, 0),
    end: weekSlotUtc(clock, 5, 12, 0),
    meetingLink: null,
    calendarEventId: "gcal-int-05",
    status: "confirmed",
    version: 1,
  });
  assignments.push({
    id: "asg-05-p4",
    interviewId: "int-05",
    personId: "pan-4",
    rsvp: "accepted",
    focusCompetencyIds: ["comp-coding"],
  });

  // --- SCENARIO 6: One feedback missing for >24h (Tue 14:00-15:00 IST, ended 45h ago)
  addInterview({
    id: "int-06",
    candidateId: "cand-07",
    roleId: "role-backend",
    round: "System Design",
    start: weekSlotUtc(clock, 1, 14, 0),
    end: weekSlotUtc(clock, 1, 15, 0),
    meetingLink: "https://meet.example.test/int-06",
    calendarEventId: "gcal-int-06",
    status: "completed",
    version: 1,
  });
  assignments.push(
    {
      id: "asg-06-p1",
      interviewId: "int-06",
      personId: "pan-1",
      rsvp: "accepted",
      focusCompetencyIds: ["comp-sys-design"],
    },
    {
      id: "asg-06-p2",
      interviewId: "int-06",
      personId: "pan-2",
      rsvp: "accepted",
      focusCompetencyIds: ["comp-coding"],
    },
  );
  feedbacks.push({
    id: "fb-06-p1",
    interviewId: "int-06",
    panelistId: "pan-1",
    rawText: "Strong partitioning strategy with clear idempotency keys and backpressure design.",
    ratings: [
      {
        competencyId: "comp-sys-design",
        score: 3,
        evidence: "Designed sharded queue with idempotency keys and explicit dead-letter handling.",
      },
    ],
    strengths: ["Clear distributed state trade-offs"],
    concerns: ["Missed cross-region failover latency estimate initially"],
    recommendation: "yes",
    explanation: null,
    flags: [],
    status: "complete",
    followUpRounds: 0,
    confirmedAt: weekSlotUtc(clock, 1, 16, 0),
    updatedAt: weekSlotUtc(clock, 1, 16, 0),
  });
  // pan-2 has NO feedback row -> missing >24h!

  // --- SCENARIO 7: "Seemed good, 7/10" submission on interview ended <24h ago (Thu 09:00-10:00 IST, 2h ago)
  addInterview({
    id: "int-07",
    candidateId: "cand-08",
    roleId: "role-backend",
    round: "Debugging & Reliability",
    start: weekSlotUtc(clock, 3, 9, 0),
    end: weekSlotUtc(clock, 3, 10, 0),
    meetingLink: "https://meet.example.test/int-07",
    calendarEventId: "gcal-int-07",
    status: "completed",
    version: 1,
  });
  assignments.push(
    {
      id: "asg-07-p3",
      interviewId: "int-07",
      personId: "pan-3",
      rsvp: "accepted",
      focusCompetencyIds: ["comp-debugging"],
    },
    {
      id: "asg-07-p4",
      interviewId: "int-07",
      personId: "pan-4",
      rsvp: "accepted",
      focusCompetencyIds: ["comp-sys-design"],
    },
  );
  feedbacks.push(
    {
      id: "fb-07-p3",
      interviewId: "int-07",
      panelistId: "pan-3",
      rawText: "Isolated memory leak in worker pool using heap snapshots within 15 minutes.",
      ratings: [
        {
          competencyId: "comp-debugging",
          score: 4,
          evidence: "Identified retained closure in worker queue from heap snapshot and patched cleanly.",
        },
      ],
      strengths: ["Systematic root-cause isolation under time pressure"],
      concerns: ["none observed"],
      recommendation: "strong_yes",
      explanation: null,
      flags: [],
      status: "complete",
      followUpRounds: 0,
      confirmedAt: weekSlotUtc(clock, 3, 10, 45),
      updatedAt: weekSlotUtc(clock, 3, 10, 45),
    },
    {
      id: "fb-07-p4",
      interviewId: "int-07",
      panelistId: "pan-4",
      rawText: "Seemed good, 7/10",
      ratings: [],
      strengths: [],
      concerns: [],
      recommendation: null,
      explanation: null,
      flags: [],
      status: "needs_detail",
      followUpRounds: 0,
      confirmedAt: null,
      updatedAt: weekSlotUtc(clock, 3, 10, 30),
    },
  );

  // --- SCENARIO 8: Completed interview where two panelists' complete feedback disagrees (Wed 15:00-16:00 IST)
  addInterview({
    id: "int-08",
    candidateId: "cand-09",
    roleId: "role-backend",
    round: "Architecture Panel",
    start: weekSlotUtc(clock, 2, 15, 0),
    end: weekSlotUtc(clock, 2, 16, 0),
    meetingLink: "https://meet.example.test/int-08",
    calendarEventId: "gcal-int-08",
    status: "completed",
    version: 1,
  });
  assignments.push(
    {
      id: "asg-08-p1",
      interviewId: "int-08",
      personId: "pan-1",
      rsvp: "accepted",
      focusCompetencyIds: ["comp-sys-design"],
    },
    {
      id: "asg-08-p2",
      interviewId: "int-08",
      personId: "pan-2",
      rsvp: "accepted",
      focusCompetencyIds: ["comp-sys-design", "comp-coding"],
    },
  );
  feedbacks.push(
    {
      id: "fb-08-p1",
      interviewId: "int-08",
      panelistId: "pan-1",
      rawText: "Strong system design instincts, clearly justified consensus trade-offs.",
      ratings: [
        {
          competencyId: "comp-sys-design",
          score: 4,
          evidence: "Walked through Raft leader leases and read-your-writes consistency guarantees clearly.",
        },
      ],
      strengths: ["Deep distributed consensus intuition"],
      concerns: ["Rushed edge-case error handling near the end"],
      recommendation: "strong_yes",
      explanation: null,
      flags: [],
      status: "complete",
      followUpRounds: 0,
      confirmedAt: weekSlotUtc(clock, 2, 17, 0),
      updatedAt: weekSlotUtc(clock, 2, 17, 0),
    },
    {
      id: "fb-08-p2",
      interviewId: "int-08",
      panelistId: "pan-2",
      rawText: "Struggled to turn architecture into working concurrency-safe code.",
      ratings: [
        {
          competencyId: "comp-sys-design",
          score: 2,
          evidence: "Proposed high-level cache invalidation without addressing thundering-herd races.",
        },
        {
          competencyId: "comp-coding",
          score: 1,
          evidence: "Missed mutex guard on shared map and introduced a deadlock during live coding.",
        },
      ],
      strengths: ["Communicates high-level diagrams clearly"],
      concerns: ["Concurrency bugs in live implementation and missed cache race conditions"],
      recommendation: "no",
      explanation: null,
      flags: [],
      status: "complete",
      followUpRounds: 0,
      confirmedAt: weekSlotUtc(clock, 2, 18, 0),
      updatedAt: weekSlotUtc(clock, 2, 18, 0),
    },
  );

  // --- SCENARIO 9: Cancelled interview with a queued reminder (Thu 17:00-18:00 IST)
  addInterview({
    id: "int-09",
    candidateId: "cand-10",
    roleId: "role-frontend",
    round: "Frontend Screen",
    start: weekSlotUtc(clock, 3, 17, 0),
    end: weekSlotUtc(clock, 3, 18, 0),
    meetingLink: "https://meet.example.test/int-09",
    calendarEventId: "gcal-int-09",
    status: "cancelled",
    version: 2,
  });
  assignments.push({
    id: "asg-09-p8",
    interviewId: "int-09",
    personId: "pan-8",
    rsvp: "accepted",
    focusCompetencyIds: ["comp-ui-arch"],
  });
  reminders.push({
    id: "rem-cancelled-09",
    uniqueKey: "rsvp-reminder:int-09:pan-8",
    interviewId: "int-09",
    personId: "pan-8",
    type: "feedback_request",
    status: "queued",
    attempts: 0,
    nextRetryAt: null,
    lastError: null,
    updatedAt: weekSlotUtc(clock, 3, 11, 0),
  });

  // --- CLEAN INTERVIEWS int-10..int-29 (20 clean interviews -> total 30 interviews)
  // int-10 occupies pan-6 at Fri 16:00-17:00 IST so Scenario 3 truly has NO free backup!
  addInterview({
    id: "int-10",
    candidateId: "cand-11",
    roleId: "role-platform",
    round: "Kubernetes Architecture",
    start: weekSlotUtc(clock, 4, 16, 0),
    end: weekSlotUtc(clock, 4, 17, 0),
    meetingLink: "https://meet.example.test/int-10",
    calendarEventId: "gcal-int-10",
    status: "confirmed",
    version: 1,
  });
  assignments.push({
    id: "asg-10-p6",
    interviewId: "int-10",
    personId: "pan-6",
    rsvp: "accepted",
    focusCompetencyIds: ["comp-k8s"],
  });

  // 8 clean completed interviews earlier in the week (Mon-Wed, dayOffset 0..2)
  const cleanCompletedConfigs: Array<{
    id: string;
    day: number;
    hour: number;
    panelistId: string;
    roleId: string;
    compId: string;
    candId: string;
  }> = [
    { id: "int-11", day: 0, hour: 10, panelistId: "pan-1", roleId: "role-backend", compId: "comp-coding", candId: "cand-12" },
    { id: "int-12", day: 0, hour: 11, panelistId: "pan-2", roleId: "role-frontend", compId: "comp-ui-arch", candId: "cand-13" },
    { id: "int-13", day: 0, hour: 14, panelistId: "pan-3", roleId: "role-backend", compId: "comp-debugging", candId: "cand-14" },
    { id: "int-14", day: 0, hour: 16, panelistId: "pan-4", roleId: "role-backend", compId: "comp-sys-design", candId: "cand-15" },
    { id: "int-15", day: 1, hour: 10, panelistId: "pan-5", roleId: "role-platform", compId: "comp-k8s", candId: "cand-01" },
    { id: "int-16", day: 1, hour: 11, panelistId: "pan-6", roleId: "role-platform", compId: "comp-sec-cryptography", candId: "cand-02" },
    { id: "int-17", day: 2, hour: 10, panelistId: "pan-7", roleId: "role-frontend", compId: "comp-coding", candId: "cand-03" },
    { id: "int-18", day: 2, hour: 11, panelistId: "pan-8", roleId: "role-frontend", compId: "comp-accessibility", candId: "cand-04" },
  ];

  for (const cfg of cleanCompletedConfigs) {
    addInterview({
      id: cfg.id,
      candidateId: cfg.candId,
      roleId: cfg.roleId,
      round: "Technical Screen",
      start: weekSlotUtc(clock, cfg.day, cfg.hour, 0),
      end: weekSlotUtc(clock, cfg.day, cfg.hour + 1, 0),
      meetingLink: `https://meet.example.test/${cfg.id}`,
      calendarEventId: `gcal-${cfg.id}`,
      status: "completed",
      version: 1,
    });
    assignments.push({
      id: `asg-${cfg.id}`,
      interviewId: cfg.id,
      personId: cfg.panelistId,
      rsvp: "accepted",
      focusCompetencyIds: [cfg.compId],
    });
    feedbacks.push({
      id: `fb-${cfg.id}`,
      interviewId: cfg.id,
      panelistId: cfg.panelistId,
      rawText: `Candidate demonstrated structured reasoning and clean implementation for ${cfg.compId}.`,
      ratings: [
        {
          competencyId: cfg.compId,
          score: 3,
          evidence: `Solved the ${cfg.compId} exercise cleanly with clear test cases and edge-case coverage.`,
        },
      ],
      strengths: ["Methodical problem decomposition"],
      concerns: ["Could tighten initial time complexity estimate"],
      recommendation: "yes",
      explanation: null,
      flags: [],
      status: "complete",
      followUpRounds: 0,
      confirmedAt: weekSlotUtc(clock, cfg.day, cfg.hour + 2, 0),
      updatedAt: weekSlotUtc(clock, cfg.day, cfg.hour + 2, 0),
    });
  }

  // 11 clean upcoming confirmed interviews (Sat-Sun & Thu late afternoon, non-overlapping!)
  const cleanUpcomingConfigs: Array<{
    id: string;
    day: number;
    hour: number;
    panelistId: string;
    roleId: string;
    compId: string;
    candId: string;
  }> = [
    { id: "int-19", day: 3, hour: 15, panelistId: "pan-1", roleId: "role-backend", compId: "comp-coding", candId: "cand-05" },
    { id: "int-20", day: 3, hour: 16, panelistId: "pan-2", roleId: "role-frontend", compId: "comp-ui-arch", candId: "cand-06" },
    { id: "int-21", day: 4, hour: 17, panelistId: "pan-4", roleId: "role-backend", compId: "comp-sys-design", candId: "cand-07" },
    { id: "int-22", day: 5, hour: 9, panelistId: "pan-1", roleId: "role-backend", compId: "comp-debugging", candId: "cand-08" },
    { id: "int-23", day: 5, hour: 10, panelistId: "pan-2", roleId: "role-frontend", compId: "comp-coding", candId: "cand-09" },
    { id: "int-24", day: 5, hour: 14, panelistId: "pan-3", roleId: "role-backend", compId: "comp-sys-design", candId: "cand-10" },
    { id: "int-25", day: 5, hour: 15, panelistId: "pan-5", roleId: "role-platform", compId: "comp-k8s", candId: "cand-11" },
    { id: "int-26", day: 5, hour: 16, panelistId: "pan-6", roleId: "role-platform", compId: "comp-sec-cryptography", candId: "cand-12" },
    { id: "int-27", day: 6, hour: 10, panelistId: "pan-7", roleId: "role-frontend", compId: "comp-accessibility", candId: "cand-13" },
    { id: "int-28", day: 6, hour: 11, panelistId: "pan-8", roleId: "role-frontend", compId: "comp-ui-arch", candId: "cand-14" },
    { id: "int-29", day: 6, hour: 14, panelistId: "pan-3", roleId: "role-platform", compId: "comp-k8s", candId: "cand-15" },
  ];

  for (const cfg of cleanUpcomingConfigs) {
    addInterview({
      id: cfg.id,
      candidateId: cfg.candId,
      roleId: cfg.roleId,
      round: "Technical Deep Dive",
      start: weekSlotUtc(clock, cfg.day, cfg.hour, 0),
      end: weekSlotUtc(clock, cfg.day, cfg.hour + 1, 0),
      meetingLink: `https://meet.example.test/${cfg.id}`,
      calendarEventId: `gcal-${cfg.id}`,
      status: "confirmed",
      version: 1,
    });
    assignments.push({
      id: `asg-${cfg.id}`,
      interviewId: cfg.id,
      personId: cfg.panelistId,
      rsvp: "accepted",
      focusCompetencyIds: [cfg.compId],
    });
  }

  return {
    roles,
    people,
    candidates,
    interviews,
    assignments,
    feedbacks,
    reminders,
    approvals: [],
    auditLogs: [],
  };
}
