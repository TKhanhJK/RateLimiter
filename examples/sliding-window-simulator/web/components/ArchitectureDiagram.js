import { icon } from '../icons/lucide.js';

export function createArchitectureDiagram(container) {
  container.innerHTML = `
    <section class="card arch-card" aria-label="System Architecture Diagram">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('server', 18, 'icon-blue')}
          <h2>System Architecture Request Flow</h2>
        </div>
        <span class="badge-muted mono" id="arch-status-pill">Idle · Waiting for order</span>
      </div>

      <div class="arch-diagram" id="arch-diagram">
        <!-- Main happy path -->
        <div class="arch-row main-row">
          <div class="arch-node" data-node="customer">
            ${icon('user', 16)}
            <span>Customer</span>
          </div>
          <span class="arch-arrow" data-edge="e1">&rarr;</span>

          <div class="arch-node" data-node="frontend">
            ${icon('globe', 16)}
            <span>E-commerce Frontend</span>
          </div>
          <span class="arch-arrow" data-edge="e2">&rarr;</span>

          <div class="arch-node" data-node="gateway">
            ${icon('server', 16)}
            <span>API Gateway</span>
          </div>
          <span class="arch-arrow" data-edge="e3">&rarr;</span>

          <div class="arch-node node-limiter" data-node="limiter">
            ${icon('shield-check', 16)}
            <span>Rate Limiter</span>
          </div>
          <span class="arch-arrow" data-edge="e4">&rarr;</span>

          <div class="arch-node node-counter" data-node="counter">
            ${icon('layers', 16)}
            <span>Sliding Window Counter</span>
          </div>
          <span class="arch-arrow" data-edge="e5">&rarr;</span>

          <div class="arch-node" data-node="orders">
            ${icon('package', 16)}
            <span>Order Service</span>
          </div>
          <span class="arch-arrow" data-edge="e6">&rarr;</span>

          <div class="arch-node" data-node="db">
            ${icon('database', 16)}
            <span>Database</span>
          </div>
        </div>

        <!-- Rejection branch -->
        <div class="arch-reject-branch" id="arch-reject-branch">
          <span class="reject-branch-label">When Limit Exceeded:</span>
          <div class="arch-node small" data-node="r-limiter">Rate Limiter</div>
          <span class="arch-arrow">&rarr;</span>
          <div class="arch-node small node-429" data-node="r-429">HTTP 429 Too Many Requests</div>
          <span class="arch-arrow">&rarr;</span>
          <div class="arch-node small" data-node="r-frontend">E-commerce Frontend</div>
        </div>
      </div>
    </section>
  `;

  const diagram = container.querySelector('#arch-diagram');
  const statusPill = container.querySelector('#arch-status-pill');
  const rejectBranch = container.querySelector('#arch-reject-branch');
  const nodes = Array.from(container.querySelectorAll('.arch-node'));
  const arrows = Array.from(container.querySelectorAll('.arch-arrow'));

  let lastSeq = -1;

  return {
    update(snap) {
      if (snap.archSeq === lastSeq) return;
      lastSeq = snap.archSeq;

      nodes.forEach((n) => n.classList.remove('active-allow', 'active-reject'));
      arrows.forEach((a) => a.classList.remove('active-allow', 'active-reject'));
      rejectBranch.classList.remove('branch-active');

      if (snap.archState === 'idle') {
        statusPill.textContent = 'Idle · Waiting for order';
        statusPill.className = 'badge-muted mono';
        return;
      }

      if (snap.archState === 'allowed') {
        statusPill.textContent = 'HTTP 201 · Order Persisted';
        statusPill.className = 'badge-green mono';
        ['customer', 'frontend', 'gateway', 'limiter', 'counter', 'orders', 'db'].forEach((id) => {
          const el = diagram.querySelector(`[data-node="${id}"]`);
          if (el) el.classList.add('active-allow');
        });
        ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].forEach((id) => {
          const el = diagram.querySelector(`[data-edge="${id}"]`);
          if (el) el.classList.add('active-allow');
        });
      } else {
        statusPill.textContent = 'HTTP 429 · Blocked at Rate Limiter';
        statusPill.className = 'badge-red mono';
        ['customer', 'frontend', 'gateway', 'limiter', 'counter'].forEach((id) => {
          const el = diagram.querySelector(`[data-node="${id}"]`);
          if (el) el.classList.add('active-reject');
        });
        ['e1', 'e2', 'e3', 'e4'].forEach((id) => {
          const el = diagram.querySelector(`[data-edge="${id}"]`);
          if (el) el.classList.add('active-reject');
        });
        rejectBranch.classList.add('branch-active');
        ['r-limiter', 'r-429', 'r-frontend'].forEach((id) => {
          const el = diagram.querySelector(`[data-node="${id}"]`);
          if (el) el.classList.add('active-reject');
        });
      }
    },
  };
}
