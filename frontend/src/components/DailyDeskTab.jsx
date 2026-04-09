import { useState, useMemo } from 'react';
import { ChevronDown, ChevronRight, Loader2, ArrowUpDown, ChevronUp, ExternalLink, RefreshCw } from 'lucide-react';
import ActionBadge from './ActionBadge';

// ── Formatters ──────────────────────────────────────────────────────────────
const fmtINR  = (n) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n ?? 0);
const fmtPx   = (n) => n != null ? `₹${fmtINR(n)}` : '—';
const fmtPct  = (n) => n != null ? `${n >= 0 ? '+' : ''}${n.toFixed(2)}%` : '—';
const PERIODS  = ['1d', '1w', '1m', '3m', '6m', '1y', '3y', '5y', '10y'];
const TYPE_COLOR = { STOCK: 'bg-blue-900/60 text-blue-300', ETF: 'bg-purple-900/60 text-purple-300', MF: 'bg-amber-900/60 text-amber-300' };

// ── Signal engine ───────────────────────────────────────────────────────────
const HURDLE = 12; // % annualised

function computeSignal(h, mprReturns, benchmarkReturns) {
  // mprReturns: { '1m', '3m', '6m', '1y' } for this holding
  // benchmarkReturns: { '1m', '3m', '6m', '1y' } for Nifty
  const ret1y  = mprReturns?.['1y']  ?? null;
  const bm1y   = benchmarkReturns?.['1y'] ?? null;
  const alpha1y = (ret1y != null && bm1y != null) ? ret1y - bm1y : null;

  const high = h.w52_high ?? null;
  const low  = h.w52_low  ?? null;
  const ltp  = h.ltp      ?? 0;
  const rangePos = h.range_position ?? ((high != null && low != null && high > low)
    ? (ltp - low) / (high - low) : null);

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
    EXIT:       { label: '🚪 EXIT',  bg: 'bg-red-900/50',    text: 'text-red-300',     border: 'border-red-700/60'     },
    TRIM:       { label: '✂️ TRIM',  bg: 'bg-amber-900/40',  text: 'text-amber-300',   border: 'border-amber-700/60'   },
    HOLD:       { label: '🔒 HOLD',  bg: 'bg-slate-700/60',  text: 'text-slate-300',   border: 'border-slate-600/60'   },
    ACCUMULATE: { label: '➕ ACCUM', bg: 'bg-emerald-900/50', text: 'text-emerald-300', border: 'border-emerald-700/60' },
  };
  return { signal, alpha1y, rangePos, ...CFG[signal] };
}

