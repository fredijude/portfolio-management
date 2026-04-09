import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';

import Navbar from '../components/Navbar';
import SummaryCards from '../components/SummaryCards';
import { SectorPieChart } from '../components/AllocationChart';
import HoldingsTable from '../components/HoldingsTable';
import DailyDeskTab from '../components/DailyDeskTab';
import PerformanceTab from '../components/PerformanceTab';
import HoldingDetailsPanel from '../components/HoldingDetailsPanel';
import AIResearchPanel from '../components/AIResearchPanel';
import UploadModal from '../components/UploadModal';
import RebalanceModal from '../components/RebalanceModal';
import GoalPlannerModal from '../components/GoalPlannerModal';

import { useSummary, useHoldings, useSectorMomentum, useMultiPeriodReturns, useBenchmark, useInvalidate } from '../hooks/usePortfolio';
import { useSSE } from '../hooks/useSSE';

// ── Target allocation model (must sum to 100) ────────────────────────────────
// 40% Equity · 30% Mutual Funds · 10% Gold · 20% International
const TARGET_ALLOC = { Equity: 40, 'Mutual Fund': 30, Gold: 10, International: 20 };

// ── AllocationBar — used in Portfolio Lens section ───────────────────────────
function AllocationBar({ label, actual, target, color }) {
  const gap    = actual - target;
  const status = Math.abs(gap) <= 2 ? 'text-emerald-400' : gap > 0 ? 'text-amber-400' : 'text-red-400';
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] flex-wrap gap-1">
        <span className="text-slate-300 font-medium">{label}</span>
        <div className="flex items-center gap-2">
          <span className="text-slate-500">Target {target}%</span>
          <span className={`font-semibold ${status}`}>Actual {actual.toFixed(1)}%</span>
          <span className={`px-1.5 py-0.5 rounded font-medium text-[10px]
            ${gap > 0 ? 'bg-amber-900/40 text-amber-400' : gap < -2 ? 'bg-red-900/40 text-red-400' : 'bg-emerald-900/40 text-emerald-400'}`}>
            {gap > 0 ? '+' : ''}{gap.toFixed(1)}%
          </span>
        </div>
      </div>
      <div className="relative h-2 bg-slate-700 rounded-full overflow-hidden">
        <div className="absolute top-0 bottom-0 w-px bg-white/30 z-10"
          style={{ left: `${Math.min(target, 100)}%` }} />
        <div className={`h-full rounded-full ${color}`}
          style={{ width: `${Math.min(actual, 100)}%` }} />
      </div>
    </div>
  );
}

// Gold ETFs — treated as their own top-level asset class
const GOLD_SYMBOLS = new Set(['GOLDBEES', 'GOLDIETF', 'SGBMAR25', 'SGBJUN24']);
// International / US ETFs — separate asset class
const INTL_SYMBOLS = new Set(['MON100', 'MAFANG', 'NASDAQ100']);

// Normalise sector names — merge ETF variants with their parent sector
const normSector = (s) => {
  if (!s) return 'Other';
  if (s === 'IT ETF') return 'IT';
  if (s === 'Pharma ETF') return 'Pharma';
  return s;
};

// Map a holding to a top-level asset-class bucket
function getAssetClass(h) {
  if (INTL_SYMBOLS.has(h.symbol) || (h.sector || '').toLowerCase().includes('intl')) return 'International';
  if (GOLD_SYMBOLS.has(h.symbol) || (h.sector || '').toLowerCase().includes('gold')) return 'Gold';
  if (h.asset_type === 'MF') return 'Mutual Fund';
  return 'Equity';            // Stock + ETF (non-gold, non-intl)
}

