import axios from 'axios';

const BASE = '';   // Vite proxies /portfolio, /upload, /suggestions, /analytics → :8000

export const api = {
  // Portfolio
  getSummary: () => axios.get(`${BASE}/portfolio/summary`).then(r => r.data),
  getHoldings: () => axios.get(`${BASE}/portfolio/holdings`).then(r => r.data),
  getSnapshots: () => axios.get(`${BASE}/portfolio/snapshots`).then(r => r.data),

  // Analytics
  getSectors: () => axios.get(`${BASE}/analytics/sectors`).then(r => r.data),
  getRebalance: () => axios.get(`${BASE}/analytics/rebalance`).then(r => r.data),
  getAssetClass: () => axios.get(`${BASE}/analytics/summary/asset-class`).then(r => r.data),
  getSectorMomentum: () => axios.get(`${BASE}/analytics/sector-momentum`).then(r => r.data),
  getMultiPeriodReturns: () => axios.get(`${BASE}/analytics/multi-period-returns`).then(r => r.data),
  getBenchmark: () => axios.get(`${BASE}/analytics/benchmark`).then(r => r.data),

  // Upload
  uploadFresh: (file, name = 'My Portfolio') => {
    const form = new FormData();
    form.append('file', file);
    form.append('portfolio_name', name);
    return axios.post(`${BASE}/upload/fresh`, form).then(r => r.data);
  },
  uploadRebalance: (file) => {
    const form = new FormData();
    form.append('file', file);
    return axios.post(`${BASE}/upload/rebalance`, form).then(r => r.data);
  },
  uploadTradebook: (file, replace = false) => {
    const form = new FormData();
    form.append('file', file);
    form.append('replace', replace ? 'true' : 'false');
    return axios.post(`${BASE}/upload/tradebook`, form).then(r => r.data);
  },
  reconstructFromTransactions: (full = false) =>
    axios.post(`${BASE}/upload/reconstruct?full=${full}`).then(r => r.data),
  clearTradebookData: () =>
    axios.post(`${BASE}/upload/clear-transactions`).then(r => r.data),

  // XIRR / actual performance
  getXirrSummary: () => axios.get(`${BASE}/analytics/xirr-summary`).then(r => r.data),

  // AI Suggestions
  generateSuggestions: (horizon = 15) =>
    axios.post(`${BASE}/suggestions/generate?horizon=${horizon}`).then(r => r.data),

  // SSE URL (not axios — use native EventSource)
  streamSuggestionsUrl: (horizon = 15) => `${BASE}/suggestions/stream/generate?horizon=${horizon}`,

  // SSE URL for upload progress (not axios — use native EventSource)
  uploadProgressUrl: (jobId) => `${BASE}/upload/progress/${jobId}`,
};

