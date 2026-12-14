import { icon } from '../icons/lucide.js';

export function createAlgorithmCalculationPanel(container, { onLoadExample }) {
  container.innerHTML = `
    <section class="card calc-card" aria-label="Algorithm Calculation Panel">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('calculator', 18, 'icon-blue')}
          <h2>Algorithm Calculation</h2>
        </div>
        <button type="button" class="btn btn-xs btn-secondary" id="calc-load-example" title="Load textbook example: P=3, W=10m, E=5m, N=5">
          Load Example (P=3, N=5)
        </button>
      </div>

      <div class="calc-formula-banner mono">
        Estimated Count = P &times; ((W &minus; E) / W) + N
      </div>

      <div class="calc-steps">
        <div class="calc-step">
          <span class="step-num">1</span>
          <div class="step-body">
            <span class="step-title">Previous Window Overlap Weight</span>
            <div class="step-math mono" id="calc-step-1">(10 &minus; 0.0) / 10 = <strong>1.00</strong></div>
          </div>
        </div>

        <div class="calc-step">
          <span class="step-num">2</span>
          <div class="step-body">
            <span class="step-title">Weighted Previous Count</span>
            <div class="step-math mono" id="calc-step-2">0 &times; 1.00 = <strong class="text-orange">0.00</strong></div>
          </div>
        </div>

        <div class="calc-step">
          <span class="step-num">3</span>
          <div class="step-body">
            <span class="step-title">Add Current Window Count (N)</span>
            <div class="step-math mono" id="calc-step-3">0.00 + 0 = <strong class="text-blue" id="calc-est-val">0.00</strong></div>
          </div>
        </div>

        <div class="calc-decision allowed" id="calc-decision-box">
          <div class="decision-head">
            <span id="calc-decision-icon">${icon('check-circle-2', 16)}</span>
            <strong id="calc-decision-title">Next Order Allowed (HTTP 201)</strong>
          </div>
          <div class="decision-math mono" id="calc-decision-math">0.00 + 1 &le; 5 (within limit)</div>
        </div>
      </div>
    </section>
  `;

  const btnExample = container.querySelector('#calc-load-example');
  const step1 = container.querySelector('#calc-step-1');
  const step2 = container.querySelector('#calc-step-2');
  const step3 = container.querySelector('#calc-step-3');
  const decisionBox = container.querySelector('#calc-decision-box');
  const decisionIcon = container.querySelector('#calc-decision-icon');
  const decisionTitle = container.querySelector('#calc-decision-title');
  const decisionMath = container.querySelector('#calc-decision-math');

  btnExample.addEventListener('click', onLoadExample);

  let prevEstRounded = '';

  return {
    update(snap) {
      const eStr = snap.E.toFixed(1);
      const wFactor = snap.weight.toFixed(2);
      const wpStr = snap.weightedPrev.toFixed(2);
      const estStr = snap.estimatedCount.toFixed(2);

      step1.innerHTML = `(${snap.W} &minus; ${eStr}) / ${snap.W} = <strong>${wFactor}</strong>`;
      step2.innerHTML = `${snap.P} &times; ${wFactor} = <strong class="text-orange">${wpStr}</strong>`;
      step3.innerHTML = `${wpStr} + ${snap.N} = <strong class="calc-total ${snap.canAllowNext ? 'text-blue' : 'text-red'}">${estStr}</strong>`;

      if (estStr !== prevEstRounded) {
        prevEstRounded = estStr;
        step3.classList.remove('num-pop');
        void step3.offsetWidth;
        step3.classList.add('num-pop');
      }

      if (snap.canAllowNext) {
        decisionBox.className = 'calc-decision allowed';
        decisionIcon.innerHTML = icon('check-circle-2', 16);
        decisionTitle.textContent = 'Next Order Allowed (HTTP 201)';
        decisionMath.textContent = `${estStr} + 1 ≤ ${snap.config.maxRequests} (within limit)`;
      } else {
        decisionBox.className = 'calc-decision rejected';
        decisionIcon.innerHTML = icon('x-circle', 16);
        decisionTitle.textContent = 'Next Order Rejected (HTTP 429)';
        decisionMath.textContent =
          snap.estimatedCount > snap.config.maxRequests
            ? `${estStr} > ${snap.config.maxRequests} (limit exceeded)`
            : `${estStr} + 1 > ${snap.config.maxRequests} (limit reached)`;
      }
    },
  };
}