export default function Dashboard() {
  const [showUpload, setShowUpload] = useState(false);
  const [showRebalance, setShowRebalance] = useState(false);
  const [showGoalPlanner, setShowGoalPlanner] = useState(false);
  const [selectedHolding, setSelectedHolding] = useState(null); // holding object | null

  // Investment horizon (years) — drives AI analysis
  const [horizon, setHorizon] = useState(15);

  // Dashboard-level tab: 'daily-desk' | 'portfolio' | 'performance'
  const [activeTab, setActiveTab] = useState('daily-desk');

  // Global asset class + sector filters — affect BOTH tabs and all charts
  const [globalAssetFilter, setGlobalAssetFilter] = useState('ALL');
  const [globalSectorFilter, setGlobalSectorFilter] = useState('ALL');

  // Live price sync state
  const [syncing, setSyncing] = useState(false);

  // Sticky filter bar — shows when the Portfolio Lens scrolls out of view
  const lensRef    = useRef(null); // watches pie-chart grid for IntersectionObserver
  const lensTopRef = useRef(null); // marks top of the whole card — used for scroll-back
  const [lensVisible, setLensVisible] = useState(true);

  useEffect(() => {
    const el = lensRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setLensVisible(entry.isIntersecting),
      { threshold: 0, rootMargin: '-56px 0px 0px 0px' } // account for navbar height
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const invalidate = useInvalidate();

  const { data: summary, isLoading: summaryLoading } = useSummary();
  const { data: holdings, isLoading: holdingsLoading } = useHoldings();

  const { data: sectorMomentum = [] } = useSectorMomentum();
  const { data: multiPeriodReturns = [], isLoading: mprLoading } = useMultiPeriodReturns();
  const { data: benchmark = {} } = useBenchmark();

  const onSSEDone = useCallback(() => {
    invalidate();
    toast.success('AI insights complete!');
  }, [invalidate]);

  const { streaming, progress, streamedSuggestions, start: startSSE } = useSSE(onSSEDone);

  // AI Research Panel — opened from DailyDeskTab "Full Deep Dive" button
  const [aiPanelHolding, setAiPanelHolding] = useState(null);
  const handleOpenAIPanel = useCallback((enrichedHolding) => {
    setAiPanelHolding(enrichedHolding ?? null);
  }, []);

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

  // ── Global filter (above tabs) — constrains EVERYTHING below ────────────────
  const globallyFilteredHoldings = useMemo(() => {
    if (!holdings?.length) return [];
    let rows = holdings;
    if (globalAssetFilter !== 'ALL') rows = rows.filter(h => getAssetClass(h) === globalAssetFilter);
    if (globalSectorFilter !== 'ALL') rows = rows.filter(h => normSector(h.sector || 'Other') === globalSectorFilter);
    return rows;
  }, [holdings, globalAssetFilter, globalSectorFilter]);

  // ── allLevel1Data: Asset Class chart — always from FULL holdings (unfiltered) ─
  const allLevel1Data = useMemo(() => {
    if (!holdings?.length) return [];
    const buckets = {};
    for (const h of holdings) {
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
  }, [holdings]);

  // ── allLevel2Data: Sector chart — from asset-class-filtered holdings ──────────
  const allLevel2Data = useMemo(() => {
    if (!holdings?.length) return [];
    const base = globalAssetFilter === 'ALL' ? holdings : holdings.filter(h => getAssetClass(h) === globalAssetFilter);
    const total = base.reduce((s, h) => s + h.current_value, 0) || 1;
    const sectorMap = {};
    for (const h of base) {
      const s = normSector(h.sector || 'Other');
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
  }, [holdings, globalAssetFilter]);

  // Global filter change — resets sector when asset class changes
  const handleGlobalAssetFilterChange = (val) => {
    setGlobalAssetFilter(val);
    setGlobalSectorFilter('ALL');
  };

  return (
    <div className="min-h-screen bg-slate-950">
      <Navbar
        onUpload={() => setShowUpload(true)}
        onRebalance={() => setShowRebalance(true)}
        onGenerate={handleGenerate}
        generating={streaming}
        hasHoldings={(holdings?.length ?? 0) > 0}
        hasTradebook={(holdings ?? []).some(h => h.xirr != null)}
      />

      {/* ── Sticky Portfolio Lens bar — slides in when the main lens scrolls out ── */}
      <div
        className={`fixed top-14 left-0 right-0 z-40 transition-all duration-300 ease-in-out
          ${lensVisible ? '-translate-y-full opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'}`}
      >
        <div className="bg-slate-900/95 backdrop-blur-md border-b border-slate-700/80 shadow-xl px-4 py-2">
          <div className="max-w-screen-2xl mx-auto flex flex-wrap items-center gap-2">

            {/* Label */}
            <span className="text-[10px] text-slate-500 uppercase tracking-widest font-semibold shrink-0 pr-1">
              🎯 Lens
            </span>

            {/* Asset class pills */}
            {[
              { val: 'ALL',           label: 'All' },
              { val: 'Equity',        label: '🏦 Equity' },
              { val: 'Mutual Fund',   label: '📋 MF' },
              { val: 'Gold',          label: '🥇 Gold' },
              { val: 'International', label: '🌍 Intl' },
            ].map(({ val, label }) => (
              <button
                key={val}
                onClick={() => handleGlobalAssetFilterChange(val)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition border ${
                  globalAssetFilter === val
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white hover:border-slate-500'
                }`}
              >
                {label}
              </button>
            ))}

            {/* Divider */}
            <span className="text-slate-700 text-sm">|</span>

            {/* Sector dropdown */}
            <select
              value={globalSectorFilter}
              onChange={e => setGlobalSectorFilter(e.target.value)}
              className="bg-slate-800 border border-slate-700 text-xs text-slate-300 rounded-lg px-2 py-1 cursor-pointer hover:border-slate-500 transition focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="ALL">Sector: All</option>
              {allLevel2Data.map(s => (
                <option key={s.sector} value={s.sector}>{s.sector}</option>
              ))}
            </select>

            {/* Holdings count badge */}
            {(globalAssetFilter !== 'ALL' || globalSectorFilter !== 'ALL') && (
              <span className="text-[11px] text-slate-400 shrink-0">
                <span className="text-emerald-400 font-semibold">{globallyFilteredHoldings.length}</span>
                /{holdings?.length ?? 0} holdings
              </span>
            )}

            {/* Clear all */}
            {(globalAssetFilter !== 'ALL' || globalSectorFilter !== 'ALL') && (
              <button
                onClick={() => handleGlobalAssetFilterChange('ALL')}
                className="text-[11px] text-slate-500 hover:text-red-400 border border-slate-700 hover:border-red-700/50 rounded-lg px-2 py-1 transition"
              >
                ✕ Clear
              </button>
            )}

            {/* Spacer + Goal Planner + scroll-to-top */}
            <button
              onClick={() => setShowGoalPlanner(true)}
              className="ml-auto text-[11px] text-amber-400 hover:text-amber-300 border border-amber-700/50 hover:border-amber-500 bg-amber-900/20 rounded-lg px-2.5 py-1 transition shrink-0 font-medium"
              title="Open Goal Planner"
            >
              🎯 Goal Planner
            </button>
            <button
              onClick={() => lensTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="text-[11px] text-slate-500 hover:text-emerald-400 border border-slate-700 hover:border-emerald-700/50 rounded-lg px-2.5 py-1 transition shrink-0"
              title="Scroll back to Portfolio Lens"
            >
              ↑ Full Lens
            </button>
          </div>
        </div>
      </div>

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

          {/* Goal Planner button */}
          <button
            onClick={() => setShowGoalPlanner(true)}
            className="flex items-center gap-2 bg-amber-900/30 hover:bg-amber-900/50 border border-amber-700/50 hover:border-amber-500 text-amber-400 hover:text-amber-300 rounded-xl px-4 py-3 text-sm font-medium transition shrink-0"
          >
            🎯 Goal Planner
            <span className="text-[10px] text-amber-600 font-normal">Plan your corpus</span>
          </button>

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

        {/* ── Global Allocation Filter — interactive charts affect entire dashboard ── */}
        <div ref={lensTopRef} className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-4">
          {/* Header row */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider">🎯 Portfolio Lens</span>
              {(globalAssetFilter !== 'ALL' || globalSectorFilter !== 'ALL') && (
                <span className="text-[11px] text-slate-400">
                  — showing{' '}
                  <span className="text-emerald-400 font-semibold">{globallyFilteredHoldings.length}</span>
                  {' '}of {holdings?.length ?? 0} holdings
                  {globalAssetFilter !== 'ALL' && <span className="text-slate-500"> · {globalAssetFilter}</span>}
                  {globalSectorFilter !== 'ALL' && <span className="text-slate-500"> · {globalSectorFilter}</span>}
                </span>
              )}
            </div>
            {(globalAssetFilter !== 'ALL' || globalSectorFilter !== 'ALL') && (
              <button
                onClick={() => { handleGlobalAssetFilterChange('ALL'); }}
                className="text-[11px] text-slate-500 hover:text-slate-300 transition flex items-center gap-1 border border-slate-700 rounded-lg px-2.5 py-1 hover:border-slate-500"
              >
                ✕ Clear filters
              </button>
            )}
          </div>

          {/* Two charts side-by-side — sticky bar triggers when this leaves viewport */}
          <div ref={lensRef} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Left: Asset Class donut — clicking sets globalAssetFilter */}
            <div>
              <p className="text-[10px] text-slate-500 uppercase tracking-wider font-medium mb-1 text-center">
                Asset Class {globalAssetFilter !== 'ALL' && <span className="text-emerald-400 normal-case">· {globalAssetFilter} selected</span>}
              </p>
              <SectorPieChart
                data={allLevel1Data}
                chartKey="asset_class"
                selectedSlice={globalAssetFilter !== 'ALL' ? { label: globalAssetFilter, field: 'asset_class' } : null}
                onSliceClick={(slice) => {
                  if (!slice) { handleGlobalAssetFilterChange('ALL'); return; }
                  handleGlobalAssetFilterChange(slice.label);
                }}
                onSliceHover={null}
              />
            </div>

            {/* Right: Sector donut — shows sectors for selected asset class; clicking sets globalSectorFilter */}
            <div>
              <p className="text-[10px] text-slate-500 uppercase tracking-wider font-medium mb-1 text-center">
                Sector {globalAssetFilter !== 'ALL' ? `(${globalAssetFilter})` : '(All)'}
                {globalSectorFilter !== 'ALL' && <span className="text-emerald-400"> · {globalSectorFilter} selected</span>}
              </p>
              <SectorPieChart
                data={allLevel2Data}
                chartKey="sector"
                selectedSlice={globalSectorFilter !== 'ALL' ? { label: globalSectorFilter, field: 'sector' } : null}
                onSliceClick={(slice) => {
                  if (!slice) { setGlobalSectorFilter('ALL'); return; }
                  setGlobalSectorFilter(slice.label);
                }}
                onSliceHover={null}
              />
            </div>
          </div>

          {/* ── Allocation vs Target (always full-portfolio view) ──────────── */}
          {allLevel1Data.length > 0 && (() => {
            const total = allLevel1Data.reduce((s, b) => s + b.current, 0) || 1;
            const pct = (cls) => {
              const b = allLevel1Data.find(b => b.asset_class === cls);
              return b ? (b.current / total) * 100 : 0;
            };
            return (
              <div className="mt-4 pt-4 border-t border-slate-700/60 space-y-3">
                <p className="text-[10px] text-slate-500 uppercase tracking-wider font-medium">
                  🎯 Allocation vs Target — 40% Equity · 30% MF · 10% Gold · 20% International
                </p>
                <AllocationBar label="🏦 Equity" actual={pct('Equity')} target={TARGET_ALLOC.Equity} color="bg-blue-500" />
                <AllocationBar label="📋 Mutual Funds" actual={pct('Mutual Fund')} target={TARGET_ALLOC['Mutual Fund']} color="bg-violet-500" />
                <AllocationBar label="🥇 Gold" actual={pct('Gold')} target={TARGET_ALLOC.Gold} color="bg-amber-500" />
                <AllocationBar label="🌍 International" actual={pct('International')} target={TARGET_ALLOC.International} color="bg-cyan-500" />
              </div>
            );
          })()}
        </div>

        {/* ── Main Tab Navigation ─────────────────────────────────────────── */}
        <div className="flex items-center gap-0.5 border-b border-slate-700">
          {[
            ['daily-desk',  '📡 Daily Desk'],
            ['portfolio',   '⬡ Portfolio'],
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

        {/* ── Tab: Daily Desk ──────────────────────────────────────────── */}
        {activeTab === 'daily-desk' && (
          <div>
            <h2 className="text-white font-medium mb-3">
              Daily Desk
              <span className="ml-2 text-slate-500 text-xs font-normal">Buy / Sell / Hold recommendations</span>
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

        {/* ── Tab: Portfolio ───────────────────────────────────────────── */}
        {activeTab === 'portfolio' && (
          <div>
            <h2 className="text-white font-medium mb-3">
              Portfolio
              {(globalAssetFilter !== 'ALL' || globalSectorFilter !== 'ALL') && (
                <span className="ml-2 text-xs text-emerald-400 font-normal">
                  › {globalAssetFilter !== 'ALL' ? globalAssetFilter : 'All'}
                  {globalSectorFilter !== 'ALL' && ` › ${globalSectorFilter}`}
                </span>
              )}
              {holdingsLoading && <span className="text-slate-500 text-sm font-normal ml-2">Loading…</span>}
            </h2>
            <HoldingsTable
              holdings={globallyFilteredHoldings}
              streamedSuggestions={streamedSuggestions}
              sectorFilter={globalSectorFilter !== 'ALL' ? { label: globalSectorFilter, field: 'sector' } : null}
              hoveredFilter={null}
              onSelectHolding={setSelectedHolding}
              onClearFilters={() => setGlobalSectorFilter('ALL')}
              horizon={horizon}
              activeTab="overview"
              summary={summaryLoading ? null : summary}
              sectorMomentum={sectorMomentum}
              multiPeriodReturns={multiPeriodReturns}
              benchmark={benchmark}
            />
          </div>
        )}

        {/* ── Tab: Performance ─────────────────────────────────────────────── */}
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

      {/* AI Research Panel — triggered from Daily Desk "Full Deep Dive" */}
      {aiPanelHolding && (
        <AIResearchPanel
          holding={aiPanelHolding}
          suggestion={aiPanelHolding.sugg ?? null}
          horizon={horizon}
          onClose={() => setAiPanelHolding(null)}
        />
      )}

      {/* Holding Details Side Panel */}
      {selectedHolding && (
        <HoldingDetailsPanel
          holding={selectedHolding}
          onClose={() => setSelectedHolding(null)}
        />
      )}

      {/* Modals */}
      {showUpload && (
        <UploadModal
          onClose={() => setShowUpload(false)}
          onSuccess={handleUploadSuccess}
        />
      )}
      {showRebalance && (
        <RebalanceModal onClose={() => setShowRebalance(false)} />
      )}
      {showGoalPlanner && (
        <GoalPlannerModal
          onClose={() => setShowGoalPlanner(false)}
          summary={summaryLoading ? null : summary}
          holdings={holdings ?? []}
          multiPeriodReturns={multiPeriodReturns}
        />
      )}
    </div>
  );
}

