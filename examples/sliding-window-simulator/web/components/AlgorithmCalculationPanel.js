import { icon } from '../icons/lucide.js';

export function createAlgorithmCalculationPanel(container, { onLoadExample }) {
  container.innerHTML = `
    <section class="card calc-compact" aria-label="Algorithm Calculation Panel">
      <div class="calc-compact-head">
        <div class="card-title-row">
          ${icon('calculator', 16, 'icon-blue')}
          <h3>Weighted Formula</h3>
          <span class="mono calc-inline-eq" id="calc-inline-eq">
            0 &times; (10 &minus; 0.0)/10 + 0 = <strong>0.00</strong>
          </span>
        </div>

        <button type="button" class="btn btn-xs btn-secondary" id="calc-load-example" title="Load textbook example: P=3, W=10m, E=5m, N=5">
          Load Example (P=3, N=5)
        </button>
      </div>

      <div class="calc-decision allowed" id="calc-decision-box">
        <div class="decision-head">
          <span id="calc-decision-icon">${icon('check-circle-2', 15)}</span>
          <strong id="calc-decision-title">Next Order Allowed (HTTP 201)</strong>
        </div>
        <div class="decision-math mono" id="calc-decision-math">0.00 + 1 &le; 5 · P&times;w = 0.00</div>
      </div>
    </section>
  `;

  const btnExample = container.querySelector('#calc-load-example');
  const eqEl = container.querySelector('#calc-inline-eq');
  const decisionBox = container.querySelector('#calc-decision-box');
  const decisionIcon = container.querySelector('#calc-decision-icon');
  const decisionTitle = container.querySelector('#calc-decision-title');
  const decisionMath = container.querySelector('#calc-decision-math');

  btnExample.addEventListener('click', onLoadExample);

  let prevEstRounded = '';

  return {
    update(snap) {
      const eStr = snap.E.toFixed(1);
      const wpStr = snap.weightedPrev.toFixed(2);
      const estStr = snap.estimatedCount.toFixed(2);

      eqEl.innerHTML =
        `${snap.P} &times; ((${snap.W} &minus; ${eStr}) / ${snap.W}) + ${snap.N} = ` +
        `<strong class="${snap.canAllowNext ? 'text-blue' : 'text-red'}">${estStr}</strong>`;

      if (estStr !== prevEstRounded) {
        prevEstRounded = estStr;
        eqEl.classList.remove('num-pop');
        void eqEl.offsetWidth;
        eqEl.classList.add('num-pop');
      }

      if (snap.canAllowNext) {
        decisionBox.className = 'calc-decision allowed';
        decisionIcon.innerHTML = icon('check-circle-2', 15);
        decisionTitle.textContent = 'Next Order Allowed (HTTP 201)';
        decisionMath.textContent = `${estStr} + 1 ≤ ${snap.config.maxRequests} · Weighted P = ${wpStr}`;
      } else {
        decisionBox.className = 'calc-decision rejected';
        decisionIcon.innerHTML = icon('x-circle', 15);
        decisionTitle.textContent = 'Next Order Rejected (HTTP 429)';
        decisionMath.textContent =
          snap.estimatedCount > snap.config.maxRequests
            ? `${estStr} > ${snap.config.maxRequests} · Weighted P = ${wpStr}`
            : `${estStr} + 1 > ${snap.config.maxRequests} · Weighted P = ${wpStr}`;
      }
    },
  };
}
