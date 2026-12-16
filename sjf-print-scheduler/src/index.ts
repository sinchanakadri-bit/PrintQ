export * from "./types.ts";
export * from "./scheduler.ts";
export * from "./printer.ts";
export * from "./simulation.ts";
export * from "./visualizer.ts";

import { PrintSimulationEngine } from "./simulation.ts";
import { SimulationVisualizer } from "./visualizer.ts";
import type { PrintJob } from "./types.ts";

function runQuickDemo() {
  console.log("=== SJF + LINEAR AGING PRINT SCHEDULING ENGINE DEMO ===");
  
  const sampleJobs: PrintJob[] = [
    { id: "P-101", name: "High-Res Dental Mold", duration: 18, arrivalTime: 0, customer: "Dr. Smith" },
    { id: "P-102", name: "Rapid Drone Propeller", duration: 6, arrivalTime: 2, customer: "AeroTech" },
    { id: "P-103", name: "Architectural Tower 1:500", duration: 40, arrivalTime: 4, customer: "Skyline Studio" },
    { id: "P-104", name: "Snap-Fit Electronics Case", duration: 8, arrivalTime: 10, customer: "Nexus IoT" },
    { id: "P-105", name: "Medical Ventilator Valve", duration: 3, arrivalTime: 12, customer: "CareHealth" },
  ];

  const engine = new PrintSimulationEngine({
    schedulerConfig: {
      agingRate: 0.5,
      tieBreaker: 'FIFO',
    },
    printerCount: 1,
  });

  engine.submitJobs(sampleJobs);
  const metrics = engine.run();

  console.log(SimulationVisualizer.formatJobTable(engine.completedJobs));
  console.log(SimulationVisualizer.formatGanttChart(engine.completedJobs));
  console.log(SimulationVisualizer.formatMetrics(metrics));
}

// Run quick demo if executed directly
if (process.argv[1]?.endsWith("index.ts")) {
  runQuickDemo();
}
