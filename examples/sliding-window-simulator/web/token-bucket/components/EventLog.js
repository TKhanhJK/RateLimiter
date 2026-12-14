import { icon } from '../icons/lucide.js';

const LEVEL_LABELS = {
  success: 'Passed',
  warning: 'Waiting',
  error: 'Blocked',
  refill: 'Refill',
  info: 'System',
};

export function createEventLog(container, { onClear }) {
  container.innerHTML = `
    <section class="card log-card" aria-label="Real-Time Event Log">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('terminal', 17, 'icon-plum')}
          <h2>Activity Log</h2>
          <div class="log-legend">
            <span class="log-tag log-success">Success</span>
            <span class="log-tag log-warning">Waiting</span>
            <span class="log-tag log-error">Rejected</span>
            <span class="log-tag log-refill">Refill</span>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="log-clear-btn">
          ${icon('trash-2', 14)}
          <span>Clear Log</span>
        </button>
      </div>

      <div class="lark-table-wrap">
        <table class="lark-table" role="log" aria-live="polite">
          <thead>
            <tr>
              <th style="width: 110px;">Time</th>
              <th style="width: 110px;">Status</th>
              <th>Event Details</th>
            </tr>
          </thead>
          <tbody id="event-log-list"></tbody>
        </table>
      </div>
    </section>
  `;

  const listEl = container.querySelector('#event-log-list');
  const clearBtn = container.querySelector('#log-clear-btn');
  clearBtn.addEventListener('click', onClear);

  let lastTopSeq = -1;
  let lastLen = -1;

  return {
    update(snap) {
      const topSeq = snap.logs.length > 0 ? snap.logs[0].seq : 0;
      if (topSeq === lastTopSeq && snap.logs.length === lastLen) {
        return;
      }
      lastTopSeq = topSeq;
      lastLen = snap.logs.length;

      if (snap.logs.length === 0) {
        listEl.innerHTML = `<tr><td colspan="3" class="log-empty">No events recorded yet. Start the simulation or generate a vehicle.</td></tr>`;
        return;
      }

      const frag = document.createDocumentFragment();
      for (const entry of snap.logs) {
        const tr = document.createElement('tr');
        tr.className = `log-row-tr log-level-${entry.level}`;
        const badgeText = LEVEL_LABELS[entry.level] || 'System';
        tr.innerHTML = `
          <td class="mono log-time">${entry.time}</td>
          <td><span class="log-pill pill-${entry.level}">${badgeText}</span></td>
          <td class="log-msg"></td>
        `;
        tr.querySelector('.log-msg').textContent = entry.message;
        frag.appendChild(tr);
      }
      listEl.replaceChildren(frag);
    },
  };
}
