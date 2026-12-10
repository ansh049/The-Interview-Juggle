import "dotenv/config";
import { DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { createRepository } from "../src/db/factory.js";
import { createCalendarAdapter } from "../src/integrations/calendar.js";
import { createSlackSender } from "../src/integrations/slack-notify.js";
import { EXPECTED_RISK_IDS } from "../src/seed/expected-risks.js";
import { CoordinatorService } from "../src/services/coordinator-service.js";
import { runDailyDigest } from "../src/services/schedule-service.js";

async function main(): Promise<void> {
  const clock = new FixedClock(process.env.REFERENCE_CLOCK_ISO?.trim() || DEFAULT_DEMO_CLOCK_ISO);
  const repo = await createRepository();
  const calendar = createCalendarAdapter();
  const slack = createSlackSender();
  const service = new CoordinatorService({ repo, clock, calendar, slack });

  try {
    const coord = (await repo.getPerson("coord-1"))!;
    const pan4 = (await repo.getPerson("pan-4"))!;
    const hm1 = (await repo.getPerson("hm-1"))!;

    console.log("=== 1. DAILY 09:00 IST RISK DIGEST ===");
    const digest = await runDailyDigest({ repo, clock, calendar, slack });
    console.log(digest.digestText);
    console.log(
      "\nExact expected risk ID match:",
      JSON.stringify(digest.riskIds) === JSON.stringify([...EXPECTED_RISK_IDS]),
    );

    console.log("\n=== 2. APPROVE DECLINED PANELIST SWAP (int-02: pan-3 -> pan-4) ===");
    const approvals = await repo.listApprovals("int-02");
    const swapApproval = approvals.find((a) => a.status === "pending");
    if (!swapApproval) {
      throw new Error("Expected pending swap approval for int-02.");
    }
    const executed = await service.executeApprovalDecision({
      caller: coord,
      approvalId: swapApproval.id,
      decision: "approve",
    });
    console.log(
      `Approval ${executed.approval.id}: ${executed.approval.status}, interview ${executed.interview.id} now v${executed.interview.version}`,
    );

    console.log('\n=== 3. FEEDBACK COACH ON "Seemed good, 7/10" (int-07, pan-4) ===');
    const fbStatus = await service.getFeedbackStatus({
      caller: pan4,
      interviewId: "int-07",
      panelistId: "pan-4",
    });
    console.log("Raw text preserved:", fbStatus.items[0]?.feedback?.rawText);
    console.log("Targeted coaching questions (<=2):");
    for (const q of fbStatus.items[0]?.validation.targetedQuestions ?? []) {
      console.log(` - ${q}`);
    }

    console.log("\n=== 4. SIDE-BY-SIDE SOURCE-CITED DEBRIEF (int-08) ===");
    const debrief = await service.buildDebrief({ caller: hm1, interviewId: "int-08" });
    console.log(`Candidate: ${debrief.candidateName} | Role: ${debrief.roleTitle}`);
    for (const view of debrief.panelistViews) {
      console.log(
        ` - ${view.panelistName} [${view.feedbackId}]: recommendation=${view.recommendation}`,
      );
    }
    for (const d of debrief.disagreements) {
      console.log(` - Disagreement: ${d.text} (sources: ${d.sourceFeedbackIds.join(", ")})`);
    }
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
