import { useState, useCallback, useMemo, useEffect } from 'react';
import toast from 'react-hot-toast';

import Navbar from '../components/Navbar';
import SummaryCards from '../components/SummaryCards';
import { SectorPieChart, SectorBarChart } from '../components/AllocationChart';
import HoldingsTable from '../components/HoldingsTable';
import DailyDeskTab from '../components/DailyDeskTab';
import PerformanceTab from '../components/PerformanceTab';
import HoldingDetailsPanel from '../components/HoldingDetailsPanel';
import UploadModal from '../components/UploadModal';
import RebalanceModal from '../components/RebalanceModal';

import { useSummary, useHoldings, useSectors, useAssetClass, useSectorMomentum, useMultiPeriodReturns, useBenchmark, useInvalidate } from '../hooks/usePortfolio';
import { useSSE } from '../hooks/useSSE';

// Gold ETFs — treated as their own top-level asset class
const GOLD_SYMBOLS = new Set(['GOLDBEES', 'GOLDIETF', 'SGBMAR25', 'SGBJUN24']);

// Map a holding to a top-level asset-class bucket
function getAssetClass(h) {
  if (GOLD_SYMBOLS.has(h.symbol) || (h.sector || '').toLowerCase().includes('gold')) return 'Gold';
  if (h.asset_type === 'MF') return 'Mutual Fund';
  return 'Equity';            // Stock + ETF (non-gold)
}

