/* ============================================================================
   charts.js — Chart.js 2D comparison charts & WebGL fallback renderer.
   ============================================================================ */

(function (global) {
  'use strict';

  const instances = {};

  function destroyChart(id) {
    if (instances[id]) {
      instances[id].destroy();
      delete instances[id];
    }
  }

  function makeBarConfig(labels, values, colors, unitSuffix, betterDirection) {
    return {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            data: values,
            backgroundColor: colors,
            borderRadius: 5,
            borderSkipped: false,
            maxBarThickness: 38,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: {
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420,
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(11, 16, 32, 0.94)',
            borderColor: '#263650',
            borderWidth: 1,
            titleColor: '#F1F5F9',
            bodyColor: '#94A3B8',
            padding: 10,
            callbacks: {
              label(ctx) {
                const v = ctx.raw;
                const formatted = Number.isInteger(v) ? String(v) : v.toFixed(2);
                return `${formatted}${unitSuffix} (${betterDirection})`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#94A3B8', font: { size: 11, family: 'Inter, sans-serif' } },
          },
          y: {
            beginAtZero: true,
            grid: { color: 'rgba(38, 54, 80, 0.45)' },
            ticks: {
              color: '#64748B',
              font: { size: 10.5, family: 'JetBrains Mono, monospace' },
            },
          },
        },
      },
    };
  }

  function renderBarChart(canvasId, comparisons, metricKey, unitSuffix, lowerIsBetter) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;

    destroyChart(canvasId);

    const labels = comparisons.map((c) => c.shortName);
    const values = comparisons.map((c) => c.criteria[metricKey]);
    const bestVal = lowerIsBetter ? Math.min(...values) : Math.max(...values);

    const colors = values.map((val, i) => {
      if (Math.abs(val - bestVal) < 1e-9) {
        return 'rgba(244, 184, 96, 0.9)'; // amber highlight for best
      }
      const hex = comparisons[i].accentColor || '#48D6E8';
      return hex + 'B8';
    });

    const directionLabel = lowerIsBetter ? 'lower is better' : 'higher is better';
    instances[canvasId] = new Chart(
      canvas.getContext('2d'),
      makeBarConfig(labels, values, colors, unitSuffix, directionLabel)
    );
  }

  global.LabCharts = {
    renderComparisons(comparisons) {
      if (!comparisons || !comparisons.length) return;
      renderBarChart('chart-avg-wt', comparisons, 'avgWaitingTime', ' units', true);
      renderBarChart('chart-avg-tat', comparisons, 'avgTurnaroundTime', ' units', true);
      renderBarChart('chart-context-switches', comparisons, 'contextSwitches', '', true);
    },

    renderFallbackLandscape(comparisons, metricKey, metricMeta) {
      if (!comparisons || !comparisons.length) return;
      const suffix = metricMeta && metricMeta.unit ? ` ${metricMeta.unit}` : '';
      const lower = metricMeta ? metricMeta.lowerIsBetter : true;
      renderBarChart('fallback-landscape-chart', comparisons, metricKey, suffix, lower);
    },
  };
})(window);
