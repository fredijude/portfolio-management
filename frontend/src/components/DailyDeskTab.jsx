import { useState, useMemo } from 'react';
import { ChevronDown, ChevronRight, Loader2, ArrowUpDown, ChevronUp, ExternalLink, RefreshCw } from 'lucide-react';
import ActionBadge from './ActionBadge';

// ── Formatters ──────────────────────────────────────────────────────────────
const fmtINR  = (n) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n ?? 0);
const fmtPx   = (n) => n != null ? `₹${fmtINR(n)}` : '—';
const PERIODS  = ['1d', '1w', '1m', '3m', '6m', '1y', '3y', '5y', '10y'];
const TYPE_COLOR = { STOCK: 'bg-blue-900/60 text-blue-300', ETF: 'bg-purple-900/60 text-purple-300', MF: 'bg-amber-900/60 text-amber-300' };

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
function calcSuggestion(holding, sugg, totalValue) {
  if (!sugg || !holding.ltp || !totalValue) return null;
  const targetWt  = sugg.target_weight ?? holding.portfolio_weight ?? 0;
  const currentWt = holding.portfolio_weight ?? 0;
  const delta     = (targetWt - currentWt) / 100;
  const amount    = Math.abs(delta * totalValue);
  if (holding.asset_type === 'MF') return { type: delta >= 0 ? 'BUY' : 'SELL', amount, qty: null };
  return { type: delta >= 0 ? 'BUY' : 'SELL', qty: Math.round(amount / holding.ltp), amount };
}

