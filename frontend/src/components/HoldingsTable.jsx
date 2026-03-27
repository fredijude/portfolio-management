import { useState, useEffect, useRef, useMemo } from 'react';
import { Info, Search, TrendingUp, Layers, Landmark, XCircle, ArrowUpDown, ChevronUp, ChevronDown } from 'lucide-react';
import ActionBadge from './ActionBadge';

const fmtINR = (n) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n);
const fmtPct = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;

const TYPE_COLOR = {
  STOCK: 'bg-blue-900 text-blue-300',
  ETF:   'bg-purple-900 text-purple-300',
  MF:    'bg-amber-900 text-amber-300',
};

const ASSET_ICONS = { STOCK: TrendingUp, ETF: Layers, MF: Landmark };

// Gold ETF detection helper (module-level — no state dependency)
const isGold = (h) => (h.sector || '').toLowerCase().includes('gold');

// Normalise sector name: "IT ETF" → "IT", "Gold ETF" → "Gold", etc.
const normSector = (s) => (s || 'Other').replace(/\s+ETF$/i, '').trim();

const TABS = ['Overview', 'Fundamentals', 'Technical', 'Risk', 'SWOT', 'Strategy'];

// ── Sortable column definitions ────────────────────────────────────────────
const OVERVIEW_COLS = [
  { label: '',         key: null,               type: 'none'   },
  { label: 'Symbol',   key: 'symbol',           type: 'string' },
  { label: 'Type',     key: 'asset_type',       type: 'string' },
  { label: 'Sector',   key: 'sector',           type: 'string' },
  { label: 'Signal',   key: '_signal',          type: 'string' },
  { label: 'Alpha 1Y', key: '_alpha1y',         type: 'number' },
  { label: 'LTP',      key: 'ltp',              type: 'number' },
  { label: 'P&L',      key: 'pnl',              type: 'number' },
  { label: '1D%',      key: 'daily_change_pct', type: 'number' },
  { label: 'Wt %',     key: 'portfolio_weight', type: 'number' },
];

// ── Signal engine ──────────────────────────────────────────────────────────
// Returns { signal, color, bg, label } for a holding given benchmark data
const HURDLE = 12; // % annualised

function computeSignal(h, mprMap, benchmarkReturns) {
  const mpr = mprMap[h.id] || mprMap[h.symbol] || {};
  const bm  = benchmarkReturns || {};

  const ret1y  = mpr['1y']  ?? null;
  const bm1y   = bm['1y']   ?? null;
  const alpha1y = (ret1y != null && bm1y != null) ? ret1y - bm1y : null;

  // 52-week range position (0 = at low, 1 = at high)
  const high = h.week52_high ?? h.high_52w ?? null;
  const low  = h.week52_low  ?? h.low_52w  ?? null;
  const rangePos = (high != null && low != null && high > low)
    ? (h.ltp - low) / (high - low)
    : null;

  let signal;
  if (alpha1y != null && alpha1y < -10) {
    signal = 'EXIT';
  } else if (rangePos != null && rangePos > 0.85 && (h.net_change_pct ?? 0) > 50) {
    signal = 'EXIT';
  } else if (alpha1y != null && alpha1y < -5) {
    signal = 'TRIM';
  } else if (rangePos != null && rangePos > 0.75 && (h.net_change_pct ?? 0) > 30) {
    signal = 'TRIM';
  } else if (alpha1y != null && alpha1y > 5 && rangePos != null && rangePos < 0.30) {
    signal = 'ACCUMULATE';
  } else {
    signal = 'HOLD';
  }

  const CFG = {
    EXIT:       { label: '🚪 EXIT',   bg: 'bg-red-900/50',    text: 'text-red-300',     border: 'border-red-700/60'     },
    TRIM:       { label: '✂️ TRIM',   bg: 'bg-amber-900/40',  text: 'text-amber-300',   border: 'border-amber-700/60'   },
    HOLD:       { label: '🔒 HOLD',   bg: 'bg-slate-700/60',  text: 'text-slate-300',   border: 'border-slate-600/60'   },
    ACCUMULATE: { label: '➕ ACCUM',  bg: 'bg-emerald-900/50', text: 'text-emerald-300', border: 'border-emerald-700/60' },
  };
  return { signal, alpha1y, rangePos, ...CFG[signal] };
}

// ── SortIcon ───────────────────────────────────────────────────────────────
// Shows a neutral double-arrow when the column is not the active sort key,
// a ChevronUp for ascending, or a ChevronDown for descending.
function SortIcon({ colKey, sortConfig }) {
  if (!colKey || sortConfig.key !== colKey) {
    return <ArrowUpDown size={11} className="text-slate-600 shrink-0 group-hover:text-slate-400 transition" />;
  }
  return sortConfig.direction === 'asc'
    ? <ChevronUp   size={11} className="text-emerald-400 shrink-0" />
    : <ChevronDown size={11} className="text-emerald-400 shrink-0" />;
}

function SwotGrid({ raw }) {
  let swot = {};
  try { swot = typeof raw === 'string' ? JSON.parse(raw) : (raw || {}); } catch { swot = {}; }
  const cells = [
    { label: 'Strengths',     key: 'Strengths',     bg: 'bg-emerald-900/40', border: 'border-emerald-700/50', text: 'text-emerald-300' },
    { label: 'Weaknesses',    key: 'Weaknesses',    bg: 'bg-red-900/40',     border: 'border-red-700/50',     text: 'text-red-300' },
    { label: 'Opportunities', key: 'Opportunities', bg: 'bg-sky-900/40',     border: 'border-sky-700/50',     text: 'text-sky-300' },
    { label: 'Threats',       key: 'Threats',       bg: 'bg-amber-900/40',   border: 'border-amber-700/50',   text: 'text-amber-300' },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 mt-1">
      {cells.map(({ label, key, bg, border, text }) => (
        <div key={key} className={`rounded-lg border ${bg} ${border} p-3`}>
          <p className={`text-xs font-semibold mb-1 ${text}`}>{label}</p>
          <p className="text-xs text-slate-300 leading-relaxed">
            {swot[key] || <span className="text-slate-500 italic">—</span>}
          </p>
        </div>
      ))}
    </div>
  );
}

