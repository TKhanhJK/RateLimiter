import { icon } from '../icons/lucide.js';
import { createVehicleElement, updateVehicleElement } from './Vehicle.js';
import {
  renderTollBarrierMarkup,
  updateTollBarrier,
  triggerGateVisualFeedback,
} from './TollBarrier.js';

export function createHighwaySimulation(container) {
  container.innerHTML = `
    <section class="card highway-card" aria-label="Highway Toll Station Visualization">
      <div class="highway-head">
        <div class="card-title-row">
          ${icon('car', 18, 'icon-navy')}
          <h2>Highway Toll Station</h2>
          <span class="badge-muted">3-Lane Smart ETC</span>
        </div>

        <div class="highway-status-row">
          <div class="highway-warning-pill hidden" id="highway-warning" role="alert">
            ${icon('alert-triangle', 14)}
            <span id="highway-warning-text">Insufficient Tokens – Please Wait</span>
          </div>
          <span class="zone-chip" id="highway-queue-badge">Queue: 0</span>
        </div>
      </div>

      <div class="highway-road">
          <div class="road-shoulder top"></div>

          <div class="waiting-zone-overlay" aria-hidden="true">
            <span class="waiting-zone-label">WAITING AREA</span>
          </div>

          <div class="road-lane lane-0">
            <span class="lane-id mono">L1</span>
            <span class="lane-arrow">&rsaquo; &rsaquo; &rsaquo;</span>
          </div>
          <div class="lane-divider divider-0"></div>
          <div class="road-lane lane-1">
            <span class="lane-id mono">L2</span>
            <span class="lane-arrow">&rsaquo; &rsaquo; &rsaquo;</span>
          </div>
          <div class="lane-divider divider-1"></div>
          <div class="road-lane lane-2">
            <span class="lane-id mono">L3</span>
            <span class="lane-arrow">&rsaquo; &rsaquo; &rsaquo;</span>
          </div>

          <div class="sensor-line" title="ETC RFID Sensor Line"></div>

          ${renderTollBarrierMarkup()}

          <div class="vehicles-layer" id="vehicles-layer"></div>

          <div class="road-shoulder bottom"></div>
      </div>
    </section>
  `;

  const vehiclesLayer = container.querySelector('#vehicles-layer');
  const warningBanner = container.querySelector('#highway-warning');
  const warningText = container.querySelector('#highway-warning-text');
  const queueBadge = container.querySelector('#highway-queue-badge');

  const vehicleNodes = new Map();
  let lastGateEventSeq = 0;

  return {
    update(snap) {
      updateTollBarrier(container, {
        barrierOpen: snap.barrierOpen,
        trafficLight: snap.trafficLight,
      });

      if (snap.lastGateEvent && snap.lastGateEvent.seq !== lastGateEventSeq) {
        lastGateEventSeq = snap.lastGateEvent.seq;
        triggerGateVisualFeedback(container, snap.lastGateEvent);
      }

      if (snap.warningMessage) {
        warningText.textContent = snap.warningMessage;
        warningBanner.classList.remove('hidden');
      } else {
        warningBanner.classList.add('hidden');
      }

      queueBadge.textContent = `Queue: ${snap.waitingCount}`;
      queueBadge.classList.toggle('active-queue', snap.waitingCount > 0);

      const activeIds = new Set();
      for (const v of snap.vehicles) {
        activeIds.add(v.id);
        let node = vehicleNodes.get(v.id);
        if (!node) {
          node = createVehicleElement(v);
          vehicleNodes.set(v.id, node);
          vehiclesLayer.appendChild(node);
        }
        updateVehicleElement(node, v);
      }

      for (const [id, node] of vehicleNodes.entries()) {
        if (!activeIds.has(id)) {
          node.remove();
          vehicleNodes.delete(id);
        }
      }
    },
  };
}
