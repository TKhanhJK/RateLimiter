import { icon } from '../icons/lucide.js';

export function createConfigurationPanel(container, initialSnap, { onApplyConfig }) {
  container.innerHTML = `
    <section class="card config-card" aria-label="Configuration Panel">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('sliders', 18, 'icon-blue')}
          <h2>Configuration Panel</h2>
        </div>
        <span class="badge-muted">Adjust parameters &amp; click Apply</span>
      </div>

      <form class="config-form" id="cfg-form" novalidate>
        <div class="config-grid">
          <div class="field">
            <label for="cfg-max">Maximum Requests</label>
            <div class="input-unit">
              <input id="cfg-max" name="maxRequests" type="number" min="1" max="50" step="1" value="${initialSnap.config.maxRequests}" />
              <span>req</span>
            </div>
            <small class="field-error" data-err="maxRequests"></small>
          </div>

          <div class="field">
            <label for="cfg-win">Time Window (W)</label>
            <div class="input-unit">
              <input id="cfg-win" name="windowMinutes" type="number" min="1" max="60" step="1" value="${initialSnap.W}" />
              <span>min</span>
            </div>
            <small class="field-error" data-err="windowMinutes"></small>
          </div>

          <div class="field">
            <label for="cfg-prev">Previous Window Count (P)</label>
            <div class="input-unit">
              <input id="cfg-prev" name="prevCount" type="number" min="0" max="100" step="1" value="${initialSnap.P}" />
              <span>req</span>
            </div>
            <small class="field-error" data-err="prevCount"></small>
          </div>

          <div class="field">
            <label for="cfg-curr">Current Window Count (N)</label>
            <div class="input-unit">
              <input id="cfg-curr" name="currCount" type="number" min="0" max="100" step="1" value="${initialSnap.N}" />
              <span>req</span>
            </div>
            <small class="field-error" data-err="currCount"></small>
          </div>

          <div class="field">
            <label for="cfg-elapsed">Elapsed in Current Window (E)</label>
            <div class="input-unit">
              <input id="cfg-elapsed" name="elapsedMinutes" type="number" min="0" max="59.9" step="0.5" value="${initialSnap.E.toFixed(1)}" />
              <span>min</span>
            </div>
            <small class="field-error" data-err="elapsedMinutes"></small>
          </div>

          <div class="field">
            <label for="cfg-speed">Simulation Speed</label>
            <select id="cfg-speed" name="speed" class="select-input">
              <option value="1" ${initialSnap.speed === 1 ? 'selected' : ''}>1x (Normal)</option>
              <option value="2" ${initialSnap.speed === 2 ? 'selected' : ''}>2x (Fast)</option>
              <option value="5" ${initialSnap.speed === 5 ? 'selected' : ''}>5x (Very Fast)</option>
              <option value="10" ${initialSnap.speed === 10 ? 'selected' : ''}>10x (Rapid)</option>
            </select>
            <small class="field-error" data-err="speed"></small>
          </div>

          <div class="field">
            <label for="cfg-user">User ID (Rate Limit Key)</label>
            <div class="input-unit">
              <input id="cfg-user" name="userId" type="text" value="${initialSnap.config.userId}" />
              <span>key</span>
            </div>
            <small class="field-error" data-err="userId"></small>
          </div>

          <div class="field field-submit">
            <label>&nbsp;</label>
            <button type="submit" class="btn btn-primary btn-apply" id="cfg-apply-btn">
              ${icon('check', 15)}
              <span>Apply Configuration</span>
            </button>
            <small class="field-feedback" id="cfg-feedback"></small>
          </div>
        </div>
      </form>
    </section>
  `;

  const form = container.querySelector('#cfg-form');
  const feedback = container.querySelector('#cfg-feedback');
  const inputs = {
    maxRequests: form.querySelector('#cfg-max'),
    windowMinutes: form.querySelector('#cfg-win'),
    prevCount: form.querySelector('#cfg-prev'),
    currCount: form.querySelector('#cfg-curr'),
    elapsedMinutes: form.querySelector('#cfg-elapsed'),
    speed: form.querySelector('#cfg-speed'),
    userId: form.querySelector('#cfg-user'),
  };

  function clearErrors() {
    form.querySelectorAll('.field-error').forEach((el) => (el.textContent = ''));
    Object.values(inputs).forEach((el) => el.classList.remove('invalid'));
    feedback.textContent = '';
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearErrors();

    const payload = {
      maxRequests: Number(inputs.maxRequests.value),
      windowMinutes: Number(inputs.windowMinutes.value),
      prevCount: Number(inputs.prevCount.value),
      currCount: Number(inputs.currCount.value),
      elapsedMinutes: Number(inputs.elapsedMinutes.value),
      speed: Number(inputs.speed.value),
      userId: inputs.userId.value,
    };

    const res = onApplyConfig(payload);
    if (!res.valid) {
      for (const [k, msg] of Object.entries(res.errors)) {
        const errEl = form.querySelector(`[data-err="${k}"]`);
        if (errEl) errEl.textContent = msg;
        if (inputs[k]) inputs[k].classList.add('invalid');
      }
      return;
    }

    feedback.textContent = 'Configuration applied!';
    setTimeout(() => {
      feedback.textContent = '';
    }, 2000);
  });

  return {
    update(snap) {
      // Do not overwrite fields while the user is actively editing the form
      if (document.activeElement && form.contains(document.activeElement)) {
        return;
      }
      inputs.maxRequests.value = String(snap.config.maxRequests);
      inputs.windowMinutes.value = String(snap.W);
      inputs.prevCount.value = String(snap.P);
      inputs.currCount.value = String(snap.N);
      inputs.elapsedMinutes.value = snap.E.toFixed(1);
      inputs.speed.value = String(snap.speed);
      inputs.userId.value = snap.config.userId;
    },
  };
}