function ConfidenceGauge({ confidence = 0 }) {
  const pct = Math.min(Math.max(confidence, 0), 100);
  const color =
    pct >= 75 ? 'bg-emerald-500' :
    pct >= 50 ? 'bg-amber-500'   :
                'bg-red-500';
  const label =
    pct >= 75 ? 'High' :
    pct >= 50 ? 'Medium' :
                'Low';
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-2.5 bg-slate-700 rounded-full overflow-hidden">
        <div
          className={`h-full ${color} rounded-full transition-all duration-700`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={`text-xs font-semibold w-20 text-right ${
        pct >= 75 ? 'text-emerald-400' : pct >= 50 ? 'text-amber-400' : 'text-red-400'
      }`}>
        {label} · {pct}%
      </span>
    </div>
  );
}

// ── Derived-metric helpers ─────────────────────────────────────────────────
function getRSILabel(netPct) {
  if (netPct > 30)  return 'Overbought (est. >70)';
  if (netPct < -15) return 'Oversold (est. <30)';
  return 'Neutral (est. 30–70)';
}

function getRSIColor(netPct) {
  if (netPct > 30)  return 'red';
  if (netPct < -15) return 'emerald';
  return 'amber';
}

function MetricCard({ label, value, color = 'slate' }) {
  const textColor = {
    emerald: 'text-emerald-400',
    red:     'text-red-400',
    amber:   'text-amber-400',
    slate:   'text-slate-200',
  }[color] ?? 'text-slate-200';
  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-lg p-2.5">
      <p className="text-slate-500 text-xs mb-1">{label}</p>
      <p className={`text-sm font-semibold ${textColor}`}>{value}</p>
    </div>
  );
}

