import { icon } from '../icons/lucide.js';

export function createStatisticsCards(container) {
  container.innerHTML = `
    <section class="stats-grid" aria-label="Real-Time Statistics">
      <article class="card stat-card stat-tokens" id="stat-card-tokens">
        <div class="stat-top">
          <span class="stat-label">Available Tokens</span>
          <span class="stat-icon-wrap icon-bg-green" id="stat-tokens-icon">${icon('coins', 19)}</span>
        </div>
        <div class="stat-value mono" id="stat-tokens">10</div>
        <div class="stat-sub" id="stat-tokens-sub">of 10 capacity</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Vehicles Passed</span>
          <span class="stat-icon-wrap icon-bg-navy">${icon('check-circle-2', 19)}</span>
        </div>
        <div class="stat-value mono text-green" id="stat-passed">0</div>
        <div class="stat-sub" id="stat-passed-sub">0 tokens consumed</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Vehicles Waiting</span>
          <span class="stat-icon-wrap icon-bg-orange">${icon('hourglass', 19)}</span>
        </div>
        <div class="stat-value mono text-orange" id="stat-waiting">0</div>
        <div class="stat-sub" id="stat-waiting-sub">0 currently in queue</div>
      </article>

      <article class="card stat-card">
        <div class="stat-top">
          <span class="stat-label">Refill Activity</span>
          <span class="stat-icon-wrap icon-bg-royal">${icon('refresh-cw', 19)}</span>
        </div>
        <div class="stat-value mono text-royal" id="stat-refilled">+0</div>
        <div class="stat-sub" id="stat-refilled-sub">2 tokens/sec rate</div>
      </article>
    </section>
  `;

  const elTokens = container.querySelector('#stat-tokens');
  const elTokensSub = container.querySelector('#stat-tokens-sub');
  const elTokensIcon = container.querySelector('#stat-tokens-icon');
  const elPassed = container.querySelector('#stat-passed');
  const elPassedSub = container.querySelector('#stat-passed-sub');
  const elWaiting = container.querySelector('#stat-waiting');
  const elWaitingSub = container.querySelector('#stat-waiting-sub');
  const elRefilled = container.querySelector('#stat-refilled');
  const elRefilledSub = container.querySelector('#stat-refilled-sub');

  return {
    update(snap) {
      elTokens.textContent = String(snap.wholeTokens);
      elTokens.className = `stat-value mono text-${snap.bucketHealth}`;
      elTokensSub.textContent = `of ${snap.config.capacity} capacity (${snap.tokens.toFixed(1)} exact)`;
      elTokensIcon.className = `stat-icon-wrap icon-bg-${snap.bucketHealth}`;

      elPassed.textContent = String(snap.stats.vehiclesPassed);
      elPassedSub.textContent = `${snap.stats.totalConsumed} tokens consumed`;

      elWaiting.textContent = String(snap.stats.vehiclesWaitingTotal);
      elWaitingSub.textContent = snap.config.queueOnEmpty
        ? `${snap.waitingCount} currently in queue`
        : `${snap.stats.vehiclesRejected} rejected (strict mode)`;

      const refilledWhole = Math.floor(snap.stats.totalRefilled + 1e-9);
      elRefilled.textContent = `+${refilledWhole}`;
      elRefilledSub.textContent = `${snap.config.refillRate} tokens/sec rate`;
    },
  };
}
