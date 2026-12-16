import { PrintSimulationEngine } from "../simulation.ts";
import type { PrintJob } from "../types.ts";
import { SimulationVisualizer } from "../visualizer.ts";

export function runStarvationPreventionTest(): boolean {
  console.log("\n=======================================================");
  console.log("TEST 4: STARVATION PREVENTION (PURE SJF VS SJF + AGING)");
  console.log("=======================================================");
  console.log("Goal: Prove that pure SJF starves a long job indefinitely under short job influx, while linear aging guarantees dispatch.");

  // Scenario: 1 long print job (30 min) arriving at t=0
  // Stream of short print jobs (5 min each) arriving every 5 minutes from t=0 to t=45 (10 short jobs total)
  const createJobSet = (): PrintJob[] => {
    const list: PrintJob[] = [
      { id: "JOB-LONG", name: "Aerospace Wing Mockup", duration: 30, arrivalTime: 0 },
    ];
    for (let i = 0; i <= 9; i++) {
      list.push({
        id: `JOB-S${i.toString().padStart(2, "0")}`,
        name: `Short Print #${i}`,
        duration: 5,
        arrivalTime: i * 5,
      });
    }
    return list;
  };

  console.log("\n--- PHASE 1: Running with Pure SJF (agingRate = 0.0) ---");
  const pureSjfEngine = new PrintSimulationEngine({
    schedulerConfig: { agingRate: 0.0 }, // NO AGING
    printerCount: 1,
  });
  pureSjfEngine.submitJobs(createJobSet());
  const pureMetrics = pureSjfEngine.run();

  const longJobInPure = pureSjfEngine.completedJobs.find(j => j.job.id === "JOB-LONG")!;
  const pureDispatchIdx = pureMetrics.dispatchedOrder.indexOf("JOB-LONG");

  console.log(SimulationVisualizer.formatJobTable(pureSjfEngine.completedJobs));
  console.log(SimulationVisualizer.formatGanttChart(pureSjfEngine.completedJobs, 60));
  console.log(`[Pure SJF] JOB-LONG dispatch rank: #${pureDispatchIdx + 1} of ${pureMetrics.totalJobs}`);
  console.log(`[Pure SJF] JOB-LONG wait time: ${longJobInPure.waitTime} minutes (STARVED until all short jobs ended!)`);

  console.log("\n--- PHASE 2: Running with SJF + Linear Aging (agingRate = 0.8) ---");
  const agingEngine = new PrintSimulationEngine({
    schedulerConfig: { agingRate: 0.8 }, // LINEAR AGING ACTIVE
    printerCount: 1,
  });
  agingEngine.submitJobs(createJobSet());
  const agingMetrics = agingEngine.run();

  const longJobInAging = agingEngine.completedJobs.find(j => j.job.id === "JOB-LONG")!;
  const agingDispatchIdx = agingMetrics.dispatchedOrder.indexOf("JOB-LONG");

  console.log(SimulationVisualizer.formatJobTable(agingEngine.completedJobs));
  console.log(SimulationVisualizer.formatGanttChart(agingEngine.completedJobs, 60));
  console.log(`[SJF + Aging] JOB-LONG dispatch rank: #${agingDispatchIdx + 1} of ${agingMetrics.totalJobs}`);
  console.log(`[SJF + Aging] JOB-LONG wait time: ${longJobInAging.waitTime} minutes (Effective score dropped to ${longJobInAging.effectiveScoreAtDispatch.toFixed(2)})`);

  let passed = true;

  // Assertions:
  // 1. In pure SJF, JOB-LONG was dispatched last (index 10 out of 11)
  if (pureDispatchIdx !== pureMetrics.totalJobs - 1) {
    console.error(`\n>>> [FAIL] In Pure SJF, JOB-LONG was expected to be starved and dispatched last (#11), but was #${pureDispatchIdx + 1}`);
    passed = false;
  }

  // 2. In SJF + Aging, JOB-LONG was dispatched significantly earlier
  if (agingDispatchIdx >= pureDispatchIdx) {
    console.error(`\n>>> [FAIL] Linear aging failed to promote JOB-LONG ahead of pure SJF rank (Pure: #${pureDispatchIdx + 1}, Aging: #${agingDispatchIdx + 1})`);
    passed = false;
  }

  // 3. Wait time of JOB-LONG was dramatically reduced by aging
  const waitTimeReduction = longJobInPure.waitTime - longJobInAging.waitTime;
  if (waitTimeReduction <= 0) {
    console.error(`\n>>> [FAIL] Waiting time was not reduced by aging.`);
    passed = false;
  }

  console.log(`\n================== COMPARISON SUMMARY ==================`);
  console.log(`Metric                     | Pure SJF (α=0.0) | SJF + Aging (α=0.8)`);
  console.log(`---------------------------+------------------+--------------------`);
  console.log(`JOB-LONG Dispatch Rank     | #${pureDispatchIdx + 1} (LAST)         | #${agingDispatchIdx + 1}`);
  console.log(`JOB-LONG Wait Time         | ${longJobInPure.waitTime} min          | ${longJobInAging.waitTime} min`);
  console.log(`JOB-LONG Wait Time Saved   | 0 min            | ${waitTimeReduction} min (${((waitTimeReduction / longJobInPure.waitTime) * 100).toFixed(1)}% faster)`);
  console.log(`Max System Wait Time       | ${pureMetrics.maxWaitTime} min          | ${agingMetrics.maxWaitTime} min`);
  console.log(`========================================================`);

  if (passed) {
    console.log(`\n>>> [PASS] Test 4: Linear aging successfully prevented starvation, promoting the long job over incoming short jobs once its effective age matured.`);
  }

  return passed;
}

if (process.argv[1]?.endsWith("test-starvation-prevention.ts")) {
  const ok = runStarvationPreventionTest();
  process.exit(ok ? 0 : 1);
}
