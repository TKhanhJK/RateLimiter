import { icon } from '../icons/lucide.js';

export function createDashboardHeader(container, { onReset }) {
  container.innerHTML = `
    <header class="larkfield-top">
      <div class="top-utility-bar">
        <div class="page-heading-block">
          <div class="breadcrumb">
            <span>Algorithms</span>
            <span class="crumb-sep">/</span>
            <strong>E-commerce Order Rate Limiting</strong>
          </div>
          <h1 class="header-title">Sliding Window Counter Simulator</h1>
        </div>

        <div class="header-actions">
          <div class="sim-clock-box" title="Current Rate-Limit Key (User ID)">
            ${icon('user', 14)}
            <span class="mono" id="hdr-user-id">user_001</span>
          </div>

          <div class="status-pill" id="hdr-status" title="Simulation System Status">
            <span class="status-dot"></span>
            <span class="status-text">SYSTEM ONLINE</span>
            <span class="status-mode" id="hdr-status-text" data-state="paused">PAUSED</span>
          </div>

          <div class="sim-clock-box" title="Simulated Platform Clock">
            ${icon('clock', 15)}
            <span class="mono" id="hdr-clock">10:00:00</span>
          </div>

          <button type="button" class="btn btn-lark-pill" id="hdr-reset-btn">
            ${icon('rotate-ccw', 14)}
            <span>Reset Simulation</span>
          </button>
        </div>
      </div>
    </header>
  `;

  const userEl = container.querySelector('#hdr-user-id');
  const clockEl = container.querySelector('#hdr-clock');
  const statusText = container.querySelector('#hdr-status-text');
  const resetBtn = container.querySelector('#hdr-reset-btn');

  resetBtn.addEventListener('click', onReset);

  let prevClock = '';
  let prevStatus = '';
  let prevUser = '';

  return {
    update(snap) {
      if (snap.clockFormatted !== prevClock) {
        clockEl.textContent = snap.clockFormatted;
        prevClock = snap.clockFormatted;
      }
      if (snap.config.userId !== prevUser) {
        userEl.textContent = snap.config.userId;
        prevUser = snap.config.userId;
      }
      if (snap.status !== prevStatus) {
        const isActive = snap.status === 'active';
        statusText.textContent = isActive ? 'ACTIVE' : 'PAUSED';
        statusText.dataset.state = isActive ? 'running' : 'paused';
        prevStatus = snap.status;
      }
    },
  };
}
