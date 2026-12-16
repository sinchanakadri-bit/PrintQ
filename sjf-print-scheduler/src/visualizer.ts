import type { ScheduledJob, SimulationMetrics, SimulationEvent } from "./types.ts";

export class SimulationVisualizer {
  /**
   * Formats a tabular summary of all completed jobs.
   */
  public static formatJobTable(completed: ScheduledJob[]): string {
    const headers = ["Job ID", "Name", "Arrival", "Duration", "Start", "End", "Wait", "Turnaround", "Score @ Start"];
    const rows = completed.map(j => [
      j.job.id,
      j.job.name.length > 20 ? j.job.name.substring(0, 17) + "..." : j.job.name,
      j.job.arrivalTime.toString(),
      `${j.job.duration}m`,
      j.startTime.toString(),
      j.completionTime.toString(),
      `${j.waitTime}m`,
      `${j.turnaroundTime}m`,
      j.effectiveScoreAtDispatch.toFixed(2),
    ]);

    return this.renderTable(headers, rows);
  }

  /**
   * Formats an ASCII Gantt Chart showing execution schedule over time.
   */
  public static formatGanttChart(completed: ScheduledJob[], width: number = 60): string {
    if (completed.length === 0) return "No jobs completed.";

    const maxTime = Math.max(...completed.map(j => j.completionTime));
    if (maxTime === 0) return "Total time is 0.";

    const scale = width / maxTime;
    let out = "\n=== ASCII GANTT SCHEDULE ===\n";
    out += `Time scale: 0 to ${maxTime} time units (${width} characters wide)\n\n`;

    for (const job of completed) {
      const startCol = Math.round(job.startTime * scale);
      const endCol = Math.max(startCol + 1, Math.round(job.completionTime * scale));
      const waitCol = Math.round(job.job.arrivalTime * scale);

      let bar = "";
      for (let i = 0; i <= width; i++) {
        if (i >= startCol && i < endCol) {
          bar += "█";
        } else if (i >= waitCol && i < startCol) {
          bar += "░"; // waiting period
        } else {
          bar += " ";
        }
      }

      const idTag = `[${job.job.id}]`.padEnd(10);
      out += `${idTag} |${bar}| (${job.startTime} -> ${job.completionTime})\n`;
    }

    out += `Legend: ░ Waiting in Queue | █ Active Printing\n`;
    return out;
  }

  /**
   * Formats the simulation metrics into a clean report.
   */
  public static formatMetrics(metrics: SimulationMetrics): string {
    let out = "\n=== PERFORMANCE METRICS ===\n";
    out += `Total Jobs Processed    : ${metrics.completedJobs} / ${metrics.totalJobs}\n`;
    out += `Total Simulated Time    : ${metrics.simulationTime} minutes\n`;
    out += `Total Printing Time     : ${metrics.totalDurationWorked} minutes\n`;
    out += `Average Waiting Time    : ${metrics.averageWaitTime} minutes\n`;
    out += `Max Waiting Time        : ${metrics.maxWaitTime} minutes\n`;
    out += `Min Waiting Time        : ${metrics.minWaitTime} minutes\n`;
    out += `Average Turnaround Time : ${metrics.averageTurnaroundTime} minutes\n`;
    out += `Max Turnaround Time     : ${metrics.maxTurnaroundTime} minutes\n`;
    out += `Starved Jobs Count      : ${metrics.starvedJobsCount}\n`;
    out += `Overall Utilization     : ${metrics.overallUtilizationPercent}%\n`;
    out += `Execution Order         : ${metrics.dispatchedOrder.join(" -> ")}\n`;

    out += `\nPrinter Utilization Breakdown:\n`;
    for (const [id, stats] of Object.entries(metrics.printerUtilization)) {
      out += `  ${id}: ${stats.utilizationPercent}% busy (${stats.busyTime}m busy, ${stats.idleTime}m idle)\n`;
    }
    return out;
  }

  /**
   * Formats significant simulation events into a chronological timeline.
   */
  public static formatEventLog(events: SimulationEvent[], maxEvents: number = 30): string {
    let out = "\n=== SIMULATION EVENT TIMELINE ===\n";
    const slice = events.slice(0, maxEvents);
    for (const ev of slice) {
      const timeTag = `[t=${ev.timestamp.toString().padStart(4, " ")}]`;
      const typeTag = `[${ev.type.padEnd(14, " ")}]`;
      out += `${timeTag} ${typeTag} ${ev.message}\n`;
    }
    if (events.length > maxEvents) {
      out += `... and ${events.length - maxEvents} more events.\n`;
    }
    return out;
  }

  private static renderTable(headers: string[], rows: string[][]): string {
    const colWidths = headers.map((h, i) => {
      const maxRowLen = rows.reduce((max, row) => Math.max(max, (row[i] || "").length), 0);
      return Math.max(h.length, maxRowLen);
    });

    const formatRow = (cells: string[]) =>
      "| " + cells.map((c, i) => c.padEnd(colWidths[i])).join(" | ") + " |";

    const separator = "+-" + colWidths.map(w => "-".repeat(w)).join("-+-") + "-+";

    let result = "\n" + separator + "\n";
    result += formatRow(headers) + "\n";
    result += separator + "\n";
    for (const row of rows) {
      result += formatRow(row) + "\n";
    }
    result += separator + "\n";
    return result;
  }
}