// ── Benchmark vs Hurdle Strip ────────────────────────────────────────────────
function BenchmarkStrip({ enriched, benchmarkReturns, multiPeriodReturns }) {
  const STRIP_PERIODS = [
    { key: '1m', label: '1M', hurdle: HURDLE / 12 },
    { key: '3m', label: '3M', hurdle: HURDLE / 4  },
    { key: '6m', label: '6M', hurdle: HURDLE / 2  },
    { key: '1y', label: '1Y', hurdle: HURDLE       },
  ];

  // Compute portfolio-weighted average returns for each period
  const totalValue = enriched.reduce((s, h) => s + (h.current_value ?? 0), 0);
  const portReturns = useMemo(() => {
    const res = {};
    for (const { key } of STRIP_PERIODS) {
      let weightedSum = 0, totalWt = 0;
      for (const r of multiPeriodReturns) {
        const ret = r.returns?.[key] ?? null;
        const h   = enriched.find(e => e.symbol === r.symbol || e.id === r.holding_id);
        if (ret == null || !h) continue;
        const wt = (h.current_value ?? 0) / (totalValue || 1);
        weightedSum += ret * wt;
        totalWt += wt;
      }
      res[key] = totalWt > 0 ? weightedSum / totalWt : null;
    }
    return res;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enriched, multiPeriodReturns, totalValue]);

  const bm = benchmarkReturns?.returns ?? benchmarkReturns ?? {};

  return (
    <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-4">
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
        📊 Portfolio vs Nifty 50 vs 12% Hurdle
      </p>
      <div className="grid grid-cols-4 gap-3">
        {STRIP_PERIODS.map(({ key, label, hurdle }) => {
          const port   = portReturns[key];
          const bmRet  = bm[key] ?? null;
          const alpha  = (port != null && bmRet != null) ? port - bmRet : null;
          const beatHurdle = port != null ? port >= hurdle : null;
          return (
            <div key={key} className="bg-slate-900/60 border border-slate-700/40 rounded-lg p-3 text-center">
              <p className="text-[11px] text-slate-500 mb-1.5 font-medium">{label}</p>
              <p className={`text-lg font-bold ${port == null ? 'text-slate-600' : port >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {port != null ? `${port >= 0 ? '+' : ''}${port.toFixed(1)}%` : '—'}
              </p>
              {bmRet != null && (
                <p className="text-[10px] text-slate-500 mt-1">Nifty {bmRet >= 0 ? '+' : ''}{bmRet.toFixed(1)}%</p>
              )}
              {alpha != null && (
                <p className={`text-xs font-semibold mt-0.5 ${alpha >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  α {alpha >= 0 ? '+' : ''}{alpha.toFixed(1)}% {alpha >= 0 ? '▲' : '▼'}
                </p>
              )}
              {beatHurdle != null && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded mt-1.5 inline-block font-medium
                  ${beatHurdle ? 'bg-emerald-900/60 text-emerald-400' : 'bg-red-900/40 text-red-400'}`}>
                  {beatHurdle ? `✓ >${hurdle.toFixed(0)}%` : `✗ <${hurdle.toFixed(0)}%`}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Small helpers ────────────────────────────────────────────────────────────
function PctPill({ val }) {
  if (val == null) return <span className="text-slate-600 text-xs">—</span>;
  const pos = val >= 0;
  return (
    <span className={`text-xs font-medium ${pos ? 'text-emerald-400' : 'text-red-400'}`}>
      {pos ? '+' : ''}{val.toFixed(2)}%
    </span>
  );
}

function SortIcon({ col, sortConfig }) {
  if (sortConfig.key !== col)
    return <ArrowUpDown size={10} className="text-slate-600 group-hover:text-slate-400 shrink-0" />;
  return sortConfig.direction === 'asc'
    ? <ChevronUp size={10} className="text-emerald-400 shrink-0" />
    : <ChevronDown size={10} className="text-emerald-400 shrink-0" />;
}

function Th({ label, col, sortConfig, onSort, sticky = false }) {
  return (
    <th
      onClick={col ? () => onSort(col) : undefined}
      className={`px-3 py-2.5 text-left font-medium whitespace-nowrap select-none text-slate-400 text-xs
        ${col ? 'cursor-pointer group hover:text-white' : ''}
        ${sticky ? 'sticky left-0 z-10 bg-slate-800' : ''}`}
    >
      <span className="flex items-center gap-1">
        {label}
        {col && <SortIcon col={col} sortConfig={sortConfig} />}
      </span>
    </th>
  );
}

// ── 52-Week Range Bar ────────────────────────────────────────────────────────
function RangeBar({ low, high, position }) {
  if (low == null || high == null || position == null)
    return <span className="text-slate-600 text-[10px]">—</span>;
  const pct      = Math.max(0, Math.min(100, position * 100));
  const dotColor = pct <= 30 ? 'bg-emerald-400' : pct <= 70 ? 'bg-amber-400' : 'bg-red-400';
  return (
    <div className="w-full min-w-[110px]">
      <div className="relative h-1 bg-slate-600 rounded-full mt-1">
        <div
          className={`absolute -top-1 w-2.5 h-2.5 rounded-full border-2 border-slate-900 ${dotColor} -translate-x-1/2`}
          style={{ left: `${pct}%` }}
        />
      </div>
      <div className="flex justify-between mt-2 text-[10px] text-slate-500">
        <span>{fmtPx(low)}</span>
        <span>{fmtPx(high)}</span>
      </div>
    </div>
  );
}

// ── Qty suggestion helper ────────────────────────────────────────────────────
// Uses AI action as the primary source of truth for direction.
// HOLD → no trade. REBALANCE → direction from weight delta. BUY/SELL → use directly.
function calcSuggestion(holding, sugg, totalValue) {
  if (!sugg || !holding.ltp || !totalValue) return null;
  const action = sugg.action ?? 'HOLD';
  if (action === 'HOLD') return null;                    // AI says hold — no trade shown

  const targetWt  = sugg.target_weight ?? holding.portfolio_weight ?? 0;
  const currentWt = holding.portfolio_weight ?? 0;
  const delta     = (targetWt - currentWt) / 100;

  // For REBALANCE, infer direction from the weight delta; otherwise trust the AI action
  const tradeType = action === 'REBALANCE' ? (delta >= 0 ? 'BUY' : 'SELL') : action;
  const amount    = Math.abs(delta * totalValue);
  if (amount < 100) return null;                         // negligible delta — skip

  if (holding.asset_type === 'MF') return { type: tradeType, amount, qty: null };
  return { type: tradeType, qty: Math.max(1, Math.round(amount / holding.ltp)), amount };
}

// ── Expanded detail row ──────────────────────────────────────────────────────
function ExpandedDetail({ h, colCount, onOpenAIPanel, benchmarkReturns }) {
  const [aiTab, setAiTab] = useState('Overview');
  const AI_TABS = ['Overview', 'Fundamentals', 'Technical', 'Risk', 'SWOT', 'Strategy', 'India Macro'];
  const sig = h.signalData;
  const mpr = h.returns ?? {};
  const bm  = benchmarkReturns?.returns ?? benchmarkReturns ?? {};
  const hurdleMap = { '1m': HURDLE / 12, '3m': HURDLE / 4, '6m': HURDLE / 2, '1y': HURDLE };
  const MPR_PERIODS = ['1m', '3m', '6m', '1y'];

  return (
    <tr className="bg-slate-900/80 border-b border-slate-700">
      <td colSpan={colCount} className="px-5 py-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* ── LEFT: Performance Intelligence ── */}
          <div className="border-r border-slate-700/40 pr-6 space-y-4">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">📊 Performance Intelligence</p>

            {/* Signal badge */}
            {sig && (
              <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold ${sig.bg} ${sig.text} ${sig.border}`}>
                {sig.label}
                {sig.alpha1y != null && (
                  <span className="opacity-70">· Alpha 1Y: {sig.alpha1y >= 0 ? '+' : ''}{sig.alpha1y.toFixed(1)}%</span>
                )}
              </div>
            )}

            {/* 52-Week Range */}
            {h.w52_high != null && h.w52_low != null && (
              <div>
                <p className="text-[11px] text-slate-500 mb-1.5">52-Week Range</p>
                <RangeBar low={h.w52_low} high={h.w52_high} position={h.range_position} />
              </div>
            )}

            {/* Period returns vs benchmark vs hurdle */}
            <div>
              <p className="text-[11px] text-slate-500 mb-2">Period Returns vs Benchmark &amp; Hurdle</p>
              <div className="grid grid-cols-4 gap-1.5">
                {MPR_PERIODS.map(p => {
                  const ret   = mpr[p] ?? null;
                  const bmRet = bm[p]  ?? null;
                  const alpha = (ret != null && bmRet != null) ? ret - bmRet : null;
                  const hurdle = hurdleMap[p];
                  const beatHurdle = ret != null ? ret >= hurdle : null;
                  return (
                    <div key={p} className="bg-slate-800/80 border border-slate-700/60 rounded-lg p-2 text-center">
                      <p className="text-[10px] text-slate-500 mb-1">{p.toUpperCase()}</p>
                      <p className={`text-sm font-bold ${ret == null ? 'text-slate-600' : ret >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {ret != null ? `${ret >= 0 ? '+' : ''}${ret.toFixed(1)}%` : '—'}
                      </p>
                      {bmRet != null && <p className="text-[10px] text-slate-500 mt-0.5">Nifty {bmRet >= 0 ? '+' : ''}{bmRet.toFixed(1)}%</p>}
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

            {/* Cost strip */}
            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2 border-t border-slate-700/40">
              {[
                { label: 'Avg Cost', val: fmtPx(h.avg_cost) },
                { label: 'Qty',      val: (h.quantity ?? 0).toLocaleString('en-IN') },
                { label: 'Invested', val: fmtPx(h.invested_value) },
                { label: 'Current',  val: fmtPx(h.current_value) },
                { label: 'P&L',      val: fmtPct(h.net_change_pct), color: (h.net_change_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400' },
                { label: 'Wt %',     val: h.portfolio_weight != null ? `${h.portfolio_weight.toFixed(2)}%` : '—' },
              ].map(({ label, val, color }) => (
                <div key={label} className="flex flex-col">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider">{label}</span>
                  <span className={`text-xs font-medium mt-0.5 ${color ?? 'text-slate-300'}`}>{val}</span>
                </div>
              ))}
            </div>
          </div>

          {/* ── RIGHT: AI Research ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">🤖 AI Research</p>
              {onOpenAIPanel && (
                <button
                  onClick={(e) => { e.stopPropagation(); onOpenAIPanel(h); }}
                  className="flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 transition px-2 py-1 rounded-lg hover:bg-emerald-900/30 border border-emerald-800/50"
                >
                  Full Deep Dive <ExternalLink size={10} />
                </button>
              )}
            </div>
            {h.sugg ? (
              <>
                <div className="flex flex-wrap gap-1">
                  {AI_TABS.map(t => (
                    <button key={t} onClick={(e) => { e.stopPropagation(); setAiTab(t); }}
                      className={`text-xs px-2.5 py-1 rounded-md transition ${aiTab === t ? 'bg-emerald-700 text-white' : 'bg-slate-700 text-slate-400 hover:bg-slate-600'}`}>
                      {t}
                    </button>
                  ))}
                </div>
                <div className="text-xs text-slate-300 leading-relaxed">
                  {aiTab === 'Overview' && (
                    <div className="space-y-2">
                      <p>{h.sugg.reasoning || <span className="text-slate-500 italic">No reasoning available.</span>}</p>
                      {h.sugg.tax_note && h.sugg.tax_note !== 'N/A — HOLD' && (
                        <div className="p-2 bg-violet-900/20 border border-violet-700/40 rounded-lg">
                          <p className="text-violet-300 font-semibold text-xs mb-1">🧾 Tax Note</p>
                          <p>{h.sugg.tax_note}</p>
                        </div>
                      )}
                    </div>
                  )}
                  {aiTab === 'Fundamentals' && <p>{h.sugg.fundamental_analysis || <span className="text-slate-500 italic">Run AI analysis for fundamentals.</span>}</p>}
                  {aiTab === 'Technical'    && <p>{h.sugg.technical_outlook || <span className="text-slate-500 italic">Run AI analysis for technical outlook.</span>}</p>}
                  {aiTab === 'Risk'         && <p>{h.sugg.risk_assessment || <span className="text-slate-500 italic">Run AI analysis to populate.</span>}</p>}
                  {aiTab === 'SWOT'         && <p className="text-slate-500 italic">SWOT available in the full deep-dive panel.</p>}
                  {aiTab === 'Strategy'     && <p className="text-slate-500 italic">Strategy available in the full deep-dive panel.</p>}
                  {aiTab === 'India Macro' && (
                    <div className="space-y-2">
                      <div className="p-2 bg-sky-900/20 border border-sky-700/40 rounded-lg">
                        <p className="text-sky-300 font-semibold text-xs mb-1">🌱 Sector Tailwind</p>
                        <p>{h.sugg.sector_tailwind || <span className="text-slate-500 italic">Run AI analysis to populate.</span>}</p>
                      </div>
                      <div className="p-2 bg-amber-900/20 border border-amber-700/40 rounded-lg">
                        <p className="text-amber-300 font-semibold text-xs mb-1">🏦 Macro Sensitivity</p>
                        <p>{h.sugg.macro_sensitivity || <span className="text-slate-500 italic">Run AI analysis to populate.</span>}</p>
                      </div>
                      <div className="p-2 bg-violet-900/20 border border-violet-700/40 rounded-lg">
                        <p className="text-violet-300 font-semibold text-xs mb-1">🧾 Tax Note</p>
                        <p>{h.sugg.tax_note || <span className="text-slate-500 italic">Run AI analysis to populate.</span>}</p>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-600 italic pt-4">
                No AI insight — click <span className="text-emerald-400 not-italic font-medium">Generate AI Insights</span> in the navbar to populate.
              </p>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}

// ── Main compact row ─────────────────────────────────────────────────────────
function DeskRow({ h, expanded, onToggle, view }) {
  const sugg       = h.sugg;
  const action     = sugg?.action ?? 'HOLD';
  const confidence = sugg?.confidence ?? null;
  const tradeSig   = h.tradeSuggestion;
  const pctFromHigh = h.pct_from_high;
  const bgClass    = expanded ? 'bg-slate-800/80' : '';
  const sig        = h.signalData;       // EXIT / TRIM / HOLD / ACCUMULATE

  return (
    <tr
      className={`border-b border-slate-700/50 hover:bg-slate-800/60 transition-colors cursor-pointer ${bgClass}`}
      onClick={onToggle}
    >
      {/* Expand toggle + Symbol */}
      <td className="sticky left-0 z-10 bg-slate-900 px-2 py-2.5">
        <div className="flex items-start gap-1.5">
          <span className="text-slate-500 mt-0.5 shrink-0">
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
          <div>
            <div className="font-semibold text-white text-xs leading-tight">{h.symbol}</div>
            <div className="text-slate-500 text-[10px] truncate max-w-[80px]">{h.name}</div>
          </div>
        </div>
      </td>
      <td className="px-2 py-2.5">
        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${TYPE_COLOR[h.asset_type] ?? 'bg-slate-700 text-slate-300'}`}>
          {h.asset_type}
        </span>
      </td>
      <td className="px-3 py-2.5 text-slate-200 text-xs font-medium">{fmtPx(h.ltp)}</td>
      {/* Daily change */}
      <td className="px-3 py-2.5"><PctPill val={h.daily_change_pct} /></td>
      {/* Signal */}
      <td className="px-3 py-2.5">
        {sig ? (
          <span className={`text-[10px] px-2 py-0.5 rounded border font-semibold ${sig.bg} ${sig.text} ${sig.border}`}>
            {sig.label}
          </span>
        ) : <span className="text-slate-600 text-xs">—</span>}
      </td>
      {/* Alpha 1Y */}
      <td className={`px-3 py-2.5 text-xs font-medium ${!sig || sig.alpha1y == null ? 'text-slate-600' : sig.alpha1y >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
        {sig?.alpha1y != null ? `${sig.alpha1y >= 0 ? '+' : ''}${sig.alpha1y.toFixed(1)}%` : '—'}
      </td>
      {/* Portfolio weight */}
      <td className="px-3 py-2.5 text-slate-300 text-xs">
        {h.portfolio_weight != null ? `${h.portfolio_weight.toFixed(2)}%` : '—'}
      </td>

      {view === 'overview' ? (
        <>
          {/* 52W Range bar */}
          <td className="px-3 py-2.5 min-w-[130px]">
            <RangeBar low={h.w52_low} high={h.w52_high} position={h.range_position} />
          </td>
          {/* % from 52W High */}
          <td className="px-3 py-2.5">
            {pctFromHigh != null ? (
              <span className={`text-xs font-semibold ${pctFromHigh >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {pctFromHigh >= 0 ? '+' : ''}{pctFromHigh.toFixed(1)}%
              </span>
            ) : <span className="text-slate-600 text-xs">—</span>}
          </td>
        </>
      ) : (
        /* Returns view: show period pills inline */
        PERIODS.map(p => (
          <td key={p} className="px-3 py-2.5"><PctPill val={h.returns?.[p]} /></td>
        ))
      )}

      <td className="px-3 py-2.5">
        {sugg ? <ActionBadge action={action} /> : <span className="text-slate-600 text-xs">—</span>}
      </td>
      <td className="px-3 py-2.5">
        {confidence != null
          ? <span className={`text-xs font-semibold ${confidence >= 75 ? 'text-emerald-400' : confidence >= 50 ? 'text-amber-400' : 'text-red-400'}`}>{confidence}%</span>
          : <span className="text-slate-600 text-xs">—</span>}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        {tradeSig ? (
          <span className={`text-xs font-medium ${tradeSig.type === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
            {tradeSig.type}{' '}{tradeSig.qty != null ? `${tradeSig.qty} units` : `₹${fmtINR(tradeSig.amount)}`}
          </span>
        ) : <span className="text-slate-600 text-xs">—</span>}
      </td>
    </tr>
  );
}

// ── Main export ──────────────────────────────────────────────────────────────
export default function DailyDeskTab({
  holdings = [],
  streamedSuggestions = [],
  summary = null,
  multiPeriodReturns = [],
  mprLoading = false,
  onOpenAIPanel,
  onSyncLive,
  syncing = false,
  benchmark = null,          // { returns: { '1m','3m','6m','1y' } } — Nifty 50
}) {
  const [search, setSearch]             = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [sortConfig, setSortConfig]     = useState({ key: 'pct_from_high', direction: 'asc' });
  const [expandedId, setExpandedId]     = useState(null);
  const [view, setView]                 = useState('overview'); // 'overview' | 'returns'

  const suggMap = useMemo(() => {
    const m = {};
    for (const s of streamedSuggestions) m[s.holding_id] = s;
    return m;
  }, [streamedSuggestions]);

  const mprMap = useMemo(() => {
    const m = {};
    for (const r of multiPeriodReturns) m[r.symbol] = r;
    return m;
  }, [multiPeriodReturns]);

  const totalValue = useMemo(() =>
    summary?.current_value ?? holdings.reduce((s, h) => s + h.current_value, 0),
    [summary, holdings]);

  const bmReturns = benchmark?.returns ?? benchmark ?? null;

  const enriched = useMemo(() => holdings.map(h => {
    const sugg   = suggMap[h.id];
    const mpr    = mprMap[h.symbol] ?? {};
    const returns = mpr.returns ?? {};
    const partialH = {
      ...h,
      sugg,
      returns,
      w52_high:       mpr.w52_high      ?? null,
      w52_low:        mpr.w52_low       ?? null,
      pct_from_high:  mpr.pct_from_high ?? null,
      pct_from_low:   mpr.pct_from_low  ?? null,
      range_position: mpr.range_position ?? null,
      tradeSuggestion: calcSuggestion(h, sugg, totalValue),
    };
    return { ...partialH, signalData: computeSignal(partialH, returns, bmReturns) };
  }), [holdings, suggMap, mprMap, totalValue, bmReturns]);

  // Gold ETF detection helper
  const isGold = (h) => (h.sector || '').toLowerCase().includes('gold');

  const filtered = useMemo(() => {
    let rows = enriched;

    // Text search
    if (search.trim()) {
      const q = search.toLowerCase();
      rows = rows.filter(r =>
        r.symbol.toLowerCase().includes(q) ||
        (r.name || '').toLowerCase().includes(q) ||
        (r.sector || '').toLowerCase().includes(q));
    }

    // Action filter
    if (actionFilter !== 'ALL')
      rows = rows.filter(r => (r.sugg?.action ?? 'HOLD') === actionFilter);

    return rows;
  }, [enriched, search, actionFilter]);

  const sorted = useMemo(() => {
    const rows = [...filtered];
    const dir = sortConfig.direction === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      let av, bv;
      if (PERIODS.includes(sortConfig.key)) {
        av = a.returns[sortConfig.key] ?? null;
        bv = b.returns[sortConfig.key] ?? null;
      } else if (sortConfig.key === 'confidence') {
        av = a.sugg?.confidence ?? null;
        bv = b.sugg?.confidence ?? null;
      } else if (sortConfig.key === 'action') {
        const order = { BUY: 0, SELL: 1, HOLD: 2 };
        av = order[a.sugg?.action ?? 'HOLD'] ?? 2;
        bv = order[b.sugg?.action ?? 'HOLD'] ?? 2;
      } else {
        av = a[sortConfig.key] ?? null;
        bv = b[sortConfig.key] ?? null;
      }
      // Push nulls to the end regardless of sort direction
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      // String columns (symbol, asset_type, etc.)
      if (typeof av === 'string') return dir * av.localeCompare(bv);
      // Numeric columns
      return dir * (av - bv);
    });
    return rows;
  }, [filtered, sortConfig]);

  const handleSort = (key) => setSortConfig(prev =>
    prev.key === key
      ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
      : { key, direction: 'desc' });

  const counts = useMemo(() => {
    const c = { BUY: 0, SELL: 0, HOLD: 0 };
    for (const r of enriched) { const k = r.sugg?.action ?? 'HOLD'; c[k] = (c[k] ?? 0) + 1; }
    return c;
  }, [enriched]);

  // Dynamic column count for colSpan in expanded row
  // Fixed cols: Symbol, Type, LTP, Day Chg, Signal, Alpha 1Y, Wt% = 7
  // View-specific: overview → 52W Range + % from High = 2; returns → PERIODS.length
  // Tail: Action, Conf, Trade = 3
  const colCount = view === 'overview' ? 12 : (7 + PERIODS.length + 3);

  return (
    <div className="space-y-4">
      {/* ── Benchmark vs Hurdle Strip ── */}
      <BenchmarkStrip
        enriched={enriched}
        benchmarkReturns={benchmark}
        multiPeriodReturns={multiPeriodReturns}
      />

      {/* ── Controls row ── */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          placeholder="Search symbol / name…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="flex-1 min-w-[180px] bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-600"
        />

        {/* View switcher */}
        <div className="flex items-center rounded-lg border border-slate-700 overflow-hidden">
          {[['overview', '📊 52W View'], ['returns', '📈 Returns']].map(([v, label]) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`text-xs px-3 py-2 font-medium transition ${view === v ? 'bg-slate-600 text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Action filter */}
        <div className="flex gap-1">
          {[['ALL', 'All'], ['BUY', `Buy (${counts.BUY})`], ['SELL', `Sell (${counts.SELL})`], ['HOLD', `Hold (${counts.HOLD})`]].map(([val, label]) => (
            <button
              key={val}
              onClick={() => setActionFilter(val)}
              className={`text-xs px-2.5 py-1.5 rounded-lg font-medium transition
                ${actionFilter === val
                  ? val === 'BUY' ? 'bg-emerald-700 text-emerald-100'
                    : val === 'SELL' ? 'bg-red-800 text-red-100'
                    : 'bg-slate-600 text-white'
                  : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {mprLoading && (
          <span className="flex items-center gap-1.5 text-xs text-amber-400">
            <Loader2 size={12} className="animate-spin" /> Fetching market data…
          </span>
        )}

        {/* Sync live prices button */}
        {onSyncLive && (
          <button
            onClick={onSyncLive}
            disabled={syncing}
            title="Refresh live LTP and Day Change % from market data"
            className="ml-auto flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg font-medium transition border
              border-slate-600 text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'Syncing…' : 'Sync Live Prices'}
          </button>
        )}
      </div>

      {/* ── Legend (overview only) ── */}
      {view === 'overview' && (
        <div className="flex items-center gap-4 text-[11px] text-slate-500">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" /> Near 52W Low — potential buy zone</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400 inline-block" /> Mid range</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-400 inline-block" /> Near 52W High — caution</span>
          <span className="ml-auto text-slate-600 italic">Click any row to expand details & AI reasoning</span>
        </div>
      )}

      {/* ── Table ── */}
      <div className="overflow-x-auto rounded-xl border border-slate-700">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-slate-800 border-b border-slate-700">
              <Th label="Symbol"    col="symbol"           sortConfig={sortConfig} onSort={handleSort} sticky />
              <Th label="Type"      col="asset_type"       sortConfig={sortConfig} onSort={handleSort} />
              <Th label="LTP"       col="ltp"              sortConfig={sortConfig} onSort={handleSort} />
              <Th label="Day Chg"   col="daily_change_pct" sortConfig={sortConfig} onSort={handleSort} />
              <Th label="Signal"    col={null}             sortConfig={sortConfig} onSort={handleSort} />
              <Th label="Alpha 1Y"  col={null}             sortConfig={sortConfig} onSort={handleSort} />
              <Th label="Wt %"      col="portfolio_weight" sortConfig={sortConfig} onSort={handleSort} />
              {view === 'overview' ? (
                <>
                  <Th label="52W Range (Low → High)" col={null} sortConfig={sortConfig} onSort={handleSort} />
                  <Th label="% from High"  col="pct_from_high" sortConfig={sortConfig} onSort={handleSort} />
                </>
              ) : (
                PERIODS.map(p => <Th key={p} label={p.toUpperCase()} col={p} sortConfig={sortConfig} onSort={handleSort} />)
              )}
              <Th label="Action"   col="action"         sortConfig={sortConfig} onSort={handleSort} />
              <Th label="Conf"     col="confidence"     sortConfig={sortConfig} onSort={handleSort} />
              <Th label="Trade Qty / Amt" col={null}    sortConfig={sortConfig} onSort={handleSort} />
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={colCount} className="text-center py-12 text-slate-500">
                  No holdings match the current filter.
                </td>
              </tr>
            )}
            {sorted.map(h => {
              const rowId   = h.id ?? h.symbol;
              const isOpen  = expandedId === rowId;
              return [
                <DeskRow
                  key={`row-${rowId}`}
                  h={h}
                  expanded={isOpen}
                  view={view}
                  onToggle={() => setExpandedId(isOpen ? null : rowId)}
                />,
                isOpen && (
                  <ExpandedDetail
                    key={`detail-${rowId}`}
                    h={h}
                    colCount={colCount}
                    onOpenAIPanel={onOpenAIPanel}
                    benchmarkReturns={benchmark}
                  />
                ),
              ];
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

