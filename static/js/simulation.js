/* ============================================================================
   simulation.js — Simulation Studio UI, Progressive Gantt Chart Playback,
   Convoy Effect Demo, Starvation & Aging Lab, and Verification Test Suite.
   All scheduling math comes from Python via LabAPI.
   ============================================================================ */

(function (global) {
  'use strict';

  const PROCESS_COLORS = [
    '#48D6E8', '#42C6A5', '#9B8CFF', '#F4B860', '#F07878',
    '#60A5FA', '#A78BFA', '#34D399', '#FB923C', '#E879F9',
    '#38BDF8', '#FACC15',
  ];

  const PRESETS = {
    balanced: {
      quantum: 2,
      processes: [
        { id: 'P1', arrivalTime: 0, burstTime: 7, priority: 2 },
        { id: 'P2', arrivalTime: 1, burstTime: 4, priority: 1 },
        { id: 'P3', arrivalTime: 2, burstTime: 9, priority: 3 },
        { id: 'P4', arrivalTime: 3, burstTime: 3, priority: 1 },
        { id: 'P5', arrivalTime: 5, burstTime: 5, priority: 2 },
      ],
    },
    convoyA: {
      quantum: 3,
      processes: [
        { id: 'P1', arrivalTime: 0, burstTime: 24, priority: 0 },
        { id: 'P2', arrivalTime: 0, burstTime: 3, priority: 0 },
        { id: 'P3', arrivalTime: 0, burstTime: 3, priority: 0 },
      ],
    },
    convoyB: {
      quantum: 3,
      processes: [
        { id: 'P2', arrivalTime: 0, burstTime: 3, priority: 0 },
        { id: 'P3', arrivalTime: 0, burstTime: 3, priority: 0 },
        { id: 'P1', arrivalTime: 0, burstTime: 24, priority: 0 },
      ],
    },
    preemption: {
      quantum: 2,
      processes: [
        { id: 'P1', arrivalTime: 0, burstTime: 8, priority: 2 },
        { id: 'P2', arrivalTime: 1, burstTime: 4, priority: 1 },
        { id: 'P3', arrivalTime: 2, burstTime: 9, priority: 3 },
        { id: 'P4', arrivalTime: 3, burstTime: 5, priority: 2 },
      ],
    },
    starvation: {
      quantum: 2,
      processes: [
        { id: 'P1', arrivalTime: 0, burstTime: 4, priority: 4 },
        { id: 'P2', arrivalTime: 0, burstTime: 4, priority: 1 },
        { id: 'P3', arrivalTime: 4, burstTime: 4, priority: 1 },
        { id: 'P4', arrivalTime: 8, burstTime: 4, priority: 1 },
        { id: 'P5', arrivalTime: 12, burstTime: 4, priority: 1 },
        { id: 'P6', arrivalTime: 16, burstTime: 4, priority: 1 },
        { id: 'P7', arrivalTime: 20, burstTime: 4, priority: 1 },
      ],
    },
    idleGaps: {
      quantum: 2,
      processes: [
        { id: 'P1', arrivalTime: 3, burstTime: 4, priority: 2 },
        { id: 'P2', arrivalTime: 10, burstTime: 3, priority: 1 },
        { id: 'P3', arrivalTime: 11, burstTime: 5, priority: 2 },
      ],
    },
  };

  let algorithmsMeta = [];
  let processes = PRESETS.balanced.processes.map((p) => ({ ...p }));
  let currentSimulation = null;
  let stepIndex = 0;
  let playbackTimer = null;
  let colorMap = {};
  let testCasesCache = [];

  let hooks = {
    onCompareRequested: null,
    onToast: null,
    onLoading: null,
  };

  const els = {};

  function cacheElements() {
    [
      'process-input-tbody', 'preset-select', 'add-process-btn', 'clear-processes-btn',
      'studio-algorithm-select', 'studio-alg-type-badge', 'studio-alg-summary',
      'quantum-control-group', 'studio-quantum-input', 'quantum-live-hint',
      'aging-control-group', 'studio-aging-toggle', 'aging-params',
      'studio-aging-interval', 'studio-aging-step', 'studio-aging-min',
      'studio-validation-error', 'run-simulation-btn', 'compare-all-btn',
      'sim-warnings', 'sim-empty-banner', 'sim-results-container',
      'sim-result-title', 'sim-result-meta', 'playback-current-time', 'playback-switches',
      'gantt-track', 'gantt-axis', 'gantt-tooltip',
      'pb-reset', 'pb-prev', 'pb-play', 'pb-next', 'pb-end',
      'pb-slider', 'pb-step-counter', 'pb-speed',
      'step-event-badge', 'step-time-val', 'step-running-val', 'step-queue-val', 'step-explanation-text',
      'live-cpu-slot', 'live-ready-lane', 'live-future-lane', 'live-done-lane',
      'crit-util', 'crit-throughput', 'crit-tat', 'crit-wt', 'crit-rt', 'crit-cs',
      'sim-elapsed-summary', 'sim-results-tbody', 'sim-results-tfoot',
      'run-convoy-btn', 'convoy-output',
      'aging-lab-toggle', 'aging-lab-interval', 'run-aging-lab-btn', 'aging-lab-output',
      'run-all-tests-btn', 'tests-tbody', 'test-summary-badge',
    ].forEach((id) => {
      els[id] = document.getElementById(id);
    });
  }

  function assignColors(procList) {
    colorMap = {};
    procList.forEach((p, idx) => {
      colorMap[p.id] = PROCESS_COLORS[idx % PROCESS_COLORS.length];
    });
  }

  function fmt(num, digits = 2) {
    if (num === null || num === undefined || Number.isNaN(Number(num))) return '—';
    const n = Number(num);
    return Number.isInteger(n) ? String(n) : n.toFixed(digits);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderProcessTable() {
    const tbody = els['process-input-tbody'];
    tbody.innerHTML = '';

    if (!processes.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="table-empty small">No processes. Add a row or load a preset.</td></tr>';
      return;
    }

    processes.forEach((proc, idx) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><input type="text" value="${escapeHtml(proc.id)}" data-idx="${idx}" data-field="id" aria-label="Process ID row ${idx + 1}"></td>
        <td><input type="number" min="0" step="1" value="${proc.arrivalTime}" data-idx="${idx}" data-field="arrivalTime" aria-label="Arrival Time row ${idx + 1}"></td>
        <td><input type="number" min="1" step="1" value="${proc.burstTime}" data-idx="${idx}" data-field="burstTime" aria-label="Burst Time row ${idx + 1}"></td>
        <td><input type="number" step="1" value="${proc.priority}" data-idx="${idx}" data-field="priority" aria-label="Priority row ${idx + 1}"></td>
        <td><button type="button" class="row-del-btn" data-del="${idx}" title="Delete process" aria-label="Delete ${escapeHtml(proc.id)}">&times;</button></td>
      `;
      tbody.appendChild(tr);
    });

    tbody.querySelectorAll('input').forEach((input) => {
      input.addEventListener('change', (e) => {
        const i = Number(e.target.dataset.idx);
        const field = e.target.dataset.field;
        if (field === 'id') {
          processes[i].id = e.target.value.trim();
        } else {
          processes[i][field] = e.target.value === '' ? '' : Number(e.target.value);
        }
        updateQuantumLiveHint();
      });
    });

    tbody.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const i = Number(e.currentTarget.dataset.del);
        processes.splice(i, 1);
        renderProcessTable();
        updateQuantumLiveHint();
      });
    });
  }

  function nextProcessId() {
    const used = new Set(processes.map((p) => p.id.toUpperCase()));
    let n = processes.length + 1;
    while (used.has(`P${n}`)) n += 1;
    return `P${n}`;
  }

  function populateAlgorithmSelect() {
    const sel = els['studio-algorithm-select'];
    sel.innerHTML = algorithmsMeta
      .map((a) => `<option value="${a.id}">${escapeHtml(a.name)} (${a.type})</option>`)
      .join('');
    updateAlgorithmControls();
  }

  function getSelectedMeta() {
    const id = els['studio-algorithm-select'].value;
    return algorithmsMeta.find((a) => a.id === id) || algorithmsMeta[0];
  }

  function updateAlgorithmControls() {
    const meta = getSelectedMeta();
    if (!meta) return;

    els['studio-alg-type-badge'].textContent = meta.type;
    els['studio-alg-type-badge'].className =
      `type-badge ${meta.type === 'Preemptive' ? 'is-preemptive' : 'is-nonpreemptive'}`;
    els['studio-alg-summary'].textContent = meta.summary;

    els['quantum-control-group'].hidden = !meta.requiresQuantum;
    els['aging-control-group'].hidden = !meta.supportsAging;
    els['aging-params'].hidden = !(meta.supportsAging && els['studio-aging-toggle'].checked);

    updateQuantumLiveHint();
  }

  function updateQuantumLiveHint() {
    const hint = els['quantum-live-hint'];
    const q = Number(els['studio-quantum-input'].value);
    const validBursts = processes.map((p) => Number(p.burstTime)).filter((b) => Number.isFinite(b) && b > 0);
    const maxBurst = validBursts.length ? Math.max(...validBursts) : 0;

    if (!Number.isInteger(q) || q <= 0) {
      hint.textContent = 'Enter a positive integer time quantum.';
      hint.style.color = '#FCA5A5';
    } else if (q === 1 && maxBurst > 2) {
      hint.textContent = 'Warning: Q = 1 causes frequent context switches and high overhead.';
      hint.style.color = '#FDE68A';
    } else if (maxBurst > 0 && q >= maxBurst) {
      hint.textContent = `Warning: Q (${q}) ≥ max burst (${maxBurst}) behaves like FCFS.`;
      hint.style.color = '#FDE68A';
    } else {
      hint.textContent = 'Balanced time quantum for interactive sharing.';
      hint.style.color = '';
    }
  }

  function showValidationError(message) {
    els['studio-validation-error'].textContent = message;
    els['studio-validation-error'].hidden = false;
  }

  function clearValidationError() {
    els['studio-validation-error'].hidden = true;
    els['studio-validation-error'].textContent = '';
  }

  function collectAndValidateInputs(requireQuantum) {
    clearValidationError();

    if (!processes.length) {
      throw new Error('Please add at least one process.');
    }

    const seen = new Set();
    const cleaned = processes.map((p, idx) => {
      const id = String(p.id || '').trim();
      if (!id) throw new Error(`Process row ${idx + 1} needs a Process ID.`);
      if (id.toUpperCase() === 'IDLE') throw new Error("'IDLE' is reserved for CPU idle periods.");
      if (seen.has(id)) throw new Error(`Duplicate Process ID: '${id}'. IDs must be unique.`);
      seen.add(id);

      const arrivalTime = Number(p.arrivalTime);
      const burstTime = Number(p.burstTime);
      const priority = Number(p.priority);

      if (!Number.isInteger(arrivalTime) || arrivalTime < 0) {
        throw new Error(`Arrival Time for '${id}' must be a non-negative integer.`);
      }
      if (!Number.isInteger(burstTime) || burstTime <= 0) {
        throw new Error(`Burst Time for '${id}' must be a positive integer (> 0).`);
      }
      if (!Number.isInteger(priority)) {
        throw new Error(`Priority for '${id}' must be an integer.`);
      }

      return { id, arrivalTime, burstTime, priority };
    });

    const quantumVal = Number(els['studio-quantum-input'].value);
    if (requireQuantum && (!Number.isInteger(quantumVal) || quantumVal <= 0)) {
      throw new Error('Time Quantum must be a positive integer (> 0).');
    }

    const agingEnabled = Boolean(els['studio-aging-toggle'].checked);
    const agingInterval = Number(els['studio-aging-interval'].value);
    const agingStep = Number(els['studio-aging-step'].value);
    const minPriority = Number(els['studio-aging-min'].value);

    const meta = getSelectedMeta();
    if (meta && meta.supportsAging && agingEnabled) {
      if (!Number.isInteger(agingInterval) || agingInterval <= 0) {
        throw new Error('Aging Interval must be a positive integer.');
      }
      if (!Number.isInteger(agingStep) || agingStep <= 0) {
        throw new Error('Aging Step must be a positive integer.');
      }
      if (!Number.isInteger(minPriority)) {
        throw new Error('Minimum Priority must be an integer.');
      }
    }

    return {
      processes: cleaned,
      timeQuantum: Number.isInteger(quantumVal) && quantumVal > 0 ? quantumVal : 2,
      aging: {
        enabled: Boolean(meta && meta.supportsAging && agingEnabled),
        interval: Number.isInteger(agingInterval) && agingInterval > 0 ? agingInterval : 3,
        step: Number.isInteger(agingStep) && agingStep > 0 ? agingStep : 1,
        minPriority: Number.isInteger(minPriority) ? minPriority : 0,
      },
    };
  }

  async function runSimulation(options = {}) {
    const meta = getSelectedMeta();
    if (!meta) return;

    let validated;
    try {
      validated = collectAndValidateInputs(meta.requiresQuantum);
    } catch (err) {
      showValidationError(err.message);
      return;
    }

    stopPlayback();
    hooks.onLoading && hooks.onLoading(true, `Running ${meta.shortName} in Python…`);

    try {
      const result = await global.LabAPI.runSimulation({
        algorithmId: meta.id,
        processes: validated.processes,
        timeQuantum: validated.timeQuantum,
        aging: validated.aging,
      });

      displaySimulationResult(result, options.startAtEnd === true);
      hooks.onToast && hooks.onToast(`${result.algorithmName} completed (${result.steps.length} trace steps).`);
    } catch (err) {
      showValidationError(err.message);
      hooks.onToast && hooks.onToast(err.message, true);
    } finally {
      hooks.onLoading && hooks.onLoading(false);
    }
  }

  function displaySimulationResult(result, startAtEnd = false) {
    currentSimulation = result;
    assignColors(result.results);

    els['sim-empty-banner'].hidden = true;
    els['sim-results-container'].hidden = false;

    const warningsEl = els['sim-warnings'];
    if (result.warnings && result.warnings.length) {
      warningsEl.innerHTML = result.warnings.map((w) => `<div>• ${escapeHtml(w)}</div>`).join('');
      warningsEl.hidden = false;
    } else {
      warningsEl.hidden = true;
    }

    const qNote = result.timeQuantum ? ` · Q = ${result.timeQuantum}` : '';
    const ageNote = result.agingEnabled ? ` · Aging ON (interval=${result.agingInterval})` : '';
    els['sim-result-title'].textContent = `${result.algorithmName} — Gantt Chart`;
    els['sim-result-meta'].textContent = `${result.algorithmType}${qNote}${ageNote}`;

    const maxStep = Math.max(0, result.steps.length - 1);
    els['pb-slider'].max = String(maxStep);
    stepIndex = startAtEnd ? maxStep : 0;

    renderCriteriaAndResultsTable(result);
    renderPlaybackStep(stepIndex);
  }

  function renderCriteriaAndResultsTable(result) {
    const c = result.criteria;
    els['crit-util'].textContent = `${c.cpuUtilization.toFixed(2)}%`;
    els['crit-throughput'].textContent = c.throughput.toFixed(2);
    els['crit-tat'].textContent = c.avgTurnaroundTime.toFixed(2);
    els['crit-wt'].textContent = c.avgWaitingTime.toFixed(2);
    els['crit-rt'].textContent = c.avgResponseTime.toFixed(2);
    els['crit-cs'].textContent = String(c.contextSwitches);

    els['sim-elapsed-summary'].textContent =
      `Busy: ${c.totalBusyTime} · Idle: ${c.totalIdleTime} · Total Elapsed: ${c.totalElapsedTime}`;

    const tbody = els['sim-results-tbody'];
    tbody.innerHTML = result.results
      .map((r) => {
        const col = colorMap[r.id] || '#48D6E8';
        const prioCell = (r.finalEffectivePriority !== undefined && r.finalEffectivePriority !== r.priority)
          ? `${r.priority} <span class="text-amber">→ ${r.finalEffectivePriority}</span>`
          : String(r.priority);
        return `
          <tr>
            <td><span class="mono" style="color:${col}; font-weight:600;">${escapeHtml(r.id)}</span></td>
            <td class="num">${r.arrivalTime}</td>
            <td class="num">${r.burstTime}</td>
            <td class="num">${prioCell}</td>
            <td class="num">${r.firstStartTime}</td>
            <td class="num">${r.completionTime}</td>
            <td class="num">${r.turnaroundTime}</td>
            <td class="num">${r.waitingTime}</td>
            <td class="num">${r.responseTime}</td>
          </tr>
        `;
      })
      .join('');

    els['sim-results-tfoot'].innerHTML = `
      <tr>
        <td colspan="6">Averages (${result.results.length} processes)</td>
        <td class="num">${c.avgTurnaroundTime.toFixed(2)}</td>
        <td class="num">${c.avgWaitingTime.toFixed(2)}</td>
        <td class="num">${c.avgResponseTime.toFixed(2)}</td>
      </tr>
    `;
  }

  function renderPlaybackStep(idx) {
    if (!currentSimulation || !currentSimulation.steps.length) return;

    const maxIdx = currentSimulation.steps.length - 1;
    stepIndex = Math.max(0, Math.min(idx, maxIdx));
    const step = currentSimulation.steps[stepIndex];

    els['pb-slider'].value = String(stepIndex);
    els['pb-step-counter'].textContent = `Step ${stepIndex + 1} / ${maxIdx + 1}`;
    els['playback-current-time'].textContent = String(step.time);
    els['playback-switches'].textContent = String(step.contextSwitchesSoFar);

    // Step Explanation
    const badge = els['step-event-badge'];
    badge.textContent = step.eventType;
    badge.dataset.event = step.eventType;
    els['step-time-val'].textContent = String(step.time);
    els['step-running-val'].textContent = step.runningProcess || 'IDLE';
    els['step-queue-val'].textContent = step.readyQueue.length ? `[${step.readyQueue.join(', ')}]` : '[]';
    els['step-explanation-text'].textContent = step.explanation;

    // Live CPU & Queues
    renderLiveQueues(step);

    // Progressive Gantt Chart (reveal only timelineSoFar)
    renderGantt(step.timelineSoFar, currentSimulation.criteria.totalElapsedTime, step.time);
  }

  function renderLiveQueues(step) {
    const byId = {};
    step.processStates.forEach((p) => { byId[p.id] = p; });

    const cpuSlot = els['live-cpu-slot'];
    if (step.runningProcess && byId[step.runningProcess]) {
      const rp = byId[step.runningProcess];
      const col = colorMap[rp.id] || '#48D6E8';
      cpuSlot.className = 'cpu-slot is-running';
      cpuSlot.style.background = col;
      cpuSlot.style.borderColor = col;
      const prioTxt = rp.effectivePriority !== rp.priority
        ? `P:${rp.effectivePriority} (orig ${rp.priority})`
        : `P:${rp.effectivePriority}`;
      cpuSlot.innerHTML = `${escapeHtml(rp.id)} <div style="font-size:10px;font-weight:500;opacity:0.85;">rem ${rp.remainingTime} · ${prioTxt}</div>`;
    } else {
      cpuSlot.className = 'cpu-slot is-idle';
      cpuSlot.style.background = '';
      cpuSlot.style.borderColor = '';
      cpuSlot.textContent = 'IDLE';
    }

    const chipHTML = (p) => {
      const col = colorMap[p.id] || '#48D6E8';
      const aged = p.effectivePriority !== p.priority;
      const prioTxt = aged
        ? `P:${p.priority}→${p.effectivePriority}`
        : `P:${p.priority}`;
      return `
        <div class="proc-chip ${aged ? 'is-aged' : ''}" style="border-left-color:${col}">
          <strong>${escapeHtml(p.id)}</strong>
          <span>rem ${p.remainingTime} · ${prioTxt}</span>
        </div>
      `;
    };

    const readyLane = els['live-ready-lane'];
    readyLane.innerHTML = step.readyQueue.length
      ? step.readyQueue.map((id) => chipHTML(byId[id])).join('')
      : '<span class="tiny muted">Empty</span>';

    const future = step.processStates.filter((p) => p.state === 'NOT_ARRIVED');
    els['live-future-lane'].innerHTML = future.length
      ? future.map((p) => `
          <div class="proc-chip" style="border-left-color:#64748B">
            <strong>${escapeHtml(p.id)}</strong>
            <span>at t=${p.arrivalTime} · b=${p.burstTime}</span>
          </div>
        `).join('')
      : '<span class="tiny muted">None</span>';

    const done = step.processStates.filter((p) => p.state === 'COMPLETED');
    els['live-done-lane'].innerHTML = done.length
      ? done.map((p) => `
          <div class="proc-chip" style="border-left-color:${colorMap[p.id] || '#42C6A5'}">
            <strong>${escapeHtml(p.id)}</strong>
            <span>done t=${p.completionTime}</span>
          </div>
        `).join('')
      : '<span class="tiny muted">None yet</span>';
  }

  function renderGantt(segments, totalElapsed, currentTime) {
    const track = els['gantt-track'];
    const axis = els['gantt-axis'];
    const tooltip = els['gantt-tooltip'];
    const total = Math.max(1, totalElapsed);

    track.innerHTML = '';
    axis.innerHTML = '';

    segments.forEach((seg) => {
      const el = document.createElement('div');
      const leftPct = (seg.start / total) * 100;
      const widthPct = (seg.duration / total) * 100;
      const isIdle = seg.processId === 'IDLE';

      el.className = `gantt-seg ${isIdle ? 'is-idle' : ''}`;
      el.style.left = `${leftPct}%`;
      el.style.width = `${widthPct}%`;
      if (!isIdle) {
        el.style.background = colorMap[seg.processId] || '#48D6E8';
      }
      if (widthPct >= 3.2) {
        el.textContent = isIdle ? 'IDLE' : seg.processId;
      }

      el.addEventListener('mousemove', (e) => {
        tooltip.hidden = false;
        tooltip.innerHTML = `
          <div class="tooltip-title"><span>${escapeHtml(seg.processId)}</span><span class="mono muted">${seg.start} → ${seg.end}</span></div>
          <div class="tooltip-row"><span>Duration</span><strong>${seg.duration} unit(s)</strong></div>
          <div style="margin-top:4px;color:#94A3B8;font-size:11px;">${escapeHtml(seg.reason)}</div>
        `;
        const x = Math.min(window.innerWidth - 270, e.clientX + 14);
        const y = Math.max(12, e.clientY - 12);
        tooltip.style.left = `${x}px`;
        tooltip.style.top = `${y}px`;
      });
      el.addEventListener('mouseleave', () => {
        tooltip.hidden = true;
      });

      track.appendChild(el);
    });

    // Current-time needle
    const cursor = document.createElement('div');
    cursor.className = 'gantt-cursor';
    cursor.style.left = `${Math.min(100, (currentTime / total) * 100)}%`;
    track.appendChild(cursor);

    // Axis ticks (avoid overcrowding)
    const ticks = new Set([0, totalElapsed]);
    segments.forEach((s) => {
      ticks.add(s.start);
      ticks.add(s.end);
    });
    const sortedTicks = Array.from(ticks).sort((a, b) => a - b);
    let lastPct = -10;
    sortedTicks.forEach((t) => {
      const pct = (t / total) * 100;
      if (pct - lastPct < 4.5 && t !== totalElapsed) return;
      lastPct = pct;
      const tick = document.createElement('span');
      tick.className = 'gantt-tick';
      tick.style.left = `${pct}%`;
      tick.textContent = String(t);
      axis.appendChild(tick);
    });
  }

  function startPlayback() {
    if (!currentSimulation || !currentSimulation.steps.length) return;
    if (stepIndex >= currentSimulation.steps.length - 1) {
      stepIndex = 0;
      renderPlaybackStep(0);
    }

    const speed = Number(els['pb-speed'].value) || 1;
    const intervalMs = Math.max(140, Math.round(900 / speed));

    els['pb-play'].textContent = 'Pause';
    playbackTimer = setInterval(() => {
      if (stepIndex >= currentSimulation.steps.length - 1) {
        stopPlayback();
        return;
      }
      renderPlaybackStep(stepIndex + 1);
    }, intervalMs);
  }

  function stopPlayback() {
    if (playbackTimer) {
      clearInterval(playbackTimer);
      playbackTimer = null;
    }
    if (els['pb-play']) els['pb-play'].textContent = 'Play';
  }

  function togglePlayback() {
    if (playbackTimer) stopPlayback();
    else startPlayback();
  }

  // ---- Convoy Effect Demo ----
  function renderMiniGantt(result) {
    const total = Math.max(1, result.criteria.totalElapsedTime);
    const localColors = { P1: '#F07878', P2: '#42C6A5', P3: '#48D6E8' };
    return `
      <div class="mini-gantt">
        ${result.timeline.map((s) => {
          const w = (s.duration / total) * 100;
          const col = localColors[s.processId] || '#9B8CFF';
          return `<div class="mini-gantt-seg" style="width:${w}%;background:${col}" title="${s.processId}: ${s.start}→${s.end}">${w > 8 ? s.processId : ''}</div>`;
        }).join('')}
      </div>
    `;
  }

  async function runConvoyDemo() {
    hooks.onLoading && hooks.onLoading(true, 'Running FCFS Convoy Effect cases…');
    try {
      const [caseA, caseB] = await Promise.all([
        global.LabAPI.runSimulation({ algorithmId: 'FCFS', processes: PRESETS.convoyA.processes }),
        global.LabAPI.runSimulation({ algorithmId: 'FCFS', processes: PRESETS.convoyB.processes }),
      ]);

      els['convoy-output'].innerHTML = [
        { title: 'Case A — Long Process First (P1=24, P2=3, P3=3)', res: caseA, color: '#F07878' },
        { title: 'Case B — Short Processes First (P2=3, P3=3, P1=24)', res: caseB, color: '#42C6A5' },
      ].map(({ title, res, color }) => `
        <div class="convoy-card">
          <div class="hud-label">${title}</div>
          <div class="convoy-metric" style="color:${color}">${res.criteria.avgWaitingTime.toFixed(2)} <span class="tiny muted" style="font-weight:400;">Avg Waiting Time</span></div>
          ${renderMiniGantt(res)}
          <div class="small muted">
            Avg TAT: <strong class="mono">${res.criteria.avgTurnaroundTime.toFixed(2)}</strong> ·
            Avg RT: <strong class="mono">${res.criteria.avgResponseTime.toFixed(2)}</strong> ·
            Order: <strong class="mono">${res.results.map((r) => `${r.id}(WT=${r.waitingTime})`).join(', ')}</strong>
          </div>
        </div>
      `).join('');
    } catch (err) {
      hooks.onToast && hooks.onToast(err.message, true);
    } finally {
      hooks.onLoading && hooks.onLoading(false);
    }
  }

  // ---- Starvation & Aging Lab ----
  async function runAgingLab() {
    const enabled = Boolean(els['aging-lab-toggle'].checked);
    const interval = Number(els['aging-lab-interval'].value);
    if (!Number.isInteger(interval) || interval <= 0) {
      hooks.onToast && hooks.onToast('Aging Interval must be a positive integer.', true);
      return;
    }

    hooks.onLoading && hooks.onLoading(true, 'Running Starvation & Aging comparison…');
    try {
      const [noAge, withAge] = await Promise.all([
        global.LabAPI.runSimulation({
          algorithmId: 'PRIORITY_PREEMPTIVE',
          processes: PRESETS.starvation.processes,
          aging: { enabled: false, interval, step: 1, minPriority: 0 },
        }),
        global.LabAPI.runSimulation({
          algorithmId: 'PRIORITY_PREEMPTIVE',
          processes: PRESETS.starvation.processes,
          aging: { enabled, interval, step: 1, minPriority: 0 },
        }),
      ]);

      const p1No = noAge.results.find((r) => r.id === 'P1');
      const p1Age = withAge.results.find((r) => r.id === 'P1');
      const events = withAge.agingEvents || [];

      const renderMiniRow = (res) => {
        const total = Math.max(1, res.criteria.totalElapsedTime);
        return `
          <div class="mini-gantt">
            ${res.timeline.map((s) => {
              const w = (s.duration / total) * 100;
              const col = s.processId === 'P1' ? '#F4B860' : '#48D6E8';
              return `<div class="mini-gantt-seg" style="width:${w}%;background:${col};opacity:${s.processId === 'P1' ? 1 : 0.65}" title="${s.processId}: ${s.start}→${s.end}">${w > 7 ? s.processId : ''}</div>`;
            }).join('')}
          </div>
        `;
      };

      els['aging-lab-output'].innerHTML = `
        <div class="aging-comparison-grid">
          <div class="convoy-card">
            <div class="hud-label">Without Aging (Starvation Risk)</div>
            <div class="convoy-metric" style="color:#F07878">P1 WT = ${p1No.waitingTime}</div>
            ${renderMiniRow(noAge)}
            <div class="small muted">P1 original priority: <strong>${p1No.priority}</strong> · First Start: <strong class="mono">t=${p1No.firstStartTime}</strong> · Completion: <strong class="mono">t=${p1No.completionTime}</strong></div>
          </div>
          <div class="convoy-card">
            <div class="hud-label">${enabled ? `With Aging ON (Interval = ${interval})` : 'Aging Currently OFF'}</div>
            <div class="convoy-metric" style="color:${p1Age.waitingTime < p1No.waitingTime ? '#42C6A5' : '#F4B860'}">P1 WT = ${p1Age.waitingTime}</div>
            ${renderMiniRow(withAge)}
            <div class="small muted">P1 orig: <strong>${p1Age.priority}</strong> → final eff: <strong class="text-amber">${p1Age.finalEffectivePriority}</strong> · First Start: <strong class="mono">t=${p1Age.firstStartTime}</strong> · Boosts: <strong class="mono">${events.length}</strong></div>
          </div>
        </div>
        <div class="aging-events-log">
          <div class="hud-label" style="margin-bottom:6px;">AGING_BOOST Events Recorded by Python (${events.length})</div>
          ${events.length
            ? events.map((ev) => `
                <div class="aging-event-item">
                  <span><strong class="mono text-amber">t=${ev.time}</strong> · <strong>${escapeHtml(ev.processId)}</strong> waited ${ev.waited} units</span>
                  <span class="mono">orig ${ev.originalPriority} · eff ${ev.oldEffectivePriority} → <strong class="text-teal">${ev.newEffectivePriority}</strong></span>
                </div>
              `).join('')
            : '<div class="small muted">No aging boost events occurred with the current toggle/interval.</div>'}
        </div>
      `;
    } catch (err) {
      hooks.onToast && hooks.onToast(err.message, true);
    } finally {
      hooks.onLoading && hooks.onLoading(false);
    }
  }

  // ---- Built-in Verification Tests ----
  async function loadTestDefinitions() {
    try {
      const data = await global.LabAPI.getTestCases();
      testCasesCache = data.testCases || [];
      renderTestsTable(testCasesCache.map((tc) => ({
        id: tc.id,
        name: tc.name,
        algorithmId: tc.algorithmId,
        expected: tc.isValidationTest
          ? 'Validation error'
          : (tc.verified && tc.expected ? `${tc.expected.label} = ${tc.expected.value.toFixed(2)}` : 'Demo scenario'),
        actual: '—',
        status: null,
        hasProcesses: !tc.isValidationTest,
      })));
    } catch (err) {
      els['tests-tbody'].innerHTML = `<tr><td colspan="6" class="table-empty">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  function renderTestsTable(rows) {
    els['tests-tbody'].innerHTML = rows.map((r) => {
      let badge = '<span class="tiny muted">Ready</span>';
      if (r.status === 'PASS') badge = '<span class="status-pill is-pass">PASS</span>';
      else if (r.status === 'FAIL') badge = '<span class="status-pill is-fail">FAIL</span>';
      else if (r.status === 'DEMO') badge = '<span class="status-pill is-demo">DEMO</span>';

      const loadBtn = r.hasProcesses
        ? `<button type="button" class="btn btn-xs btn-ghost" data-load-test="${escapeHtml(r.id)}" style="padding:3px 7px;font-size:11px;">Load</button>`
        : '';

      return `
        <tr>
          <td><strong>${escapeHtml(r.name)}</strong></td>
          <td class="mono small">${escapeHtml(r.algorithmId)}</td>
          <td class="small muted">${escapeHtml(r.expected)}</td>
          <td class="small mono">${escapeHtml(r.actual)}</td>
          <td>${badge}</td>
          <td>${loadBtn}</td>
        </tr>
      `;
    }).join('');

    els['tests-tbody'].querySelectorAll('[data-load-test]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.dataset.loadTest;
        const tc = testCasesCache.find((x) => x.id === id);
        if (!tc) return;
        processes = tc.processes.map((p) => ({ ...p }));
        renderProcessTable();
        els['studio-algorithm-select'].value = tc.algorithmId;
        if (tc.timeQuantum) els['studio-quantum-input'].value = String(tc.timeQuantum);
        if (tc.aging) {
          els['studio-aging-toggle'].checked = Boolean(tc.aging.enabled);
          els['studio-aging-interval'].value = String(tc.aging.interval || 3);
        }
        updateAlgorithmControls();
        switchSubtab('simulator');
        runSimulation({ startAtEnd: true });
      });
    });
  }

  async function runAllTests() {
    hooks.onLoading && hooks.onLoading(true, 'Running built-in verification suite…');
    try {
      const data = await global.LabAPI.runTestCase('ALL');
      const results = data.results || [];
      const passCount = results.filter((r) => r.status === 'PASS').length;
      const failCount = results.filter((r) => r.status === 'FAIL').length;
      const demoCount = results.filter((r) => r.status === 'DEMO').length;

      els['test-summary-badge'].textContent = `${passCount} PASS · ${failCount} FAIL · ${demoCount} DEMO`;
      renderTestsTable(results.map((r) => ({
        ...r,
        hasProcesses: !r.id.startsWith('val-'),
      })));
    } catch (err) {
      hooks.onToast && hooks.onToast(err.message, true);
    } finally {
      hooks.onLoading && hooks.onLoading(false);
    }
  }

  function switchSubtab(name) {
    document.querySelectorAll('.subnav-tab').forEach((btn) => {
      const active = btn.dataset.subtab === name;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.studio-subtab-panel').forEach((panel) => {
      panel.hidden = panel.id !== `subtab-${name}`;
    });
  }

  function bindEvents() {
    els['add-process-btn'].addEventListener('click', () => {
      processes.push({ id: nextProcessId(), arrivalTime: 0, burstTime: 4, priority: 1 });
      renderProcessTable();
      updateQuantumLiveHint();
    });

    els['clear-processes-btn'].addEventListener('click', () => {
      processes = [];
      renderProcessTable();
      updateQuantumLiveHint();
    });

    els['preset-select'].addEventListener('change', (e) => {
      const key = e.target.value;
      if (!key || !PRESETS[key]) return;
      processes = PRESETS[key].processes.map((p) => ({ ...p }));
      els['studio-quantum-input'].value = String(PRESETS[key].quantum);
      renderProcessTable();
      updateQuantumLiveHint();
      clearValidationError();
      e.target.value = '';
    });

    els['studio-algorithm-select'].addEventListener('change', updateAlgorithmControls);
    els['studio-quantum-input'].addEventListener('input', updateQuantumLiveHint);
    els['studio-aging-toggle'].addEventListener('change', updateAlgorithmControls);

    els['run-simulation-btn'].addEventListener('click', () => {
      switchSubtab('simulator');
      runSimulation({ startAtEnd: false });
    });

    els['compare-all-btn'].addEventListener('click', () => {
      try {
        const validated = collectAndValidateInputs(true);
        hooks.onCompareRequested && hooks.onCompareRequested(validated);
      } catch (err) {
        showValidationError(err.message);
      }
    });

    // Playback
    els['pb-reset'].addEventListener('click', () => { stopPlayback(); renderPlaybackStep(0); });
    els['pb-prev'].addEventListener('click', () => { stopPlayback(); renderPlaybackStep(stepIndex - 1); });
    els['pb-play'].addEventListener('click', togglePlayback);
    els['pb-next'].addEventListener('click', () => { stopPlayback(); renderPlaybackStep(stepIndex + 1); });
    els['pb-end'].addEventListener('click', () => {
      stopPlayback();
      if (currentSimulation) renderPlaybackStep(currentSimulation.steps.length - 1);
    });
    els['pb-slider'].addEventListener('input', (e) => {
      stopPlayback();
      renderPlaybackStep(Number(e.target.value));
    });
    els['pb-speed'].addEventListener('change', () => {
      if (playbackTimer) {
        stopPlayback();
        startPlayback();
      }
    });

    // Subtabs
    document.querySelectorAll('.subnav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchSubtab(btn.dataset.subtab));
    });

    // Labs & Tests
    els['run-convoy-btn'].addEventListener('click', runConvoyDemo);
    els['run-aging-lab-btn'].addEventListener('click', runAgingLab);
    els['run-all-tests-btn'].addEventListener('click', runAllTests);
  }

  global.LabStudio = {
    init(algorithms, callbacks) {
      algorithmsMeta = algorithms;
      hooks = { ...hooks, ...callbacks };
      cacheElements();
      populateAlgorithmSelect();
      renderProcessTable();
      bindEvents();
      loadTestDefinitions();
    },

    getValidatedPayload() {
      return collectAndValidateInputs(true);
    },

    getDemoPayload() {
      return {
        processes: PRESETS.balanced.processes.map((p) => ({ ...p })),
        timeQuantum: PRESETS.balanced.quantum,
        aging: { enabled: false, interval: 3, step: 1, minPriority: 0 },
      };
    },

    selectAlgorithmAndRun(algorithmId, autoRun = true) {
      els['studio-algorithm-select'].value = algorithmId;
      updateAlgorithmControls();
      switchSubtab('simulator');
      if (autoRun && processes.length > 0) {
        runSimulation({ startAtEnd: true });
      }
    },

    selectAlgorithm(algorithmId) {
      els['studio-algorithm-select'].value = algorithmId;
      updateAlgorithmControls();
      switchSubtab('simulator');
    },
  };
})(window);
