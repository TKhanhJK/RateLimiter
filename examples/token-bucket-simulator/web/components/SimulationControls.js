import { icon } from '../icons/lucide.js';

const SPEEDS = [0.5, 1, 2, 5];

export function createSimulationControls(container, handlers) {
  container.innerHTML = `
    <section class="card controls-card" aria-label="Simulation Controls">
      <div class="controls-row">
        <div class="btn-group">
          <button type="button" class="btn btn-primary" id="ctrl-start">
            ${icon('play', 15)}
            <span>Start Simulation</span>
          </button>
          <button type="button" class="btn btn-warning" id="ctrl-pause" disabled>
            ${icon('pause', 15)}
            <span>Pause</span>
          </button>
          <button type="button" class="btn btn-success" id="ctrl-resume" disabled>
            ${icon('play', 15)}
            <span>Resume</span>
          </button>
          <span class="controls-divider" aria-hidden="true"></span>
          <button type="button" class="btn btn-secondary" id="ctrl-generate">
            ${icon('plus-circle', 15)}
            <span>Generate Vehicle</span>
          </button>
          <button type="button" class="btn btn-burst" id="ctrl-burst" title="Send 5 vehicles in rapid succession to demonstrate burst absorption">
            ${icon('zap', 15)}
            <span>Burst (+5)</span>
          </button>
          <button type="button" class="btn btn-secondary" id="ctrl-refill">
            ${icon('fast-forward', 15)}
            <span>Refill +1s</span>
          </button>
          <button type="button" class="btn btn-outline" id="ctrl-reset">
            ${icon('rotate-ccw', 15)}
            <span>Reset</span>
          </button>
        </div>

        <div class="speed-control">
          <span class="speed-label">${icon('gauge', 15)} Speed</span>
          <div class="speed-seg" role="group" aria-label="Simulation Speed">
            ${SPEEDS.map(
              (s) => `<button type="button" class="speed-btn ${s === 1 ? 'active' : ''}" data-speed="${s}">${s}x</button>`
            ).join('')}
          </div>
        </div>
      </div>
    </section>
  `;

  const btnStart = container.querySelector('#ctrl-start');
  const btnPause = container.querySelector('#ctrl-pause');
  const btnResume = container.querySelector('#ctrl-resume');
  const btnGenerate = container.querySelector('#ctrl-generate');
  const btnBurst = container.querySelector('#ctrl-burst');
  const btnRefill = container.querySelector('#ctrl-refill');
  const btnReset = container.querySelector('#ctrl-reset');
  const speedBtns = Array.from(container.querySelectorAll('.speed-btn'));

  btnStart.addEventListener('click', handlers.onStart);
  btnPause.addEventListener('click', handlers.onPause);
  btnResume.addEventListener('click', handlers.onResume);
  btnGenerate.addEventListener('click', handlers.onGenerateVehicle);
  btnBurst.addEventListener('click', handlers.onGenerateBurst);
  btnRefill.addEventListener('click', handlers.onRefillOneSecond);
  btnReset.addEventListener('click', handlers.onReset);

  speedBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.onSetSpeed(Number(btn.dataset.speed));
    });
  });

  return {
    update(snap) {
      btnStart.disabled = snap.status === 'running' || snap.status === 'paused';
      btnPause.disabled = snap.status !== 'running';
      btnResume.disabled = snap.status !== 'paused';
      btnGenerate.disabled = snap.status === 'paused';
      btnBurst.disabled = snap.status === 'paused';

      speedBtns.forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.speed) === snap.speed);
      });
    },
  };
}
