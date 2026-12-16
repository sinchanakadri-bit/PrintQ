import type { PrintJob, ScheduledJob, SimulationEvent, SimulationMetrics, SchedulerConfig } from "./types.ts";
import { SJFLinearAgingScheduler } from "./scheduler.ts";
import { Printer } from "./printer.ts";

export interface SimulationConfig {
  schedulerConfig: SchedulerConfig;
  printerCount?: number;
  starvationMultiplier?: number; // Job is starved if waitTime > starvationMultiplier * duration (default 3)
}

/**
 * Event-Driven Discrete Simulation Engine for Print Job Scheduling.
 */
export class PrintSimulationEngine {
  public readonly scheduler: SJFLinearAgingScheduler;
  public readonly printers: Printer[] = [];
  public readonly events: SimulationEvent[] = [];
  public readonly completedJobs: ScheduledJob[] = [];
  public currentTime: number = 0;
  private pendingArrivals: PrintJob[] = [];
  private starvationMultiplier: number;

  constructor(config: SimulationConfig) {
    this.scheduler = new SJFLinearAgingScheduler(config.schedulerConfig);
    const printerCount = config.printerCount ?? 1;
    for (let i = 1; i <= printerCount; i++) {
      this.printers.push(new Printer(`PRINTER-${i}`, `Print Station ${i}`));
    }
    this.starvationMultiplier = config.starvationMultiplier ?? 3.0;
  }

  /**
   * Submit a job to the simulation.
   */
  public submitJob(job: PrintJob): void {
    if (job.arrivalTime <= this.currentTime) {
      // Job has already arrived or arrives right now
      this.scheduler.enqueue(job);
      this.recordEvent({
        type: 'JOB_ARRIVED',
        timestamp: this.currentTime,
        job: { ...job },
        message: `Job '${job.id}' (${job.name}, duration: ${job.duration}m) entered queue at t=${this.currentTime}`,
        queueSnapshot: this.scheduler.getAllAvailableSnapshots(this.currentTime),
      });
    } else {
      // Future incoming order
      this.pendingArrivals.push({ ...job });
      this.pendingArrivals.sort((a, b) => a.arrivalTime - b.arrivalTime);
    }
  }

  /**
   * Submit multiple jobs at once.
   */
  public submitJobs(jobs: PrintJob[]): void {
    for (const job of jobs) {
      this.submitJob(job);
    }
  }

  /**
   * Run the simulation until all pending arrivals and queued jobs have finished.
   */
  public run(): SimulationMetrics {
    this.recordEvent({
      type: 'SIMULATION_START',
      timestamp: this.currentTime,
      message: `Simulation started at t=${this.currentTime} with ${this.printers.length} printer(s) and aging rate α=${this.scheduler.config.agingRate}`,
    });

    while (this.hasMoreWork()) {
      this.step();
    }

    // Finalize printer idle times
    for (const printer of this.printers) {
      printer.finalizeMetrics(this.currentTime);
    }

    this.recordEvent({
      type: 'SIMULATION_END',
      timestamp: this.currentTime,
      message: `Simulation ended at t=${this.currentTime}. Completed ${this.completedJobs.length} jobs.`,
    });

    return this.calculateMetrics();
  }

  /**
   * Run simulation up to a specific time ceiling.
   * Useful for continuous streaming scenarios where orders are injected dynamically.
   */
  public runUntilTime(maxTime: number): void {
    while (this.hasMoreWork() && this.currentTime < maxTime) {
      // Peek next earliest timestamp among:
      // 1. Next job arrival
      // 2. Next printer completion
      const nextTime = this.findNextEventTime();
      if (nextTime !== undefined && nextTime > maxTime) {
        // Advance time to maxTime and process any available dispatches
        this.advanceTime(maxTime);
        this.dispatchAvailablePrinters();
        break;
      }
      this.step();
    }
    if (this.currentTime < maxTime) {
      this.advanceTime(maxTime);
    }
  }

