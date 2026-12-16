# SJF + Linear Aging Print Job Scheduling Engine

A high-performance, deterministic, independent TypeScript implementation of **Shortest Job First (SJF) with Linear Aging** tailored for simulated print jobs (3D printing farms, industrial document presses, batch plotters).

---

## 📖 Mathematical Formulation

### 1. Pure Shortest Job First (SJF)
In standard pure SJF, priority is determined strictly by the print duration $d_i$:

$$\text{Priority}(J_i) = d_i \quad (\text{Lower is better})$$

- **Advantage:** Minimizes average waiting time across all jobs when jobs arrive simultaneously.
- **Critical Flaw (Starvation):** If short jobs arrive continuously, longer jobs will wait forever without being dispatched.

### 2. Linear Aging
To guarantee starvation prevention, linear aging introduces an accumulated age factor proportional to the time the job has waited in the queue:

$$w_i(t) = \max(0, \, t - a_i)$$

$$\text{EffectiveScore}(J_i, t) = d_i - (\alpha \times w_i(t))$$

Where:
- $d_i$: Initial estimated print duration (minutes/hours)
- $a_i$: Arrival timestamp when the order was submitted
- $t$: Current simulation dispatch timestamp
- $w_i(t)$: Elapsed wait time in queue
- $\alpha \ge 0$: Linear aging rate (units of duration deducted per unit of wait time)

### 3. Scheduling Decision Rule
When any printer becomes available at time $t$:
1. **Primary Key:** Lowest $\text{EffectiveScore}(J_i, t)$.
2. **Secondary Key (Tie-Breaker):** Configurable strategy (default: `FIFO`, favoring earlier arrival time $a_i$).
3. **Tertiary Key (Deterministic Fallback):** Lexicographical order of `Job ID`.

---

## 🚀 Quick Start

Run the complete test suite or specific scenario runners using the TypeScript runtime:

```bash
# Run all 5 test suites with the summary matrix
agy-node --experimental-strip-types src/tests/run-all.ts

# Or run individual test scenarios
agy-node --experimental-strip-types src/tests/test-durations.ts
agy-node --experimental-strip-types src/tests/test-arrival-times.ts
agy-node --experimental-strip-types src/tests/test-continuous-orders.ts
agy-node --experimental-strip-types src/tests/test-starvation-prevention.ts
agy-node --experimental-strip-types src/tests/test-equal-priorities.ts

# Run the live interactive demo
agy-node --experimental-strip-types src/index.ts
```

---

## 🧪 Validated Test Scenarios

### 1. Different Printing Durations (`test-durations.ts`)
- **Objective:** Validates baseline SJF behavior where jobs arriving at $t=0$ with durations ranging from 2m to 45m are dispatched in exact ascending duration order.
- **Result:** Dispatched in exact order: 2m $\to$ 5m $\to$ 15m $\to$ 30m $\to$ 45m with 100% printer utilization.

### 2. Different Arrival Times (`test-arrival-times.ts`)
- **Objective:** Validates dynamic arrival interleaving, idle time tracking, and non-preemption.
- **Result:** Shorter jobs arriving during long prints are queued and dispatched as soon as the printer completes its active print, and idle gaps (e.g. 8 min idle window) are accurately logged.

### 3. Continuous Incoming Orders (`test-continuous-orders.ts`)
- **Objective:** Simulates a busy print farm (2 concurrent print stations) with 16 continuous incoming customer orders arriving dynamically over time.
- **Result:** Zero job dropouts, zero overlapping executions, dual-station utilization over 89%, and bounded waiting times.

### 4. Starvation Prevention (`test-starvation-prevention.ts`)
- **Objective:** Direct head-to-head comparison between Pure SJF ($\alpha = 0$) and SJF + Linear Aging ($\alpha = 0.8$) under a barrage of incoming 5-minute prints against a 30-minute wing mockup.
- **Result:**
  - **Pure SJF:** Long job was starved until rank #11 (dead last), waiting 50 minutes.
  - **SJF + Aging:** Long job's effective score dropped from 30.0 down to 2.0 at $t=35$, jumping ahead of incoming short jobs to rank #8 and cutting waiting time by 30%.

### 5. Equal Priority Scores (`test-equal-priorities.ts`)
- **Objective:** Tests mathematical score convergence where older long jobs and newer short jobs produce the exact same score at the dispatch instant.
- **Result:** Verifies configurable tie-breaking strategies (`FIFO`, `SHORTER_INITIAL_DURATION`, `ID`) with 100% deterministic, reproducible dispatch order.

---

## 📁 Project Architecture

```
sjf-print-scheduler/
├── package.json
├── tsconfig.json
├── README.md
└── src/
    ├── types.ts          # Core type definitions (PrintJob, ScheduledJob, Metrics)
    ├── scheduler.ts      # Core SJF + Linear Aging priority queue engine
    ├── printer.ts        # Printer execution abstraction and state management
    ├── simulation.ts     # Discrete-event simulation engine with metrics
    ├── visualizer.ts     # ASCII Gantt chart, metrics formatter, and table renderer
    ├── index.ts          # Library exports and quick demo
    └── tests/
        ├── run-all.ts                    # Master test runner
        ├── test-durations.ts             # Test 1: Variable durations
        ├── test-arrival-times.ts         # Test 2: Variable arrival times
        ├── test-continuous-orders.ts     # Test 3: Continuous incoming stream
        ├── test-starvation-prevention.ts # Test 4: Pure SJF vs Aging comparison
        └── test-equal-priorities.ts      # Test 5: Tie-breaking & equal scores
```
