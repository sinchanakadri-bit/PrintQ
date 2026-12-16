import { runDurationsTest } from "./test-durations.ts";
import { runArrivalTimesTest } from "./test-arrival-times.ts";
import { runContinuousOrdersTest } from "./test-continuous-orders.ts";
import { runStarvationPreventionTest } from "./test-starvation-prevention.ts";
import { runEqualPrioritiesTest } from "./test-equal-priorities.ts";

interface TestResult {
  name: string;
  passed: boolean;
  durationMs: number;
}

async function main() {
  console.log("\n===============================================================================");
  console.log("       SJF + LINEAR AGING PRINT SCHEDULING ENGINE: MASTER TEST SUITE          ");
  console.log("===============================================================================");

  const results: TestResult[] = [];

  const runWithTimer = (name: string, fn: () => boolean): void => {
    const start = performance.now();
    let passed = false;
    try {
      passed = fn();
    } catch (err) {
      console.error(`Error during ${name}:`, err);
      passed = false;
    }
    const durationMs = Math.round(performance.now() - start);
    results.push({ name, passed, durationMs });
  };

  runWithTimer("1. Different Printing Durations", runDurationsTest);
  runWithTimer("2. Different Arrival Times", runArrivalTimesTest);
  runWithTimer("3. Continuous Incoming Orders", runContinuousOrdersTest);
  runWithTimer("4. Starvation Prevention (Pure SJF vs Aging)", runStarvationPreventionTest);
  runWithTimer("5. Equal Priority Scores & Tie Breaking", runEqualPrioritiesTest);

  console.log("\n===============================================================================");
  console.log("                           TEST SUITE SUMMARY MATRIX                           ");
  console.log("===============================================================================");
  console.log("| # | Test Suite Description                     | Status | Time (ms) |");
  console.log("|---|--------------------------------------------|--------|-----------|");
  
  let allOk = true;
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const status = r.passed ? "  PASS " : "  FAIL ";
    const num = (i + 1).toString().padStart(1, " ");
    const name = r.name.padEnd(42, " ");
    const ms = r.durationMs.toString().padStart(7, " ");
    console.log(`| ${num} | ${name} | ${status}| ${ms}   |`);
    if (!r.passed) allOk = false;
  }
  console.log("===============================================================================");

  if (allOk) {
    console.log("\n🎉 ALL 5 TEST SUITES PASSED FLAWLESSLY!\n");
    process.exit(0);
  } else {
    console.error("\n❌ SOME TESTS FAILED!\n");
    process.exit(1);
  }
}

main();