  /**
   * Executes a single discrete event step.
   */
  public step(): void {
    // 1. Process any pending arrivals whose arrivalTime <= currentTime
    this.processArrivalsUpTo(this.currentTime);

    // 2. Complete any jobs on printers that finish at currentTime
    this.processCompletionsAt(this.currentTime);

    // 3. Dispatch available printers to highest priority queued jobs
    this.dispatchAvailablePrinters();

    // 4. Advance time to the next critical event timestamp
    if (this.hasMoreWork()) {
      const nextEventTime = this.findNextEventTime();
      if (nextEventTime !== undefined && nextEventTime > this.currentTime) {
        this.advanceTime(nextEventTime);
        // Process arrivals at new time
        this.processArrivalsUpTo(this.currentTime);
        // Process completions at new time
        this.processCompletionsAt(this.currentTime);
        // Dispatch again
        this.dispatchAvailablePrinters();
      }
    }
  }

  /**
   * Checks whether there is still pending work in the system.
   */
  public hasMoreWork(): boolean {
    const hasPendingArrivals = this.pendingArrivals.length > 0;
    const hasQueuedJobs = this.scheduler.size() > 0;
    const hasBusyPrinters = this.printers.some(p => p.status === 'BUSY');
    return hasPendingArrivals || hasQueuedJobs || hasBusyPrinters;
  }

  /**
   * Advances simulation time to targetTime, logging time leaps if idle.
   */
  private advanceTime(targetTime: number): void {
    if (targetTime < this.currentTime) return;
    this.currentTime = targetTime;
  }

  /**
   * Ingests any pending arrivals that have arrived by targetTime.
   */
  private processArrivalsUpTo(targetTime: number): void {
    while (this.pendingArrivals.length > 0 && this.pendingArrivals[0].arrivalTime <= targetTime) {
      const job = this.pendingArrivals.shift()!;
      this.scheduler.enqueue(job);
      this.recordEvent({
        type: 'JOB_ARRIVED',
        timestamp: job.arrivalTime,
        job: { ...job },
        message: `Job '${job.id}' (${job.name}, duration: ${job.duration}m) arrived at t=${job.arrivalTime}`,
        queueSnapshot: this.scheduler.getAllAvailableSnapshots(this.currentTime),
      });
    }
  }

  /**
   * Completes any jobs on printers finishing at or before targetTime.
   */
  private processCompletionsAt(targetTime: number): void {
    for (const printer of this.printers) {
      if (printer.status === 'BUSY' && printer.busyUntil <= targetTime) {
        const finished = printer.finishJob(printer.busyUntil);
        this.completedJobs.push(finished);
        this.recordEvent({
          type: 'JOB_COMPLETED',
          timestamp: finished.completionTime,
          job: finished.job,
          printerId: printer.id,
          message: `Job '${finished.job.id}' completed on ${printer.name} at t=${finished.completionTime} (wait: ${finished.waitTime}m, turnaround: ${finished.turnaroundTime}m)`,
        });
      }
    }
  }

  /**
   * For all currently idle printers, dispatch the highest priority available jobs.
   */
  private dispatchAvailablePrinters(): void {
    const idlePrinters = this.printers.filter(p => p.isIdle(this.currentTime));

    for (const printer of idlePrinters) {
      if (!this.scheduler.hasAvailable(this.currentTime)) {
        break; // No available jobs ready to print right now
      }

      const nextJob = this.scheduler.dequeueNext(this.currentTime);
      if (!nextJob) break;

      const score = this.scheduler.calculateScore(nextJob, this.currentTime);
      const scheduled = printer.assignJob(nextJob, this.currentTime, score);

      this.recordEvent({
        type: 'JOB_DISPATCHED',
        timestamp: this.currentTime,
        job: nextJob,
        printerId: printer.id,
        message: `Job '${nextJob.id}' (${nextJob.name}, dur: ${nextJob.duration}m, score: ${score.toFixed(2)}) dispatched to ${printer.name} at t=${this.currentTime}`,
        queueSnapshot: this.scheduler.getAllAvailableSnapshots(this.currentTime),
      });
    }
  }

