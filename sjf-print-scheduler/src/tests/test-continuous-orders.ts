import { PrintSimulationEngine } from "../simulation.ts";
import type { PrintJob } from "../types.ts";
import { SimulationVisualizer } from "../visualizer.ts";

export function runContinuousOrdersTest(): boolean {
  console.log("\n=======================================================");
  console.log("TEST 3: CONTINUOUS INCOMING ORDERS (STREAMING WORKLOAD)");
  console.log("=======================================================");
  console.log("Goal: Simulate a continuous stream of print orders dynamically submitted over time to a 2-printer farm.");

  // Generate 16 simulated print jobs arriving continuously between t=0 and t=60
  const jobs: PrintJob[] = [
    { id: "ORD-01", name: "Client A: Phone Case", duration: 8, arrivalTime: 0 },
    { id: "ORD-02", name: "Client B: Drone Arm", duration: 14, arrivalTime: 2 },
    { id: "ORD-03", name: "Client C: Keyring", duration: 3, arrivalTime: 5 },
    { id: "ORD-04", name: "Client D: Impeller", duration: 18, arrivalTime: 8 },
    { id: "ORD-05", name: "Client E: Mini Figurine", duration: 4, arrivalTime: 12 },
    { id: "ORD-06", name: "Client F: Dial Knob", duration: 2, arrivalTime: 15 },
    { id: "ORD-07", name: "Client G: Sensor Housing", duration: 10, arrivalTime: 18 },
    { id: "ORD-08", name: "Client H: Cable Clip", duration: 1, arrivalTime: 22 },
    { id: "ORD-09", name: "Client I: Pipe Adapter", duration: 12, arrivalTime: 26 },
    { id: "ORD-10", name: "Client J: Robot Chasis", duration: 25, arrivalTime: 30 },
    { id: "ORD-11", name: "Client K: Spacer Ring", duration: 2, arrivalTime: 33 },
    { id: "ORD-12", name: "Client L: Bearing Mount", duration: 7, arrivalTime: 37 },
    { id: "ORD-13", name: "Client M: Switch Cap", duration: 3, arrivalTime: 42 },
    { id: "ORD-14", name: "Client N: Camera Rig", duration: 16, arrivalTime: 46 },
    { id: "ORD-15", name: "Client O: Vent Grille", duration: 9, arrivalTime: 50 },
    { id: "ORD-16", name: "Client P: Badge Holder", duration: 2, arrivalTime: 55 },
  ];

  const engine = new PrintSimulationEngine({
    schedulerConfig: {
      agingRate: 0.35, // Balanced aging for continuous flow
      tieBreaker: 'FIFO',
    },
    printerCount: 2, // 2-station print farm
  });

  // Dynamically stream jobs in chunks or submit in stages
  engine.submitJobs(jobs);
  const metrics = engine.run();

  console.log(SimulationVisualizer.formatJobTable(engine.completedJobs));
  console.log(SimulationVisualizer.formatGanttChart(engine.completedJobs, 70));
  console.log(SimulationVisualizer.formatMetrics(metrics));

  let passed = true;

  // 1. All jobs completed
  if (metrics.completedJobs !== jobs.length) {
    console.error(`\n>>> [FAIL] Expected ${jobs.length} completed jobs, got: ${metrics.completedJobs}`);
    passed = false;
  }

  // 2. High printer utilization across both printers
  const p1Util = metrics.printerUtilization["PRINTER-1"]?.utilizationPercent ?? 0;
  const p2Util = metrics.printerUtilization["PRINTER-2"]?.utilizationPercent ?? 0;

  console.log(`Printer 1 Utilization: ${p1Util}% | Printer 2 Utilization: ${p2Util}%`);
  if (p1Util < 70 || p2Util < 70) {
    console.error(`\n>>> [FAIL] Under-utilization detected during continuous queue load.`);
    passed = false;
  }

  // 3. Verify no overlapping jobs on the same printer
  for (let pIdx = 1; pIdx <= 2; pIdx++) {
    const pJobs = engine.completedJobs
      .filter(j => j.printerId === `PRINTER-${pIdx}`)
      .sort((a, b) => a.startTime - b.startTime);

    for (let i = 0; i < pJobs.length - 1; i++) {
      if (pJobs[i].completionTime > pJobs[i + 1].startTime) {
        console.error(`\n>>> [FAIL] Overlapping jobs detected on PRINTER-${pIdx}: ${pJobs[i].job.id} ends at ${pJobs[i].completionTime} but ${pJobs[i + 1].job.id} starts at ${pJobs[i + 1].startTime}`);
        passed = false;
      }
    }
  }

  if (passed) {
    console.log(`\n>>> [PASS] Test 3: Continuous incoming orders processed seamlessly across dual-printer farm with zero job dropouts or concurrency violations.`);
  }

  return passed;
}

if (process.argv[1]?.endsWith("test-continuous-orders.ts")) {
  const ok = runContinuousOrdersTest();
  process.exit(ok ? 0 : 1);
}
