import type { PrintJob, JobScoreSnapshot, SchedulerConfig, TieBreakerStrategy } from "./types.ts";

/**
 * Shortest Job First (SJF) Scheduler with Linear Aging.
 * 
 * Priority Function:
 *   score(J, t) = duration - (agingRate * waitTime(t))
 *   where waitTime(t) = max(0, t - arrivalTime)
 * 
 * Lower score = Higher priority (dispatched sooner).
 * When agingRate = 0, this behaves as strict pure SJF.
 * When agingRate > 0, long-waiting jobs gain priority over time, preventing starvation.
 */
export class SJFLinearAgingScheduler {
  private queue: PrintJob[] = [];
  public readonly config: Required<SchedulerConfig>;

  constructor(config: SchedulerConfig) {
    if (config.agingRate < 0) {
      throw new Error(`Aging rate must be non-negative, received: ${config.agingRate}`);
    }
    this.config = {
      agingRate: config.agingRate,
      tieBreaker: config.tieBreaker ?? 'FIFO',
      epsilon: config.epsilon ?? 1e-9,
    };
  }

  /**
   * Adds a new print job into the queue.
   */
  public enqueue(job: PrintJob): void {
    if (job.duration <= 0) {
      throw new Error(`PrintJob '${job.id}' duration must be positive, received: ${job.duration}`);
    }
    if (job.arrivalTime < 0) {
      throw new Error(`PrintJob '${job.id}' arrivalTime must be non-negative, received: ${job.arrivalTime}`);
    }
    if (this.queue.some(j => j.id === job.id)) {
      throw new Error(`PrintJob with id '${job.id}' is already queued`);
    }
    this.queue.push({ ...job });
  }

  /**
   * Calculates the current effective priority score for a job at a given time.
   * Lower score means higher priority.
   */
  public calculateScore(job: PrintJob, currentTime: number): number {
    const waitTime = Math.max(0, currentTime - job.arrivalTime);
    const agingBonus = this.config.agingRate * waitTime;
    return job.duration - agingBonus;
  }

  /**
   * Creates a detailed snapshot of a job's scoring metrics at currentTime.
   */
  public getJobSnapshot(job: PrintJob, currentTime: number): JobScoreSnapshot {
    const waitTime = Math.max(0, currentTime - job.arrivalTime);
    const agingBonus = this.config.agingRate * waitTime;
    const effectiveScore = job.duration - agingBonus;

    return {
      job: { ...job },
      currentTime,
      waitTime,
      rawDuration: job.duration,
      agingBonus,
      effectiveScore,
    };
  }

  /**
   * Compares two jobs at currentTime based on:
   * 1. Effective score (lower score = higher priority)
   * 2. Configured tie-breaker if scores are within epsilon
   * 3. Deterministic fallback (Job ID lexicographical ordering)
   */
  public compareJobs(a: PrintJob, b: PrintJob, currentTime: number): number {
    const scoreA = this.calculateScore(a, currentTime);
    const scoreB = this.calculateScore(b, currentTime);
    const diff = scoreA - scoreB;

    // Check if scores differ beyond floating-point epsilon
    if (Math.abs(diff) > this.config.epsilon) {
      return diff; // negative if a has smaller score (higher priority)
    }

    // Tie-breaker handling
    switch (this.config.tieBreaker) {
      case 'FIFO': {
        // Earlier arrival gets priority
        const arrivalDiff = a.arrivalTime - b.arrivalTime;
        if (Math.abs(arrivalDiff) > this.config.epsilon) {
          return arrivalDiff;
        }
        break;
      }
      case 'LIFO': {
        // Later arrival gets priority
        const arrivalDiff = b.arrivalTime - a.arrivalTime;
        if (Math.abs(arrivalDiff) > this.config.epsilon) {
          return arrivalDiff;
        }
        break;
      }
      case 'SHORTER_INITIAL_DURATION': {
        const durDiff = a.duration - b.duration;
        if (Math.abs(durDiff) > this.config.epsilon) {
          return durDiff;
        }
        break;
      }
      case 'ID':
      default:
        break;
    }

    // Secondary tie-breaker fallback: shorter initial duration if not yet tried
    if (this.config.tieBreaker !== 'SHORTER_INITIAL_DURATION') {
      const durDiff = a.duration - b.duration;
      if (Math.abs(durDiff) > this.config.epsilon) {
        return durDiff;
      }
    }

    // Tertiary tie-breaker: deterministic lexicographical ID comparison
    return a.id.localeCompare(b.id);
  }

  /**
   * Returns all jobs that have arrived by currentTime, ordered by priority.
   */
  public getAvailableJobs(currentTime: number): PrintJob[] {
    return this.queue
      .filter(job => job.arrivalTime <= currentTime)
      .sort((a, b) => this.compareJobs(a, b, currentTime));
  }

  /**
   * Returns snapshots of all available jobs ordered by priority.
   */
  public getAllAvailableSnapshots(currentTime: number): JobScoreSnapshot[] {
    return this.getAvailableJobs(currentTime).map(job => this.getJobSnapshot(job, currentTime));
  }

  /**
   * Peeks at the next job to be dispatched at currentTime without removing it.
   */
  public peekNext(currentTime: number): PrintJob | undefined {
    const available = this.getAvailableJobs(currentTime);
    return available[0];
  }

  /**
   * Dequeues the next highest-priority job that is available at currentTime.
   */
  public dequeueNext(currentTime: number): PrintJob | undefined {
    const nextJob = this.peekNext(currentTime);
    if (!nextJob) return undefined;

    const idx = this.queue.findIndex(j => j.id === nextJob.id);
    if (idx !== -1) {
      this.queue.splice(idx, 1);
    }
    return nextJob;
  }

  /**
   * Checks if there are any jobs available to run at currentTime.
   */
  public hasAvailable(currentTime: number): boolean {
    return this.queue.some(job => job.arrivalTime <= currentTime);
  }

  /**
   * Gets total number of queued jobs (both arrived and pending arrival).
   */
  public size(): number {
    return this.queue.length;
  }

  /**
   * Checks if queue is completely empty.
   */
  public isEmpty(): boolean {
    return this.queue.length === 0;
  }

  /**
   * Returns earliest arrival time among remaining queued jobs.
   */
  public getNextArrivalTime(): number | undefined {
    if (this.queue.length === 0) return undefined;
    return Math.min(...this.queue.map(j => j.arrivalTime));
  }

  /**
   * Removes a specific job by ID (e.g. user cancelled order).
   */
  public remove(jobId: string): boolean {
    const idx = this.queue.findIndex(j => j.id === jobId);
    if (idx !== -1) {
      this.queue.splice(idx, 1);
      return true;
    }
    return false;
  }

  /**
   * Returns raw clone of all currently queued jobs.
   */
  public getRawQueue(): PrintJob[] {
    return this.queue.map(j => ({ ...j }));
  }

  /**
   * Clears the queue.
   */
  public clear(): void {
    this.queue = [];
  }
}
