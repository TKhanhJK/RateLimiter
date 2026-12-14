import { icon } from '../icons/lucide.js';

export function createSlidingWindowTimeline(container) {
  container.innerHTML = `
    <section class="card timeline-card" aria-label="Sliding Window Counter Visualization">
      <div class="card-head">
        <div class="card-title-row">
          ${icon('layers', 18, 'icon-blue')}
          <h2>Sliding Window Counter Timeline</h2>
          <span class="badge-blue mono" id="tl-window-badge">Window: 10 min · Limit: 5</span>
        </div>
        <span class="badge-muted mono" id="tl-reset-badge">Window resets in 10.0 min</span>
      </div>

      <!-- Window Column Headers -->
      <div class="tl-headers">
        <div class="tl-col-head prev">
          <span class="dot dot-prev"></span>
          <strong>Previous Fixed Window</strong>
          <span class="mono tl-range" id="tl-prev-range">09:50–10:00</span>
          <span class="tl-count-chip prev mono" id="tl-prev-chip">P = 0</span>
        </div>

        <div class="tl-boundary-tag mono">BOUNDARY</div>

        <div class="tl-col-head curr">
          <span class="dot dot-curr"></span>
          <strong>Current Fixed Window</strong>
          <span class="mono tl-range" id="tl-curr-range">10:00–10:10</span>
          <span class="tl-count-chip curr mono" id="tl-curr-chip">N = 0</span>
        </div>
      </div>

      <!-- Two-Window Animated Track -->
      <div class="tl-track" id="tl-track">
        <!-- Previous Window Half -->
        <div class="tl-half tl-half-prev">
          <div class="tl-icons-layer" id="tl-prev-icons"></div>
          <div class="tl-empty-hint" id="tl-prev-empty">No orders in previous window</div>
        </div>

        <!-- Center Boundary Divider -->
        <div class="tl-boundary-line" aria-hidden="true"></div>

        <!-- Current Window Half -->
        <div class="tl-half tl-half-curr">
          <div class="tl-icons-layer" id="tl-curr-icons"></div>
          <div class="tl-empty-hint" id="tl-curr-empty">Place an order to record requests</div>
        </div>

        <!-- Animated Rolling Sliding Window Frame (exact width = 50% = W) -->
        <div class="tl-sliding-frame" id="tl-sliding-frame" style="left: 0%;">
          <div class="tl-frame-label mono" id="tl-frame-label">SLIDING WINDOW (Last 10 min)</div>

          <div class="tl-frame-prev-overlap" id="tl-frame-overlap" style="width: 100%;">
            <span class="tl-weight-pill mono" id="tl-weight-pill">100% of P</span>
          </div>
          <div class="tl-frame-curr-elapsed" id="tl-frame-elapsed" style="width: 0%;">
            <span class="tl-elapsed-pill mono" id="tl-elapsed-pill"></span>
          </div>

          <!-- Current Time Marker (NOW) -->
          <div class="tl-now-line" title="Current Simulated Time">
            <span class="tl-now-pill mono" id="tl-now-pill">NOW 10:00</span>
          </div>
        </div>
      </div>

      <!-- 6 Key Sliding Window Variables Strip -->
      <div class="tl-vars-grid">
        <div class="tl-var">
          <span class="tl-var-label">Prev Count (P)</span>
          <strong class="mono" id="var-p">0</strong>
        </div>
        <div class="tl-var">
          <span class="tl-var-label">Curr Count (N)</span>
          <strong class="mono text-blue" id="var-n">0</strong>
        </div>
        <div class="tl-var">
          <span class="tl-var-label">Window (W)</span>
          <strong class="mono" id="var-w">10 min</strong>
        </div>
        <div class="tl-var">
          <span class="tl-var-label">Elapsed (E)</span>
          <strong class="mono" id="var-e">0.0 min</strong>
        </div>
        <div class="tl-var">
          <span class="tl-var-label">Weighted Prev</span>
          <strong class="mono text-orange" id="var-wp">0.00</strong>
        </div>
        <div class="tl-var highlight">
          <span class="tl-var-label">Estimated Count</span>
          <strong class="mono text-blue" id="var-est">0.00 / 5</strong>
        </div>
      </div>
    </section>
  `;

  const windowBadge = container.querySelector('#tl-window-badge');
  const resetBadge = container.querySelector('#tl-reset-badge');
  const prevRange = container.querySelector('#tl-prev-range');
  const currRange = container.querySelector('#tl-curr-range');
  const prevChip = container.querySelector('#tl-prev-chip');
  const currChip = container.querySelector('#tl-curr-chip');
  const track = container.querySelector('#tl-track');
  const prevIconsEl = container.querySelector('#tl-prev-icons');
  const currIconsEl = container.querySelector('#tl-curr-icons');
  const prevEmpty = container.querySelector('#tl-prev-empty');
  const currEmpty = container.querySelector('#tl-curr-empty');

  const slidingFrame = container.querySelector('#tl-sliding-frame');
  const frameLabel = container.querySelector('#tl-frame-label');
  const frameOverlap = container.querySelector('#tl-frame-overlap');
  const frameElapsed = container.querySelector('#tl-frame-elapsed');
  const weightPill = container.querySelector('#tl-weight-pill');
  const elapsedPill = container.querySelector('#tl-elapsed-pill');
  const nowPill = container.querySelector('#tl-now-pill');

  const varP = container.querySelector('#var-p');
  const varN = container.querySelector('#var-n');
  const varW = container.querySelector('#var-w');
  const varE = container.querySelector('#var-e');
  const varWP = container.querySelector('#var-wp');
  const varEst = container.querySelector('#var-est');

  let lastPrevKey = '';
  let lastCurrKey = '';
  let lastRollover = 0;

  function renderOrderIcons(layer, items, isPrev) {
    const frag = document.createDocumentFragment();
    items.forEach((item, idx) => {
      const el = document.createElement('div');
      el.className = `order-icon-chip ${isPrev ? 'is-prev' : 'is-curr'}`;
      el.style.left = `${Math.min(94, Math.max(6, item.relPos * 100))}%`;
      const row = idx % 2;
      el.style.top = row === 0 ? '42%' : '68%';
      el.title = isPrev ? `Previous window order (${item.id})` : `Current window order (${item.id})`;
      el.innerHTML = icon('shopping-bag', 13);
      frag.appendChild(el);
    });
    layer.replaceChildren(frag);
  }

  return {
    update(snap) {
      windowBadge.textContent = `Window: ${snap.W} min · Limit: ${snap.config.maxRequests}`;
      resetBadge.textContent = `Window resets in ${snap.remainingMin.toFixed(1)} min`;
      prevRange.textContent = snap.prevWindowRange;
      currRange.textContent = snap.currWindowRange;
      prevChip.textContent = `P = ${snap.P}`;
      currChip.textContent = `N = ${snap.N}`;
      frameLabel.textContent = `SLIDING WINDOW (Last ${snap.W} min)`;
      nowPill.textContent = `NOW ${snap.shortClock}`;

      // Animate sliding frame across [0% .. 50%]
      const frac = Math.min(1, Math.max(0, snap.E / snap.W));
      const leftPct = frac * 50;
      const overlapPct = snap.weight * 100;
      const elapsedPct = frac * 100;

      slidingFrame.style.left = `${leftPct}%`;
      frameOverlap.style.width = `${overlapPct}%`;
      frameElapsed.style.width = `${elapsedPct}%`;

      weightPill.textContent = overlapPct >= 22 ? `${Math.round(overlapPct)}% of P` : '';
      elapsedPill.textContent = elapsedPct >= 24 ? `E = ${snap.E.toFixed(1)}m` : '';

      // Rollover pulse
      if (snap.lastRolloverSeq !== lastRollover) {
        lastRollover = snap.lastRolloverSeq;
        track.classList.remove('rollover-flash');
        void track.offsetWidth;
        track.classList.add('rollover-flash');
      }

      // Render order icons when counts or window change
      const prevKey = `${snap.windowIdx}:${snap.prevIcons.length}`;
      if (prevKey !== lastPrevKey) {
        lastPrevKey = prevKey;
        renderOrderIcons(prevIconsEl, snap.prevIcons, true);
        prevEmpty.classList.toggle('hidden', snap.prevIcons.length > 0);
      }

      const currKey = `${snap.windowIdx}:${snap.currIcons.length}`;
      if (currKey !== lastCurrKey) {
        lastCurrKey = currKey;
        renderOrderIcons(currIconsEl, snap.currIcons, false);
        currEmpty.classList.toggle('hidden', snap.currIcons.length > 0);
      }

      // Variables strip
      varP.textContent = String(snap.P);
      varN.textContent = String(snap.N);
      varW.textContent = `${snap.W} min`;
      varE.textContent = `${snap.E.toFixed(1)} min`;
      varWP.textContent = snap.weightedPrev.toFixed(2);
      varEst.textContent = `${snap.estimatedCount.toFixed(2)} / ${snap.config.maxRequests}`;
      varEst.className = `mono ${!snap.canAllowNext ? 'text-red' : snap.remainingCapacity <= 1 ? 'text-orange' : 'text-blue'}`;
    },
  };
}