export default function Dashboard() {
  const [uploadMode, setUploadMode] = useState(null);     // 'fresh' | 'rebalance' | null
  const [showRebalance, setShowRebalance] = useState(false);
  const [activeChart, setActiveChart] = useState('sector'); // 'sector' | 'bar' | 'asset'

  // Cross-component interactivity state
  const [selectedFilter, setSelectedFilter] = useState(null); // { label, field } | null — from pie click
  const [hoveredFilter, setHoveredFilter]   = useState(null); // { label, field } | null — from pie hover
  const [selectedHolding, setSelectedHolding] = useState(null); // holding object | null

  // Drill-down: null = Level 1 (Asset Class); string = Level 2 (sectors within that class)
  const [drillAsset, setDrillAsset] = useState(null);

  // Investment horizon (years) — drives AI analysis
  const [horizon, setHorizon] = useState(15);

  // Dashboard-level tab: 'daily-desk' | 'portfolio'
  const [activeTab, setActiveTab] = useState('daily-desk');

  // Global asset class + sector filters — affect BOTH tabs and all charts
  const [globalAssetFilter, setGlobalAssetFilter] = useState('ALL');
  const [globalSectorFilter, setGlobalSectorFilter] = useState('ALL');

  // Live price sync state
  const [syncing, setSyncing] = useState(false);

  const invalidate = useInvalidate();

  const { data: summary, isLoading: summaryLoading } = useSummary();
  const { data: holdings, isLoading: holdingsLoading } = useHoldings();
  const { data: sectors } = useSectors();
  const { data: assetClass } = useAssetClass();
  const { data: sectorMomentum = [] } = useSectorMomentum();
  const { data: multiPeriodReturns = [], isLoading: mprLoading } = useMultiPeriodReturns();
  const { data: benchmark = {} } = useBenchmark();

  const onSSEDone = useCallback(() => {
    invalidate();
    toast.success('AI insights complete!');
  }, [invalidate]);

  const { streaming, progress, streamedSuggestions, start: startSSE } = useSSE(onSSEDone);

  // No-op kept for DailyDeskTab compatibility (it accepts onOpenAIPanel)
  const handleOpenAIPanel = useCallback(() => {}, []);

  const handleGenerate = () => {
    if (!holdings?.length) {
      toast.error('Upload a portfolio first');
      return;
    }
    toast(`Generating AI insights for ${horizon}-yr horizon…`, { icon: '🤖' });
    startSSE(horizon);
  };

  const handleUploadSuccess = () => {
    invalidate();
  };

  const handleSyncLive = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await fetch('http://localhost:8000/upload/refresh-live-prices', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      invalidate();
      toast.success(`Live prices synced — ${data.updated} holdings updated`);
    } catch (err) {
      toast.error(`Sync failed: ${err.message}`);
    } finally {
      setSyncing(false);
    }
  }, [syncing, invalidate]);

  // Auto-sync live prices once when holdings are loaded for the first time
  useEffect(() => {
    if (holdings?.length) {
      handleSyncLive();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!holdings?.length]);   // only fires when holdings go from empty → loaded

  // Prepare asset-class chart data (raw backend groups by asset_type)
  const assetChartData = assetClass || [];

  // ── Asset class counts for global filter pills ───────────────────────────────
  const assetClassCounts = useMemo(() => {
    if (!holdings?.length) return {};
    const m = {};
    for (const h of holdings) { const cls = getAssetClass(h); m[cls] = (m[cls] ?? 0) + 1; }
    return m;
  }, [holdings]);

  // ── Global filter (above tabs) — constrains EVERYTHING below ────────────────
  const globallyFilteredHoldings = useMemo(() => {
    if (!holdings?.length) return [];
    let rows = holdings;
    if (globalAssetFilter !== 'ALL') rows = rows.filter(h => getAssetClass(h) === globalAssetFilter);
    if (globalSectorFilter !== 'ALL') rows = rows.filter(h => (h.sector || 'Other') === globalSectorFilter);
    return rows;
  }, [holdings, globalAssetFilter, globalSectorFilter]);

  // Sector chips shown under the asset class pills (only when a class is selected)
  const globalFilterSectors = useMemo(() => {
    if (!holdings?.length || globalAssetFilter === 'ALL') return [];
    const base = holdings.filter(h => getAssetClass(h) === globalAssetFilter);
    return Array.from(new Set(base.map(h => h.sector || 'Other'))).sort();
  }, [holdings, globalAssetFilter]);

  // ── Level 1: asset-class pie — based on globally filtered holdings ───────────
  const level1Data = useMemo(() => {
    if (!globallyFilteredHoldings.length) return [];
    const buckets = {};
    for (const h of globallyFilteredHoldings) {
      const cls = getAssetClass(h);
      if (!buckets[cls]) buckets[cls] = { asset_class: cls, invested: 0, current: 0, pnl: 0 };
      buckets[cls].invested += h.invested_value;
      buckets[cls].current  += h.current_value;
      buckets[cls].pnl      += h.pnl;
    }
    const total = Object.values(buckets).reduce((s, b) => s + b.current, 0) || 1;
    return Object.values(buckets).map(b => ({
      ...b,
      weight_pct: parseFloat(((b.current / total) * 100).toFixed(2)),
      invested: parseFloat(b.invested.toFixed(2)),
      current:  parseFloat(b.current.toFixed(2)),
      pnl:      parseFloat(b.pnl.toFixed(2)),
    })).sort((a, b) => b.current - a.current);
  }, [globallyFilteredHoldings]);

  // ── Holdings pre-filtered by chart drill + global filter ─────────────────────
  const drillFilteredHoldings = useMemo(() => {
    if (!drillAsset) return globallyFilteredHoldings;
    return globallyFilteredHoldings.filter(h => getAssetClass(h) === drillAsset);
  }, [drillAsset, globallyFilteredHoldings]);

  // ── Level 2: sector breakdown within drilled asset class ─────────────────────
  const level2Data = useMemo(() => {
    if (!drillAsset || !globallyFilteredHoldings.length) return [];
    const filtered = globallyFilteredHoldings.filter(h => getAssetClass(h) === drillAsset);
    const total = filtered.reduce((s, h) => s + h.current_value, 0) || 1;
    const sectorMap = {};
    for (const h of filtered) {
      const s = h.sector || 'Other';
      if (!sectorMap[s]) sectorMap[s] = { sector: s, invested: 0, current: 0, pnl: 0 };
      sectorMap[s].invested += h.invested_value;
      sectorMap[s].current  += h.current_value;
      sectorMap[s].pnl      += h.pnl;
    }
    return Object.values(sectorMap).map(v => ({
      ...v,
      weight_pct: parseFloat(((v.current / total) * 100).toFixed(2)),
      invested: parseFloat(v.invested.toFixed(2)),
      current:  parseFloat(v.current.toFixed(2)),
      pnl:      parseFloat(v.pnl.toFixed(2)),
    })).sort((a, b) => b.current - a.current);
  }, [drillAsset, globallyFilteredHoldings]);

  // Pie chart callbacks — reset drill + filters when switching chart tabs
  const handleChartTabChange = (tab) => {
    setActiveChart(tab);
    setSelectedFilter(null);
    setHoveredFilter(null);
    setDrillAsset(null);
  };

  // Global filter change — resets all downstream state
  const handleGlobalAssetFilterChange = (val) => {
    setGlobalAssetFilter(val);
    setGlobalSectorFilter('ALL');
    setDrillAsset(null);
    setSelectedFilter(null);
    setHoveredFilter(null);
  };

  return (
    <div className="min-h-screen bg-slate-950">
      <Navbar
        onUpload={setUploadMode}
        onRebalance={() => setShowRebalance(true)}
        onGenerate={handleGenerate}
        generating={streaming}
      />

      <main className="max-w-screen-2xl mx-auto px-4 md:px-6 py-6 space-y-6">

        {/* Summary Cards */}
        <SummaryCards summary={summaryLoading ? null : summary} />

        {/* Horizon + SSE row */}
        <div className="flex flex-wrap items-center gap-4">
          {/* Investment horizon slider */}
          <div className="flex items-center gap-3 bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 flex-1 min-w-[260px]">
            <span className="text-slate-400 text-xs whitespace-nowrap">Investment horizon</span>
            <input
              type="range"
              min={1} max={40} step={1}
              value={horizon}
              onChange={e => setHorizon(Number(e.target.value))}
              className="flex-1 accent-emerald-500 cursor-pointer"
            />
            <span className="text-emerald-400 font-semibold text-sm w-16 text-right whitespace-nowrap">
              {horizon} yr{horizon !== 1 ? 's' : ''}
            </span>
          </div>

          {/* SSE Progress Bar */}
          {streaming && (
            <div className="bg-slate-800 rounded-xl px-4 py-3 border border-emerald-700/40 flex-1 min-w-[260px]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-emerald-400 text-sm font-medium">
                  🤖 Generating AI insights ({horizon}-yr horizon)…
                </span>
                <span className="text-slate-400 text-xs">
                  {progress.current} / {progress.total}
                </span>
              </div>
              <div className="w-full bg-slate-700 rounded-full h-2">
                <div
                  className="bg-emerald-500 h-2 rounded-full transition-all duration-300"
                  style={{ width: progress.total ? `${(progress.current / progress.total) * 100}%` : '0%' }}
                />
              </div>
            </div>
          )}
        </div>

        {/* ── Global Asset Class Filter — affects ENTIRE dashboard ────────── */}
        <div className="bg-slate-800/50 border border-slate-700/60 rounded-xl px-4 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider shrink-0">🎯 Focus:</span>
            {[
              ['ALL',           '🏦 All',          null],
              ['Equity',        '📈 Equity',        'bg-blue-700/60 border-blue-500 text-blue-200'],
              ['Mutual Fund',   '🏛️ Mutual Funds',  'bg-amber-700/60 border-amber-500 text-amber-200'],
              ['Gold',          '🥇 Gold',          'bg-yellow-700/60 border-yellow-500 text-yellow-200'],
              ['International', '🌍 International', 'bg-purple-700/60 border-purple-500 text-purple-200'],
            ].map(([val, label, activeStyle]) => {
              const count = val === 'ALL' ? (holdings?.length ?? 0) : (assetClassCounts[val] ?? 0);
              const isActive = globalAssetFilter === val;
              if (val !== 'ALL' && count === 0) return null; // hide empty buckets
              return (
                <button
                  key={val}
                  onClick={() => handleGlobalAssetFilterChange(val)}
                  className={`text-xs px-3 py-1.5 rounded-full font-medium transition border flex items-center gap-1.5
                    ${isActive
                      ? (activeStyle ?? 'bg-slate-600 border-slate-500 text-white')
                      : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:bg-slate-700 hover:text-slate-200'}`}
                >
                  {label}
                  <span className={`text-[10px] tabular-nums ${isActive ? 'opacity-75' : 'text-slate-500'}`}>({count})</span>
                </button>
              );
            })}
            {(globalAssetFilter !== 'ALL' || globalSectorFilter !== 'ALL') && (
              <button
                onClick={() => handleGlobalAssetFilterChange('ALL')}
                className="ml-auto text-[11px] text-slate-500 hover:text-slate-300 transition flex items-center gap-1"
              >
                ✕ Clear
              </button>
            )}
            {(globalAssetFilter !== 'ALL' || globalSectorFilter !== 'ALL') && (
              <span className="text-[11px] text-slate-400 ml-1">
                <span className="text-emerald-400 font-semibold">{globallyFilteredHoldings.length}</span>
                {' '}of {holdings?.length ?? 0} holdings
                {globalAssetFilter !== 'ALL' && <span className="text-slate-500"> · {globalAssetFilter}</span>}
                {globalSectorFilter !== 'ALL' && <span className="text-slate-500"> · {globalSectorFilter}</span>}
              </span>
            )}
          </div>

          {/* Sector chips — appear only when an asset class is selected */}
          {globalFilterSectors.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider font-medium mr-1">Sector:</span>
              <button
                onClick={() => setGlobalSectorFilter('ALL')}
                className={`text-[11px] px-2.5 py-1 rounded-full border font-medium transition
                  ${globalSectorFilter === 'ALL' ? 'bg-emerald-700/60 border-emerald-500 text-emerald-200' : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'}`}
              >All Sectors</button>
              {globalFilterSectors.map(sec => (
                <button
                  key={sec}
                  onClick={() => setGlobalSectorFilter(sec)}
                  className={`text-[11px] px-2.5 py-1 rounded-full border font-medium transition
                    ${globalSectorFilter === sec ? 'bg-emerald-700/60 border-emerald-500 text-emerald-200' : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'}`}
                >{sec}</button>
              ))}
            </div>
          )}
        </div>

        {/* ── Main Tab Navigation ─────────────────────────────────────────── */}
        <div className="flex items-center gap-0.5 border-b border-slate-700">
          {[
            ['daily-desk',  '📋 Daily Desk'],
            ['portfolio',   '📊 Portfolio'],
            ['performance', '📈 Performance'],
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`px-5 py-2.5 text-sm font-medium border-b-2 -mb-px transition ${
                activeTab === key
                  ? 'border-emerald-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* ── Tab: Daily Desk ─────────────────────────────────────────────── */}
        {activeTab === 'daily-desk' && (
          <div>
            <h2 className="text-white font-medium mb-3">
              Daily Desk — Buy / Sell Decisions
              {holdingsLoading && <span className="text-slate-500 text-sm font-normal ml-2">Loading…</span>}
            </h2>
            <DailyDeskTab
              holdings={globallyFilteredHoldings}
              streamedSuggestions={streamedSuggestions}
              summary={summaryLoading ? null : summary}
              multiPeriodReturns={multiPeriodReturns}
              mprLoading={mprLoading}
              onOpenAIPanel={handleOpenAIPanel}
              onSyncLive={handleSyncLive}
              syncing={syncing}
              benchmark={benchmark}
            />
          </div>
        )}

        {/* ── Tab: Portfolio (Sector Chart + filtered holdings table) ──────── */}
        {activeTab === 'portfolio' && (
          <div className="space-y-6">
            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left: Sector / Asset class chart — primary interaction */}
              <div className="bg-slate-800 rounded-xl border border-slate-700 p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-white font-medium">Sector Allocation</h2>
                  <div className="flex gap-1.5">
                    {[['sector', 'Sector Pie'], ['bar', 'Sector Bar'], ['asset', 'Asset Class']].map(([k, label]) => (
                      <button
                        key={k}
                        onClick={() => handleChartTabChange(k)}
                        className={`text-xs px-2.5 py-1 rounded-lg transition ${
                          activeChart === k ? 'bg-emerald-700 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {activeChart === 'sector' && (
                  <SectorPieChart
                    data={sectors}
                    chartKey="sector"
                    selectedSlice={selectedFilter?.field === 'sector' ? selectedFilter : null}
                    onSliceClick={setSelectedFilter}
                    onSliceHover={setHoveredFilter}
                  />
                )}
                {activeChart === 'bar' && <SectorBarChart data={sectors} />}
                {activeChart === 'asset' && (
                  drillAsset ? (
                    <div>
                      <div className="flex items-center gap-2 mb-3 text-xs">
                        <button
                          onClick={() => { setDrillAsset(null); setSelectedFilter(null); setHoveredFilter(null); }}
                          className="text-emerald-400 hover:text-white transition font-medium"
                        >
                          ← Asset Class
                        </button>
                        <span className="text-slate-600">/</span>
                        <span className="text-slate-300 font-semibold">{drillAsset}</span>
                      </div>
                      <SectorPieChart
                        data={level2Data}
                        chartKey="sector"
                        selectedSlice={selectedFilter?.field === 'sector' ? selectedFilter : null}
                        onSliceClick={setSelectedFilter}
                        onSliceHover={setHoveredFilter}
                      />
                    </div>
                  ) : (
                    <SectorPieChart
                      data={level1Data}
                      chartKey="asset_class"
                      selectedSlice={null}
                      onSliceClick={(slice) => {
                        if (!slice) return;
                        setDrillAsset(slice.label);
                        setSelectedFilter(null);
                        setHoveredFilter(null);
                      }}
                      onSliceHover={null}
                    />
                  )
                )}
              </div>

              {/* Right: Asset Class breakdown table */}
              <div className="bg-slate-800 rounded-xl border border-slate-700 p-5">
                <h2 className="text-white font-medium mb-4">Asset Class Breakdown</h2>
                {assetChartData.length === 0 ? (
                  <div className="text-slate-500 text-sm text-center py-12">No data — upload a portfolio</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-slate-400 text-xs border-b border-slate-700">
                          {['Type', 'Invested', 'Current', 'P&L', 'Weight'].map(h => (
                            <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {assetChartData.map((row, i) => {
                          const pnlPos = row.pnl >= 0;
                          const fmt = v => `₹${(v / 100000).toFixed(1)}L`;
                          return (
                            <tr key={i} className="border-b border-slate-700/50 hover:bg-slate-700/20">
                              <td className="px-3 py-2.5 font-semibold text-white">{row.asset_type}</td>
                              <td className="px-3 py-2.5 text-slate-300">{fmt(row.invested)}</td>
                              <td className="px-3 py-2.5 text-slate-200">{fmt(row.current)}</td>
                              <td className={`px-3 py-2.5 font-medium ${pnlPos ? 'text-emerald-400' : 'text-red-400'}`}>
                                {pnlPos ? '+' : ''}{fmt(row.pnl)}
                              </td>
                              <td className="px-3 py-2.5 text-slate-300">{row.weight_pct.toFixed(1)}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Holdings table — filtered by chart selection */}
            <div>
              <h2 className="text-white font-medium mb-3">
                Holdings
                {drillAsset && (
                  <span className="ml-2 text-xs text-emerald-400 font-normal">
                    › {drillAsset}
                    {selectedFilter && ` › ${selectedFilter.label}`}
                  </span>
                )}
                {!drillAsset && selectedFilter && (
                  <span className="ml-2 text-xs text-emerald-400 font-normal">
                    filtered: {selectedFilter.label}
                  </span>
                )}
                {holdingsLoading && <span className="text-slate-500 text-sm font-normal ml-2">Loading…</span>}
              </h2>
              <HoldingsTable
                holdings={drillFilteredHoldings}
                streamedSuggestions={streamedSuggestions}
                sectorFilter={selectedFilter}
                hoveredFilter={hoveredFilter}
                onSelectHolding={setSelectedHolding}
                onClearFilters={() => setSelectedFilter(null)}
                horizon={horizon}
                activeTab="overview"
                summary={summaryLoading ? null : summary}
                sectorMomentum={sectorMomentum}
                multiPeriodReturns={multiPeriodReturns}
                benchmark={benchmark}
              />
            </div>
          </div>
        )}

        {/* ── Tab: Performance ──────────────────────────────────────────────── */}
        {activeTab === 'performance' && (
          <PerformanceTab
            holdings={globallyFilteredHoldings}
            allHoldings={holdings ?? []}
            summary={summaryLoading ? null : summary}
            multiPeriodReturns={multiPeriodReturns}
            benchmark={benchmark}
          />
        )}

      </main>

      {/* Holding Details Side Panel */}
      {selectedHolding && (
        <HoldingDetailsPanel
          holding={selectedHolding}
          onClose={() => setSelectedHolding(null)}
        />
      )}

      {/* Modals */}
      {uploadMode && (
        <UploadModal
          mode={uploadMode}
          onClose={() => setUploadMode(null)}
          onSuccess={handleUploadSuccess}
        />
      )}
      {showRebalance && (
        <RebalanceModal onClose={() => setShowRebalance(false)} />
      )}
    </div>
  );
}

