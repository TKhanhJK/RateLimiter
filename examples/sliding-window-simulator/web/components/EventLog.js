import { icon } from '../icons/lucide.js';

export function createEventLog(container, { onClear }) {
  container.innerHTML = `
    <section class="card log-card" aria-label="Request Activity Log">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('terminal', 17, 'icon-blue')}
          <h2>Request Activity Log</h2>
          <div class="log-legend">
            <span class="status-pill-sm st-accepted">Accepted</span>
            <span class="status-pill-sm st-warning">Approaching Limit</span>
            <span class="status-pill-sm st-rejected">Rejected (429)</span>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-xs" id="log-clear-btn">
          ${icon('trash-2', 14)}
          <span>Clear Log</span>
        </button>
      </div>

      <div class="table-wrap">
        <table class="activity-table" role="log" aria-live="polite">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>User ID</th>
              <th>Endpoint</th>
              <th>Estimated Count</th>
              <th>HTTP Status</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody id="activity-tbody"></tbody>
        </table>
      </div>
    </section>
  `;

  const tbody = container.querySelector('#activity-tbody');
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
        tbody.innerHTML = `<tr><td colspan="6" class="empty-row">No order requests recorded yet. Click <strong>Place Order</strong> or start <strong>Auto Simulation</strong>.</td></tr>`;
        return;
      }

      const frag = document.createDocumentFragment();
      for (const entry of snap.logs) {
        const tr = document.createElement('tr');
        tr.className = `log-row row-${entry.level}`;
        const statusClass = entry.httpStatus === 201 ? 'code-201' : 'code-429';
        tr.innerHTML = `
          <td class="mono">${entry.timestamp}</td>
          <td class="mono">${entry.userId}</td>
          <td class="mono">${entry.endpoint}</td>
          <td class="mono"><strong>${entry.estimatedCount.toFixed(2)}</strong></td>
          <td><span class="http-code-pill ${statusClass} mono">${entry.httpStatus}</span></td>
          <td><span class="status-pill-sm st-${entry.level}">${entry.result}</span></td>
        `;
        frag.appendChild(tr);
      }
      tbody.replaceChildren(frag);
    },
  };
}
