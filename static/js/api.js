/* ============================================================================
   api.js — Single communication layer with the Python Flask backend.
   JavaScript NEVER implements scheduling algorithms; it only sends inputs and
   visualizes the authoritative JSON returned by Python.
   ============================================================================ */

(function (global) {
  'use strict';

  async function requestJSON(url, options) {
    const response = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });

    let data = null;
    try {
      data = await response.json();
    } catch (_err) {
      throw new Error(`Unexpected response from server (${response.status}).`);
    }

    if (!response.ok) {
      const msg = (data && data.error) ? data.error : `Request failed with status ${response.status}.`;
      throw new Error(msg);
    }
    return data;
  }

  global.LabAPI = {
    checkHealth() {
      return requestJSON('/api/health', { method: 'GET' });
    },

    getAlgorithms() {
      return requestJSON('/api/algorithms', { method: 'GET' });
    },

    runSimulation(payload) {
      return requestJSON('/api/run', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    compareAll(payload) {
      return requestJSON('/api/compare', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    getTestCases() {
      return requestJSON('/api/test-cases', { method: 'GET' });
    },

    runTestCase(testId) {
      return requestJSON('/api/test-cases/run', {
        method: 'POST',
        body: JSON.stringify({ testId }),
      });
    },
  };
})(window);
