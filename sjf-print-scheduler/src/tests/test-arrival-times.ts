import { PrintSimulationEngine } from "../simulation.ts";
import type { PrintJob } from "../types.ts";
import { SimulationVisualizer } from "../visualizer.ts";

export function runArrivalTimesTest(): boolean {
  console.log("\n=======================================================");
  console.log("TEST 2: DIFFERENT ARRIVAL TIMES & INTERLEAVED QUEUING");
  console.log("=======================================================");
  console.log("Goal: Verify scheduler respects arrival times, evaluates wait times correctly, and handles idle gaps.");

  const jobs: PrintJob[] = [
    { id: "JOB-A1", name: "Initial Print", duration: 10, arrivalTime: 0 },
    { id: "JOB-A2", name: "Large Fixture", duration: 20, arrivalTime: 2 },
    { id: "JOB-A3", name: "Mid Enclosure", duration: 6, arrivalTime: 5 },
    { id: "JOB-A4", name: "Quick Spacer", duration: 2, arrivalTime: 8 },
    { id: "JOB-A5", name: "Late Small Part", duration: 4, arrivalTime: 25 },
    { id: "JOB-A6", name: "Afternoon Order", duration: 8, arrivalTime: 50 }, // Arrives after idle period
  ];

  const engine = new PrintSimulationEngine({
    schedulerConfig: { agingRate: 0.2 },
    printerCount: 1,
  });

  engine.submitJobs(jobs);
  const metrics = engine.run();

  console.log(SimulationVisualizer.formatJobTable(engine.completedJobs));
  console.log(SimulationVisualizer.formatGanttChart(engine.completedJobs));
  console.log(SimulationVisualizer.formatEventLog(engine.events, 25));
  console.log(SimulationVisualizer.formatMetrics(metrics));

  // Assertions:
  // JOB-A1 starts at 0 -> finishes at 10.
  // At 10, available: JOB-A2 (dur 20, wait 8, score 18.4), JOB-A3 (dur 6, wait 5, score 5.0), JOB-A4 (dur 2, wait 2, score 1.6).
  // -> JOB-A4 runs from 10 -> 12.
  // At 12, available: JOB-A2 and JOB-A3.
  // -> JOB-A3 runs from 12 -> 18.
  // At 18, only JOB-A2 is available.
  // -> JOB-A2 runs from 18 -> 38.
  // During JOB-A2, JOB-A5 arrives at 25.
  // At 38, JOB-A2 finishes. JOB-A5 runs from 38 -> 42.
  // At 42, queue is empty. Printer is idle until JOB-A6 arrives at 50.
  // -> JOB-A6 runs from 50 -> 58.

  const expectedOrder = ["JOB-A1", "JOB-A4", "JOB-A3", "JOB-A2", "JOB-A5", "JOB-A6"];
  const actualOrder = metrics.dispatchedOrder;

  let passed = true;

  if (JSON.stringify(actualOrder) !== JSON.stringify(expectedOrder)) {
    console.error(`\n>>> [FAIL] Execution order mismatch. Expected: ${expectedOrder.join(" -> ")}, got: ${actualOrder.join(" -> ")}`);
    passed = false;
  }

  // Verify non-preemption and start >= arrivalTime
  for (const completed of engine.completedJobs) {
    if (completed.startTime < completed.job.arrivalTime) {
      console.error(`\n>>> [FAIL] Job ${completed.job.id} started at ${completed.startTime} before arrival at ${completed.job.arrivalTime}`);
      passed = false;
    }
  }

  // Verify idle time accounted for (between t=42 and t=50 = 8 min idle)
  const printer1 = metrics.printerUtilization["PRINTER-1"];
  if (printer1.idleTime !== 8) {
    console.error(`\n>>> [FAIL] Expected 8 min idle time for PRINTER-1, got: ${printer1.idleTime}`);
    passed = false;
  }

  if (passed) {
    console.log(`\n>>> [PASS] Test 2: All arrival time constraints, interleaved priority selections, and idle gaps verified successfully.`);
  }

  return passed;
}

if (process.argv[1]?.endsWith("test-arrival-times.ts")) {
  const ok = runArrivalTimesTest();
  process.exit(ok ? 0 : 1);
}
