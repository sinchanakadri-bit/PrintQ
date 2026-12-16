/**
 * Type definitions for SJF + Linear Aging Print Job Scheduling Engine
 */

export interface PrintJob {
  /** Unique job identifier */
  id: string;
  /** Human-readable name or description */
  name: string;
  /** Estimated duration required to complete the print job (in minutes/time units) */
  duration: number;
  /** Simulation timestamp when the job entered the system */
  arrivalTime: number;
  /** Optional customer / submitter name */
  customer?: string;
  /** Optional print-specific metadata (e.g. layers, material, bed temp) */
  metadata?: Record<string, unknown>;
}

export type JobStatus = 'QUEUED' | 'PRINTING' | 'COMPLETED' | 'CANCELLED';

export interface JobScoreSnapshot {
  job: PrintJob;
  currentTime: number;
  waitTime: number;
  rawDuration: number;
  agingBonus: number;
  effectiveScore: number;
}

export interface ScheduledJob {
  job: PrintJob;
  printerId: string;
  startTime: number;
  completionTime: number;
  waitTime: number;
  turnaroundTime: number;
  effectiveScoreAtDispatch: number;
}

export type TieBreakerStrategy = 'FIFO' | 'LIFO' | 'SHORTER_INITIAL_DURATION' | 'ID';

export interface SchedulerConfig {
  /**
   * Linear aging rate (alpha >= 0).
   * Effective score = duration - (alpha * waitTime).
   * Lower score has higher priority.
   * alpha = 0 is pure Shortest Job First (SJF).
   * alpha > 0 applies linear aging to prevent starvation.
   */
  agingRate: number;
  /** Strategy to break ties when two jobs have the exact same priority score */
  tieBreaker?: TieBreakerStrategy;
  /** Precision epsilon for floating point score comparisons */
  epsilon?: number;
}

export type SimulationEventType =
  | 'JOB_ARRIVED'
  | 'JOB_DISPATCHED'
  | 'JOB_COMPLETED'
  | 'QUEUE_TICK'
  | 'SIMULATION_START'
  | 'SIMULATION_END';

export interface SimulationEvent {
  type: SimulationEventType;
  timestamp: number;
  job?: PrintJob;
  printerId?: string;
  message: string;
  queueSnapshot?: JobScoreSnapshot[];
}

export interface SimulationMetrics {
  totalJobs: number;
  completedJobs: number;
  totalDurationWorked: number;
  simulationTime: number;
  averageWaitTime: number;
  maxWaitTime: number;
  minWaitTime: number;
  averageTurnaroundTime: number;
  maxTurnaroundTime: number;
  minTurnaroundTime: number;
  printerUtilization: Record<string, {
    busyTime: number;
    idleTime: number;
    utilizationPercent: number;
  }>;
  overallUtilizationPercent: number;
  starvedJobsCount: number; // e.g. waitTime > 3x duration
  dispatchedOrder: string[]; // Job IDs in the order they were dispatched
}
