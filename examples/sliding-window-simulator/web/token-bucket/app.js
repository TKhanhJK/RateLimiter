import { icon } from './icons/lucide.js';
import { TokenBucketEngine } from './engine/tokenBucketEngine.js';
import { createDashboardHeader } from './components/DashboardHeader.js';
import { createConfigurationPanel } from './components/ConfigurationPanel.js';
import { createStatisticsCards } from './components/StatisticsCards.js';
import { createSimulationControls } from './components/SimulationControls.js';
import { createHighwaySimulation } from './components/HighwaySimulation.js';
import { createTokenBucketVisualization } from './components/TokenBucketVisualization.js';
import { createProcessFlow } from './components/ProcessFlow.js';
import { createEventLog } from './components/EventLog.js';
import { createEducationalExplanation } from './components/EducationalExplanation.js';

function initNavigation(onReset) {
  // Inject crisp Lucide icons into left burgundy rail
  const railIcons = {
    'rail-icon-sim': icon('activity', 20),
    'rail-icon-log': icon('terminal', 20),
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
  const engine = new TokenBucketEngine();

  const header = createDashboardHeader(document.getElementById('slot-header'), {
    onReset: () => engine.reset(),
  });

  const configPanel = createConfigurationPanel(
    document.getElementById('slot-config'),
    engine.config,
    {
      onUpdateConfig: (partial) => engine.updateConfig(partial),
    }
  );

  const statsCards = createStatisticsCards(document.getElementById('slot-stats'));

  const controls = createSimulationControls(document.getElementById('slot-controls'), {
    onStart: () => engine.start(),
    onPause: () => engine.pause(),
    onResume: () => engine.resume(),
    onGenerateVehicle: () => engine.generateVehicle(),
    onGenerateBurst: () => engine.generateBurst(5),
    onRefillOneSecond: () => engine.refillOneSecond(),
    onReset: () => engine.reset(),
    onSetSpeed: (speed) => engine.setSpeed(speed),
  });

  const highway = createHighwaySimulation(document.getElementById('slot-highway'));
  const bucketViz = createTokenBucketVisualization(document.getElementById('slot-bucket'));
  const processFlow = createProcessFlow(document.getElementById('slot-flow'));
  const eventLog = createEventLog(document.getElementById('slot-log'), {
    onClear: () => engine.clearLogs(),
  });

  createEducationalExplanation(document.getElementById('slot-edu'));
  initNavigation(() => engine.reset());

  const railLogBadge = document.getElementById('rail-log-count');

  engine.subscribe((snap) => {
    header.update(snap);
    configPanel.update(snap);
    statsCards.update(snap);
    controls.update(snap);
    highway.update(snap);
    bucketViz.update(snap);
    processFlow.update(snap);
    eventLog.update(snap);

    if (railLogBadge) {
      const count = snap.logs.length;
      railLogBadge.textContent = count > 99 ? '99+' : String(count);
      railLogBadge.classList.toggle('hidden', count === 0);
    }
  });

  let lastFrameTime = performance.now();
  function frame(now) {
    const deltaMs = now - lastFrameTime;
    lastFrameTime = now;
    engine.tick(deltaMs);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

bootstrap();