  /**
   * Determines the earliest future timestamp across arrivals and printer completions.
   */
  private findNextEventTime(): number | undefined {
    const candidateTimes: number[] = [];

    // Earliest pending arrival
    if (this.pendingArrivals.length > 0) {
      candidateTimes.push(this.pendingArrivals[0].arrivalTime);
    }

    // Earliest printer completion
    for (const printer of this.printers) {
      if (printer.status === 'BUSY') {
        candidateTimes.push(printer.busyUntil);
      }
    }

    // If queue has jobs with future arrival time
    const nextQueueArrival = this.scheduler.getNextArrivalTime();
    if (nextQueueArrival !== undefined && nextQueueArrival > this.currentTime) {
      candidateTimes.push(nextQueueArrival);
    }

    const futureTimes = candidateTimes.filter(t => t > this.currentTime);
    if (futureTimes.length === 0) return undefined;
    return Math.min(...futureTimes);
  }

  private recordEvent(event: SimulationEvent): void {
    this.events.push(event);
  }

  /**
   * Computes comprehensive execution metrics and statistics.
   */
  public calculateMetrics(): SimulationMetrics {
    const totalJobs = this.completedJobs.length;
    if (totalJobs === 0) {
      return {
        totalJobs: 0,
        completedJobs: 0,
        totalDurationWorked: 0,
        simulationTime: this.currentTime,
        averageWaitTime: 0,
        maxWaitTime: 0,
        minWaitTime: 0,
        averageTurnaroundTime: 0,
        maxTurnaroundTime: 0,
        minTurnaroundTime: 0,
        printerUtilization: {},
        overallUtilizationPercent: 0,
        starvedJobsCount: 0,
        dispatchedOrder: [],
      };
    }

    const waitTimes = this.completedJobs.map(j => j.waitTime);
    const turnaroundTimes = this.completedJobs.map(j => j.turnaroundTime);
    const totalDurationWorked = this.completedJobs.reduce((sum, j) => sum + j.job.duration, 0);

    const sumWait = waitTimes.reduce((a, b) => a + b, 0);
    const sumTurnaround = turnaroundTimes.reduce((a, b) => a + b, 0);

    const printerUtilization: SimulationMetrics['printerUtilization'] = {};
    let totalBusy = 0;

    for (const p of this.printers) {
      const busy = p.totalBusyTime;
      const totalTime = Math.max(this.currentTime, 1);
      const util = (busy / totalTime) * 100;
      printerUtilization[p.id] = {
        busyTime: busy,
        idleTime: p.totalIdleTime,
        utilizationPercent: Number(util.toFixed(2)),
      };
      totalBusy += busy;
    }

    const totalCapacity = this.printers.length * Math.max(this.currentTime, 1);
    const overallUtilizationPercent = Number(((totalBusy / totalCapacity) * 100).toFixed(2));

    const starvedJobs = this.completedJobs.filter(
      j => j.waitTime > (this.starvationMultiplier * j.job.duration)
    );

    return {
      totalJobs,
      completedJobs: totalJobs,
      totalDurationWorked,
      simulationTime: this.currentTime,
      averageWaitTime: Number((sumWait / totalJobs).toFixed(2)),
      maxWaitTime: Math.max(...waitTimes),
      minWaitTime: Math.min(...waitTimes),
      averageTurnaroundTime: Number((sumTurnaround / totalJobs).toFixed(2)),
      maxTurnaroundTime: Math.max(...turnaroundTimes),
      minTurnaroundTime: Math.min(...turnaroundTimes),
      printerUtilization,
      overallUtilizationPercent,
      starvedJobsCount: starvedJobs.length,
      dispatchedOrder: this.completedJobs.map(j => j.job.id),
    };
  }
}
