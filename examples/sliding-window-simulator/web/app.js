import { icon } from './icons/lucide.js';
import { SlidingWindowEngine } from './engine/slidingWindowEngine.js';
import { createDashboardHeader } from './components/DashboardHeader.js';
import { createSimulationControls } from './components/SimulationControls.js';
import { createStatisticsCards } from './components/StatisticsCards.js';
import { createSlidingWindowTimeline } from './components/SlidingWindowTimeline.js';
import { createAlgorithmCalculationPanel } from './components/AlgorithmCalculationPanel.js';
import { createEcommerceOrderCard } from './components/EcommerceOrderCard.js';
import { createArchitectureDiagram } from './components/ArchitectureDiagram.js';
import { createConfigurationPanel } from './components/ConfigurationPanel.js';
import { createEventLog } from './components/EventLog.js';
import { createEducationalExplanation } from './components/EducationalExplanation.js';

function initAlgorithmSwitcher() {
  const tabIconSW = document.getElementById('tab-icon-sw');
  const tabIconTB = document.getElementById('tab-icon-tb');
  if (tabIconSW) tabIconSW.innerHTML = icon('layers', 15);
  if (tabIconTB) tabIconTB.innerHTML = icon('car', 15);

  const tabs = Array.from(document.querySelectorAll('.algo-tab'));
  const viewSW = document.getElementById('view-sliding-window');
  const viewTB = document.getElementById('view-token-bucket');

  function setAlgorithm(algo) {
    tabs.forEach((btn) => {
      const active = btn.dataset.algo === algo;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (viewSW) viewSW.classList.toggle('hidden', algo !== 'sliding-window');
    if (viewTB) viewTB.classList.toggle('hidden', algo !== 'token-bucket');
  }

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => setAlgorithm(btn.dataset.algo));
  });

  if (window.location.hash === '#token-bucket') {
    setAlgorithm('token-bucket');
  }
}

function initLarkfieldNavigation(onReset) {
  const railIcons = {
    'rail-icon-sim': icon('activity', 20),
    'rail-icon-log': icon('terminal', 20),
    'rail-icon-arch': icon('server', 20),
    'rail-icon-cfg': icon('sliders', 20),
    'rail-icon-edu': icon('book-open', 20),
    'rail-icon-reset': icon('rotate-ccw', 20),
  };
  for (const [id, svg] of Object.entries(railIcons)) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = svg;
  }

  const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));
  const railButtons = Array.from(document.querySelectorAll('.rail-item[data-nav]'));
  const panes = {
    log: document.getElementById('tab-pane-log'),
    arch: document.getElementById('tab-pane-arch'),
    config: document.getElementById('tab-pane-config'),
    edu: document.getElementById('tab-pane-edu'),
  };
  const tabsAnchor = document.getElementById('sheet-tabs-anchor');

  function activateTab(target) {
    tabButtons.forEach((b) => {
      const active = b.dataset.tab === target;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    Object.entries(panes).forEach(([key, pane]) => {
      if (pane) pane.classList.toggle('hidden', key !== target);
    });
  }

  function setRailActive(navKey) {
    railButtons.forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === navKey);
    });
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activateTab(btn.dataset.tab);
      setRailActive(btn.dataset.tab);
    });
  });

  railButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.nav;
      setRailActive(target);
      if (target === 'simulator') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        activateTab(target);
        if (tabsAnchor) {
          tabsAnchor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    });
  });

  const railReset = document.getElementById('rail-reset-btn');
  if (railReset) {
    railReset.addEventListener('click', onReset);
  }
}

function bootstrap() {
  initAlgorithmSwitcher();

  const engine = new SlidingWindowEngine();
  const initialSnap = engine.getSnapshot();

  const header = createDashboardHeader(document.getElementById('slot-header'), {
    onReset: () => engine.reset(),
  });

  const controls = createSimulationControls(document.getElementById('slot-controls'), {
    onPlaceOrder: () => engine.placeOrder(),
    onBurst: () => engine.triggerBurst(3),
    onAdvanceTime: () => engine.advanceTime(1),
    onAutoSim: () => engine.startAutoSim(),
    onPause: () => engine.pause(),
    onResume: () => engine.resume(),
    onReset: () => engine.reset(),
    onSetSpeed: (speed) => engine.setSpeed(speed),
  });

  const stats = createStatisticsCards(document.getElementById('slot-stats'));
  const timeline = createSlidingWindowTimeline(document.getElementById('slot-timeline'));

  const ecommerce = createEcommerceOrderCard(document.getElementById('slot-ecommerce'), {
    onSetQuantity: (qty) => engine.setQuantity(qty),
    onAddToCart: () => engine.addToCart(),
    onPlaceOrder: () => engine.placeOrder(),
  });

  const calculation = createAlgorithmCalculationPanel(document.getElementById('slot-calculation'), {
    onLoadExample: () => engine.loadWorkedExample(),
  });

  const architecture = createArchitectureDiagram(document.getElementById('slot-architecture'));

  const configPanel = createConfigurationPanel(document.getElementById('slot-config'), initialSnap, {
    onApplyConfig: (payload) => engine.applyConfiguration(payload),
  });

  const eventLog = createEventLog(document.getElementById('slot-log'), {
    onClear: () => engine.clearLogs(),
  });

  createEducationalExplanation(document.getElementById('slot-edu'));
  initLarkfieldNavigation(() => engine.reset());

  const railLogBadge = document.getElementById('rail-log-count');

  engine.subscribe((snap) => {
    header.update(snap);
    controls.update(snap);
    stats.update(snap);
    timeline.update(snap);
    ecommerce.update(snap);
    calculation.update(snap);
    architecture.update(snap);
    configPanel.update(snap);
    eventLog.update(snap);

    if (railLogBadge) {
      const count = snap.logs.length;
      railLogBadge.textContent = count > 99 ? '99+' : String(count);
      railLogBadge.classList.toggle('hidden', count === 0);
    }
  });

  let lastFrame = performance.now();
  function frame(now) {
    const dt = now - lastFrame;
    lastFrame = now;
    engine.tick(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

bootstrap();
