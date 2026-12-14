import { icon } from '../icons/lucide.js';

export function createTokenBucketVisualization(container) {
  container.innerHTML = `
    <section class="card bucket-card" aria-label="Token Bucket Visualization">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('coins', 18, 'icon-green')}
          <h2>Token Bucket</h2>
        </div>
        <span class="bucket-health-pill state-green" id="bucket-health-pill">SUFFICIENT</span>
      </div>

      <div class="refill-stream" id="bucket-refill-stream">
        <div class="refill-pipe-label">
          ${icon('refresh-cw', 14)}
          <span>Refill Stream: <strong class="mono" id="bucket-refill-rate">+2 tok/s</strong></span>
        </div>
        <div class="refill-arrow-wrap" id="bucket-refill-arrow">
          <span class="refill-nozzle" aria-hidden="true"></span>
          ${icon('arrow-down', 18)}
          <span class="refill-drop-coin" id="bucket-drop-coin">+1</span>
        </div>
      </div>

      <!-- Calibrated Glass Vessel (no nested card) -->
      <div class="bucket-stage">
        <div class="bucket-scale mono" aria-hidden="true">
          <span id="bucket-scale-max">10</span>
          <span id="bucket-scale-mid">5</span>
          <span>0</span>
        </div>

        <div class="bucket-beaker state-green" id="bucket-vessel">
          <div class="bucket-liquid state-green" id="bucket-liquid" style="height: 100%"></div>
          <div class="bucket-beaker-top">
            <span class="bucket-cap-label mono" id="bucket-cap-label">Cap: 10</span>
            <span class="bucket-full-tag" id="bucket-full-tag">FULL</span>
          </div>
          <div class="token-slots-grid" id="token-slots-grid"></div>
        </div>
      </div>

      <div class="bucket-footer">
        <div class="bucket-balance-row">
          <span class="balance-label">Current Balance</span>
          <span class="balance-value mono" id="bucket-balance-text">10 / 10 tokens</span>
        </div>
        <div class="bucket-progress-track">
          <div class="bucket-progress-fill state-green" id="bucket-progress-fill"></div>
        </div>
        <div class="bucket-meta-row">
          <span>Cost/Vehicle: <strong class="mono" id="bucket-cost-text">1 token</strong></span>
          <span class="mono" id="bucket-exact-text">10.00 exact</span>
        </div>
      </div>
    </section>
  `;

  const healthPill = container.querySelector('#bucket-health-pill');
  const refillRateEl = container.querySelector('#bucket-refill-rate');
  const refillArrow = container.querySelector('#bucket-refill-arrow');
  const dropCoin = container.querySelector('#bucket-drop-coin');
  const vessel = container.querySelector('#bucket-vessel');
  const liquid = container.querySelector('#bucket-liquid');
  const scaleMax = container.querySelector('#bucket-scale-max');
  const scaleMid = container.querySelector('#bucket-scale-mid');
  const capLabel = container.querySelector('#bucket-cap-label');
  const fullTag = container.querySelector('#bucket-full-tag');
  const slotsGrid = container.querySelector('#token-slots-grid');
  const balanceText = container.querySelector('#bucket-balance-text');
  const progressFill = container.querySelector('#bucket-progress-fill');
  const costText = container.querySelector('#bucket-cost-text');
  const exactText = container.querySelector('#bucket-exact-text');

  let renderedCapacity = 0;
  let prevWholeTokens = -1;
  let prevRefillPulse = 0;
  let prevConsumePulse = 0;

  function ensureSlots(capacity) {
    if (capacity === renderedCapacity) return;
    renderedCapacity = capacity;
    slotsGrid.innerHTML = '';

    const cols = capacity <= 5 ? capacity : capacity <= 12 ? 5 : 6;
    slotsGrid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;

    for (let i = 0; i < capacity; i++) {
      const slot = document.createElement('div');
      slot.className = 'token-slot';
      slot.innerHTML = `<span class="token-coin">${icon('zap', 15)}</span>`;
      slotsGrid.appendChild(slot);
    }
  }

  return {
    update(snap) {
      const { capacity, refillRate, requestCost } = snap.config;
      ensureSlots(capacity);

      const health = snap.bucketHealth;
      const healthText =
        health === 'green' ? 'SUFFICIENT' :
        health === 'orange' ? 'LOW TOKENS' : 'EMPTY';

      healthPill.textContent = healthText;
      healthPill.className = `bucket-health-pill state-${health}`;
      vessel.className = `bucket-beaker state-${health}`;
      liquid.className = `bucket-liquid state-${health}`;
      progressFill.className = `bucket-progress-fill state-${health}`;

      refillRateEl.textContent = `+${refillRate} tok/s`;
      scaleMax.textContent = String(capacity);
      scaleMid.textContent = String(Math.round(capacity / 2));
      capLabel.textContent = `Max ${capacity}`;

      const isFull = snap.wholeTokens >= capacity;
      fullTag.classList.toggle('hidden', !isFull);

      balanceText.textContent = `${snap.wholeTokens} / ${capacity} tokens`;
      costText.textContent = `${requestCost} ${requestCost === 1 ? 'token' : 'tokens'}`;
      exactText.textContent = `${snap.tokens.toFixed(2)} exact`;

      const pct = Math.min(100, Math.max(0, (snap.tokens / capacity) * 100));
      progressFill.style.width = `${pct}%`;
      liquid.style.height = `${pct}%`;

      // Fill tokens from bottom row upward so gravity looks natural inside the vessel
      const slots = Array.from(slotsGrid.children);
      const total = slots.length;
      for (let idx = 0; idx < total; idx++) {
        // Bottom-most slot is index total - 1
        const rankFromBottom = total - 1 - idx;
        const shouldFill = rankFromBottom < snap.wholeTokens;
        const wasFilled = slots[idx].classList.contains('filled');
        if (shouldFill !== wasFilled) {
          slots[idx].classList.toggle('filled', shouldFill);
          if (shouldFill && prevWholeTokens !== -1) {
            slots[idx].classList.remove('pop-out');
            slots[idx].classList.add('drop-in');
          } else if (!shouldFill && prevWholeTokens !== -1) {
            slots[idx].classList.remove('drop-in');
            slots[idx].classList.add('pop-out');
          }
        }
      }
      prevWholeTokens = snap.wholeTokens;

      refillArrow.classList.toggle('streaming', snap.status === 'running' && !isFull);

      if (snap.lastRefillPulse !== prevRefillPulse) {
        prevRefillPulse = snap.lastRefillPulse;
        dropCoin.textContent = `+${snap.lastRefillAmount || 1}`;
        dropCoin.classList.remove('animate-drop');
        void dropCoin.offsetWidth;
        dropCoin.classList.add('animate-drop');
      }

      if (snap.lastConsumePulse !== prevConsumePulse) {
        prevConsumePulse = snap.lastConsumePulse;
        vessel.classList.remove('pulse-consume');
        void vessel.offsetWidth;
        vessel.classList.add('pulse-consume');
      }
    },
  };
}