function StrategyPanel({ suggestion, holding, horizon = 15 }) {
  const currentWeight = holding?.portfolio_weight ?? 0;
  const targetWeight  = suggestion?.target_weight  ?? 0;
  const delta         = currentWeight - targetWeight;
  const absDelta      = Math.abs(delta);

  let statusLabel, statusColor, statusBg, statusBorder, advice;
  if (targetWeight === 0) {
    statusLabel  = 'No Target Set';
    statusColor  = 'text-slate-400';
    statusBg     = 'bg-slate-700/40';
    statusBorder = 'border-slate-600/50';
    advice       = `Run AI analysis to calculate a ${horizon}-year target weight for this holding.`;
  } else if (delta > 2) {
    statusLabel  = `Overweight  +${delta.toFixed(1)}%`;
    statusColor  = 'text-red-300';
    statusBg     = 'bg-red-900/30';
    statusBorder = 'border-red-700/50';
    advice       = `This holding is ${absDelta.toFixed(1)}% above the ${horizon}-year model target. Consider trimming incrementally to lock gains and restore allocation balance.`;
  } else if (delta < -2) {
    statusLabel  = `Underweight  ${delta.toFixed(1)}%`;
    statusColor  = 'text-amber-300';
    statusBg     = 'bg-amber-900/30';
    statusBorder = 'border-amber-700/50';
    advice       = `This holding is ${absDelta.toFixed(1)}% below the ${horizon}-year model target. Incremental additions via SIP or lump-sum on dips can close the gap.`;
  } else {
    statusLabel  = 'Optimal';
    statusColor  = 'text-emerald-300';
    statusBg     = 'bg-emerald-900/30';
    statusBorder = 'border-emerald-700/50';
    advice       = `Current weight is within ±2% of the ${horizon}-year model target. Maintain position and review at next quarterly rebalancing.`;
  }

  // Bar widths capped at 100%
  const maxBar = Math.max(currentWeight, targetWeight, 1);
  const curBarW  = Math.min((currentWeight / maxBar) * 100, 100);
  const tgtBarW  = Math.min((targetWeight  / maxBar) * 100, 100);

  return (
    <div className="space-y-3 mt-1">
      {/* Status badge */}
      <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border ${statusBg} ${statusBorder}`}>
        <span className={`text-sm font-semibold ${statusColor}`}>{statusLabel}</span>
      </div>

      {/* Weight comparison bars */}
      <div className="space-y-2">
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-400">Current weight</span>
            <span className="text-slate-200 font-medium">{currentWeight.toFixed(2)}%</span>
          </div>
          <div className="h-2 bg-slate-700 rounded-full overflow-hidden">
            <div
              className="h-full bg-sky-500 rounded-full transition-all duration-500"
              style={{ width: `${curBarW}%` }}
            />
          </div>
        </div>
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-400">{horizon}-year target</span>
            <span className="text-emerald-400 font-medium">{targetWeight.toFixed(2)}%</span>
          </div>
          <div className="h-2 bg-slate-700 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all duration-500"
              style={{ width: `${tgtBarW}%` }}
            />
          </div>
        </div>
      </div>

      {/* Advice */}
      <p className="text-xs text-slate-300 leading-relaxed border-l-2 border-slate-600 pl-3">
        {advice}
      </p>
    </div>
  );
}

// ── PerformancePane ─────────────────────────────────────────────────────────
// Left column of the unified expanded row
function PerformancePane({ holding, signalData, mprMap, benchmarkReturns }) {
  const mpr = mprMap[holding.id] || mprMap[holding.symbol] || {};
  const bm  = benchmarkReturns || {};
  const PERIODS = ['1m', '3m', '6m', '1y'];
  const periodLabel = { '1m': '1M', '3m': '3M', '6m': '6M', '1y': '1Y' };

  const high = holding.week52_high ?? holding.high_52w ?? null;
  const low  = holding.week52_low  ?? holding.low_52w  ?? null;
  const ltp  = holding.ltp ?? 0;
  const rangePos = (high != null && low != null && high > low)
    ? (ltp - low) / (high - low) : null;
  const rangePct = rangePos != null ? rangePos * 100 : null;

  const rangeDotColor = rangePct == null ? 'bg-slate-500'
    : rangePct > 75 ? 'bg-red-400'
    : rangePct > 40 ? 'bg-amber-400'
    : 'bg-emerald-400';

  const hurdleAnnualised = { '1m': HURDLE / 12, '3m': HURDLE / 4, '6m': HURDLE / 2, '1y': HURDLE };

  return (
    <div className="space-y-4">
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">📊 Performance Intelligence</p>

      {/* Signal badge */}
      <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold ${signalData.bg} ${signalData.text} ${signalData.border}`}>
        {signalData.label}
        {signalData.alpha1y != null && (
          <span className="opacity-70">· Alpha 1Y: {signalData.alpha1y >= 0 ? '+' : ''}{signalData.alpha1y.toFixed(1)}%</span>
        )}
      </div>

      {/* 52-Week Range */}
      {high != null && low != null && (
        <div>
          <p className="text-[11px] text-slate-500 mb-1.5">52-Week Range</p>
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
            <span>₹{fmtINR(low)}</span>
            <div className="relative flex-1 h-2 bg-slate-700 rounded-full overflow-visible">
              <div className="absolute inset-0 bg-gradient-to-r from-emerald-600 via-amber-500 to-red-500 rounded-full opacity-30" />
              {rangePct != null && (
                <div
                  className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-slate-900 shadow ${rangeDotColor}`}
                  style={{ left: `calc(${Math.min(Math.max(rangePct, 2), 98)}% - 6px)` }}
                />
              )}
            </div>
            <span>₹{fmtINR(high)}</span>
          </div>
          <p className="text-[11px] text-slate-500">
            LTP ₹{fmtINR(ltp)} — {rangePct != null ? `${rangePct.toFixed(0)}% of range` : '—'}
            {high > 0 && <span className="ml-2">· {(((ltp - high) / high) * 100).toFixed(1)}% from 52W high</span>}
          </p>
        </div>
      )}

      {/* Period returns vs benchmark vs hurdle */}
      <div>
        <p className="text-[11px] text-slate-500 mb-2">Period Returns vs Benchmark &amp; Hurdle</p>
        <div className="grid grid-cols-4 gap-1.5">
          {PERIODS.map(p => {
            const ret  = mpr[p] ?? null;
            const bmRet = bm[p] ?? null;
            const hurdle = hurdleAnnualised[p];
            const alpha = (ret != null && bmRet != null) ? ret - bmRet : null;
            const beatHurdle = ret != null ? ret >= hurdle : null;
            return (
              <div key={p} className="bg-slate-800/80 border border-slate-700/60 rounded-lg p-2 text-center">
                <p className="text-[10px] text-slate-500 mb-1">{periodLabel[p]}</p>
                <p className={`text-sm font-bold ${ret == null ? 'text-slate-600' : ret >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  {ret != null ? `${ret >= 0 ? '+' : ''}${ret.toFixed(1)}%` : '—'}
                </p>
                {bmRet != null && (
                  <p className="text-[10px] text-slate-500 mt-0.5">Nifty {bmRet >= 0 ? '+' : ''}{bmRet.toFixed(1)}%</p>
                )}
                {alpha != null && (
                  <p className={`text-[10px] font-medium mt-0.5 ${alpha >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    α {alpha >= 0 ? '+' : ''}{alpha.toFixed(1)}%
                  </p>
                )}
                {beatHurdle != null && (
                  <span className={`text-[9px] px-1 py-0.5 rounded mt-1 inline-block ${beatHurdle ? 'bg-emerald-900/60 text-emerald-400' : 'bg-red-900/40 text-red-400'}`}>
                    {beatHurdle ? `✓ >${hurdle.toFixed(0)}%` : `✗ <${hurdle.toFixed(0)}%`}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Cost analysis */}
      <div className="grid grid-cols-3 gap-1.5">
        <MetricCard label="Avg Cost"     value={`₹${fmtINR(holding.avg_cost)}`} />
        <MetricCard label="Invested"     value={`₹${fmtINR(holding.invested_value)}`} />
        <MetricCard label="Current"      value={`₹${fmtINR(holding.current_value)}`} />
        <MetricCard label="Qty"          value={(holding.quantity ?? 0).toLocaleString('en-IN')} />
        <MetricCard label="All-time P&L" value={`${holding.net_change_pct >= 0 ? '+' : ''}${holding.net_change_pct?.toFixed(1)}%`}
          color={holding.net_change_pct >= 0 ? 'emerald' : 'red'} />
        <MetricCard label="Today"        value={fmtPct(holding.daily_change_pct)}
          color={holding.daily_change_pct >= 0 ? 'emerald' : 'red'} />
      </div>
    </div>
  );
}

// ── AIResearchPane ────────────────────────────────────────────────────────────
// Right column of the unified expanded row
function AIResearchPane({ suggestion, holding, horizon }) {
  const [tab, setTab] = useState('Overview');
  if (!suggestion) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center py-10 space-y-2">
        <p className="text-slate-400 font-medium text-sm">🤖 AI Research</p>
        <p className="text-slate-500 text-xs max-w-[200px] leading-relaxed">
          Click <span className="text-emerald-400 font-medium">Generate AI Insights</span> in the navbar to get deep-dive analysis for this holding.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mr-1">🤖 AI Research</p>
        <ActionBadge action={suggestion.action} confidence={suggestion.confidence} />
      </div>
      <ConfidenceGauge confidence={suggestion.confidence} />
      {/* Tab strip */}
      <div className="flex flex-wrap gap-1">
        {TABS.map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`text-xs px-2.5 py-1 rounded-md transition ${tab === t ? 'bg-emerald-700 text-white' : 'bg-slate-700 text-slate-400 hover:bg-slate-600'}`}>
            {t}
          </button>
        ))}
      </div>
      <div className="text-xs text-slate-300 leading-relaxed">
        {tab === 'Overview'     && <p>{suggestion.reasoning || <span className="text-slate-500 italic">No reasoning available.</span>}</p>}
        {tab === 'Fundamentals' && (
          <div className="space-y-2">
            {suggestion.fundamental_analysis
              ? <p>{suggestion.fundamental_analysis}</p>
              : <p className="text-slate-500 italic">Run AI analysis for fundamental insights.</p>}
          </div>
        )}
        {tab === 'Technical' && (
          <div className="space-y-2">
            {suggestion.technical_outlook
              ? <p>{suggestion.technical_outlook}</p>
              : <p className="text-slate-500 italic">Run AI analysis for technical outlook.</p>}
          </div>
        )}
        {tab === 'Risk'     && <p>{suggestion.risk_assessment || <span className="text-slate-500 italic">Run AI analysis to populate.</span>}</p>}
        {tab === 'SWOT'     && <SwotGrid raw={suggestion.swot} />}
        {tab === 'Strategy' && <StrategyPanel suggestion={suggestion} holding={holding} horizon={horizon} />}
      </div>
    </div>
  );
}

// ── Unified expanded row (Performance left + AI right) ─────────────────────
function DeepDivePanel({ suggestion, holding, horizon = 15, colSpan = 10, signalData, mprMap, benchmarkReturns }) {
  return (
    <tr className="bg-slate-900/80 border-t border-slate-700/50">
      <td colSpan={colSpan} className="px-5 py-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: Performance Intelligence */}
          <div className="border-r border-slate-700/40 pr-6">
            <PerformancePane
              holding={holding}
              signalData={signalData}
              mprMap={mprMap}
              benchmarkReturns={benchmarkReturns}
            />
          </div>
          {/* Right: AI Research */}
          <div>
            <AIResearchPane suggestion={suggestion} holding={holding} horizon={horizon} />
          </div>
        </div>
      </td>
    </tr>
  );
}

// Signal config for sector momentum badges
const SIGNAL_CFG = {
  'mean-reversion': { label: 'Mean-Reversion', cls: 'bg-red-900/40 text-red-300 border-red-700/50', dot: 'bg-red-400' },
  'dip-buy':        { label: 'Dip-Buy',         cls: 'bg-amber-900/40 text-amber-300 border-amber-700/50', dot: 'bg-amber-400' },
  'bullish':        { label: 'Bullish',          cls: 'bg-emerald-900/40 text-emerald-300 border-emerald-700/50', dot: 'bg-emerald-400' },
  'neutral':        { label: 'Neutral',          cls: 'bg-slate-700/40 text-slate-400 border-slate-600/40', dot: 'bg-slate-500' },
};

// ── SummaryPanel ────────────────────────────────────────────────────────────
// Rendered when activeTab === 'summary'. Aggregates from filtered holdings.
function SummaryPanel({ filtered, suggestionsMap, summary, sectorMomentum = [] }) {
  // ── Aggregate health metrics ──────────────────────────────────────────────
  const totalPnlPct  = summary?.total_pnl_pct ?? 0;
  const totalPnl     = summary?.total_pnl     ?? 0;
  const totalCurrent = summary?.total_current ?? filtered.reduce((s, h) => s + h.current_value, 0);

  // Top sector by absolute P&L
  const sectorPnl = {};
  for (const h of filtered) {
    sectorPnl[h.sector] = (sectorPnl[h.sector] || 0) + h.pnl;
  }
  const [topSector, topSectorPnl] = Object.entries(sectorPnl).sort((a, b) => b[1] - a[1])[0] ?? ['—', 0];

  // Best and worst performers
  const byReturn = [...filtered].sort((a, b) => b.net_change_pct - a.net_change_pct);
  const best  = byReturn[0]  ?? null;
  const worst = byReturn[byReturn.length - 1] ?? null;

  // ── Action cards: non-HOLD suggestions sorted by confidence ───────────────
  const allCards = filtered
    .map(h => ({ holding: h, sug: suggestionsMap[h.id] || null }))
    .filter(({ sug }) => sug != null);

  const priorityCards = allCards
    .filter(({ sug }) => sug.action !== 'HOLD')
    .sort((a, b) => b.sug.confidence - a.sug.confidence)
    .slice(0, 5);

  // fallback: show top 5 overall if no non-HOLD actions yet
  const displayCards = priorityCards.length > 0
    ? priorityCards
    : allCards.sort((a, b) => b.sug.confidence - a.sug.confidence).slice(0, 5);

  const hasCards = displayCards.length > 0;

  // ── Sector Momentum: hide neutral, sort by signal priority ────────────────
  const momentumSignals = [...sectorMomentum]
    .filter(m => m.signal !== 'neutral')
    .sort((a, b) => {
      const order = { 'mean-reversion': 0, 'dip-buy': 1, 'bullish': 2 };
      return (order[a.signal] ?? 3) - (order[b.signal] ?? 3);
    });

  // ── Daily Accumulator: dipping high-conviction holdings ───────────────────
  const dipCandidates = filtered
    .map(h => ({ h, sug: suggestionsMap[h.id] || null }))
    .filter(({ h, sug }) => {
      const isHighConf = sug && sug.confidence >= 80;
      const isDipping  = h.daily_change_pct <= -0.5;
      const isUnderweight = sug && sug.target_weight > 0 && h.portfolio_weight < sug.target_weight - 1;
      return isHighConf && (isDipping || isUnderweight);
    })
    .sort((a, b) => a.h.daily_change_pct - b.h.daily_change_pct)   // worst dip first
    .slice(0, 6);

  // Action-level accent colours for cards
  const CARD_ACCENT = {
    BUY:       'border-emerald-600 bg-emerald-900/20',
    SELL:      'border-red-600     bg-red-900/20',
    REBALANCE: 'border-amber-600   bg-amber-900/20',
    HOLD:      'border-blue-600    bg-blue-900/20',
  };

  return (
    <div className="space-y-5">
      {/* ── Portfolio Health Strip ─────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Total P&L */}
        <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4">
          <p className="text-slate-500 text-xs mb-1">Total Portfolio P&L</p>
          <p className={`text-xl font-bold ${totalPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
            {totalPnl >= 0 ? '+' : ''}₹{fmtINR(totalPnl)}
          </p>
          <p className={`text-xs mt-0.5 ${totalPnlPct >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
            {fmtPct(totalPnlPct)} overall return
          </p>
        </div>

        {/* Top Sector */}
        <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4">
          <p className="text-slate-500 text-xs mb-1">Top Sector by P&L</p>
          <p className="text-white font-semibold text-sm truncate">{topSector}</p>
          <p className="text-emerald-400 text-xs mt-0.5">+₹{fmtINR(topSectorPnl)}</p>
        </div>

        {/* Best Holder */}
        <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4">
          <p className="text-slate-500 text-xs mb-1">Best Performer</p>
          <p className="text-white font-semibold text-sm">{best?.symbol ?? '—'}</p>
          <p className="text-emerald-400 text-xs mt-0.5">
            {best ? fmtPct(best.net_change_pct) : ''}
          </p>
        </div>

        {/* Worst Holder */}
        <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4">
          <p className="text-slate-500 text-xs mb-1">Worst Performer</p>
          <p className="text-white font-semibold text-sm">{worst?.symbol ?? '—'}</p>
          <p className="text-red-400 text-xs mt-0.5">
            {worst ? fmtPct(worst.net_change_pct) : ''}
          </p>
        </div>
      </div>

      {/* ── Sector Momentum Signal Strip ─────────────────────────────── */}
      {momentumSignals.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-2">
            <h3 className="text-white font-medium text-sm">📡 Sector Momentum</h3>
            <span className="text-xs text-slate-500">Live signals — non-neutral sectors only</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {momentumSignals.map((m) => {
              const cfg = SIGNAL_CFG[m.signal] ?? SIGNAL_CFG.neutral;
              return (
                <div
                  key={m.sector}
                  className={`flex items-center gap-2 border rounded-lg px-3 py-2 text-xs ${cfg.cls}`}
                >
                  <span className={`w-2 h-2 rounded-full shrink-0 ${cfg.dot}`} />
                  <span className="font-semibold">{m.sector}</span>
                  <span className="text-slate-500">·</span>
                  <span>{cfg.label}</span>
                  <span className="text-slate-500">·</span>
                  <span className={m.avg_daily_change_pct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                    {m.avg_daily_change_pct >= 0 ? '+' : ''}{m.avg_daily_change_pct.toFixed(2)}% today
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Daily Accumulator ─────────────────────────────────────────── */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <h3 className="text-white font-medium text-sm">🎯 Daily Accumulator</h3>
          <span className="text-xs text-slate-500">
            {dipCandidates.length > 0
              ? `${dipCandidates.length} high-conviction dip / underweight candidate${dipCandidates.length > 1 ? 's' : ''}`
              : 'No actionable dips today — run AI insights for recommendations'}
          </span>
        </div>
        {dipCandidates.length === 0 ? (
          <div className="border border-dashed border-slate-700 rounded-xl p-8 text-center text-slate-500 text-sm">
            No accumulation signals today. Holdings are either not dipping or AI insights haven't been generated yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {dipCandidates.map(({ h, sug }) => {
              const isDipping = h.daily_change_pct <= -0.5;
              const isUnder   = sug.target_weight > 0 && h.portfolio_weight < sug.target_weight - 1;
              const tag       = isDipping && isUnder ? 'Dip + Underweight'
                              : isDipping             ? 'Dipping Today'
                              : 'Underweight';
              const tagCls    = isDipping
                ? 'bg-red-900/40 text-red-300 border-red-700/40'
                : 'bg-amber-900/40 text-amber-300 border-amber-700/40';
              return (
                <div key={h.id} className="bg-slate-800/60 border border-slate-700 rounded-xl p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-white font-bold text-sm leading-tight">{h.symbol}</p>
                      <p className="text-slate-500 text-xs truncate max-w-[120px]">{h.sector}</p>
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded border font-medium ${tagCls}`}>{tag}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-center text-xs">
                    <div>
                      <p className="text-slate-500">Today</p>
                      <p className={h.daily_change_pct >= 0 ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                        {h.daily_change_pct >= 0 ? '+' : ''}{h.daily_change_pct.toFixed(2)}%
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Wt / Tgt</p>
                      <p className="text-amber-400 font-semibold">
                        {(h.portfolio_weight ?? 0).toFixed(1)}% / {sug.target_weight?.toFixed(1)}%
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Conf.</p>
                      <p className="text-emerald-400 font-semibold">{sug.confidence}%</p>
                    </div>
                  </div>
                  <div className="h-1 bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full"
                      style={{ width: `${sug.confidence}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Priority Action Cards ──────────────────────────────────────── */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <h3 className="text-white font-medium text-sm">
            ⚡ Priority Actions
          </h3>
          <span className="text-xs text-slate-500">
            {hasCards
              ? `Top ${displayCards.length} by confidence${priorityCards.length === 0 ? ' (run AI for recommendations)' : ''}`
              : 'Generate AI insights to see recommendations'}
          </span>
        </div>

        {!hasCards ? (
          <div className="border border-dashed border-slate-700 rounded-xl p-10 text-center text-slate-500 text-sm">
            No AI suggestions yet — click <span className="text-emerald-400 font-medium">Generate AI Insights</span> in the navbar.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {displayCards.map(({ holding: h, sug }) => {
              const pnlPos = h.pnl >= 0;
              const accentCls = CARD_ACCENT[sug.action] ?? CARD_ACCENT.HOLD;
              const firstSentence = sug.reasoning
                ? sug.reasoning.split('.')[0].trim() + '.'
                : 'No reasoning available.';
              return (
                <div
                  key={h.id}
                  className={`border rounded-xl p-4 space-y-3 transition hover:brightness-110 ${accentCls}`}
                >
                  {/* Header row */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-white font-bold text-base leading-tight">{h.symbol}</p>
                      <p className="text-slate-500 text-xs truncate max-w-[140px]">{h.sector}</p>
                    </div>
                    <ActionBadge action={sug.action} confidence={sug.confidence} />
                  </div>

                  {/* Key metrics row */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <p className="text-slate-500 text-xs">P&L %</p>
                      <p className={`text-xs font-semibold ${pnlPos ? 'text-emerald-400' : 'text-red-400'}`}>
                        {fmtPct(h.net_change_pct)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 text-xs">Weight</p>
                      <p className="text-xs font-semibold text-slate-200">
                        {(h.portfolio_weight ?? 0).toFixed(2)}%
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 text-xs">Conf.</p>
                      <p className={`text-xs font-semibold ${
                        sug.confidence >= 75 ? 'text-emerald-400'
                        : sug.confidence >= 50 ? 'text-amber-400'
                        : 'text-red-400'
                      }`}>
                        {sug.confidence}%
                      </p>
                    </div>
                  </div>

                  {/* Confidence bar */}
                  <div className="h-1 bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        sug.confidence >= 75 ? 'bg-emerald-500'
                        : sug.confidence >= 50 ? 'bg-amber-500'
                        : 'bg-red-500'
                      }`}
                      style={{ width: `${sug.confidence}%` }}
                    />
                  </div>

                  {/* Reasoning */}
                  <p className="text-slate-400 text-xs leading-relaxed border-t border-slate-700/50 pt-2">
                    {firstSentence}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default function HoldingsTable({
  holdings,
  streamedSuggestions = [],
  sectorFilter,            // { label, field } | null — from pie chart click
  hoveredFilter,           // { label, field } | null — from pie chart hover
  onSelectHolding,         // (holding) => void — open details panel
  onClearFilters,          // () => void — clear pie chart selection in parent
  horizon = 15,            // investment horizon in years — from Dashboard
  activeTab = 'overview',  // 'overview' | 'summary' — from Dashboard
  summary = null,          // PortfolioSummaryOut | null — global aggregate from Dashboard
  sectorMomentum = [],     // SectorMomentumItem[] — from /analytics/sector-momentum
  focusSymbol = null,      // symbol string | null — auto-expand and scroll to this holding
  multiPeriodReturns = [], // [{ holding_id, symbol, returns: { '1m','3m','6m','1y' } }]
  benchmark = null,        // { returns: { '1m','3m','6m','1y' } } — Nifty 50
}) {
  const [expanded, setExpanded] = useState(null);
  const [assetFilter, setAssetFilter]       = useState('ALL');   // ALL | STOCK | ETF | GOLD | MF
  const [localSectorFilter, setLocalSector] = useState('ALL');
  const [search, setSearch] = useState('');
  const focusRowRef = useRef(null);
  // { key: string|null, direction: 'asc'|'desc' }
  // key=null means natural (upload) order; key persists across tab switches.
  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' });

  // Derive unique sectors from all holdings, merging ETF variants (e.g. "IT ETF" → "IT")
  const allSectors = useMemo(() => {
    const s = new Set((holdings || []).map(h => normSector(h.sector)));
    return ['ALL', ...Array.from(s).sort()];
  }, [holdings]);

  // When a focusSymbol is provided (e.g. navigated from Daily Desk), auto-expand that row.
  useEffect(() => {
    if (!focusSymbol || !holdings?.length) return;
    const target = holdings.find(h => h.symbol === focusSymbol);
    if (target) {
      setExpanded(target.id);
      // Scroll into view after the DOM updates
      setTimeout(() => {
        focusRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
    }
  }, [focusSymbol]); // eslint-disable-line react-hooks/exhaustive-deps

  // Merge streamed suggestions into holdings
  const suggestionsMap = {};
  for (const s of streamedSuggestions) {
    suggestionsMap[s.holding_id] = s;
  }

  const handleClearAll = () => {
    setSearch('');
    setAssetFilter('ALL');
    setLocalSector('ALL');
    onClearFilters?.();
  };

  // Toggle sort: same column → flip direction; new column → asc
  const handleSort = (key) => {
    if (!key) return;
    setSortConfig(prev =>
      prev.key === key
        ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' }
    );
  };

  const hasActiveFilter = search || assetFilter !== 'ALL' || localSectorFilter !== 'ALL' || sectorFilter;

  const filtered = (holdings || []).filter(h => {
    // Asset class filter (pill buttons)
    if (assetFilter !== 'ALL') {
      if (assetFilter === 'GOLD') { if (!isGold(h)) return false; }
      else if (assetFilter === 'ETF') { if (h.asset_type !== 'ETF' || isGold(h)) return false; }
      else { if (h.asset_type !== assetFilter) return false; }
    }
    // Local sector filter (chips; normalised so "IT ETF" matches the "IT" chip)
    if (localSectorFilter !== 'ALL' && normSector(h.sector) !== localSectorFilter) return false;
    // Pie chart filter (from parent)
    if (sectorFilter && h[sectorFilter.field] !== sectorFilter.label) return false;
    // Search
    if (search && !h.symbol.toLowerCase().includes(search.toLowerCase()) &&
        !(h.name || '').toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  // Build a per-holding map for multi-period returns (keyed by id or symbol)
  const mprMap = {};
  for (const r of (multiPeriodReturns || [])) {
    const key = r.holding_id ?? r.symbol;
    if (key) mprMap[key] = r.returns ?? r;
  }
  const benchmarkReturns = benchmark?.returns ?? benchmark ?? null;

  // Apply sort on top of the filtered list.
  // _signal and _alpha1y are computed columns — resolve via computeSignal.
  const sorted = sortConfig.key
    ? [...filtered].sort((a, b) => {
        const col = OVERVIEW_COLS.find(c => c.key === sortConfig.key);
        let aVal, bVal;
        if (sortConfig.key === '_signal') {
          const ORDER = { EXIT: 0, TRIM: 1, HOLD: 2, ACCUMULATE: 3 };
          aVal = ORDER[computeSignal(a, mprMap, benchmarkReturns).signal] ?? 2;
          bVal = ORDER[computeSignal(b, mprMap, benchmarkReturns).signal] ?? 2;
        } else if (sortConfig.key === '_alpha1y') {
          aVal = computeSignal(a, mprMap, benchmarkReturns).alpha1y ?? -999;
          bVal = computeSignal(b, mprMap, benchmarkReturns).alpha1y ?? -999;
        } else {
          aVal = a[sortConfig.key] ?? (col?.type === 'number' ? 0 : '');
          bVal = b[sortConfig.key] ?? (col?.type === 'number' ? 0 : '');
        }
        const cmp = typeof aVal === 'number' && typeof bVal === 'number'
          ? aVal - bVal
          : String(aVal).localeCompare(String(bVal));
        return sortConfig.direction === 'asc' ? cmp : -cmp;
      })
    : filtered;

  return (
    <div className="bg-slate-800 rounded-xl border border-slate-700 overflow-hidden">
      {/* ── Row 1: Search + active pie-chart badge + count ── */}
      <div className="flex flex-wrap items-center gap-2.5 px-4 py-3 border-b border-slate-700">

        {/* Search */}
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search symbol or name…"
            className="bg-slate-700 text-sm text-white rounded-lg pl-8 pr-3 py-1.5 w-52 outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        {/* Active sector/asset filter badge from pie chart */}
        {sectorFilter && (
          <span className="inline-flex items-center gap-1.5 text-xs bg-emerald-900/50 text-emerald-300 border border-emerald-700/60 px-2.5 py-1 rounded-full">
            <span className="text-emerald-500">
              {sectorFilter.field === 'sector' ? 'Sector' : 'Asset Class'}:
            </span>
            {sectorFilter.label}
            <button
              onClick={() => onClearFilters?.()}
              className="text-emerald-400 hover:text-white transition"
              title="Remove filter"
            >
              <XCircle size={13} />
            </button>
          </span>
        )}

        {/* Clear all filters */}
        {hasActiveFilter && (
          <button
            onClick={handleClearAll}
            className="text-xs text-slate-400 hover:text-white px-2.5 py-1 rounded-lg hover:bg-slate-700 transition flex items-center gap-1"
          >
            <XCircle size={12} /> Clear Filters
          </button>
        )}

        <span className="ml-auto text-slate-500 text-xs">{filtered.length} holdings</span>
      </div>

      {/* ── Row 2: Asset class filter pills ── */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-700/60">
        <span className="text-[11px] text-slate-500 font-medium uppercase tracking-wider mr-1">Class:</span>
        {[
          ['ALL',   'All'],
          ['STOCK', '📈 Stocks'],
          ['ETF',   '🏦 ETFs'],
          ['GOLD',  '🥇 Gold'],
          ['MF',    '🏛️ MFs'],
        ].map(([val, label]) => (
          <button
            key={val}
            onClick={() => { setAssetFilter(val); setLocalSector('ALL'); }}
            className={`text-xs px-3 py-1.5 rounded-full font-medium transition border
              ${assetFilter === val
                ? val === 'GOLD'  ? 'bg-yellow-700/60 border-yellow-500 text-yellow-200'
                  : val === 'MF'  ? 'bg-amber-700/60 border-amber-500 text-amber-200'
                  : val === 'ETF' ? 'bg-purple-700/60 border-purple-500 text-purple-200'
                  : val === 'STOCK'? 'bg-blue-700/60 border-blue-500 text-blue-200'
                  : 'bg-slate-600 border-slate-500 text-white'
                : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700 hover:text-slate-200'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ── Row 3: Sector filter chips (dynamic, includes ETF sectors) ── */}
      {allSectors.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-slate-700/60">
          <span className="text-[11px] text-slate-500 font-medium uppercase tracking-wider mr-1">Sector:</span>
          {allSectors.map(sec => (
            <button
              key={sec}
              onClick={() => setLocalSector(sec)}
              className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition border
                ${localSectorFilter === sec
                  ? 'bg-emerald-700/60 border-emerald-500 text-emerald-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700 hover:text-slate-200'}`}
            >
              {sec === 'ALL' ? 'All Sectors' : sec}
            </button>
          ))}
        </div>
      )}

      {/* ── Summary & Actions tab layout ── */}
      {activeTab === 'summary' ? (
        <div className="p-4">
          <SummaryPanel
            filtered={filtered}
            suggestionsMap={suggestionsMap}
            summary={summary}
            sectorMomentum={sectorMomentum}
          />
        </div>
      ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-slate-400 text-xs border-b border-slate-700 bg-slate-900/40">
              {OVERVIEW_COLS.map((col, i) => (
                <th key={i} className="px-3 py-3 text-left font-medium whitespace-nowrap">
                  {col.key ? (
                    <button
                      onClick={() => handleSort(col.key)}
                      className="group inline-flex items-center gap-1 hover:text-white transition rounded px-1 -ml-1 hover:bg-slate-800"
                    >
                      {col.label}
                      <SortIcon colKey={col.key} sortConfig={sortConfig} />
                    </button>
                  ) : col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={OVERVIEW_COLS.length} className="text-center text-slate-500 py-12">
                  {(holdings || []).length === 0
                    ? 'Upload a CSV to load your portfolio'
                    : 'No holdings match the filter'}
                </td>
              </tr>
            )}
            {sorted.map((h) => {
              const latest  = suggestionsMap[h.id] || h.suggestions?.[0] || null;
              const isOpen  = expanded === h.id;
              const pnlPos  = h.pnl >= 0;
              const dayPos  = h.daily_change_pct >= 0;
              const AssetIcon = ASSET_ICONS[h.asset_type];

              // Highlight row when hovering corresponding pie slice
              const isHoveredRow = hoveredFilter && h[hoveredFilter.field] === hoveredFilter.label;
              const rowCls = isHoveredRow
                ? 'border-b border-slate-700/50 bg-emerald-900/20 ring-1 ring-inset ring-emerald-700/40 cursor-pointer transition'
                : 'border-b border-slate-700/50 hover:bg-slate-700/30 cursor-pointer transition';

              const isFocused = focusSymbol && h.symbol === focusSymbol;

              return [
                <tr
                  key={h.id}
                  ref={isFocused ? focusRowRef : null}
                  onClick={() => setExpanded(isOpen ? null : h.id)}
                  className={`${rowCls}${isFocused ? ' ring-2 ring-emerald-500/60 ring-inset' : ''}`}
                >
                  {/* Details icon */}
                  <td className="pl-3 pr-1 py-3 w-6">
                    <button
                      onClick={(e) => { e.stopPropagation(); onSelectHolding?.(h); }}
                      title="View details"
                      className="text-slate-500 hover:text-emerald-400 transition"
                    >
                      <Info size={13} />
                    </button>
                  </td>
                  <td className="px-3 py-3 font-semibold text-white whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      {AssetIcon && <AssetIcon size={12} className="text-slate-400 shrink-0" />}
                      {h.symbol}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <span className={`text-xs px-2 py-0.5 rounded font-medium ${TYPE_COLOR[h.asset_type] || 'bg-slate-700 text-slate-300'}`}>
                      {h.asset_type}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-slate-400 text-xs max-w-[110px] truncate" title={h.sector}>{h.sector}</td>
                  {(() => {
                    const sig = computeSignal(h, mprMap, benchmarkReturns);
                    return (
                      <>
                        {/* Signal */}
                        <td className="px-3 py-3">
                          <span className={`text-xs px-2 py-0.5 rounded-md font-semibold border ${sig.bg} ${sig.text} ${sig.border}`}>
                            {sig.label}
                          </span>
                        </td>
                        {/* Alpha 1Y */}
                        <td className={`px-3 py-3 text-xs font-medium ${sig.alpha1y == null ? 'text-slate-600' : sig.alpha1y >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {sig.alpha1y != null ? `${sig.alpha1y >= 0 ? '+' : ''}${sig.alpha1y.toFixed(1)}%` : '—'}
                        </td>
                        {/* LTP */}
                        <td className="px-3 py-3 text-slate-200">₹{fmtINR(h.ltp)}</td>
                        {/* P&L */}
                        <td className={`px-3 py-3 font-medium ${pnlPos ? 'text-emerald-400' : 'text-red-400'}`}>
                          {pnlPos ? '+' : ''}₹{fmtINR(h.pnl)}
                          <div className="text-xs opacity-70">{fmtPct(h.net_change_pct)}</div>
                        </td>
                        {/* 1D% */}
                        <td className={`px-3 py-3 text-xs ${dayPos ? 'text-emerald-400' : 'text-red-400'}`}>
                          {fmtPct(h.daily_change_pct)}
                        </td>
                        {/* Wt % */}
                        <td className="px-3 py-3 text-slate-300 text-xs">
                          {(h.portfolio_weight ?? 0).toFixed(2)}%
                        </td>
                      </>
                    );
                  })()}
                </tr>,
                isOpen && (
                  <DeepDivePanel
                    key={`${h.id}-exp`}
                    suggestion={latest}
                    holding={h}
                    horizon={horizon}
                    colSpan={OVERVIEW_COLS.length}
                    signalData={computeSignal(h, mprMap, benchmarkReturns)}
                    mprMap={mprMap}
                    benchmarkReturns={benchmarkReturns}
                  />
                ),
              ];
            })}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}

