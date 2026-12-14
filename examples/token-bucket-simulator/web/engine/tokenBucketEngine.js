// Pure Token Bucket Highway Toll Station simulation engine.
// Decoupled from DOM/UI so state transitions remain deterministic and consistent.

const EPSILON = 1e-9;
const MAX_LOGS = 200;
const LANE_COUNT = 3;
const GATE_X = 62;          // Percentage X coordinate of the ETC toll barrier
const CHECK_X = 50;         // Position where a vehicle reaches the toll sensor
const PASS_COUNT_X = 73;    // Position where vehicle is confirmed passed
const EXIT_X = 110;         // Position where vehicle leaves the viewport

const VEHICLE_VARIANTS = [
  { type: 'supercar-orange', color: '#ea580c', accent: '#fb923c' },
  { type: 'supercar-black',  color: '#0f172a', accent: '#eab308' },
];

export const DEFAULT_CONFIG = Object.freeze({
  capacity: 10,
  refillRate: 2,
  requestCost: 1,
  initialTokens: 10,
  arrivalIntervalSec: 0.8,
  queueOnEmpty: true,
});

export function formatSimTime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatVehicleId(id) {
  return `#${String(id).padStart(3, '0')}`;
}

export function validateConfig(raw) {
  const errors = {};
  const capacity = Number(raw.capacity);
  const refillRate = Number(raw.refillRate);
  const requestCost = Number(raw.requestCost);
  const initialTokens = Number(raw.initialTokens);
  const arrivalIntervalSec = Number(raw.arrivalIntervalSec);

  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) {
    errors.capacity = 'Must be an integer between 1 and 30.';
  }
  if (!Number.isFinite(refillRate) || refillRate < 0.5 || refillRate > 20) {
    errors.refillRate = 'Must be between 0.5 and 20 tokens/sec.';
  }
  if (!Number.isInteger(requestCost) || requestCost < 1) {
    errors.requestCost = 'Must be an integer of at least 1.';
  } else if (!errors.capacity && requestCost > capacity) {
    errors.requestCost = `Cannot exceed Bucket Capacity (${capacity}).`;
  }
  if (!Number.isInteger(initialTokens) || initialTokens < 0) {
    errors.initialTokens = 'Must be an integer of 0 or greater.';
  } else if (!errors.capacity && initialTokens > capacity) {
    errors.initialTokens = `Cannot exceed Bucket Capacity (${capacity}).`;
  }
  if (!Number.isFinite(arrivalIntervalSec) || arrivalIntervalSec < 0.2 || arrivalIntervalSec > 5) {
    errors.arrivalIntervalSec = 'Must be between 0.2s and 5.0s.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    config: {
      capacity,
      refillRate,
      requestCost,
      initialTokens,
      arrivalIntervalSec,
      queueOnEmpty: Boolean(raw.queueOnEmpty),
    },
  };
}

export class TokenBucketEngine {
  constructor(initialConfig = DEFAULT_CONFIG) {
    this.config = { ...DEFAULT_CONFIG, ...initialConfig };
    this.listeners = new Set();
    this._initState();
  }

