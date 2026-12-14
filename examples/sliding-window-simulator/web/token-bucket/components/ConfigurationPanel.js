import { icon } from '../icons/lucide.js';

export function createConfigurationPanel(container, initialConfig, { onUpdateConfig }) {
  container.innerHTML = `
    <section class="card config-card" aria-label="Configuration Panel">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('sliders', 18, 'icon-royal')}
          <h2>Configuration Panel</h2>
        </div>
        <span class="badge-muted">Live Editable</span>
      </div>

      <form class="config-grid" id="config-form" novalidate>
        <div class="field">
          <label for="cfg-capacity">Bucket Capacity</label>
          <div class="input-unit">
            <input id="cfg-capacity" name="capacity" type="number" min="1" max="30" step="1" value="${initialConfig.capacity}" />
            <span>tokens</span>
          </div>
          <small class="field-hint">Maximum tokens stored (1–30)</small>
          <small class="field-error" data-err="capacity"></small>
        </div>

        <div class="field">
          <label for="cfg-refill">Refill Rate</label>
          <div class="input-unit">
            <input id="cfg-refill" name="refillRate" type="number" min="0.5" max="20" step="0.5" value="${initialConfig.refillRate}" />
            <span>tok/sec</span>
          </div>
          <small class="field-hint">Tokens replenished per second</small>
          <small class="field-error" data-err="refillRate"></small>
        </div>

        <div class="field">
          <label for="cfg-cost">Request Cost</label>
          <div class="input-unit">
            <input id="cfg-cost" name="requestCost" type="number" min="1" max="30" step="1" value="${initialConfig.requestCost}" />
            <span>tokens</span>
          </div>
          <small class="field-hint">Tokens consumed per vehicle</small>
          <small class="field-error" data-err="requestCost"></small>
        </div>

        <div class="field">
          <label for="cfg-initial">Initial Tokens</label>
          <div class="input-unit">
            <input id="cfg-initial" name="initialTokens" type="number" min="0" max="30" step="1" value="${initialConfig.initialTokens}" />
            <span>tokens</span>
          </div>
          <small class="field-hint">Starting balance (&le; capacity)</small>
          <small class="field-error" data-err="initialTokens"></small>
        </div>

        <div class="field">
          <label for="cfg-interval">Arrival Interval</label>
          <div class="input-unit">
            <input id="cfg-interval" name="arrivalIntervalSec" type="number" min="0.2" max="5" step="0.1" value="${initialConfig.arrivalIntervalSec}" />
            <span>sec</span>
          </div>
          <small class="field-hint">Auto vehicle spawn rate</small>
          <small class="field-error" data-err="arrivalIntervalSec"></small>
        </div>

        <div class="field field-toggle">
          <label for="cfg-queue-mode">When Bucket Empty</label>
          <label class="toggle-wrap">
            <input id="cfg-queue-mode" name="queueOnEmpty" type="checkbox" ${initialConfig.queueOnEmpty ? 'checked' : ''} />
            <span class="toggle-track"><span class="toggle-thumb"></span></span>
            <span class="toggle-label" id="cfg-queue-label">Queue &amp; Retry</span>
          </label>
          <small class="field-hint">Toggle off for strict Token Bucket rejection</small>
        </div>
      </form>
    </section>
  `;

  const form = container.querySelector('#config-form');
  const queueLabel = container.querySelector('#cfg-queue-label');
  const inputs = {
    capacity: form.querySelector('#cfg-capacity'),
    refillRate: form.querySelector('#cfg-refill'),
    requestCost: form.querySelector('#cfg-cost'),
    initialTokens: form.querySelector('#cfg-initial'),
    arrivalIntervalSec: form.querySelector('#cfg-interval'),
    queueOnEmpty: form.querySelector('#cfg-queue-mode'),
  };

  function clearErrors() {
    form.querySelectorAll('.field-error').forEach((el) => {
      el.textContent = '';
    });
    form.querySelectorAll('input').forEach((el) => el.classList.remove('invalid'));
  }

  function applyChange() {
    clearErrors();

    // Auto-clamp Initial Tokens & Request Cost max attribute when capacity changes
    const capVal = Number(inputs.capacity.value);
    if (Number.isInteger(capVal) && capVal >= 1 && capVal <= 30) {
      inputs.initialTokens.max = String(capVal);
      inputs.requestCost.max = String(capVal);
    }

    queueLabel.textContent = inputs.queueOnEmpty.checked ? 'Queue & Retry' : 'Strict Reject';

    const payload = {
      capacity: Number(inputs.capacity.value),
      refillRate: Number(inputs.refillRate.value),
      requestCost: Number(inputs.requestCost.value),
      initialTokens: Number(inputs.initialTokens.value),
      arrivalIntervalSec: Number(inputs.arrivalIntervalSec.value),
      queueOnEmpty: inputs.queueOnEmpty.checked,
    };

    const res = onUpdateConfig(payload);
    if (!res.valid) {
      for (const [key, msg] of Object.entries(res.errors)) {
        const errEl = form.querySelector(`[data-err="${key}"]`);
        if (errEl) errEl.textContent = msg;
        if (inputs[key]) inputs[key].classList.add('invalid');
      }
    }
  }

  form.addEventListener('input', applyChange);
  form.addEventListener('change', applyChange);
  form.addEventListener('submit', (e) => e.preventDefault());

  return {
    update(snap) {
      // Keep UI synced only if user isn't currently editing a field
      if (document.activeElement && form.contains(document.activeElement)) {
        return;
      }
      inputs.capacity.value = String(snap.config.capacity);
      inputs.refillRate.value = String(snap.config.refillRate);
      inputs.requestCost.value = String(snap.config.requestCost);
      inputs.initialTokens.value = String(snap.config.initialTokens);
      inputs.arrivalIntervalSec.value = String(snap.config.arrivalIntervalSec);
      inputs.queueOnEmpty.checked = snap.config.queueOnEmpty;
      queueLabel.textContent = snap.config.queueOnEmpty ? 'Queue & Retry' : 'Strict Reject';
    },
  };
}
