import { PrintSimulationEngine } from "../simulation.ts";
import type { PrintJob } from "../types.ts";
import { SimulationVisualizer } from "../visualizer.ts";

export function runDurationsTest(): boolean {
  console.log("\n=======================================================");
  console.log("TEST 1: DIFFERENT PRINTING DURATIONS");
  console.log("=======================================================");
  console.log("Goal: Verify SJF prioritizes shortest jobs first when jobs arrive simultaneously at t=0.");

  const jobs: PrintJob[] = [
    { id: "JOB-D30", name: "Industrial Bracket", duration: 30, arrivalTime: 0 },
    { id: "JOB-D05", name: "ID Badge Tag", duration: 5, arrivalTime: 0 },
    { id: "JOB-D15", name: "Precision Gear", duration: 15, arrivalTime: 0 },
    { id: "JOB-D02", name: "Single Calibration Cube", duration: 2, arrivalTime: 0 },
    { id: "JOB-D45", name: "Architectural Model", duration: 45, arrivalTime: 0 },
  ];

  const engine = new PrintSimulationEngine({
    schedulerConfig: { agingRate: 0.1 }, // light aging
    printerCount: 1,
  });

  engine.submitJobs(jobs);
  const metrics = engine.run();

  console.log(SimulationVisualizer.formatJobTable(engine.completedJobs));
  console.log(SimulationVisualizer.formatGanttChart(engine.completedJobs));
  console.log(SimulationVisualizer.formatMetrics(metrics));

  // Assertions
  const expectedOrder = ["JOB-D02", "JOB-D05", "JOB-D15", "JOB-D30", "JOB-D45"];
  const actualOrder = metrics.dispatchedOrder;

  const passed = JSON.stringify(actualOrder) === JSON.stringify(expectedOrder);
  if (passed) {
    console.log(`\n>>> [PASS] Test 1: Jobs dispatched in exact ascending duration order: ${actualOrder.join(" -> ")}`);
  } else {
    console.error(`\n>>> [FAIL] Test 1: Expected ${expectedOrder.join(" -> ")}, got ${actualOrder.join(" -> ")}`);
  }

  return passed;
}

if (process.argv[1]?.endsWith("test-durations.ts")) {
  const ok = runDurationsTest();
  process.exit(ok ? 0 : 1);
}
