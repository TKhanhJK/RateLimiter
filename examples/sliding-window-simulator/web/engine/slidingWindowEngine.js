// Pure Sliding Window Counter simulation engine for E-commerce Order Rate Limiting.
// Decoupled from UI/DOM so algorithm state transitions are deterministic and auditable.
//
// Core formula:
//   Estimated Count = P * ((W - E) / W) + N
// Where:
//   P = previous fixed window request count
//   N = current fixed window request count
//   W = window duration (minutes)
//   E = elapsed time in current fixed window (minutes)

const EPSILON = 1e-9;
const MAX_LOGS = 200;
const BASE_CLOCK_SEC = 10 * 3600; // Simulated clock starts at 10:00:00
const SIM_SEC_PER_REAL_SEC = 10;  // At 1x speed, 10 simulated seconds pass per real second (1 sim min = 6 real sec)

export const PRODUCT = Object.freeze({
  id: 'PROD-WH-01',
  name: 'Wireless Headphones',
  subtitle: 'Active Noise Cancelling · Bluetooth 5.3 · 30h Battery',
  price: 59.99,
});

export const DEFAULT_CONFIG = Object.freeze({
  maxRequests: 5,
  windowMinutes: 10,
  userId: 'user_001',
  speed: 1,
});

export function formatClock(totalSimSec) {
  const sec = Math.floor(BASE_CLOCK_SEC + totalSimSec);
  const hrs = Math.floor(sec / 3600) % 24;
  const mins = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [hrs, mins, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatShortClock(totalSimSec) {
  const sec = Math.floor(BASE_CLOCK_SEC + totalSimSec);
  const hrs = Math.floor(sec / 3600) % 24;
  const mins = Math.floor((sec % 3600) / 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function formatMinutes(mins) {
  if (mins <= 0) return '0.0 min';
  return `${mins.toFixed(1)} min`;
}

export function validateConfig(raw) {
  const errors = {};
  const maxRequests = Number(raw.maxRequests);
  const windowMinutes = Number(raw.windowMinutes);
  const prevCount = Number(raw.prevCount);
  const currCount = Number(raw.currCount);
  const elapsedMinutes = Number(raw.elapsedMinutes);
  const speed = Number(raw.speed);
  const userId = String(raw.userId || 'user_001').trim() || 'user_001';

  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 50) {
    errors.maxRequests = 'Must be an integer between 1 and 50.';
  }
  if (!Number.isInteger(windowMinutes) || windowMinutes < 1 || windowMinutes > 60) {
    errors.windowMinutes = 'Must be an integer between 1 and 60 minutes.';
  }
  if (!Number.isInteger(prevCount) || prevCount < 0 || prevCount > 100) {
    errors.prevCount = 'Must be an integer between 0 and 100.';
  }
  if (!Number.isInteger(currCount) || currCount < 0 || currCount > 100) {
    errors.currCount = 'Must be an integer between 0 and 100.';
  }
  if (!Number.isFinite(elapsedMinutes) || elapsedMinutes < 0) {
    errors.elapsedMinutes = 'Must be 0 or greater.';
  } else if (!errors.windowMinutes && elapsedMinutes >= windowMinutes) {
    errors.elapsedMinutes = `Must be less than Window Duration (${windowMinutes} min).`;
  }
  if (![1, 2, 5, 10].includes(speed)) {
    errors.speed = 'Speed must be 1x, 2x, 5x, or 10x.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    values: {
      maxRequests,
      windowMinutes,
      prevCount,
      currCount,
      elapsedMinutes,
      speed,
      userId,
    },
  };
}

function buildSyntheticIcons(count, prefix) {
  const items = [];
  for (let i = 0; i < count; i++) {
    const relPos = count === 1 ? 0.5 : (i + 0.5) / count;
    items.push({
      id: `${prefix}-${i + 1}`,
      relPos,
    });
  }
  return items;
}

export class SlidingWindowEngine {
  constructor(initialConfig = DEFAULT_CONFIG) {
    this.config = { ...DEFAULT_CONFIG, ...initialConfig };
    this.listeners = new Set();
    this._initState();
  }

  _initState() {
    this.status = 'paused'; // 'active' | 'paused' (Auto Simulation running vs paused)
    this.autoSim = false;
    this.speed = this.config.speed || 1;

    // Simulated time tracking in seconds
    this.simSec = 0;
    this.windowIdx = 0;

    // Core Sliding Window Counter state
    this.prevCount = 0;
    this.currCount = 0;
    this.prevIcons = [];
    this.currIcons = [];

    // E-commerce store state
    this.quantity = 1;
    this.cartCount = 0;
    this.nextOrderNum = 1001;
    this.orders = [];
    this.lastResponse = null;

    // Auto-sim & burst timers
    this.autoSpawnAccumSimSec = 0;
    this.burstPending = 0;
    this.burstGapMs = 0;

    // Architecture diagram highlight state
    this.archState = 'idle'; // 'idle' | 'allowed' | 'rejected'
    this.archSeq = 0;
    this.lastRolloverSeq = 0;

    // Statistics
    this.stats = {
      totalRequests: 0,
      acceptedOrders: 0,
      rejectedRequests: 0,
    };

    // Activity Log
    this.logs = [];
    this.logSeq = 0;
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

  _windowDurationSec() {
    return this.config.windowMinutes * 60;
  }

  _metrics() {
    const W = this.config.windowMinutes;
    const windowSec = this._windowDurationSec();
    const currentWindowIdx = Math.floor(this.simSec / windowSec);
    const windowStartSec = currentWindowIdx * windowSec;
    const elapsedSec = Math.max(0, this.simSec - windowStartSec);
    const E = elapsedSec / 60;
    const remainingMin = Math.max(0, W - E);
    const weight = Math.max(0, Math.min(1, (W - E) / W));
    const weightedPrev = this.prevCount * weight;
    const estimatedCount = weightedPrev + this.currCount;
    const remainingCapacity = Math.max(0, Math.floor(this.config.maxRequests - estimatedCount + EPSILON));
    const canAllowNext = estimatedCount + 1 <= this.config.maxRequests + EPSILON;

    return {
      W,
      E,
      windowSec,
      currentWindowIdx,
      windowStartSec,
      elapsedSec,
      remainingMin,
      weight,
      weightedPrev,
      estimatedCount,
      remainingCapacity,
      canAllowNext,
    };
  }

  _computeRetryAfterMin(m) {
    const limit = this.config.maxRequests;
    const P = this.prevCount;
    const N = this.currCount;
    if (N + 1 <= limit && P > 0) {
      const excess = m.estimatedCount + 1 - limit;
      const mins = (excess / P) * m.W;
      return Math.min(m.remainingMin, Math.max(0, mins));
    }
    if (N === 0) {
      return m.remainingMin;
    }
    const nextExcess = N + 1 - limit;
    if (nextExcess <= EPSILON) {
      return m.remainingMin;
    }
    return m.remainingMin + (nextExcess / N) * m.W;
  }

  _syncWindow() {
    const windowSec = this._windowDurationSec();
    const currentWindowIdx = Math.floor(this.simSec / windowSec);
    if (currentWindowIdx <= this.windowIdx) {
      return false;
    }

    const diff = currentWindowIdx - this.windowIdx;
    if (diff === 1) {
      this.prevCount = this.currCount;
      this.prevIcons = this.currIcons.slice();
    } else {
      this.prevCount = 0;
      this.prevIcons = [];
    }
    this.currCount = 0;
    this.currIcons = [];
    this.windowIdx = currentWindowIdx;
    this.lastRolloverSeq += 1;
    return true;
  }

  getSnapshot() {
    const m = this._metrics();
    const prevStartSec = Math.max(0, m.windowStartSec - m.windowSec);
    const currEndSec = m.windowStartSec + m.windowSec;
    const retryAfterMin = m.canAllowNext ? 0 : this._computeRetryAfterMin(m);

    return {
      status: this.status,
      autoSim: this.autoSim,
      speed: this.speed,
      simSec: this.simSec,
      clockFormatted: formatClock(this.simSec),
      shortClock: formatShortClock(this.simSec),
      config: { ...this.config },
      windowIdx: this.windowIdx,
      prevWindowRange:
        this.windowIdx === 0
          ? `09:${String(60 - this.config.windowMinutes).padStart(2, '0')}–10:00`
          : `${formatShortClock(prevStartSec)}–${formatShortClock(m.windowStartSec)}`,
      currWindowRange: `${formatShortClock(m.windowStartSec)}–${formatShortClock(currEndSec)}`,
      P: this.prevCount,
      N: this.currCount,
      W: m.W,
      E: m.E,
      remainingMin: m.remainingMin,
      weight: m.weight,
      weightedPrev: m.weightedPrev,
      estimatedCount: m.estimatedCount,
      remainingCapacity: m.remainingCapacity,
      canAllowNext: m.canAllowNext,
      retryAfterMin,
      prevIcons: this.prevIcons.slice(),
      currIcons: this.currIcons.slice(),
      quantity: this.quantity,
      cartCount: this.cartCount,
      lastResponse: this.lastResponse ? { ...this.lastResponse } : null,
      ordersCount: this.orders.length,
      archState: this.archState,
      archSeq: this.archSeq,
      lastRolloverSeq: this.lastRolloverSeq,
      stats: { ...this.stats },
      logs: this.logs,
    };
  }

  // --- E-commerce actions ---

  setQuantity(qty) {
    const n = Math.max(1, Math.min(10, Math.floor(Number(qty) || 1)));
    this.quantity = n;
    this._emit();
  }

  addToCart() {
    this.cartCount += this.quantity;
    this._emit();
  }

  placeOrder() {
    this._syncWindow();
    const m = this._metrics();
    const timestamp = formatClock(this.simSec);

    this.stats.totalRequests += 1;

    // Check Sliding Window Counter: Estimated Count = P * ((W - E) / W) + N
    if (m.estimatedCount + 1 <= this.config.maxRequests + EPSILON) {
      this.currCount += 1;
      const newEstimated = m.estimatedCount + 1;
      const newRemaining = Math.max(0, Math.floor(this.config.maxRequests - newEstimated + EPSILON));
      const orderId = `ORD-${this.nextOrderNum++}`;
      const relPos = Math.min(0.96, Math.max(0.04, m.E / m.W));

      this.currIcons.push({
        id: orderId,
        relPos,
      });

      const total = Number((PRODUCT.price * this.quantity).toFixed(2));
      const orderRecord = {
        orderId,
        status: 'Confirmed',
        quantity: this.quantity,
        total,
        timestamp,
      };
      this.orders.unshift(orderRecord);
      this.stats.acceptedOrders += 1;

      this.lastResponse = {
        httpStatus: 201,
        statusText: '201 Created',
        orderId,
        orderStatus: 'Confirmed',
        quantity: this.quantity,
        total,
        estimatedCount: newEstimated,
        timestamp,
      };

      this.archState = 'allowed';
      this.archSeq += 1;

      const approaching = newRemaining <= 1;
      this._pushLog({
        timestamp,
        userId: this.config.userId,
        endpoint: 'POST /api/orders',
        estimatedCount: newEstimated,
        httpStatus: 201,
        result: approaching ? 'Approaching Limit' : 'Accepted',
        level: approaching ? 'warning' : 'accepted',
      });

      this._emit();
      return { allowed: true, orderId };
    }

    // Limit exceeded -> HTTP 429 Too Many Requests (do NOT create duplicate order)
    this.stats.rejectedRequests += 1;
    const retryAfterMin = this._computeRetryAfterMin(m);

    this.lastResponse = {
      httpStatus: 429,
      statusText: '429 Too Many Requests',
      message: 'You have exceeded the order request limit. Please try again later.',
      estimatedCount: m.estimatedCount,
      limit: this.config.maxRequests,
      retryAfterMin,
      timestamp,
    };

    this.archState = 'rejected';
    this.archSeq += 1;

    this._pushLog({
      timestamp,
      userId: this.config.userId,
      endpoint: 'POST /api/orders',
      estimatedCount: m.estimatedCount,
      httpStatus: 429,
      result: 'Rejected',
      level: 'rejected',
    });

    this._emit();
    return { allowed: false };
  }

  _pushLog(entry) {
    this.logSeq += 1;
    this.logs.unshift({ seq: this.logSeq, ...entry });
    if (this.logs.length > MAX_LOGS) {
      this.logs.length = MAX_LOGS;
    }
  }

  clearLogs() {
    this.logs = [];
    this._emit();
  }

  // --- Controls ---

  startAutoSim() {
    this.autoSim = true;
    this.status = 'active';
    this.autoSpawnAccumSimSec = 45; // trigger first order soon
    this._emit();
  }

  pause() {
    this.status = 'paused';
    this._emit();
  }

  resume() {
    this.status = 'active';
    this._emit();
  }

  reset() {
    this._initState();
    this._emit();
  }

  setSpeed(speed) {
    if (![1, 2, 5, 10].includes(speed)) return;
    this.speed = speed;
    this.config.speed = speed;
    this._emit();
  }

  advanceTime(minutes = 1) {
    this.simSec += minutes * 60;
    this._syncWindow();
    this._emit();
  }

  triggerBurst(count = 3) {
    const n = Math.max(1, Math.min(10, count));
    this.placeOrder();
    this.burstPending += n - 1;
    this.burstGapMs = 260;
  }

  applyConfiguration(raw) {
    const res = validateConfig(raw);
    if (!res.valid) {
      return res;
    }
    const v = res.values;
    this.config.maxRequests = v.maxRequests;
    this.config.windowMinutes = v.windowMinutes;
    this.config.userId = v.userId;
    this.config.speed = v.speed;
    this.speed = v.speed;

    // Position the simulated clock inside window W1 (or current window) at exact elapsedMinutes
    const windowSec = this._windowDurationSec();
    const targetWindowIdx = v.prevCount > 0 && this.windowIdx === 0 ? 1 : this.windowIdx;
    this.windowIdx = targetWindowIdx;
    this.simSec = targetWindowIdx * windowSec + v.elapsedMinutes * 60;

    this.prevCount = v.prevCount;
    this.currCount = v.currCount;
    this.prevIcons = buildSyntheticIcons(v.prevCount, 'prev');
    this.currIcons = buildSyntheticIcons(v.currCount, 'curr');

    this._emit();
    return res;
  }

  loadWorkedExample() {
    return this.applyConfiguration({
      maxRequests: 5,
      windowMinutes: 10,
      prevCount: 3,
      currCount: 5,
      elapsedMinutes: 5,
      speed: this.speed,
      userId: this.config.userId,
    });
  }

  // --- Animation Frame Tick ---

  tick(realDeltaMs) {
    const clampedMs = Math.min(Math.max(realDeltaMs, 0), 100);
    let changed = false;

    if (this.burstPending > 0) {
      this.burstGapMs -= clampedMs;
      if (this.burstGapMs <= 0) {
        this.burstPending -= 1;
        this.burstGapMs = 260;
        this.placeOrder();
        return; // placeOrder already emitted
      }
    }

    if (this.status === 'active') {
      const simDeltaSec = (clampedMs / 1000) * SIM_SEC_PER_REAL_SEC * this.speed;
      this.simSec += simDeltaSec;
      this._syncWindow();
      changed = true;

      if (this.autoSim) {
        this.autoSpawnAccumSimSec += simDeltaSec;
        // Generate an order every ~60 simulated seconds (1 min) to mirror the 10:00..10:05 scenario
        if (this.autoSpawnAccumSimSec >= 60) {
          this.autoSpawnAccumSimSec -= 60;
          this.placeOrder();
          return;
        }
      }
    }

    if (changed) {
      this._emit();
    }
  }
}
