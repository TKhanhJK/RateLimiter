import { icon } from '../icons/lucide.js';

export function createStatisticsCards(container) {
  container.innerHTML = `
    <section class="stats-grid-5" aria-label="Real-Time Statistics">
      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Total Requests</span>
          <span class="stat-icon bg-slate">${icon('activity', 16)}</span>
        </div>
        <div class="stat-value mono" id="st-total">0</div>
        <div class="stat-sub">POST /api/orders</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Accepted Orders</span>
          <span class="stat-icon bg-green">${icon('check-circle-2', 16)}</span>
        </div>
        <div class="stat-value mono text-green" id="st-accepted">0</div>
        <div class="stat-sub">HTTP 201 Created</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Rejected Requests</span>
          <span class="stat-icon bg-red">${icon('x-circle', 16)}</span>
        </div>
        <div class="stat-value mono text-red" id="st-rejected">0</div>
        <div class="stat-sub">HTTP 429 Limited</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Estimated in Window</span>
          <span class="stat-icon bg-blue" id="st-est-icon">${icon('layers', 16)}</span>
        </div>
        <div class="stat-value mono text-blue" id="st-est">0.00</div>
        <div class="stat-sub" id="st-est-sub">of 5 max requests</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Remaining Capacity</span>
          <span class="stat-icon bg-green" id="st-rem-icon">${icon('shield-check', 16)}</span>
        </div>
        <div class="stat-value mono text-green" id="st-rem">5</div>
        <div class="stat-sub" id="st-rem-sub">Requests available</div>
      </article>
    </section>
  `;

  const elTotal = container.querySelector('#st-total');
  const elAccepted = container.querySelector('#st-accepted');
  const elRejected = container.querySelector('#st-rejected');
  const elEst = container.querySelector('#st-est');
  const elEstSub = container.querySelector('#st-est-sub');
  const elEstIcon = container.querySelector('#st-est-icon');
  const elRem = container.querySelector('#st-rem');
  const elRemSub = container.querySelector('#st-rem-sub');
  const elRemIcon = container.querySelector('#st-rem-icon');

  return {
    update(snap) {
      elTotal.textContent = String(snap.stats.totalRequests);
      elAccepted.textContent = String(snap.stats.acceptedOrders);
      elRejected.textContent = String(snap.stats.rejectedRequests);

      const stateColor = !snap.canAllowNext
        ? 'red'
        : snap.remainingCapacity <= 1
        ? 'orange'
        : 'blue';

      elEst.textContent = snap.estimatedCount.toFixed(2);
      elEst.className = `stat-value mono text-${stateColor}`;
      elEstIcon.className = `stat-icon bg-${stateColor}`;
      elEstSub.textContent = `of ${snap.config.maxRequests} max (${snap.W} min)`;

      const remColor = snap.remainingCapacity === 0 ? 'red' : snap.remainingCapacity <= 1 ? 'orange' : 'green';
      elRem.textContent = String(snap.remainingCapacity);
      elRem.className = `stat-value mono text-${remColor}`;
      elRemIcon.className = `stat-icon bg-${remColor}`;
      elRemSub.textContent =
        snap.remainingCapacity === 0
          ? `Retry in ~${snap.retryAfterMin.toFixed(1)} min`
          : `${snap.remainingCapacity} order${snap.remainingCapacity === 1 ? '' : 's'} left`;
    },
  };
}