  _initState() {
    this.status = 'idle'; // 'idle' | 'running' | 'paused'
    this.speed = 1;
    this.simTimeMs = 0;

    // Core Token Bucket state
    this.tokens = this.config.initialTokens;
    this.refillLogRemainder = 0;

    // Traffic & gate state
    this.nextVehicleId = 1;
    this.vehicles = [];
    this.waitingQueue = []; // Ordered list of vehicle IDs
    this.spawnAccumulatorMs = 0;
    this.barrierOpen = false;
    this.barrierHoldMs = 0;
    this.trafficLight = 'green'; // 'green' | 'red'
    this.warningMessage = '';
    this.warningTimerMs = 0;

    // Visual pulse counters (incremented on events so UI can animate)
    this.lastConsumePulse = 0;
    this.lastRefillPulse = 0;
    this.lastRefillAmount = 0;
    this.lastGateEvent = null; // { seq, kind: 'consume' | 'deny', lane, label }
    this.gateEventSeq = 0;
    this.burstPending = 0;
    this.burstGapMs = 0;

    // Process flow highlight state
    this.activeStep = 'idle'; // 'idle' | 'arrive' | 'check' | 'decision_yes' | 'decision_no' | 'consume' | 'open_barrier' | 'pass' | 'close_barrier' | 'queue' | 'wait_refill' | 'retry'
    this.lastDecision = null; // 'yes' | 'no' | null

    // Statistics
    this.stats = {
      vehiclesPassed: 0,
      vehiclesWaitingTotal: 0,
      vehiclesRejected: 0,
      totalRefilled: 0,
      totalConsumed: 0,
    };

    this.logs = [];
    this.logSeq = 0;
    this._log('info', 'Simulation initialized. Ready to control highway traffic.');
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  _emit() {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  _log(level, message) {
    this.logSeq += 1;
    this.logs.unshift({
      seq: this.logSeq,
      time: formatSimTime(this.simTimeMs),
      level, // 'success' | 'warning' | 'error' | 'refill' | 'info'
      message,
    });
    if (this.logs.length > MAX_LOGS) {
      this.logs.length = MAX_LOGS;
    }
  }

  getSnapshot() {
    const wholeTokens = Math.floor(this.tokens + EPSILON);
    const ratio = this.config.capacity > 0 ? this.tokens / this.config.capacity : 0;
    let bucketHealth = 'green';
    if (wholeTokens < this.config.requestCost || wholeTokens === 0) {
      bucketHealth = 'red';
    } else if (ratio < 0.4) {
      bucketHealth = 'orange';
    }

    return {
      status: this.status,
      speed: this.speed,
      simTimeMs: this.simTimeMs,
      simTimeFormatted: formatSimTime(this.simTimeMs),
      config: { ...this.config },
      tokens: this.tokens,
      wholeTokens,
      bucketHealth,
      vehicles: this.vehicles.map((v) => ({ ...v })),
      waitingCount: this.waitingQueue.length,
      barrierOpen: this.barrierOpen,
      trafficLight: this.trafficLight,
      warningMessage: this.warningMessage,
      lastConsumePulse: this.lastConsumePulse,
      lastRefillPulse: this.lastRefillPulse,
      lastRefillAmount: this.lastRefillAmount,
      lastGateEvent: this.lastGateEvent,
      activeStep: this.activeStep,
      lastDecision: this.lastDecision,
      stats: { ...this.stats },
      logs: this.logs,
    };
  }

  // --- Controls ---

  start() {
    if (this.status === 'running') return;
    this.status = 'running';
    this.spawnAccumulatorMs = this.config.arrivalIntervalSec * 1000 * 0.65;
    this._log('info', 'Simulation started.');
    this._emit();
  }

  pause() {
    if (this.status !== 'running') return;
    this.status = 'paused';
    this._log('info', 'Simulation paused. Token balance preserved.');
    this._emit();
  }

  resume() {
    if (this.status !== 'paused') return;
    this.status = 'running';
    this._log('info', 'Simulation resumed.');
    this._emit();
  }

  reset() {
    this._initState();
    this._emit();
  }

  setSpeed(speed) {
    const allowed = [0.5, 1, 2, 5];
    if (!allowed.includes(speed)) return;
    this.speed = speed;
    this._emit();
  }

  updateConfig(partial) {
    const merged = { ...this.config, ...partial };
    const result = validateConfig(merged);
    if (!result.valid) {
      return result;
    }

    const prevCapacity = this.config.capacity;
    const prevInitial = this.config.initialTokens;
    this.config = result.config;

    // Never allow current tokens to exceed updated capacity
    if (this.tokens > this.config.capacity) {
      this.tokens = this.config.capacity;
    }
    // If simulation hasn't started yet and initialTokens changed, reflect immediately
    if (this.status === 'idle' && this.vehicles.length === 0 && this.simTimeMs === 0) {
      if (this.config.initialTokens !== prevInitial || this.config.capacity !== prevCapacity) {
        this.tokens = Math.min(this.config.initialTokens, this.config.capacity);
      }
    }

    // If switched to strict reject mode while vehicles are waiting, release/reject queued?
    // Keep already queued vehicles processing cleanly; new vehicles will follow the new rule.
    this._processWaitingQueue();
    this._emit();
    return result;
  }

  clearLogs() {
    this.logs = [];
    this._emit();
  }

  generateVehicle() {
    if (this.status === 'paused') {
      return;
    }
    this._spawnVehicle();
    this._emit();
  }

  generateBurst(count = 5) {
    if (this.status === 'paused') {
      return;
    }
    const n = Math.max(1, Math.min(10, count));
    this._log('info', `Traffic burst triggered: +${n} vehicles approaching.`);
    // Spawn first immediately, stagger remaining cleanly by 160ms so cars don't overlap
    this._spawnVehicle();
    this.burstPending += n - 1;
    this.burstGapMs = 160;
    this._emit();
  }

  refillOneSecond() {
    this.simTimeMs += 1000;
    const before = this.tokens;
    const added = Math.min(this.config.capacity - before, this.config.refillRate);
    if (added > EPSILON) {
      this.tokens = Math.min(this.config.capacity, before + added);
      this.stats.totalRefilled += added;
      this.lastRefillPulse += 1;
      this.lastRefillAmount = Number(added.toFixed(2));
      const displayAdded = Number.isInteger(added) ? added : Number(added.toFixed(1));
      this._log('refill', `Token replenished: +${displayAdded}.`);
      this._processWaitingQueue();
    } else {
      this._log('info', `Bucket full (${this.config.capacity}/${this.config.capacity} tokens). Extra refill discarded.`);
    }
    this._emit();
  }

  // --- Simulation Frame Tick ---

  tick(realDeltaMs) {
    if (this.status === 'paused') {
      return;
    }
    const clampedReal = Math.min(Math.max(realDeltaMs, 0), 100);
    const dtMs = clampedReal * this.speed;

    let changed = false;

    if (this.status === 'running') {
      this.simTimeMs += dtMs;
      changed = true;

      // 1. Time-based token replenishment
      this._refillByTime(dtMs);

      // 2. Automatic vehicle generation
      this.spawnAccumulatorMs += dtMs;
      const intervalMs = this.config.arrivalIntervalSec * 1000;
      if (this.spawnAccumulatorMs >= intervalMs) {
        this.spawnAccumulatorMs -= intervalMs;
        this._spawnVehicle();
      }
    }

    // 3. Staggered burst spawns (works in both 'running' and 'idle')
    if (this.burstPending > 0) {
      this.burstGapMs -= dtMs;
      if (this.burstGapMs <= 0) {
        this._spawnVehicle();
        this.burstPending -= 1;
        this.burstGapMs = 160;
        changed = true;
      }
    }

    // 4. Move vehicles & animate barrier (active in 'running' and for manual spawns in 'idle')
    if (this.vehicles.length > 0 || this.barrierOpen || this.warningTimerMs > 0) {
      this._updateVehiclesAndGate(dtMs);
      changed = true;
    }

    if (changed) {
      this._emit();
    }
  }

  _refillByTime(dtMs) {
    if (this.tokens >= this.config.capacity - EPSILON) {
      this.refillLogRemainder = 0;
      return;
    }

    const deltaTokens = (dtMs / 1000) * this.config.refillRate;
    const actualAdded = Math.min(this.config.capacity - this.tokens, deltaTokens);
    if (actualAdded <= EPSILON) return;

    this.tokens = Math.min(this.config.capacity, this.tokens + actualAdded);
    this.stats.totalRefilled += actualAdded;
    this.refillLogRemainder += actualAdded;

    // Emit clean discrete refill log entries when whole tokens accumulate (or bucket tops off)
    if (this.refillLogRemainder >= 1 - EPSILON || this.tokens >= this.config.capacity - EPSILON) {
      const wholeLogged = Math.floor(this.refillLogRemainder + EPSILON);
      if (wholeLogged >= 1) {
        this.refillLogRemainder = Math.max(0, this.refillLogRemainder - wholeLogged);
        this.lastRefillPulse += 1;
        this.lastRefillAmount = wholeLogged;
        this._log('refill', `Token replenished: +${wholeLogged}.`);
      }
    }

    this._processWaitingQueue();
  }

  _spawnVehicle() {
    // Cap active vehicles on screen to keep visuals readable
    if (this.vehicles.length >= 24) {
      return;
    }
    const id = this.nextVehicleId++;
    const variant = VEHICLE_VARIANTS[(id - 1) % VEHICLE_VARIANTS.length];
    const lane = (id - 1) % LANE_COUNT;

    const vehicle = {
      id,
      label: formatVehicleId(id),
      lane,
      type: variant.type,
      color: variant.color,
      accent: variant.accent,
      state: 'approaching', // 'approaching' | 'waiting' | 'passing' | 'rejected'
      x: -6,
      tokenConsumed: false,
      countedPassed: false,
    };

    this.vehicles.push(vehicle);
    this.activeStep = 'arrive';
    this._log('info', `Vehicle ${vehicle.label} arrived at the toll station.`);
  }

  _tryProcessVehicleAtGate(vehicle, isRetry = false) {
    // Guard against duplicate token consumption
    if (vehicle.tokenConsumed) {
      return true;
    }

    this.activeStep = isRetry ? 'retry' : 'check';
    const cost = this.config.requestCost;

    if (this.tokens + EPSILON >= cost) {
      this.tokens = Math.max(0, this.tokens - cost);
      vehicle.tokenConsumed = true;
      vehicle.state = 'passing';
      this.stats.totalConsumed += cost;
      this.lastConsumePulse += 1;
      this.gateEventSeq += 1;
      this.lastGateEvent = {
        seq: this.gateEventSeq,
        kind: 'consume',
        lane: vehicle.lane,
        label: `-${cost} TOKEN${cost > 1 ? 'S' : ''}`,
      };

      this.barrierOpen = true;
      this.barrierHoldMs = 700;
      this.trafficLight = 'green';
      this.lastDecision = 'yes';
      this.activeStep = 'open_barrier';

      if (this.waitingQueue.length === 0) {
        this.warningMessage = '';
        this.warningTimerMs = 0;
      }

      this._log('success', `Token consumed: ${cost}.`);
      return true;
    }

    // Insufficient tokens
    this.trafficLight = 'red';
    this.lastDecision = 'no';
    this.warningTimerMs = 2600;
    this.gateEventSeq += 1;
    this.lastGateEvent = {
      seq: this.gateEventSeq,
      kind: 'deny',
      lane: vehicle.lane,
      label: this.config.queueOnEmpty ? 'NO TOKEN · WAIT' : '429 REJECTED',
    };
    this._log('error', 'No available tokens.');

    if (this.config.queueOnEmpty) {
      vehicle.state = 'waiting';
      this.waitingQueue.push(vehicle.id);
      this.stats.vehiclesWaitingTotal += 1;
      this.warningMessage = 'Insufficient Tokens – Please Wait';
      this.activeStep = 'wait_refill';
      this._log('warning', `Vehicle ${vehicle.label} entered the waiting queue.`);
    } else {
      vehicle.state = 'rejected';
      this.stats.vehiclesWaitingTotal += 1;
      this.stats.vehiclesRejected += 1;
      this.warningMessage = 'Insufficient Tokens – Request Rejected';
      this.activeStep = 'queue';
      this._log('error', `Vehicle ${vehicle.label} rejected (insufficient tokens).`);
    }
    return false;
  }

  _processWaitingQueue() {
    while (this.waitingQueue.length > 0 && this.tokens + EPSILON >= this.config.requestCost) {
      const nextId = this.waitingQueue[0];
      const vehicle = this.vehicles.find((v) => v.id === nextId);
      if (!vehicle || vehicle.state !== 'waiting') {
        this.waitingQueue.shift();
        continue;
      }
      // Remove from queue before consuming to keep FIFO order strict
      this.waitingQueue.shift();
      this._tryProcessVehicleAtGate(vehicle, true);
      // Release one waiting vehicle per check so barrier animation stays legible
      break;
    }
  }

  _updateVehiclesAndGate(dtMs) {
    const dtSec = dtMs / 1000;
    const approachSpeed = 34; // % per second
    const passSpeed = 46;     // % per second

    // Compute per-lane waiting slots so vehicles line up cleanly in each of the 3 lanes
    const laneQueueCounts = [0, 0, 0];
    const queueSlotMap = new Map();
    for (const id of this.waitingQueue) {
      const queuedVeh = this.vehicles.find((v) => v.id === id);
      if (!queuedVeh) continue;
      const laneIdx = laneQueueCounts[queuedVeh.lane] || 0;
      laneQueueCounts[queuedVeh.lane] = laneIdx + 1;
      const slotX = Math.max(8, CHECK_X - laneIdx * 12);
      queueSlotMap.set(id, slotX);
    }

    for (const v of this.vehicles) {
      if (v.state === 'approaching') {
        const laneWaitingCount = laneQueueCounts[v.lane] || 0;
        const stopTarget =
          this.waitingQueue.length > 0
            ? Math.max(8, CHECK_X - laneWaitingCount * 12)
            : CHECK_X;

        v.x += approachSpeed * dtSec;
        if (v.x >= stopTarget) {
          v.x = stopTarget;
          if (this.waitingQueue.length > 0 && this.config.queueOnEmpty) {
            // Join the back of the waiting queue without jumping ahead
            v.state = 'waiting';
            this.waitingQueue.push(v.id);
            this.stats.vehiclesWaitingTotal += 1;
            this.trafficLight = 'red';
            this.warningMessage = 'Insufficient Tokens – Please Wait';
            this.warningTimerMs = 2600;
            this.lastDecision = 'no';
            this.activeStep = 'wait_refill';
            this._log('warning', `Vehicle ${v.label} entered the waiting queue.`);
          } else {
            this._tryProcessVehicleAtGate(v, false);
          }
        }
      } else if (v.state === 'waiting') {
        const targetX = queueSlotMap.get(v.id) ?? CHECK_X;
        if (v.x < targetX) {
          v.x = Math.min(targetX, v.x + approachSpeed * 0.7 * dtSec);
        }
      } else if (v.state === 'passing') {
        v.x += passSpeed * dtSec;
        if (v.x >= GATE_X && v.x < PASS_COUNT_X) {
          this.activeStep = 'pass';
        }
        if (!v.countedPassed && v.x >= PASS_COUNT_X) {
          v.countedPassed = true;
          this.stats.vehiclesPassed += 1;
          this._log('success', `Vehicle ${v.label} passed successfully.`);
        }
      } else if (v.state === 'rejected') {
        // Back out / exit to rejected bypass
        v.x -= 28 * dtSec;
      }
    }

    // Attempt to release next waiting vehicle if tokens are available
    if (this.waitingQueue.length > 0 && this.tokens + EPSILON >= this.config.requestCost) {
      const passingNearGate = this.vehicles.some(
        (v) => v.state === 'passing' && v.x >= CHECK_X - 4 && v.x <= GATE_X + 8
      );
      if (!passingNearGate) {
        this._processWaitingQueue();
      }
    }

    // Remove vehicles that have left the scene
    this.vehicles = this.vehicles.filter((v) => {
      if (v.state === 'passing' && v.x > EXIT_X) return false;
      if (v.state === 'rejected' && v.x < -12) return false;
      return true;
    });

    // Update barrier gate state
    const anyCrossing = this.vehicles.some(
      (v) => v.state === 'passing' && v.x >= CHECK_X - 2 && v.x <= PASS_COUNT_X + 4
    );
    if (anyCrossing) {
      this.barrierOpen = true;
      this.barrierHoldMs = 350;
    } else if (this.barrierOpen) {
      this.barrierHoldMs -= dtMs;
      if (this.barrierHoldMs <= 0) {
        this.barrierOpen = false;
        this.barrierHoldMs = 0;
        if (this.activeStep === 'pass' || this.activeStep === 'open_barrier') {
          this.activeStep = 'close_barrier';
        }
      }
    }

    // Update traffic light & warning banner
    if (this.waitingQueue.length === 0 && this.tokens + EPSILON >= this.config.requestCost) {
      this.trafficLight = 'green';
    }
    if (this.warningTimerMs > 0) {
      this.warningTimerMs -= dtMs;
      if (this.warningTimerMs <= 0 && this.waitingQueue.length === 0) {
        this.warningMessage = '';
        this.warningTimerMs = 0;
      }
    }
  }
}
