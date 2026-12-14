import { icon } from '../icons/lucide.js';

export function createProcessFlow(container) {
  container.innerHTML = `
    <section class="card flow-compact-card" aria-label="Real-Time Process Flow">
      <div class="flow-compact-row">
        <span class="flow-compact-title">${icon('git-branch', 15, 'icon-royal')} Flow</span>

        <div class="flow-pills-track">
          <span class="flow-step" data-step="arrive">1. Arrive</span>
          <span class="flow-arrow">&rarr;</span>
          <span class="flow-step flow-decision" data-step="check">2. Check Bucket</span>
          <span class="flow-arrow">&rarr;</span>
          <span class="flow-step branch-yes-pill" data-step="consume" id="flow-consume-label">3. Consume 1</span>
          <span class="flow-arrow">&rarr;</span>
          <span class="flow-step branch-yes-pill" data-step="open_barrier">Open Barrier</span>
          <span class="flow-arrow">&rarr;</span>
          <span class="flow-step branch-yes-pill" data-step="pass">Pass &amp; Close</span>

          <span class="flow-sep" aria-hidden="true">|</span>

          <span class="flow-step branch-no-pill" data-step="queue" id="flow-queue-label">No Token &rarr; Wait</span>
          <span class="flow-arrow">&rarr;</span>
          <span class="flow-step branch-no-pill" data-step="retry">Refill &amp; Retry</span>
        </div>

        <span class="badge-muted mono" id="flow-status-badge">Idle</span>
      </div>
    </section>
  `;

  const stepEls = Array.from(container.querySelectorAll('.flow-step'));
  const badge = container.querySelector('#flow-status-badge');
  const consumeLabel = container.querySelector('#flow-consume-label');
  const queueLabel = container.querySelector('#flow-queue-label');

  const STEP_LABELS = {
    idle: 'Idle',
    arrive: 'Arriving',
    check: 'Checking',
    open_barrier: 'Consumed · Open',
    pass: 'Passing',
    close_barrier: 'Closed',
    queue: 'Rejected',
    wait_refill: 'Waiting Refill',
    retry: 'Retrying',
  };

  let prevStep = '';
  let prevCost = 0;
  let prevQueueMode = null;

  return {
    update(snap) {
      if (snap.config.requestCost !== prevCost) {
        prevCost = snap.config.requestCost;
        consumeLabel.textContent = `3. Consume ${prevCost}`;
      }
      if (snap.config.queueOnEmpty !== prevQueueMode) {
        prevQueueMode = snap.config.queueOnEmpty;
        queueLabel.textContent = prevQueueMode ? 'No Token → Wait' : 'No Token → Reject';
      }

      if (snap.activeStep === prevStep) return;
      prevStep = snap.activeStep;

      badge.textContent = STEP_LABELS[snap.activeStep] || 'Active';

      const activeSet = new Set();
      if (snap.activeStep === 'arrive') activeSet.add('arrive');
      else if (snap.activeStep === 'check') activeSet.add('check');
      else if (snap.activeStep === 'open_barrier') {
        activeSet.add('consume');
        activeSet.add('open_barrier');
      } else if (snap.activeStep === 'pass' || snap.activeStep === 'close_barrier') {
        activeSet.add('pass');
      } else if (snap.activeStep === 'queue' || snap.activeStep === 'wait_refill') {
        activeSet.add('queue');
      } else if (snap.activeStep === 'retry') {
        activeSet.add('retry');
        activeSet.add('consume');
      }

      stepEls.forEach((el) => {
        el.classList.toggle('active', activeSet.has(el.dataset.step));
      });
    },
  };
}
