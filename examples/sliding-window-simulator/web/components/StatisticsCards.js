import { icon } from '../icons/lucide.js';

export function createStatisticsCards(container) {
  container.innerHTML = `
    <section class="stats-grid-4" aria-label="Real-Time Statistics">
      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Estimated in Window</span>
          <span class="stat-icon bg-blue" id="st-est-icon">${icon('layers', 16)}</span>
        </div>
        <div class="stat-value mono text-blue" id="st-est">0.00</div>
        <div class="stat-sub" id="st-est-sub">of 5 max · 5 remaining</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Accepted Orders</span>
          <span class="stat-icon bg-green">${icon('check-circle-2', 16)}</span>
        </div>
        <div class="stat-value mono text-green" id="st-accepted">0</div>
        <div class="stat-sub" id="st-accepted-sub">HTTP 201 · 0 total req</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Rejected (429)</span>
          <span class="stat-icon bg-red">${icon('x-circle', 16)}</span>
        </div>
        <div class="stat-value mono text-red" id="st-rejected">0</div>
        <div class="stat-sub" id="st-rejected-sub">Limit enforced cleanly</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Remaining Capacity</span>
          <span class="stat-icon bg-green" id="st-rem-icon">${icon('shield-check', 16)}</span>
        </div>
        <div class="stat-value mono text-green" id="st-rem">5</div>
        <div class="stat-sub" id="st-rem-sub">Orders available now</div>
      </article>
    </section>
  `;

  const elEst = container.querySelector('#st-est');
  const elEstSub = container.querySelector('#st-est-sub');
  const elEstIcon = container.querySelector('#st-est-icon');
  const elAccepted = container.querySelector('#st-accepted');
  const elAcceptedSub = container.querySelector('#st-accepted-sub');
  const elRejected = container.querySelector('#st-rejected');
  const elRejectedSub = container.querySelector('#st-rejected-sub');
  const elRem = container.querySelector('#st-rem');
  const elRemSub = container.querySelector('#st-rem-sub');
  const elRemIcon = container.querySelector('#st-rem-icon');

  return {
    update(snap) {
      const stateColor = !snap.canAllowNext
        ? 'red'
        : snap.remainingCapacity <= 1
        ? 'orange'
        : 'blue';

      elEst.textContent = snap.estimatedCount.toFixed(2);
      elEst.className = `stat-value mono text-${stateColor}`;
      elEstIcon.className = `stat-icon bg-${stateColor}`;
      elEstSub.textContent = `of ${snap.config.maxRequests} max (${snap.W} min window)`;

      elAccepted.textContent = String(snap.stats.acceptedOrders);
      elAcceptedSub.textContent = `HTTP 201 · ${snap.stats.totalRequests} total req`;

      elRejected.textContent = String(snap.stats.rejectedRequests);
      elRejectedSub.textContent =
        snap.stats.rejectedRequests > 0
          ? 'HTTP 429 Too Many Requests'
          : 'No requests rejected yet';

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
