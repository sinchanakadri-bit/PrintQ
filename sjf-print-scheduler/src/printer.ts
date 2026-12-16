import type { PrintJob, ScheduledJob } from "./types.ts";

export type PrinterStatus = 'IDLE' | 'BUSY';

/**
 * Represents a physical or simulated printing machine.
 */
export class Printer {
  public readonly id: string;
  public readonly name: string;
  public status: PrinterStatus = 'IDLE';
  public currentJob: ScheduledJob | null = null;
  public busyUntil: number = 0;
  public totalBusyTime: number = 0;
  public totalIdleTime: number = 0;
  private lastStateChangeTime: number = 0;

  constructor(id: string, name?: string) {
    this.id = id;
    this.name = name ?? `Printer-${id}`;
  }

  /**
   * Check if printer is free to take a new job at currentTime.
   */
  public isIdle(currentTime: number): boolean {
    return this.status === 'IDLE' || currentTime >= this.busyUntil;
  }

  /**
   * Assigns and starts a job on this printer.
   */
  public assignJob(job: PrintJob, startTime: number, effectiveScore: number): ScheduledJob {
    if (this.status === 'BUSY' && startTime < this.busyUntil) {
      throw new Error(`Printer '${this.id}' is currently busy until ${this.busyUntil}, cannot start job '${job.id}' at ${startTime}`);
    }

    // Accumulate idle time prior to this job start
    if (startTime > this.lastStateChangeTime) {
      this.totalIdleTime += (startTime - this.lastStateChangeTime);
    }

    const completionTime = startTime + job.duration;
    const waitTime = startTime - job.arrivalTime;
    const turnaroundTime = completionTime - job.arrivalTime;

    const scheduled: ScheduledJob = {
      job: { ...job },
      printerId: this.id,
      startTime,
      completionTime,
      waitTime,
      turnaroundTime,
      effectiveScoreAtDispatch: effectiveScore,
    };

    this.status = 'BUSY';
    this.currentJob = scheduled;
    this.busyUntil = completionTime;
    this.lastStateChangeTime = startTime;

    return scheduled;
  }

  /**
   * Finishes the current job at completionTime.
   */
  public finishJob(completionTime: number): ScheduledJob {
    if (!this.currentJob) {
      throw new Error(`Printer '${this.id}' has no active job to finish`);
    }

    const finished = this.currentJob;
    this.totalBusyTime += finished.job.duration;
    this.status = 'IDLE';
    this.currentJob = null;
    this.lastStateChangeTime = completionTime;

    return finished;
  }

  /**
   * Finalizes idle accounting up to the end of simulation.
   */
  public finalizeMetrics(endTime: number): void {
    if (this.status === 'IDLE' && endTime > this.lastStateChangeTime) {
      this.totalIdleTime += (endTime - this.lastStateChangeTime);
      this.lastStateChangeTime = endTime;
    }
  }

  /**
   * Resets printer metrics and state.
   */
  public reset(): void {
    this.status = 'IDLE';
    this.currentJob = null;
    this.busyUntil = 0;
    this.totalBusyTime = 0;
    this.totalIdleTime = 0;
    this.lastStateChangeTime = 0;
  }
}
