import { SJFLinearAgingScheduler } from "../scheduler.ts";
import { PrintSimulationEngine } from "../simulation.ts";
import type { PrintJob, TieBreakerStrategy } from "../types.ts";
import { SimulationVisualizer } from "../visualizer.ts";

export function runEqualPrioritiesTest(): boolean {
  console.log("\n=======================================================");
  console.log("TEST 5: EQUAL PRIORITY SCORES & TIE-BREAKING STRATEGIES");
  console.log("=======================================================");
  console.log("Goal: Verify deterministic tie-breaking when effective scores are mathematically identical.");

  let allPassed = true;

  // -------------------------------------------------------------------------
  // SUB-TEST A: Direct Score Convergence with FIFO Tie-Breaking
  // -------------------------------------------------------------------------
  console.log("\n--- SUB-TEST 5A: Score Convergence (FIFO Tie-Breaker) ---");
  // With agingRate = 0.5:
  // Job OLD: duration 20, arrives at 0. At t=20, wait = 20 -> score = 20 - (0.5 * 20) = 10.0
  // Job NEW: duration 10, arrives at 20. At t=20, wait = 0  -> score = 10 - (0.5 * 0) = 10.0
  // Both have score 10.0! Under FIFO, Job OLD (arrivalTime 0) MUST win over Job NEW (arrivalTime 20).

  const schedulerFIFO = new SJFLinearAgingScheduler({
    agingRate: 0.5,
    tieBreaker: 'FIFO',
  });

  const jobOld: PrintJob = { id: "JOB-OLD", name: "Older Bracket", duration: 20, arrivalTime: 0 };
  const jobNew: PrintJob = { id: "JOB-NEW", name: "Newer Fixture", duration: 10, arrivalTime: 20 };

  schedulerFIFO.enqueue(jobNew);
  schedulerFIFO.enqueue(jobOld); // enqueued in arbitrary order

  const scoreOld = schedulerFIFO.calculateScore(jobOld, 20);
  const scoreNew = schedulerFIFO.calculateScore(jobNew, 20);
  console.log(`At t=20:`);
  console.log(`  JOB-OLD: dur=${jobOld.duration}, arrival=${jobOld.arrivalTime}, wait=20 -> score=${scoreOld.toFixed(2)}`);
  console.log(`  JOB-NEW: dur=${jobNew.duration}, arrival=${jobNew.arrivalTime}, wait=0  -> score=${scoreNew.toFixed(2)}`);

  const nextJobFIFO = schedulerFIFO.peekNext(20);
  console.log(`[FIFO Strategy] Dispatched: ${nextJobFIFO?.id}`);

  if (nextJobFIFO?.id === "JOB-OLD") {
    console.log(`>>> [PASS] 5A: FIFO correctly favored older arrival (JOB-OLD) on equal score tie.`);
  } else {
    console.error(`>>> [FAIL] 5A: Expected JOB-OLD, got ${nextJobFIFO?.id}`);
    allPassed = false;
  }

  // -------------------------------------------------------------------------
  // SUB-TEST B: Same Score Convergence with SHORTER_INITIAL_DURATION Tie-Breaking
  // -------------------------------------------------------------------------
  console.log("\n--- SUB-TEST 5B: Score Convergence (SHORTER_INITIAL_DURATION Tie-Breaker) ---");
  const schedulerShorter = new SJFLinearAgingScheduler({
    agingRate: 0.5,
    tieBreaker: 'SHORTER_INITIAL_DURATION',
  });
  schedulerShorter.enqueue(jobOld);
  schedulerShorter.enqueue(jobNew);

  const nextJobShorter = schedulerShorter.peekNext(20);
  console.log(`[SHORTER_INITIAL_DURATION Strategy] Dispatched: ${nextJobShorter?.id}`);

  if (nextJobShorter?.id === "JOB-NEW") {
    console.log(`>>> [PASS] 5B: SHORTER_INITIAL_DURATION favored shorter raw duration (JOB-NEW, 10m vs 20m) on equal score tie.`);
  } else {
    console.error(`>>> [FAIL] 5B: Expected JOB-NEW, got ${nextJobShorter?.id}`);
    allPassed = false;
  }

  // -------------------------------------------------------------------------
  // SUB-TEST C: Twin Jobs (Same Duration, Same Arrival Time -> Deterministic ID Fallback)
  // -------------------------------------------------------------------------
  console.log("\n--- SUB-TEST 5C: Twin Jobs (Identical Duration & Arrival -> Deterministic ID Fallback) ---");
  const schedulerTwins = new SJFLinearAgingScheduler({
    agingRate: 0.5,
    tieBreaker: 'FIFO',
  });

  const twinB: PrintJob = { id: "TWIN-B", name: "Twin B Print", duration: 15, arrivalTime: 10 };
  const twinA: PrintJob = { id: "TWIN-A", name: "Twin A Print", duration: 15, arrivalTime: 10 };

  // Insert twinB first to test that order of insertion does not bias result
  schedulerTwins.enqueue(twinB);
  schedulerTwins.enqueue(twinA);

  const firstTwin = schedulerTwins.dequeueNext(10);
  const secondTwin = schedulerTwins.dequeueNext(10);
  console.log(`First dispatched: ${firstTwin?.id}, Second dispatched: ${secondTwin?.id}`);

  if (firstTwin?.id === "TWIN-A" && secondTwin?.id === "TWIN-B") {
    console.log(`>>> [PASS] 5C: Deterministic ID tie-breaking successfully broke identical score and arrival tie.`);
  } else {
    console.error(`>>> [FAIL] 5C: Expected TWIN-A then TWIN-B, got ${firstTwin?.id} then ${secondTwin?.id}`);
    allPassed = false;
  }

  // -------------------------------------------------------------------------
  // SUB-TEST D: Full Simulation with 4-Way Converged Scores
  // -------------------------------------------------------------------------
  console.log("\n--- SUB-TEST 5D: Multi-Job Converged Score Simulation ---");
  // At t=30 with agingRate = 1.0:
  // J1: dur=30, arrival=0  -> score = 30 - 30 = 0.0
  // J2: dur=20, arrival=10 -> score = 20 - 20 = 0.0
  // J3: dur=10, arrival=20 -> score = 10 - 10 = 0.0
  // J4: dur=0,  arrival=30 -> dur must be > 0, so let's use:
  // J1: dur=40, arr=0  -> wait 30, score = 40 - 30 = 10.0
  // J2: dur=30, arr=10 -> wait 20, score = 30 - 20 = 10.0
  // J3: dur=20, arr=20 -> wait 10, score = 20 - 10 = 10.0
  // J4: dur=10, arr=30 -> wait 0,  score = 10 - 0  = 10.0
  // All 4 jobs have EXACTLY score = 10.0 at t=30!
  // Pre-seed with an initial blocking job (JOB-0, dur=30, arr=0) that finishes exactly at t=30.
  // When printer finishes at t=30, it must resolve all 4 tied jobs!

  const jobs5D: PrintJob[] = [
    { id: "BLOCKER", name: "Initial Calibrator", duration: 30, arrivalTime: 0 },
    { id: "TIED-1", name: "Large Base", duration: 40, arrivalTime: 0 },
    { id: "TIED-2", name: "Mid Shell", duration: 30, arrivalTime: 10 },
    { id: "TIED-3", name: "Arm Bracket", duration: 20, arrivalTime: 20 },
    { id: "TIED-4", name: "End Knob", duration: 10, arrivalTime: 30 },
  ];

  const engine5D = new PrintSimulationEngine({
    schedulerConfig: { agingRate: 1.0, tieBreaker: 'FIFO' },
    printerCount: 1,
  });
  engine5D.submitJobs(jobs5D);
  const metrics5D = engine5D.run();

  console.log(SimulationVisualizer.formatJobTable(engine5D.completedJobs));
  console.log(SimulationVisualizer.formatMetrics(metrics5D));

  // Under FIFO, the ties at t=30 should be dispatched in arrival order:
  // BLOCKER (started at 0) -> TIED-1 (arr 0) -> TIED-2 (arr 10) -> TIED-3 (arr 20) -> TIED-4 (arr 30)
  const expected5D = ["BLOCKER", "TIED-1", "TIED-2", "TIED-3", "TIED-4"];
  const actual5D = metrics5D.dispatchedOrder;

  if (JSON.stringify(actual5D) === JSON.stringify(expected5D)) {
    console.log(`>>> [PASS] 5D: Multi-way 4-job equal score convergence dispatched in strict FIFO sequence: ${actual5D.join(" -> ")}`);
  } else {
    console.error(`>>> [FAIL] 5D: Multi-way tie order mismatch. Expected: ${expected5D.join(" -> ")}, got: ${actual5D.join(" -> ")}`);
    allPassed = false;
  }

  return allPassed;
}

if (process.argv[1]?.endsWith("test-equal-priorities.ts")) {
  const ok = runEqualPrioritiesTest();
  process.exit(ok ? 0 : 1);
}
