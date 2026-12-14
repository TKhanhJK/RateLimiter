// Modern Architectural Multi-Lane Electronic Toll Collection (ETC) Gantry:
// Overhead LED matrix canopy, RFID radar wave scanner, glass-and-steel toll pods,
// dual LED traffic signals, and 3 LED-edged animated barrier arms.

export function renderTollBarrierMarkup() {
  return `
    <div class="etc-scanner-beam" id="etc-scanner-beam" aria-hidden="true">
      <svg class="rfid-waves" viewBox="0 0 40 160" width="40" height="160">
        <path d="M32 28 Q16 40 32 52" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.8"/>
        <path d="M24 22 Q4 40 24 58" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
        <path d="M32 70 Q16 82 32 94" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.8"/>
        <path d="M24 64 Q4 82 24 100" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
        <path d="M32 112 Q16 124 32 136" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.8"/>
        <path d="M24 106 Q4 124 24 142" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
      </svg>
    </div>

    <div class="toll-gantry" id="toll-gantry-root" data-open="false" data-light="green" aria-label="Modern ETC Toll Gate">
      <!-- Architectural Steel & Glass Canopy Spine -->
      <div class="etc-canopy-spine" aria-hidden="true">
        <span class="canopy-led-strip"></span>
      </div>

      <!-- Overhead Digital LED Sign -->
      <div class="etc-led-board">
        <span class="etc-chip">ETC</span>
        <span class="etc-board-status mono" id="toll-gate-label" data-open="false">CLOSED</span>
      </div>

      <!-- Traffic Signal Module -->
      <div class="traffic-signal" id="toll-traffic-signal" data-light="green" title="Traffic Light Indicator">
        <span class="signal-lamp lamp-red"></span>
        <span class="signal-lamp lamp-green"></span>
      </div>

      <!-- 3 Modern ETC Lane Pods + Synchronized Barrier Arms -->
      <div class="barrier-lane-group" id="toll-barrier-assembly" data-open="false">
        <div class="barrier-unit barrier-lane-0">
          <div class="etc-pod">
            <span class="pod-led"></span>
          </div>
          <div class="barrier-arm"></div>
        </div>
        <div class="barrier-unit barrier-lane-1">
          <div class="etc-pod">
            <span class="pod-led"></span>
          </div>
          <div class="barrier-arm"></div>
        </div>
        <div class="barrier-unit barrier-lane-2">
          <div class="etc-pod">
            <span class="pod-led"></span>
          </div>
          <div class="barrier-arm"></div>
        </div>
      </div>
    </div>

    <div class="gate-popups-layer" id="gate-popups-layer" aria-hidden="true"></div>
  `;
}

export function updateTollBarrier(container, { barrierOpen, trafficLight }) {
  const root = container.querySelector('#toll-gantry-root');
  const assembly = container.querySelector('#toll-barrier-assembly');
  const signal = container.querySelector('#toll-traffic-signal');
  const label = container.querySelector('#toll-gate-label');

  if (root) {
    root.dataset.open = barrierOpen ? 'true' : 'false';
    root.dataset.light = trafficLight;
  }
  if (assembly) {
    assembly.dataset.open = barrierOpen ? 'true' : 'false';
  }
  if (signal) {
    signal.dataset.light = trafficLight;
  }
  if (label) {
    label.textContent = barrierOpen ? 'PASS' : 'CLOSED';
    label.dataset.open = barrierOpen ? 'true' : 'false';
  }
}

export function triggerGateVisualFeedback(container, gateEvent) {
  if (!gateEvent) return;

  const beam = container.querySelector('#etc-scanner-beam');
  if (beam) {
    beam.classList.remove('scan-allow', 'scan-deny');
    void beam.offsetWidth;
    beam.classList.add(gateEvent.kind === 'consume' ? 'scan-allow' : 'scan-deny');
  }

  const layer = container.querySelector('#gate-popups-layer');
  if (!layer) return;

  const badge = document.createElement('div');
  badge.className = `gate-popup popup-${gateEvent.kind} popup-lane-${gateEvent.lane} mono`;
  badge.textContent = gateEvent.label;
  layer.appendChild(badge);

  setTimeout(() => {
    badge.remove();
  }, 900);
}
