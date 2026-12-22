/* ============================================================================
   main.js — Application orchestrator for CPU Scheduling Performance Lab.
   Connects Navigation, Performance Lab 3D Landscape, Simulation Studio,
   Algorithm Explorer, Comparison Table, Charts, and Help Modal.
   ============================================================================ */

(function (global) {
  'use strict';

  const METRICS = {
    avgWaitingTime: { label: 'Avg Waiting Time', short: 'Avg WT', lowerIsBetter: true, unit: '', digits: 2 },
    avgTurnaroundTime: { label: 'Avg Turnaround Time', short: 'Avg TAT', lowerIsBetter: true, unit: '', digits: 2 },
    avgResponseTime: { label: 'Avg Response Time', short: 'Avg RT', lowerIsBetter: true, unit: '', digits: 2 },
    cpuUtilization: { label: 'CPU Utilization', short: 'CPU Util', lowerIsBetter: false, unit: '%', digits: 2 },
    throughput: { label: 'Throughput', short: 'Throughput', lowerIsBetter: false, unit: '/unit', digits: 3 },
    contextSwitches: { label: 'Context Switches', short: 'Switches', lowerIsBetter: true, unit: '', digits: 0 },
  };

  const state = {
    algorithms: [],
    comparisons: null,
    comparisonQuantum: 2,
    comparisonProcessCount: 0,
    activeMetric: 'avgWaitingTime',
    selectedLabAlgId: null,
    selectedExplorerAlgId: null,
    rankedItems: [],
  };

  let landscape = null;
  let explorer = null;
  let toastTimer = null;

  function showToast(message, isError = false) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.className = `toast ${isError ? 'is-error' : ''}`;
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3400);
  }

  function setLoading(active, text = 'Computing on Python backend…') {
    const el = document.getElementById('global-loader');
    document.getElementById('global-loader-text').textContent = text;
    el.hidden = !active;
  }

  function formatMetricValue(metricKey, value) {
    const meta = METRICS[metricKey];
    if (value === null || value === undefined) return '—';
    const num = Number(value);
    const formatted = meta.digits === 0 ? String(Math.round(num)) : num.toFixed(meta.digits);
    return `${formatted}${meta.unit}`;
  }

  function computeRankedItems(comparisons, metricKey) {
    const meta = METRICS[metricKey];
    const values = comparisons.map((c) => Number(c.criteria[metricKey]));
    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const range = maxV - minV;

    const items = comparisons.map((c) => {
      const raw = Number(c.criteria[metricKey]);
      // Guard against division by zero when all algorithms achieve equal metric values.
      let normalizedScore = 0.72;
      if (range > 1e-9) {
        normalizedScore = meta.lowerIsBetter
          ? (maxV - raw) / range
          : (raw - minV) / range;
      }
      return {
        ...c,
        rawValue: raw,
        formattedValue: formatMetricValue(metricKey, raw),
        normalizedScore: Math.max(0, Math.min(1, normalizedScore)),
        rank: 1,
      };
    });

    const sorted = [...items].sort((a, b) => {
      if (Math.abs(a.rawValue - b.rawValue) < 1e-9) return 0;
      return meta.lowerIsBetter ? a.rawValue - b.rawValue : b.rawValue - a.rawValue;
    });

    sorted.forEach((item, idx) => {
      if (idx > 0 && Math.abs(item.rawValue - sorted[idx - 1].rawValue) < 1e-9) {
        item.rank = sorted[idx - 1].rank;
      } else {
        item.rank = idx + 1;
      }
    });

    return sorted;
  }

  function switchSection(sectionName) {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.dataset.section === sectionName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-current', active ? 'page' : 'false');
    });

    document.querySelectorAll('.app-section').forEach((sec) => {
      sec.hidden = sec.id !== `section-${sectionName}`;
    });

    if (sectionName === 'lab' && landscape) {
      setTimeout(() => landscape.resize(), 40);
    }
    if (sectionName === 'explorer' && explorer) {
      explorer.init();
      setTimeout(() => explorer.resize(), 40);
    }

    const activeEl = document.getElementById(`section-${sectionName}`);
    if (typeof gsap !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo(activeEl, { opacity: 0.72 }, { opacity: 1, duration: 0.25, ease: 'power2.out' });
    }
  }

  function updateMetricHUD() {
    const meta = METRICS[state.activeMetric];
    const dirEl = document.getElementById('lab-metric-direction');
    dirEl.textContent = meta.lowerIsBetter ? 'Lower is better' : 'Higher is better';
    dirEl.className = `direction-pill ${meta.lowerIsBetter ? 'is-lower' : 'is-higher'}`;

    document.querySelectorAll('#lab-metric-tabs .metric-btn').forEach((btn) => {
      const active = btn.dataset.metric === state.activeMetric;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
  }

  function renderRankingRail(ranked) {
    const list = document.getElementById('lab-ranking-list');
    const count = document.getElementById('lab-ranking-count');
    count.textContent = `Q = ${state.comparisonQuantum}`;

    list.innerHTML = ranked.map((item) => {
      const pct = Math.max(8, item.normalizedScore * 100);
      const barCol = item.rank === 1 ? '#F4B860' : (item.normalizedScore >= 0.6 ? '#48D6E8' : (item.normalizedScore >= 0.35 ? '#42C6A5' : '#9B8CFF'));
      const selected = item.algorithmId === state.selectedLabAlgId;
      return `
        <li>
          <button type="button" class="ranking-item ${item.rank === 1 ? 'is-best' : ''} ${selected ? 'is-selected' : ''}" data-rank-alg="${item.algorithmId}">
            <div class="ranking-row-top">
              <span class="ranking-name"><span class="ranking-pos">#${item.rank}</span>${item.shortName}</span>
              <span class="mono tiny">${item.formattedValue}</span>
            </div>
            <div class="ranking-bar-bg">
              <div class="ranking-bar-fill" style="width:${pct.toFixed(1)}%; background:${barCol};"></div>
            </div>
          </button>
        </li>
      `;
    }).join('');

    list.querySelectorAll('[data-rank-alg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const algId = btn.dataset.rankAlg;
        const found = state.rankedItems.find((x) => x.algorithmId === algId);
        if (found) {
          landscape.selectAlgorithm(algId, false);
          openLabDetailDrawer(found);
        }
      });
    });

    if (ranked.length > 0) {
      document.getElementById('lab-best-name').textContent = ranked[0].shortName;
      document.getElementById('lab-best-value').textContent = `${METRICS[state.activeMetric].short}: ${ranked[0].formattedValue}`;
    }
  }

  function openLabDetailDrawer(item) {
    state.selectedLabAlgId = item.algorithmId;
    const drawer = document.getElementById('lab-detail-drawer');
    const meta = METRICS[state.activeMetric];

    document.getElementById('drawer-alg-type').textContent = item.algorithmType;
    document.getElementById('drawer-alg-type').className =
      `type-badge ${item.algorithmType === 'Preemptive' ? 'is-preemptive' : 'is-nonpreemptive'}`;
    document.getElementById('drawer-alg-name').textContent = item.algorithmName;
    document.getElementById('drawer-active-metric-label').textContent = meta.label;
    document.getElementById('drawer-active-metric-value').textContent = item.formattedValue;
    document.getElementById('drawer-rank-pill').textContent = `#${item.rank}`;
    document.getElementById('drawer-norm-score').textContent = `Score: ${(item.normalizedScore * 100).toFixed(1)} / 100`;

    const grid = document.getElementById('drawer-metrics-grid');
    grid.innerHTML = Object.keys(METRICS).map((key) => `
      <div class="drawer-metric-cell ${key === state.activeMetric ? 'is-active' : ''}">
        <dt>${METRICS[key].short}</dt>
        <dd>${formatMetricValue(key, item.criteria[key])}</dd>
      </div>
    `).join('');

    const warnEl = document.getElementById('drawer-warnings');
    if (item.warnings && item.warnings.length) {
      warnEl.innerHTML = item.warnings.map((w) => `<div>• ${w}</div>`).join('');
      warnEl.hidden = false;
    } else {
      warnEl.hidden = true;
    }

    drawer.hidden = false;
    renderRankingRail(state.rankedItems);
  }

  function renderComparisonTable(comparisons) {
    const tbody = document.getElementById('comparison-tbody');
    const summary = document.getElementById('lab-workload-summary');
    summary.textContent = `${state.comparisonProcessCount} processes · Shared Time Quantum Q = ${state.comparisonQuantum}`;

    const best = {};
    Object.keys(METRICS).forEach((k) => {
      const vals = comparisons.map((c) => Number(c.criteria[k]));
      best[k] = METRICS[k].lowerIsBetter ? Math.min(...vals) : Math.max(...vals);
    });

    const cell = (k, val) => {
      const isBest = Math.abs(Number(val) - best[k]) < 1e-9;
      return `<td class="num ${isBest ? 'cell-best' : ''}">${formatMetricValue(k, val)}</td>`;
    };

    tbody.innerHTML = comparisons.map((c) => `
      <tr>
        <td><strong style="color:${c.accentColor}">●</strong> <strong>${c.algorithmName}</strong></td>
        <td><span class="type-badge ${c.algorithmType === 'Preemptive' ? 'is-preemptive' : 'is-nonpreemptive'}">${c.algorithmType}</span></td>
        ${cell('avgWaitingTime', c.criteria.avgWaitingTime)}
        ${cell('avgTurnaroundTime', c.criteria.avgTurnaroundTime)}
        ${cell('avgResponseTime', c.criteria.avgResponseTime)}
        ${cell('cpuUtilization', c.criteria.cpuUtilization)}
        ${cell('throughput', c.criteria.throughput)}
        ${cell('contextSwitches', c.criteria.contextSwitches)}
        <td><button type="button" class="btn btn-sm btn-ghost" data-open-studio="${c.algorithmId}">Simulate</button></td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-open-studio]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const algId = btn.dataset.openStudio;
        switchSection('studio');
        global.LabStudio.selectAlgorithmAndRun(algId, true);
      });
    });
  }

  function applyMetricView() {
    updateMetricHUD();
    if (!state.comparisons) return;

    state.rankedItems = computeRankedItems(state.comparisons, state.activeMetric);
    renderRankingRail(state.rankedItems);

    if (landscape && landscape.available) {
      landscape.updateData(state.rankedItems, METRICS[state.activeMetric]);
    } else {
      global.LabCharts.renderFallbackLandscape(state.comparisons, state.activeMetric, METRICS[state.activeMetric]);
    }

    if (state.selectedLabAlgId) {
      const item = state.rankedItems.find((x) => x.algorithmId === state.selectedLabAlgId);
      if (item) openLabDetailDrawer(item);
    }
  }

  async function runComparison(payload) {
    setLoading(true, 'Running all seven algorithms in Python…');
    try {
      const data = await global.LabAPI.compareAll(payload);
      state.comparisons = data.comparisons;
      state.comparisonQuantum = data.timeQuantum;
      state.comparisonProcessCount = data.processCount;

      document.getElementById('landscape-empty-state').hidden = true;
      switchSection('lab');
      applyMetricView();
      renderComparisonTable(state.comparisons);
      global.LabCharts.renderComparisons(state.comparisons);

      showToast(`Comparison complete across 7 algorithms (Q = ${data.timeQuantum}).`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setLoading(false);
    }
  }

  function openExplorerInspector(alg) {
    state.selectedExplorerAlgId = alg.id;
    const panel = document.getElementById('explorer-inspector');

    document.getElementById('exp-type-badge').textContent = alg.type;
    document.getElementById('exp-type-badge').className =
      `type-badge ${alg.type === 'Preemptive' ? 'is-preemptive' : 'is-nonpreemptive'}`;
    document.getElementById('exp-name').textContent = alg.name;
    document.getElementById('exp-summary').textContent = alg.summary;
    document.getElementById('exp-selection').textContent = alg.selectionRule;
    document.getElementById('exp-arrival').textContent = alg.arrivalHandling;
    document.getElementById('exp-preemption').textContent = alg.preemption;
    document.getElementById('exp-tie').textContent = alg.tieBreaking;
    document.getElementById('exp-starvation').textContent = alg.starvation;

    document.getElementById('exp-pros').innerHTML = (alg.pros || []).map((x) => `<li>${x}</li>`).join('');
    document.getElementById('exp-cons').innerHTML = (alg.cons || []).map((x) => `<li>${x}</li>`).join('');

    panel.hidden = false;
  }

  async function bootstrap() {
    // Wire navigation tabs
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchSection(btn.dataset.section));
    });

    // Help modal
    const helpModal = document.getElementById('help-modal');
    document.getElementById('open-help-btn').addEventListener('click', () => { helpModal.hidden = false; });
    document.getElementById('close-help-btn').addEventListener('click', () => { helpModal.hidden = true; });
    helpModal.addEventListener('click', (e) => {
      if (e.target === helpModal) helpModal.hidden = true;
    });

    // Check backend health & load algorithm metadata
    const statusEl = document.getElementById('backend-status');
    try {
      await global.LabAPI.checkHealth();
      statusEl.className = 'status-indicator is-online';
      statusEl.querySelector('.status-label').textContent = 'Python API Ready';
      statusEl.title = 'Connected to Flask backend';

      const algData = await global.LabAPI.getAlgorithms();
      state.algorithms = algData.algorithms || [];
    } catch (err) {
      console.error('Initialization error:', err);
      statusEl.className = 'status-indicator is-offline';
      statusEl.querySelector('.status-label').textContent = 'API Offline';
      showToast('Could not connect to Flask backend. Ensure `python app.py` is running.', true);
      return;
    }

    // Initialize 3D Performance Landscape (with graceful 2D fallback)
    landscape = new global.PerformanceLandscape({
      containerId: 'landscape-canvas-wrap',
      labelsId: 'landscape-labels',
      tooltipId: 'landscape-tooltip',
      onSelect: (item) => openLabDetailDrawer(item),
    });

    if (!landscape.available) {
      document.getElementById('landscape-canvas-wrap').hidden = true;
      document.getElementById('landscape-fallback').hidden = false;
    }

    // Initialize Algorithm Explorer (lazy-init on first tab open to save GPU resources)
    explorer = new global.AlgorithmExplorer({
      containerId: 'explorer-canvas-wrap',
      labelsId: 'explorer-labels',
      tooltipId: 'explorer-tooltip',
      fallbackId: 'explorer-fallback',
      svgHostId: 'explorer-svg-fallback',
      algorithms: state.algorithms,
      onSelect: (alg) => openExplorerInspector(alg),
    });

    // Initialize Simulation Studio
    global.LabStudio.init(state.algorithms, {
      onCompareRequested: (payload) => runComparison(payload),
      onToast: showToast,
      onLoading: setLoading,
    });

    // Lab HUD controls
    document.querySelectorAll('#lab-metric-tabs .metric-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeMetric = btn.dataset.metric;
        applyMetricView();
      });
    });

    document.getElementById('lab-load-demo-btn').addEventListener('click', () => {
      runComparison(global.LabStudio.getDemoPayload());
    });

    document.getElementById('lab-goto-studio-btn').addEventListener('click', () => {
      switchSection('studio');
    });

    document.getElementById('lab-rerun-compare-btn').addEventListener('click', () => {
      try {
        const payload = global.LabStudio.getValidatedPayload();
        runComparison(payload);
      } catch (err) {
        switchSection('studio');
        showToast(err.message, true);
      }
    });

    document.getElementById('lab-reset-camera-btn').addEventListener('click', () => {
      if (landscape) landscape.resetCamera();
    });

    document.getElementById('drawer-close-btn').addEventListener('click', () => {
      document.getElementById('lab-detail-drawer').hidden = true;
      state.selectedLabAlgId = null;
      if (landscape) landscape.clearSelection();
      if (state.rankedItems.length) renderRankingRail(state.rankedItems);
    });

    document.getElementById('drawer-open-studio-btn').addEventListener('click', () => {
      if (!state.selectedLabAlgId) return;
      switchSection('studio');
      global.LabStudio.selectAlgorithmAndRun(state.selectedLabAlgId, true);
    });

    // Explorer controls
    document.getElementById('explorer-reset-btn').addEventListener('click', () => {
      if (explorer) explorer.resetCamera();
    });

    document.getElementById('exp-close-btn').addEventListener('click', () => {
      document.getElementById('explorer-inspector').hidden = true;
      state.selectedExplorerAlgId = null;
      if (explorer) explorer.clearSelection();
    });

    document.getElementById('exp-try-btn').addEventListener('click', () => {
      if (!state.selectedExplorerAlgId) return;
      switchSection('studio');
      global.LabStudio.selectAlgorithm(state.selectedExplorerAlgId);
    });

    // Escape closes modal or inspector panels
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        helpModal.hidden = true;
        document.getElementById('lab-detail-drawer').hidden = true;
        document.getElementById('explorer-inspector').hidden = true;
      }
    });

    updateMetricHUD();
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window);