// ── Expanded detail row ──────────────────────────────────────────────────────
function ExpandedDetail({ h, colCount, onOpenAIPanel }) {
  const fmtNum = (n) => n != null ? n.toLocaleString('en-IN') : '—';
  return (
    <tr className="bg-slate-900/80 border-b border-slate-700">
      <td colSpan={colCount} className="px-4 py-4">
        {/* Key metrics strip */}
        <div className="flex flex-wrap gap-x-6 gap-y-2 mb-4 pb-3 border-b border-slate-700/60">
          {[
            { label: 'Qty',       val: fmtNum(h.quantity) },
            { label: 'Avg Price', val: fmtPx(h.avg_cost) },
            { label: 'Wt %',      val: h.portfolio_weight != null ? `${h.portfolio_weight.toFixed(2)}%` : '—' },
            { label: '1D Ret',    val: h.returns?.['1d'] != null ? `${h.returns['1d'] >= 0 ? '+' : ''}${h.returns['1d'].toFixed(2)}%` : '—', color: h.returns?.['1d'] >= 0 ? 'text-emerald-400' : 'text-red-400' },
          ].map(({ label, val, color }) => (
            <div key={label} className="flex flex-col">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider">{label}</span>
              <span className={`text-xs font-medium mt-0.5 ${color ?? 'text-slate-300'}`}>{val}</span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Multi-period returns pills */}
          <div>
            <div className="text-xs text-slate-400 font-medium mb-2 uppercase tracking-wide">Multi-Period Returns</div>
            <div className="flex flex-wrap gap-2">
              {PERIODS.map(p => {
                const val = h.returns?.[p];
                const pos = val != null && val >= 0;
                return (
                  <div key={p} className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium
                    ${val == null ? 'border-slate-700 text-slate-600 bg-slate-800/50'
                      : pos ? 'border-emerald-800 text-emerald-400 bg-emerald-950/50'
                             : 'border-red-800 text-red-400 bg-red-950/50'}`}>
                    <div className="text-[10px] text-slate-500 font-normal">{p.toUpperCase()}</div>
                    {val != null ? `${pos ? '+' : ''}${val.toFixed(2)}%` : '—'}
                  </div>
                );
              })}
            </div>
          </div>
          {/* AI reasoning */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs text-slate-400 font-medium uppercase tracking-wide">AI Analysis</div>
              {onOpenAIPanel && (
                <button
                  onClick={(e) => { e.stopPropagation(); onOpenAIPanel(h); }}
                  className="flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 transition px-2 py-1 rounded-lg hover:bg-emerald-900/30 border border-emerald-800/50 hover:border-emerald-600"
                >
                  AI Deep Dive <ExternalLink size={10} />
                </button>
              )}
            </div>
            {h.sugg?.reasoning
              ? <p className="text-sm text-slate-300 leading-relaxed">{h.sugg.reasoning}</p>
              : <p className="text-xs text-slate-600 italic">No AI insight — click "Generate AI Insights" in the navbar to populate.</p>
            }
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
  const sig        = h.suggestion;
  const pctFromHigh = h.pct_from_high;
  const bgClass    = expanded ? 'bg-slate-800/80' : '';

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
      {/* Daily change — today's intraday move */}
      <td className="px-3 py-2.5"><PctPill val={h.daily_change_pct} /></td>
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
        {sig ? (
          <span className={`text-xs font-medium ${sig.type === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
            {sig.type}{' '}{sig.qty != null ? `${sig.qty} units` : `₹${fmtINR(sig.amount)}`}
          </span>
        ) : <span className="text-slate-600 text-xs">—</span>}
      </td>
    </tr>
  );
}

// ── Main export ──────────────────────────────────────────────────────────────
export default function DailyDeskTab({ holdings = [], streamedSuggestions = [], summary = null, multiPeriodReturns = [], mprLoading = false, onOpenAIPanel, onSyncLive, syncing = false }) {
  const [search, setSearch]             = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [assetFilter, setAssetFilter]   = useState('ALL');   // ALL | STOCK | ETF | GOLD | MF
  const [sectorFilter, setSectorFilter] = useState('ALL');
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

  const enriched = useMemo(() => holdings.map(h => {
    const sugg   = suggMap[h.id];
    const mpr    = mprMap[h.symbol] ?? {};
    return {
      ...h,
      sugg,
      returns:       mpr.returns      ?? {},
      w52_high:      mpr.w52_high     ?? null,
      w52_low:       mpr.w52_low      ?? null,
      pct_from_high: mpr.pct_from_high ?? null,
      pct_from_low:  mpr.pct_from_low  ?? null,
      range_position: mpr.range_position ?? null,
      suggestion:    calcSuggestion(h, sugg, totalValue),
    };
  }), [holdings, suggMap, mprMap, totalValue]);

  // Normalise sector name: "IT ETF" → "IT", "Gold ETF" → "Gold", etc.
  const normSector = (s) => (s || 'Other').replace(/\s+ETF$/i, '').trim();

  // Derive unique sectors from enriched data (sorted alpha, ETF variants merged)
  const allSectors = useMemo(() => {
    const s = new Set(enriched.map(h => normSector(h.sector)));
    return ['ALL', ...Array.from(s).sort()];
  }, [enriched]);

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

    // Asset class filter
    if (assetFilter !== 'ALL') {
      if (assetFilter === 'GOLD')
        rows = rows.filter(r => isGold(r));
      else if (assetFilter === 'ETF')
        rows = rows.filter(r => r.asset_type === 'ETF' && !isGold(r));
      else
        rows = rows.filter(r => r.asset_type === assetFilter);
    }

    // Sector filter (normalised: "IT ETF" matches the "IT" chip)
    if (sectorFilter !== 'ALL')
      rows = rows.filter(r => normSector(r.sector) === sectorFilter);

    // Action filter
    if (actionFilter !== 'ALL')
      rows = rows.filter(r => (r.sugg?.action ?? 'HOLD') === actionFilter);

    return rows;
  }, [enriched, search, assetFilter, sectorFilter, actionFilter]);

  const sorted = useMemo(() => {
    const rows = [...filtered];
    rows.sort((a, b) => {
      let av, bv;
      if (PERIODS.includes(sortConfig.key)) {
        av = a.returns[sortConfig.key] ?? -Infinity;
        bv = b.returns[sortConfig.key] ?? -Infinity;
      } else if (sortConfig.key === 'confidence') {
        av = a.sugg?.confidence ?? -1;
        bv = b.sugg?.confidence ?? -1;
      } else if (sortConfig.key === 'action') {
        const order = { BUY: 0, SELL: 1, HOLD: 2 };
        av = order[a.sugg?.action ?? 'HOLD'] ?? 2;
        bv = order[b.sugg?.action ?? 'HOLD'] ?? 2;
      } else {
        av = a[sortConfig.key] ?? (sortConfig.direction === 'asc' ? Infinity : -Infinity);
        bv = b[sortConfig.key] ?? (sortConfig.direction === 'asc' ? Infinity : -Infinity);
      }
      return sortConfig.direction === 'asc' ? av - bv : bv - av;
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
  // Columns: Symbol, Type, LTP, Day Chg, Wt% = 5 fixed + view-specific + Action, Conf, Trade = 3 tail
  const colCount = view === 'overview' ? 10 : (5 + PERIODS.length + 3);

  return (
    <div className="space-y-4">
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

      {/* ── Asset class filter row ── */}
      <div className="flex flex-wrap items-center gap-2">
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
            onClick={() => { setAssetFilter(val); setSectorFilter('ALL'); }}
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
        {(assetFilter !== 'ALL' || sectorFilter !== 'ALL') && (
          <button
            onClick={() => { setAssetFilter('ALL'); setSectorFilter('ALL'); }}
            className="text-[11px] text-slate-500 hover:text-slate-300 ml-auto flex items-center gap-1 transition"
          >
            <span>✕</span> Clear filters
          </button>
        )}
      </div>

      {/* ── Sector filter row (dynamic chips from data) ── */}
      {allSectors.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-500 font-medium uppercase tracking-wider mr-1">Sector:</span>
          {allSectors.map(sec => (
            <button
              key={sec}
              onClick={() => setSectorFilter(sec)}
              className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition border
                ${sectorFilter === sec
                  ? 'bg-emerald-700/60 border-emerald-500 text-emerald-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700 hover:text-slate-200'}`}
            >
              {sec === 'ALL' ? 'All Sectors' : sec}
            </button>
          ))}
        </div>
      )}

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
              <Th label="Symbol"   col="symbol"         sortConfig={sortConfig} onSort={handleSort} sticky />
              <Th label="Type"     col="asset_type"     sortConfig={sortConfig} onSort={handleSort} />
              <Th label="LTP"      col="ltp"              sortConfig={sortConfig} onSort={handleSort} />
              <Th label="Day Chg"  col="daily_change_pct" sortConfig={sortConfig} onSort={handleSort} />
              <Th label="Wt %"     col="portfolio_weight"  sortConfig={sortConfig} onSort={handleSort} />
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
                  <ExpandedDetail key={`detail-${rowId}`} h={h} colCount={colCount} onOpenAIPanel={onOpenAIPanel} />
                ),
              ];
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

