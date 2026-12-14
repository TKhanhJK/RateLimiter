import { icon } from '../icons/lucide.js';

const SPEEDS = [1, 2, 5, 10];

export function createSimulationControls(container, handlers) {
  container.innerHTML = `
    <section class="card controls-bar" aria-label="Interactive Controls">
      <div class="controls-left">
        <button type="button" class="btn btn-primary" id="ctrl-order">
          ${icon('shopping-bag', 15)}
          <span>Place Order</span>
        </button>

        <button type="button" class="btn btn-burst" id="ctrl-burst" title="Send 3 rapid order requests to observe sudden traffic">
          ${icon('zap', 15)}
          <span>Burst (+3)</span>
        </button>

        <button type="button" class="btn btn-secondary" id="ctrl-advance" title="Move simulated clock forward by 1 minute">
          ${icon('fast-forward', 15)}
          <span>Advance +1m</span>
        </button>

        <span class="ctrl-divider" aria-hidden="true"></span>

        <button type="button" class="btn btn-secondary" id="ctrl-auto">
          ${icon('play', 15)}
          <span>Auto Simulation</span>
        </button>

        <button type="button" class="btn btn-warning" id="ctrl-pause" disabled>
          ${icon('pause', 15)}
          <span>Pause</span>
        </button>

        <button type="button" class="btn btn-success" id="ctrl-resume" disabled>
          ${icon('play', 15)}
          <span>Resume</span>
        </button>

        <button type="button" class="btn btn-ghost" id="ctrl-reset">
          ${icon('rotate-ccw', 15)}
          <span>Reset</span>
        </button>
      </div>

      <div class="controls-right">
        <span class="speed-label">${icon('gauge', 14)} Speed</span>
        <div class="speed-group" role="group" aria-label="Simulation Speed">
          ${SPEEDS.map(
            (s) => `<button type="button" class="speed-btn ${s === 1 ? 'active' : ''}" data-speed="${s}">${s}x</button>`
          ).join('')}
        </div>
      </div>
    </section>
  `;

  const btnOrder = container.querySelector('#ctrl-order');
  const btnBurst = container.querySelector('#ctrl-burst');
  const btnAdvance = container.querySelector('#ctrl-advance');
  const btnAuto = container.querySelector('#ctrl-auto');
  const btnPause = container.querySelector('#ctrl-pause');
  const btnResume = container.querySelector('#ctrl-resume');
  const btnReset = container.querySelector('#ctrl-reset');
  const speedBtns = Array.from(container.querySelectorAll('.speed-btn'));

  btnOrder.addEventListener('click', handlers.onPlaceOrder);
  btnBurst.addEventListener('click', handlers.onBurst);
  btnAdvance.addEventListener('click', handlers.onAdvanceTime);
  btnAuto.addEventListener('click', handlers.onAutoSim);
  btnPause.addEventListener('click', handlers.onPause);
  btnResume.addEventListener('click', handlers.onResume);
  btnReset.addEventListener('click', handlers.onReset);

  speedBtns.forEach((btn) => {
    btn.addEventListener('click', () => handlers.onSetSpeed(Number(btn.dataset.speed)));
  });

  return {
    update(snap) {
      btnAuto.disabled = snap.status === 'active' && snap.autoSim;
      btnPause.disabled = snap.status !== 'active';
      btnResume.disabled = snap.status === 'active';

      speedBtns.forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.speed) === snap.speed);
      });
    },
  };
}
