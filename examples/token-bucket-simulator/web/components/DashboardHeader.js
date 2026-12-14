import { icon } from '../icons/lucide.js';

export function createDashboardHeader(container, { onReset }) {
  container.innerHTML = `
    <header class="larkfield-top">
      <div class="top-utility-bar">
        <div class="brand-wordmark">
          <span class="brand-dot" aria-hidden="true"></span>
          <span>RateLimiter Labs</span>
        </div>

        <div class="header-actions">
          <div class="status-pill" id="header-status-pill" title="Simulation System Status">
            <span class="status-dot"></span>
            <span class="status-text">SYSTEM ONLINE</span>
            <span class="status-mode" id="header-run-mode">READY</span>
          </div>

          <div class="sim-clock-box" title="Simulation Elapsed Time">
            ${icon('clock', 15)}
            <span class="mono" id="header-sim-time">00:00:00</span>
          </div>

          <button type="button" class="btn btn-lark-pill" id="header-reset-btn">
            ${icon('rotate-ccw', 14)}
            <span>Reset Simulation</span>
          </button>
        </div>
      </div>

      <div class="page-heading-block">
        <div class="breadcrumb">
          <span>Algorithms</span>
          <span class="crumb-sep">/</span>
          <strong>Highway Toll Station Traffic Control</strong>
        </div>
        <h1 class="header-title">Token Bucket Algorithm Simulator</h1>
      </div>
    </header>
  `;

  const timeEl = container.querySelector('#header-sim-time');
  const modeEl = container.querySelector('#header-run-mode');
  const resetBtn = container.querySelector('#header-reset-btn');

  resetBtn.addEventListener('click', onReset);

  let prevTime = '';
  let prevStatus = '';

  return {
    update(snap) {
      if (snap.simTimeFormatted !== prevTime) {
        timeEl.textContent = snap.simTimeFormatted;
        prevTime = snap.simTimeFormatted;
      }
      if (snap.status !== prevStatus) {
        const label =
          snap.status === 'running' ? 'RUNNING' :
          snap.status === 'paused' ? 'PAUSED' : 'READY';
        modeEl.textContent = label;
        modeEl.dataset.state = snap.status;
        prevStatus = snap.status;
      }
    },
  };
}
