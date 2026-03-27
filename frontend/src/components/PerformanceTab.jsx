import { useMemo, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell,
  LineChart, Line, Legend, ReferenceLine,
} from 'recharts';

// ── Constants ─────────────────────────────────────────────────────────────────
const GOLD_SYMBOLS = new Set(['GOLDBEES', 'GOLDIETF', 'SGBMAR25', 'SGBJUN24']);
const TARGET = { Equity: 50, MF: 40, Gold: 10 };
const BUCKETS = [
  { label: '<−20%',     min: -Infinity, max: -20,       positive: false },
  { label: '−20→−10%', min: -20,       max: -10,       positive: false },
  { label: '−10→0%',   min: -10,       max: 0,         positive: false },
  { label: '0→10%',    min: 0,         max: 10,        positive: true  },
  { label: '10→20%',   min: 10,        max: 20,        positive: true  },
  { label: '>20%',     min: 20,        max: Infinity,  positive: true  },
];

const normSector = (s) => (s || 'Other').replace(/\s+ETF$/i, '').trim();
const PERIODS = [
  { key: '1m', label: '1M' },
  { key: '3m', label: '3M' },
  { key: '6m', label: '6M' },
  { key: '1y', label: '1Y' },
];
const HURDLE = 12;          // minimum annual return target (%)
const NIFTY_KEY = '^NSEI';  // primary benchmark key in the backend response

// Annualise a period return to a 1Y equivalent for hurdle comparison
function annualise(ret, key) {
  if (ret == null) return null;
  const months = { '1m': 1, '3m': 3, '6m': 6, '1y': 12 }[key];
  if (!months) return ret;
  return ((1 + ret / 100) ** (12 / months) - 1) * 100;
}

// Signal thresholds
const SIGNAL_META = {
  EXIT:        { label: 'EXIT',        color: 'bg-red-600 text-white',          border: 'border-red-600',    icon: '🚪' },
  TRIM:        { label: 'TRIM',        color: 'bg-orange-500 text-white',       border: 'border-orange-500', icon: '✂️' },
  HOLD:        { label: 'HOLD',        color: 'bg-slate-600 text-slate-200',    border: 'border-slate-500',  icon: '🔒' },
  ACCUMULATE:  { label: 'ACCUMULATE', color: 'bg-emerald-600 text-white',      border: 'border-emerald-500', icon: '➕' },
};

// ── Helpers ───────────────────────────────────────────────────────────────────
const isGold = (h) => GOLD_SYMBOLS.has(h.symbol) || (h.sector || '').toLowerCase().includes('gold');
function getAssetClass(h) {
  if (isGold(h)) return 'Gold';
  if (h.asset_type === 'MF') return 'MF';
  return 'Equity';
}
function fmtInr(n) {
  if (n == null) return '—';
  const abs = Math.abs(n);
  if (abs >= 1_00_000) return `₹${(n / 1_00_000).toFixed(2)}L`;
  if (abs >= 1000)     return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${n.toFixed(0)}`;
}
const fmtPct = (n) => n == null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
const clr    = (n) => n == null ? 'text-slate-400' : n >= 0 ? 'text-emerald-400' : 'text-red-400';
const bgRow  = (n) => n == null ? 'bg-slate-700/20' : n >= 0 ? 'bg-emerald-900/25' : 'bg-red-900/25';

// ── Sub-components ────────────────────────────────────────────────────────────
function MetricCard({ label, value, sub, valueClass = 'text-slate-200', icon }) {
  return (
    <div className="bg-slate-800 rounded-xl border border-slate-700 p-4 flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-slate-400 text-xs">{label}</span>
        {icon && <span className="text-lg">{icon}</span>}
      </div>
      <div className={`text-xl font-bold truncate ${valueClass}`}>{value}</div>
      {sub && <div className="text-slate-500 text-xs">{sub}</div>}
    </div>
  );
}

function MoverRow({ h, pctKey }) {
  const pct = h[pctKey];
  return (
    <div className={`flex items-center justify-between px-3 py-2 rounded-lg ${bgRow(pct)}`}>
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-slate-200 text-xs font-medium truncate">{h.symbol}</span>
        <span className="text-slate-500 text-[10px] shrink-0 truncate max-w-[80px]">{h.sector || '—'}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-slate-400 text-[10px]">{fmtInr(h.current_value)}</span>
        <span className={`text-xs font-semibold ${clr(pct)}`}>{fmtPct(pct)}</span>
      </div>
    </div>
  );
}

function AllocationBar({ label, actual, target, color }) {
  const gap = actual - target;
  const status = Math.abs(gap) <= 2 ? 'text-emerald-400' : gap > 0 ? 'text-amber-400' : 'text-red-400';
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs flex-wrap gap-1">
        <span className="text-slate-300 font-medium">{label}</span>
        <div className="flex items-center gap-2">
          <span className="text-slate-500">Target {target}%</span>
          <span className={`font-semibold ${status}`}>Actual {actual.toFixed(1)}%</span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium
            ${gap > 0 ? 'bg-amber-900/40 text-amber-400' : 'bg-red-900/40 text-red-400'}`}>
            {gap > 0 ? '+' : ''}{gap.toFixed(1)}%
          </span>
        </div>
      </div>
      <div className="relative h-2.5 bg-slate-700 rounded-full overflow-hidden">
        <div className="absolute top-0 bottom-0 w-px bg-white/30 z-10"
          style={{ left: `${Math.min(target, 100)}%` }} />
        <div className={`h-full rounded-full ${color}`}
          style={{ width: `${Math.min(actual, 100)}%` }} />
      </div>
    </div>
  );
}

function FilterPill({ active, onClick, children, color = 'slate' }) {
  const on = {
    slate:  'bg-slate-600 border-slate-500 text-white',
    blue:   'bg-blue-700/60 border-blue-500 text-blue-200',
    purple: 'bg-purple-700/60 border-purple-500 text-purple-200',
    yellow: 'bg-yellow-700/60 border-yellow-500 text-yellow-200',
    amber:  'bg-amber-700/60 border-amber-500 text-amber-200',
  }[color] || 'bg-slate-600 border-slate-500 text-white';
  const off = 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700 hover:text-slate-200';
  return (
    <button onClick={onClick} className={`text-xs px-3 py-1.5 rounded-full font-medium transition border ${active ? on : off}`}>
      {children}
    </button>
  );
}

function RangeBar52W({ low, high, position }) {
  if (low == null || high == null || position == null)
    return <span className="text-slate-600 text-[10px]">—</span>;
  const pct      = Math.max(0, Math.min(100, position * 100));
  const dotColor = pct <= 30 ? 'bg-emerald-400' : pct <= 70 ? 'bg-amber-400' : 'bg-red-400';
  return (
    <div className="w-full min-w-[110px]">
      <div className="relative h-1 bg-slate-600 rounded-full mt-1">
        <div className={`absolute -top-1 w-2.5 h-2.5 rounded-full border-2 border-slate-900 ${dotColor} -translate-x-1/2`}
          style={{ left: `${pct}%` }} />
      </div>
      <div className="flex justify-between mt-2 text-[10px] text-slate-500">
        <span>₹{fmtInr(low).replace('₹','')}</span>
        <span>₹{fmtInr(high).replace('₹','')}</span>
      </div>
    </div>
  );
}

function SortTh({ label, col, sortKey, sortDir, onSort }) {
  const active = sortKey === col;
  return (
    <th onClick={() => onSort(col)} className="px-3 py-2.5 text-right font-medium whitespace-nowrap cursor-pointer select-none text-slate-400 text-xs hover:text-white group">
      <span className="inline-flex items-center gap-1 justify-end">
        {label}
        <span className="text-[9px]">{active ? (sortDir === 'desc' ? '▼' : '▲') : '⇅'}</span>
      </span>
    </th>
  );
}

function HoldingsPerfRow({ h, mpr, expanded, onToggle }) {
  const r = mpr?.returns || {};
  const typeClr = h.asset_type === 'ETF' ? 'bg-purple-900/50 text-purple-300'
                : h.asset_type === 'MF'  ? 'bg-amber-900/50 text-amber-300'
                : 'bg-blue-900/50 text-blue-300';
  return (
    <>
      <tr onClick={onToggle} className={`border-b border-slate-700/50 cursor-pointer transition text-xs ${expanded ? 'bg-slate-700/30' : 'hover:bg-slate-700/20'}`}>
        <td className="px-3 py-2.5 sticky left-0 bg-inherit">
          <div className="font-medium text-slate-200">{h.symbol}</div>
          {h.name && <div className="text-[10px] text-slate-500 truncate max-w-[90px]">{h.name}</div>}
        </td>
        <td className="px-3 py-2.5">
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${typeClr}`}>{h.asset_type}</span>
        </td>
        <td className="px-3 py-2.5 text-slate-400 max-w-[80px] truncate">{normSector(h.sector) || '—'}</td>
        <td className="px-3 py-2.5 text-right text-slate-400">{(h.portfolio_weight || 0).toFixed(1)}%</td>
        <td className={`px-3 py-2.5 text-right font-semibold ${clr(h.net_change_pct)}`}>{fmtPct(h.net_change_pct)}</td>
        <td className={`px-3 py-2.5 text-right ${clr(h.daily_change_pct)}`}>{fmtPct(h.daily_change_pct)}</td>
        {PERIODS.map(p => (
          <td key={p.key} className={`px-3 py-2.5 text-right ${clr(r[p.key])}`}>{fmtPct(r[p.key])}</td>
        ))}
      </tr>
      {expanded && (
        <tr className="border-b border-slate-700/50 bg-slate-900/50">
          <td colSpan={10} className="px-4 py-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-widest mb-2">Cost Analysis</div>
                {[['Avg Cost', fmtInr(h.avg_cost)], ['Invested', fmtInr(h.invested_value)],
                  ['Current', fmtInr(h.current_value)], ['Qty', (h.quantity||0).toLocaleString('en-IN')],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between py-0.5">
                    <span className="text-slate-500">{k}</span>
                    <span className="text-slate-300">{v}</span>
                  </div>
                ))}
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-500">P&amp;L</span>
                  <span className={clr(h.pnl)}>{h.pnl != null ? (h.pnl >= 0 ? '+' : '') + fmtInr(h.pnl) : '—'}</span>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-widest mb-2">52-Week Range</div>
                <RangeBar52W low={mpr?.w52_low} high={mpr?.w52_high} position={mpr?.range_position} />
                <div className="mt-2 text-slate-400">LTP: {fmtInr(h.ltp)}</div>
                {mpr?.pct_from_high != null && (
                  <div className={`text-xs mt-1 ${clr(mpr.pct_from_high)}`}>
                    {fmtPct(mpr.pct_from_high)} from 52W high
                  </div>
                )}
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-widest mb-2">Period Returns</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {PERIODS.map(p => (
                    <div key={p.key} className="bg-slate-800 rounded p-1.5 text-center">
                      <div className="text-[9px] text-slate-500 uppercase">{p.label}</div>
                      <div className={`text-xs font-semibold ${clr(r[p.key])}`}>{fmtPct(r[p.key])}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

// ── Main Export ───────────────────────────────────────────────────────────────
export default function PerformanceTab({ holdings = [], allHoldings = [], summary = null, multiPeriodReturns = [], benchmark = {} }) {
  const [filterAsset,  setFilterAsset]  = useState('ALL');
  const [filterSector, setFilterSector] = useState('ALL');
  const [searchQ,      setSearchQ]      = useState('');
  const [sortKey,      setSortKey]      = useState('net_change_pct');
  const [sortDir,      setSortDir]      = useState('desc');
  const [expandedRow,  setExpandedRow]  = useState(null);
  const [goalYear,     setGoalYear]     = useState(15);   // projection horizon in years

  // mprMap: symbol → { returns, w52_high, w52_low, range_position, … }
  const mprMap = useMemo(
    () => Object.fromEntries((multiPeriodReturns || []).map(r => [r.symbol, r])),
    [multiPeriodReturns],
  );

  // Unique normalised sectors for filter chips
  const allSectors = useMemo(() => {
    const s = new Set((holdings || []).map(h => normSector(h.sector)).filter(Boolean));
    return Array.from(s).sort();
  }, [holdings]);

  // Filtered holdings for the drill-down table
  const filteredHoldings = useMemo(() => {
    const activeSector = filterSector !== 'ALL' ? filterSector : null;
    return (holdings || []).filter(h => {
      if (filterAsset !== 'ALL') {
        if (filterAsset === 'GOLD') { if (!isGold(h)) return false; }
        else if (filterAsset === 'ETF') { if (h.asset_type !== 'ETF' || isGold(h)) return false; }
        else if (h.asset_type !== filterAsset) return false;
      }
      if (activeSector && normSector(h.sector) !== activeSector) return false;
      if (searchQ) {
        const q = searchQ.toLowerCase();
        if (!h.symbol.toLowerCase().includes(q) && !(h.name || '').toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [holdings, filterAsset, filterSector, searchQ]);

  // Sorted holdings for the drill-down table
  const sortedHoldings = useMemo(() => {
    return [...filteredHoldings].sort((a, b) => {
      let av, bv;
      if (PERIODS.some(p => p.key === sortKey)) {
        av = mprMap[a.symbol]?.returns?.[sortKey] ?? -Infinity;
        bv = mprMap[b.symbol]?.returns?.[sortKey] ?? -Infinity;
      } else {
        av = a[sortKey] ?? -Infinity;
        bv = b[sortKey] ?? -Infinity;
      }
      return sortDir === 'desc' ? bv - av : av - bv;
    });
  }, [filteredHoldings, sortKey, sortDir, mprMap]);

  const handleSort = (key) => {
    if (key === sortKey) setSortDir(d => d === 'desc' ? 'asc' : 'desc');
    else { setSortKey(key); setSortDir('desc'); }
  };

  // ── Global analytics (always computed from ALL holdings — scorecard anchor) ──
  const m = useMemo(() => {
    if (!holdings.length) return null;
    const totalInvested = summary?.total_invested ?? holdings.reduce((s, h) => s + h.invested_value, 0);
    const totalCurrent  = summary?.total_current  ?? holdings.reduce((s, h) => s + h.current_value,  0);
    const totalPnl      = summary?.total_pnl      ?? (totalCurrent - totalInvested);
    const totalPnlPct   = summary?.total_pnl_pct  ?? (totalInvested ? totalPnl / totalInvested * 100 : 0);
    const todayPnl = holdings.reduce((s, h) => {
      const dp = h.daily_change_pct || 0;
      return s + h.current_value * dp / (100 + dp);
    }, 0);
    const prevTotal = totalCurrent - todayPnl;
    const todayPct  = prevTotal > 0 ? (todayPnl / prevTotal) * 100 : 0;
    const winners   = holdings.filter(h => h.pnl > 0).length;
    const losers    = holdings.filter(h => h.pnl < 0).length;
    const winRate   = holdings.length ? winners / holdings.length * 100 : 0;
    const totals = { Equity: 0, MF: 0, Gold: 0 };
    holdings.forEach(h => { const c = getAssetClass(h); totals[c] = (totals[c] || 0) + h.current_value; });
    const assetActual = {
      Equity: totalCurrent ? totals.Equity / totalCurrent * 100 : 0,
      MF:     totalCurrent ? totals.MF     / totalCurrent * 100 : 0,
      Gold:   totalCurrent ? totals.Gold   / totalCurrent * 100 : 0,
    };
    // Global per-period weighted returns (used by benchmark table — always full portfolio)
    const portMprGlobal = {};
    PERIODS.forEach(({ key }) => {
      let ws = 0, wr = 0;
      holdings.forEach(h => {
        const r = mprMap[h.symbol];
        if (r?.returns?.[key] != null) { wr += r.returns[key] * (h.portfolio_weight || 0); ws += h.portfolio_weight || 0; }
      });
      portMprGlobal[key] = ws > 0 ? wr / ws : null;
    });
    const globalReturn1y = portMprGlobal['1y'];
    return { totalInvested, totalCurrent, totalPnl, totalPnlPct, todayPnl, todayPct,
      winners, losers, neutral: holdings.length - winners - losers, winRate,
      assetActual, globalReturn1y, portMprGlobal };
  }, [holdings, summary, mprMap]);

  // ── Filtered analytics (reacts to filter bar — drives all drill-down sections) ──
  const mf = useMemo(() => {
    const hs = filteredHoldings;
    if (!hs.length) return null;
    const bestAllTime  = [...hs].sort((a, b) => b.net_change_pct - a.net_change_pct).slice(0, 5);
    const worstAllTime = [...hs].sort((a, b) => a.net_change_pct - b.net_change_pct).slice(0, 5);
    const todayBest    = [...hs].sort((a, b) => b.daily_change_pct - a.daily_change_pct).slice(0, 5);
    const todayWorst   = [...hs].sort((a, b) => a.daily_change_pct - b.daily_change_pct).slice(0, 5);
    const secMap = {};
    hs.forEach(h => {
      const s = normSector(h.sector) || 'Other';
      if (!secMap[s]) secMap[s] = { sector: s, invested: 0, current: 0, pnl: 0, weight: 0 };
      secMap[s].invested += h.invested_value; secMap[s].current += h.current_value;
      secMap[s].pnl += h.pnl;               secMap[s].weight  += h.portfolio_weight || 0;
    });
    const sectorRows   = Object.values(secMap).sort((a, b) => b.pnl - a.pnl);
    const distribution = BUCKETS.map(b => ({
      label: b.label,
      count: hs.filter(h => (h.net_change_pct ?? 0) >= b.min && (h.net_change_pct ?? 0) < b.max).length,
      positive: b.positive,
    }));
    const topByWeight = [...hs].sort((a, b) => b.portfolio_weight - a.portfolio_weight).slice(0, 10);
    const portMpr = {};
    PERIODS.forEach(({ key }) => {
      let ws = 0, wr = 0;
      hs.forEach(h => {
        const r = mprMap[h.symbol];
        if (r?.returns?.[key] != null) { wr += r.returns[key] * (h.portfolio_weight || 0); ws += h.portfolio_weight || 0; }
      });
      portMpr[key] = ws > 0 ? wr / ws : null;
    });
    return { bestAllTime, worstAllTime, todayBest, todayWorst, sectorRows, distribution, topByWeight, portMpr };
  }, [filteredHoldings, mprMap]);

  // ── Nifty 50 returns shortcut ─────────────────────────────────────────────
  const niftyReturns = benchmark?.[NIFTY_KEY]?.returns || {};

  // ── Corpus Projection (uses full-portfolio current value + 1Y CAGR) ────────
  const projection = useMemo(() => {
    const corpusBase = allHoldings.length
      ? summary?.total_current ?? allHoldings.reduce((s, h) => s + h.current_value, 0)
      : (summary?.total_current ?? 0);
    if (!corpusBase || corpusBase <= 0) return null;

    // Use the holdings-weighted 1Y return from multiPeriodReturns as the CAGR estimate
    // Fall back to overall P&L % if MPR not yet loaded
    let cagr = m?.portMprGlobal?.['1y'];
    if (cagr == null) {
      const inv = summary?.total_invested ?? allHoldings.reduce((s, h) => s + h.invested_value, 0);
      cagr = inv > 0 ? ((corpusBase - inv) / inv) * 100 : null;
    }

    const hurdleCagr = HURDLE; // 12%
    const niftyCagr  = niftyReturns?.['1y'] ?? null;

    const rows = Array.from({ length: goalYear }, (_, i) => {
      const yr = i + 1;
      return {
        year:    yr,
        label:   `Y${yr}`,
        portfolio: parseFloat((corpusBase * Math.pow(1 + (cagr ?? 0) / 100, yr) / 1e5).toFixed(2)),
        hurdle:    parseFloat((corpusBase * Math.pow(1 + hurdleCagr / 100, yr) / 1e5).toFixed(2)),
        nifty:     niftyCagr != null
          ? parseFloat((corpusBase * Math.pow(1 + niftyCagr / 100, yr) / 1e5).toFixed(2))
          : null,
      };
    });

    const finalPortfolio = rows[rows.length - 1]?.portfolio * 1e5;
    const finalHurdle    = rows[rows.length - 1]?.hurdle    * 1e5;
    const onTrack        = cagr != null && cagr >= hurdleCagr;
    const gap            = cagr != null ? (cagr - hurdleCagr).toFixed(1) : null;

    return { rows, cagr, corpusBase, finalPortfolio, finalHurdle, onTrack, gap, niftyCagr };
  }, [allHoldings, summary, m, multiPeriodReturns, niftyReturns, goalYear]);

  // ── Per-holding signal engine ─────────────────────────────────────────────
  const signals = useMemo(() => {
    return filteredHoldings.map(h => {
      const r  = mprMap[h.symbol]?.returns || {};
      const rp = mprMap[h.symbol]?.range_position ?? null;
      const alpha1y = (r['1y'] != null && niftyReturns['1y'] != null)
        ? r['1y'] - niftyReturns['1y'] : null;
      const wt  = h.portfolio_weight || 0;
      const pnl = h.net_change_pct   ?? 0;
      const d1  = h.daily_change_pct ?? 0;
      const ann1y = annualise(r['1y'], '1y');  // = r['1y'] directly, but kept for clarity

      let signal = 'HOLD';
      let reasons = [];
      let holdDuration = '6 months';

      // ── EXIT ───────────────────────────────────────────────────────────────
      if (pnl < -20 && (r['1y'] == null || r['1y'] < -10)) {
        signal = 'EXIT';
        reasons = ['Down >20% all-time', '1Y trend still negative — no recovery signal'];
        holdDuration = '—';
      } else if (alpha1y != null && alpha1y < -15 && wt > 5) {
        signal = 'EXIT';
        reasons = [`Underperforming Nifty by ${Math.abs(alpha1y).toFixed(1)}%`, `Large ${wt.toFixed(1)}% position dragging portfolio`];
        holdDuration = '—';
      }
      // ── TRIM ──────────────────────────────────────────────────────────────
      else if (wt > 10 && pnl > 30 && rp != null && rp > 0.85) {
        signal = 'TRIM';
        reasons = [`Overweight at ${wt.toFixed(1)}%`, 'Near 52W high — book partial profits'];
        holdDuration = 'Reduce to ~8% weight';
      } else if (alpha1y != null && alpha1y < -8 && wt > 4) {
        signal = 'TRIM';
        reasons = [`Lagging Nifty by ${Math.abs(alpha1y).toFixed(1)}% over 1Y`, 'Consider rotating into outperformers'];
        holdDuration = '3 months';
      }
      // ── ACCUMULATE ────────────────────────────────────────────────────────
      else if (rp != null && rp < 0.25 && pnl > -5 && (ann1y == null || ann1y > HURDLE)) {
        signal = 'ACCUMULATE';
        reasons = ['Near 52W low — attractive entry', `All-time return still healthy (${fmtPct(pnl)})`];
        holdDuration = '12–18 months';
      } else if (alpha1y != null && alpha1y > 10 && wt < 5) {
        signal = 'ACCUMULATE';
        reasons = [`+${alpha1y.toFixed(1)}% alpha vs Nifty 50`, 'Underweight for a strong outperformer'];
        holdDuration = '12 months';
      }
      // ── HOLD (default) ────────────────────────────────────────────────────
      else {
        const hurdleOk = ann1y != null && ann1y >= HURDLE;
        if (hurdleOk) {
          reasons = [`Beating 12% hurdle (${fmtPct(ann1y)} annualised)`, 'On track — maintain position'];
          holdDuration = '6 months';
        } else if (ann1y != null) {
          reasons = [`${fmtPct(ann1y)} annualised — below 12% hurdle`, 'Monitor; reassess in 3M'];
          holdDuration = '3 months';
        } else {
          reasons = ['Insufficient data for signal', 'Continue monitoring'];
          holdDuration = '3 months';
        }
      }

      return { symbol: h.symbol, h, signal, reasons, holdDuration, alpha1y, ann1y };
    });
  }, [filteredHoldings, mprMap, niftyReturns]);

  if (!m) return (
    <div className="p-12 text-slate-500 text-center text-sm">
      No holdings data — upload a portfolio to see performance insights.
    </div>
  );

  const { totalInvested, totalCurrent, totalPnl, totalPnlPct, todayPnl, todayPct,
    winners, losers, neutral, winRate, assetActual, globalReturn1y } = m;

  const hasFilter = filterAsset !== 'ALL' || filterSector !== 'ALL' || searchQ;

  return (
    <div className="space-y-5 pb-8">

      {/* ── Scorecard (global — always reflects full portfolio) ─────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <MetricCard label="Invested" value={fmtInr(totalInvested)} sub={`${holdings.length} holdings`} icon="💼" />
        <MetricCard label="Current Value" value={fmtInr(totalCurrent)} sub="Mark-to-Market" valueClass="text-blue-400" icon="📈" />
        <MetricCard label="Overall P&L" value={`${totalPnl >= 0 ? '+' : ''}${fmtInr(totalPnl)}`}
          sub={fmtPct(totalPnlPct)} valueClass={clr(totalPnl)} icon={totalPnl >= 0 ? '🚀' : '📉'} />
        <MetricCard label="Today's P&L" value={`${todayPnl >= 0 ? '+' : ''}${fmtInr(todayPnl)}`}
          sub={fmtPct(todayPct)} valueClass={clr(todayPnl)} icon="📅" />
        <MetricCard label="Win Rate" value={`${winRate.toFixed(0)}%`}
          sub={`${winners}↑  ${losers}↓  ${neutral}→`}
          valueClass={winRate >= 50 ? 'text-emerald-400' : 'text-amber-400'} icon="🎯" />
        <MetricCard label="1-Year Return" value={fmtPct(globalReturn1y)}
          sub="Portfolio weighted avg" valueClass={clr(globalReturn1y)} icon="📊" />
      </div>

      {/* ── Asset Allocation vs Target (global — target model is portfolio-wide) */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <h3 className="text-slate-300 text-sm font-semibold mb-4">🎯 Asset Allocation vs Target</h3>
        <div className="space-y-4">
          <AllocationBar label="🏦 Equity (Stocks + Non-Gold ETFs)" actual={assetActual.Equity} target={TARGET.Equity} color="bg-blue-500" />
          <AllocationBar label="📋 Mutual Funds" actual={assetActual.MF} target={TARGET.MF} color="bg-violet-500" />
          <AllocationBar label="🥇 Gold (ETFs + SGBs)" actual={assetActual.Gold} target={TARGET.Gold} color="bg-amber-500" />
        </div>
        <p className="mt-3 text-slate-500 text-[11px]">
          Target model: Equity 50% · Mutual Funds 40% · Gold 10% · Bar marker (|) = target threshold
        </p>
      </div>

      {/* ── Benchmark vs Hurdle (global, above filter bar) ─────────────────── */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <h3 className="text-slate-300 text-sm font-semibold mb-1">📊 Portfolio vs Benchmark vs 12% Hurdle</h3>
        <p className="text-slate-500 text-[11px] mb-4">
          Nifty 50 is your market benchmark · 12% p.a. is your minimum return hurdle · Alpha = Portfolio − Nifty
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-700">
                <th className="text-left py-2 pr-4 font-medium">Period</th>
                <th className="text-right py-2 px-3 font-medium">Your Portfolio</th>
                <th className="text-right py-2 px-3 font-medium">Nifty 50</th>
                <th className="text-right py-2 px-3 font-medium">12% Hurdle</th>
                <th className="text-right py-2 px-3 font-medium">Alpha vs Nifty</th>
                <th className="text-right py-2 pl-3 font-medium">vs Hurdle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/40">
              {PERIODS.map(({ key, label }) => {
                const portRet  = m.portMprGlobal?.[key] ?? null;
                const niftyRet = niftyReturns[key] ?? null;
                const hurdleRet = { '1m': HURDLE / 12, '3m': HURDLE / 4, '6m': HURDLE / 2, '1y': HURDLE }[key];
                const alpha     = portRet != null && niftyRet != null ? portRet - niftyRet : null;
                const vsHurdle  = portRet != null ? portRet - hurdleRet : null;
                const alphaGood = alpha != null && alpha >= 0;
                const hurdleOk  = vsHurdle != null && vsHurdle >= 0;
                return (
                  <tr key={key} className="hover:bg-slate-700/20">
                    <td className="py-2.5 pr-4 font-semibold text-slate-200">{label}</td>
                    <td className={`py-2.5 px-3 text-right font-bold ${clr(portRet)}`}>{fmtPct(portRet)}</td>
                    <td className={`py-2.5 px-3 text-right ${clr(niftyRet)}`}>{fmtPct(niftyRet)}</td>
                    <td className="py-2.5 px-3 text-right text-amber-400">{fmtPct(hurdleRet)}</td>
                    <td className="py-2.5 px-3 text-right">
                      {alpha == null ? <span className="text-slate-600">—</span> : (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold
                          ${alphaGood ? 'bg-emerald-900/40 text-emerald-400' : 'bg-red-900/40 text-red-400'}`}>
                          {alpha > 0 ? '+' : ''}{alpha.toFixed(2)}%
                          <span className="text-[9px]">{alphaGood ? '▲' : '▼'}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {vsHurdle == null ? <span className="text-slate-600">—</span> : (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold
                          ${hurdleOk ? 'bg-emerald-900/40 text-emerald-400' : 'bg-red-900/40 text-red-400'}`}>
                          {vsHurdle > 0 ? '+' : ''}{vsHurdle.toFixed(2)}%
                          <span className="text-[9px]">{hurdleOk ? '✓' : '✗'}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Corpus Projection + On-Track ─────────────────────────────────── */}
      {projection && (() => {
        const fmtL = v => `₹${(v / 1e5).toFixed(1)}L`;
        const pct  = v => v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
        return (
          <div className="bg-slate-800 rounded-xl border border-slate-700 p-5 space-y-4">
            {/* Header row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-slate-200 font-semibold text-sm">🎯 Corpus Projection & Goal Tracker</h3>
                <p className="text-slate-500 text-[11px] mt-0.5">
                  Starting corpus: <span className="text-slate-300">{fmtL(projection.corpusBase)}</span>
                  {' '}· Current CAGR estimate:{' '}
                  <span className={projection.cagr != null
                    ? projection.cagr >= HURDLE ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'
                    : 'text-slate-400'}>
                    {projection.cagr != null ? `${projection.cagr.toFixed(1)}%` : 'n/a'}
                  </span>
                  {' '}· 12% hurdle
                </p>
              </div>

              {/* On-track badge */}
              <div className={`flex items-center gap-2 px-4 py-2 rounded-xl font-semibold text-sm shrink-0
                ${projection.onTrack ? 'bg-emerald-900/50 border border-emerald-600 text-emerald-300' : 'bg-red-900/40 border border-red-600 text-red-300'}`}>
                <span className="text-xl">{projection.onTrack ? '✅' : '⚠️'}</span>
                <div>
                  <div>{projection.onTrack ? 'On Track' : 'Below Hurdle'}</div>
                  {projection.gap != null && (
                    <div className="text-[11px] font-normal opacity-80">
                      {projection.onTrack ? `+${projection.gap}% ahead of hurdle` : `${projection.gap}% below 12% target`}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Goal year selector */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider font-medium">Horizon:</span>
              {[5, 10, 15, 20, 25, 30].map(yr => (
                <button key={yr} onClick={() => setGoalYear(yr)}
                  className={`text-xs px-3 py-1 rounded-full border font-medium transition
                    ${goalYear === yr ? 'bg-blue-700/60 border-blue-500 text-blue-200' : 'bg-slate-700 border-slate-600 text-slate-400 hover:bg-slate-600 hover:text-slate-200'}`}>
                  {yr}Y
                </button>
              ))}
              <span className="text-[11px] text-slate-500 ml-2">
                At goal: portfolio → <span className="text-blue-300 font-semibold">{fmtL(projection.finalPortfolio)}</span>
                {' '}vs hurdle → <span className="text-amber-300 font-semibold">{fmtL(projection.finalHurdle)}</span>
              </span>
            </div>

            {/* Projection chart */}
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={projection.rows} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} tickLine={false} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={v => `₹${v}L`} width={60} />
                <Tooltip
                  formatter={(v, name) => [`₹${v.toFixed(1)}L`, name]}
                  contentStyle={{ background: '#1e293b', border: '1px solid #475569', fontSize: 11 }}
                  labelStyle={{ color: '#94a3b8', fontSize: 11 }}
                />
                <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
                <ReferenceLine
                  y={parseFloat((projection.corpusBase / 1e5).toFixed(2))}
                  stroke="#475569" strokeDasharray="4 4"
                  label={{ value: 'Today', fill: '#64748b', fontSize: 9, position: 'insideTopLeft' }}
                />
                <Line type="monotone" dataKey="portfolio" name="Your Portfolio" stroke="#10b981" strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="hurdle"    name="12% Hurdle"     stroke="#f59e0b" strokeWidth={2} dot={false} strokeDasharray="6 3" />
                {projection.niftyCagr != null && (
                  <Line type="monotone" dataKey="nifty" name="Nifty 50" stroke="#6366f1" strokeWidth={2} dot={false} strokeDasharray="4 4" />
                )}
              </LineChart>
            </ResponsiveContainer>

            {/* Key milestone summary row */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1">
              {projection.rows
                .filter(r => [1, 3, 5, 10, goalYear].includes(r.year))
                .map(r => {
                  const diff = r.portfolio - r.hurdle;
                  const good = diff >= 0;
                  return (
                    <div key={r.year} className={`rounded-lg border p-2.5 text-center
                      ${r.year === goalYear ? 'border-blue-600 bg-blue-900/20' : 'border-slate-700 bg-slate-800/50'}`}>
                      <div className="text-[10px] text-slate-500 uppercase font-medium">Year {r.year}</div>
                      <div className={`text-sm font-bold mt-0.5 ${projection.onTrack ? 'text-emerald-400' : 'text-red-400'}`}>
                        ₹{r.portfolio.toFixed(1)}L
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        vs ₹{r.hurdle.toFixed(1)}L
                      </div>
                      <div className={`text-[10px] font-semibold mt-0.5 ${good ? 'text-emerald-500' : 'text-red-500'}`}>
                        {good ? '+' : ''}{diff.toFixed(1)}L
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        );
      })()}

      {/* ── Filter Bar ─────────────────────────────────────────────────────── */}
      <div className="bg-slate-800 rounded-xl border border-slate-700/80 p-4 space-y-3 ring-1 ring-blue-900/30">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-blue-400 text-xs font-semibold uppercase tracking-widest">🔽 Drill Down</span>
          <span className="text-slate-500 text-[11px]">— filter the sections below by asset, sector, or symbol</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-slate-500 text-xs shrink-0">Asset:</span>
          {[
            { val: 'ALL',   label: 'All',       color: 'slate'  },
            { val: 'STOCK', label: '📈 Stocks', color: 'blue'   },
            { val: 'ETF',   label: '🏦 ETFs',   color: 'purple' },
            { val: 'GOLD',  label: '🥇 Gold',   color: 'yellow' },
            { val: 'MF',    label: '🏛️ MFs',    color: 'amber'  },
          ].map(({ val, label, color }) => (
            <FilterPill key={val} active={filterAsset === val} color={color}
              onClick={() => { setFilterAsset(val); setFilterSector('ALL'); }}>
              {label}
            </FilterPill>
          ))}
          <div className="flex-1 min-w-[160px]">
            <input type="text" placeholder="Search symbol or name…" value={searchQ}
              onChange={e => setSearchQ(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500" />
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-slate-500 text-xs shrink-0">Sector:</span>
          <FilterPill active={filterSector === 'ALL'} color="slate"
            onClick={() => setFilterSector('ALL')}>
            All Sectors
          </FilterPill>
          {allSectors.map(s => (
            <FilterPill key={s} active={filterSector === s} color="slate"
              onClick={() => setFilterSector(filterSector === s ? 'ALL' : s)}>
              {s}
            </FilterPill>
          ))}
        </div>
        {hasFilter && (
          <div className="flex items-center justify-between pt-1 border-t border-slate-700/50">
            <span className="text-[11px] text-blue-400">
              Showing <strong>{filteredHoldings.length}</strong> of {holdings.length} holdings
              {filterAsset !== 'ALL' && <> · {filterAsset === 'GOLD' ? '🥇 Gold' : filterAsset === 'ETF' ? '🏦 ETFs' : filterAsset === 'MF' ? '🏛️ MFs' : '📈 Stocks'}</>}
              {filterSector !== 'ALL' && <> · {filterSector}</>}
              {searchQ && <> · "{searchQ}"</>}
            </span>
            <button onClick={() => { setFilterAsset('ALL'); setFilterSector('ALL'); setSearchQ(''); }}
              className="text-[11px] text-red-400 hover:text-red-300 transition">
              ✕ Clear filters
            </button>
          </div>
        )}
      </div>

      {/* ── Empty state when filters match nothing ─────────────────────────── */}
      {filteredHoldings.length === 0 && (
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-10 text-center">
          <div className="text-2xl mb-2">🔍</div>
          <div className="text-slate-400 text-sm">No holdings match the current filters.</div>
          <button onClick={() => { setFilterAsset('ALL'); setFilterSector('ALL'); setSearchQ(''); }}
            className="mt-3 text-xs text-blue-400 hover:text-blue-300 transition">Clear filters</button>
        </div>
      )}

      {mf && (<>

      {/* ── Multi-period returns (filtered) ────────────────────────────────── */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <h3 className="text-slate-300 text-sm font-semibold mb-3">
          📈 Returns — Weighted Average
          {hasFilter && <span className="ml-2 text-blue-400 text-xs font-normal">(filtered selection)</span>}
        </h3>
        <div className="grid grid-cols-4 gap-3">
          {PERIODS.map(({ key, label }) => (
            <div key={key} className="text-center bg-slate-900/50 rounded-lg p-3 border border-slate-700/50">
              <div className="text-slate-500 text-[10px] mb-1 uppercase tracking-wide">{label}</div>
              <div className={`text-base font-bold ${clr(mf.portMpr[key])}`}>{fmtPct(mf.portMpr[key])}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Movers (filtered) ──────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
          <h3 className="text-slate-300 text-sm font-semibold mb-3">
            📅 Today's Top Movers
            {hasFilter && <span className="ml-2 text-blue-400 text-xs font-normal">(filtered)</span>}
          </h3>
          <div className="space-y-1.5">
            <div className="text-[10px] text-slate-500 font-medium uppercase tracking-widest mb-1">Best</div>
            {mf.todayBest.map(h => <MoverRow key={h.symbol} h={h} pctKey="daily_change_pct" />)}
            <div className="border-t border-slate-700 my-2" />
            <div className="text-[10px] text-slate-500 font-medium uppercase tracking-widest mb-1">Worst</div>
            {mf.todayWorst.map(h => <MoverRow key={h.symbol} h={h} pctKey="daily_change_pct" />)}
          </div>
        </div>
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
          <h3 className="text-slate-300 text-sm font-semibold mb-3">
            🏆 All-Time Performers
            {hasFilter && <span className="ml-2 text-blue-400 text-xs font-normal">(filtered)</span>}
          </h3>
          <div className="space-y-1.5">
            <div className="text-[10px] text-slate-500 font-medium uppercase tracking-widest mb-1">Best</div>
            {mf.bestAllTime.map(h => <MoverRow key={h.symbol} h={h} pctKey="net_change_pct" />)}
            <div className="border-t border-slate-700 my-2" />
            <div className="text-[10px] text-slate-500 font-medium uppercase tracking-widest mb-1">Worst</div>
            {mf.worstAllTime.map(h => <MoverRow key={h.symbol} h={h} pctKey="net_change_pct" />)}
          </div>
        </div>
      </div>

      {/* ── Sector P&L Breakdown (filtered — click row to drill into sector) ── */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-slate-300 text-sm font-semibold">
            🗂️ Sector P&L
            {hasFilter && <span className="ml-2 text-blue-400 text-xs font-normal">(filtered)</span>}
          </h3>
          <span className="text-[11px] text-slate-500 italic">Click a sector row to drill down</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-700">
                <th className="text-left py-2 pr-4 font-medium">Sector</th>
                <th className="text-right py-2 px-2 font-medium">Invested</th>
                <th className="text-right py-2 px-2 font-medium">Current</th>
                <th className="text-right py-2 px-2 font-medium">P&L</th>
                <th className="text-right py-2 px-2 font-medium">Ret %</th>
                <th className="text-right py-2 pl-2 font-medium">Wt %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/40">
              {mf.sectorRows.map(r => {
                const ret = r.invested ? r.pnl / r.invested * 100 : 0;
                const isActive = filterSector === r.sector;
                return (
                  <tr key={r.sector}
                    onClick={() => setFilterSector(isActive ? 'ALL' : r.sector)}
                    className={`cursor-pointer transition ${isActive ? 'bg-blue-900/25 ring-1 ring-inset ring-blue-700/40' : 'hover:bg-slate-700/30'}`}>
                    <td className="py-2 pr-4">
                      <span className={`font-medium ${isActive ? 'text-blue-300' : 'text-slate-300'}`}>{r.sector}</span>
                      {isActive && <span className="ml-2 text-[10px] text-blue-400/70">↓ filtered</span>}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-400">{fmtInr(r.invested)}</td>
                    <td className="py-2 px-2 text-right text-slate-300">{fmtInr(r.current)}</td>
                    <td className={`py-2 px-2 text-right font-medium ${clr(r.pnl)}`}>{fmtInr(r.pnl)}</td>
                    <td className={`py-2 px-2 text-right ${clr(ret)}`}>{fmtPct(ret)}</td>
                    <td className="py-2 pl-2 text-right text-slate-400">{r.weight.toFixed(1)}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Holdings Performance Table ─────────────────────────────────────── */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <h3 className="text-slate-300 text-sm font-semibold">
            🔍 Holdings Performance
            <span className="ml-2 text-slate-500 font-normal text-xs">
              {sortedHoldings.length} of {holdings.length}
            </span>
          </h3>
          <span className="text-[11px] text-slate-500 italic">Click a row to expand · Click column header to sort · Click sector row above to filter</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-700">
                <th className="px-3 py-2.5 text-left font-medium sticky left-0 bg-slate-800">Symbol</th>
                <th className="px-3 py-2.5 text-left font-medium">Type</th>
                <th className="px-3 py-2.5 text-left font-medium">Sector</th>
                <SortTh label="Wt %"      col="portfolio_weight"  sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <SortTh label="All-time %" col="net_change_pct"   sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <SortTh label="1D %"       col="daily_change_pct" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                {PERIODS.map(p => (
                  <SortTh key={p.key} label={p.label} col={p.key} sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/30">
              {sortedHoldings.length === 0 ? (
                <tr><td colSpan={10} className="px-3 py-8 text-center text-slate-500 text-xs">No holdings match the current filters.</td></tr>
              ) : sortedHoldings.map(h => (
                <HoldingsPerfRow
                  key={h.symbol}
                  h={h}
                  mpr={mprMap[h.symbol]}
                  expanded={expandedRow === h.symbol}
                  onToggle={() => setExpandedRow(expandedRow === h.symbol ? null : h.symbol)}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center gap-4 text-[11px] text-slate-500">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" /> Near 52W Low</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400 inline-block" /> Mid range</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-400 inline-block" /> Near 52W High</span>
        </div>
      </div>

      {/* ── Action Intelligence Table ──────────────────────────────────────── */}
      {(() => {
        const ORDER = ['EXIT', 'TRIM', 'HOLD', 'ACCUMULATE'];
        const sorted = [...signals].sort((a, b) => ORDER.indexOf(a.signal) - ORDER.indexOf(b.signal));
        const counts = { EXIT: 0, TRIM: 0, HOLD: 0, ACCUMULATE: 0 };
        signals.forEach(s => { counts[s.signal] = (counts[s.signal] || 0) + 1; });
        return (
          <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
            <div className="flex items-center justify-between mb-1 flex-wrap gap-2">
              <h3 className="text-slate-300 text-sm font-semibold">
                🧭 Action Intelligence
                {hasFilter && <span className="ml-2 text-blue-400 text-xs font-normal">(filtered)</span>}
              </h3>
              <div className="flex items-center gap-2 flex-wrap">
                {ORDER.map(sig => {
                  const meta = SIGNAL_META[sig];
                  return counts[sig] > 0 ? (
                    <span key={sig} className={`text-[10px] px-2 py-0.5 rounded font-semibold ${meta.color}`}>
                      {meta.icon} {sig} ({counts[sig]})
                    </span>
                  ) : null;
                })}
              </div>
            </div>
            <p className="text-slate-500 text-[11px] mb-3">
              Signals are based on alpha vs Nifty 50, 52-week range position, portfolio weight, and the 12% annual hurdle.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-700">
                    <th className="text-left py-2.5 pr-3 font-medium">Signal</th>
                    <th className="text-left py-2.5 px-2 font-medium">Symbol</th>
                    <th className="text-right py-2.5 px-2 font-medium">Alpha vs Nifty</th>
                    <th className="text-right py-2.5 px-2 font-medium">Wt %</th>
                    <th className="text-right py-2.5 px-2 font-medium">1Y %</th>
                    <th className="text-right py-2.5 px-2 font-medium">52W Pos</th>
                    <th className="text-left py-2.5 px-2 font-medium">Recommendation</th>
                    <th className="text-left py-2.5 pl-2 font-medium">Hold for</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/40">
                  {sorted.map(({ symbol, h, signal, reasons, holdDuration, alpha1y, ann1y }) => {
                    const meta = SIGNAL_META[signal];
                    const rp   = mprMap[symbol]?.range_position ?? null;
                    const rpPct = rp != null ? Math.round(rp * 100) : null;
                    const rpDot = rp == null ? '' : rp <= 0.3 ? '🟢' : rp <= 0.7 ? '🟡' : '🔴';
                    return (
                      <tr key={symbol} className={`hover:bg-slate-700/20 transition ${
                        signal === 'EXIT' ? 'bg-red-950/20' :
                        signal === 'TRIM' ? 'bg-orange-950/20' :
                        signal === 'ACCUMULATE' ? 'bg-emerald-950/20' : ''
                      }`}>
                        <td className="py-2.5 pr-3">
                          <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded font-bold ${meta.color}`}>
                            {meta.icon} {signal}
                          </span>
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-semibold text-slate-200">{symbol}</div>
                          {h.name && <div className="text-[10px] text-slate-500 truncate max-w-[90px]">{h.name}</div>}
                        </td>
                        <td className="py-2.5 px-2 text-right">
                          {alpha1y == null ? <span className="text-slate-600">—</span> : (
                            <span className={alpha1y >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                              {alpha1y > 0 ? '+' : ''}{alpha1y.toFixed(1)}%
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-300">{(h.portfolio_weight || 0).toFixed(1)}%</td>
                        <td className={`py-2.5 px-2 text-right ${clr(ann1y)}`}>{fmtPct(ann1y)}</td>
                        <td className="py-2.5 px-2 text-right">
                          {rpPct == null ? <span className="text-slate-600">—</span> : (
                            <span className="text-slate-300">{rpDot} {rpPct}%</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 max-w-[180px]">
                          <div className="text-slate-300 leading-relaxed">{reasons[0]}</div>
                          {reasons[1] && <div className="text-slate-500 text-[10px] mt-0.5">{reasons[1]}</div>}
                        </td>
                        <td className="py-2.5 pl-2 text-slate-400 whitespace-nowrap">{holdDuration}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-700/50 flex flex-wrap gap-4 text-[11px] text-slate-500">
              <span>🚪 EXIT — structural underperformer, exit immediately</span>
              <span>✂️ TRIM — reduce exposure or book partial profits</span>
              <span>🔒 HOLD — on track, maintain position</span>
              <span>➕ ACCUMULATE — high quality, add on dips</span>
            </div>
          </div>
        );
      })()}

      {/* ── P&L Distribution + Concentration (filtered) ───────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
          <h3 className="text-slate-300 text-sm font-semibold mb-3">
            📊 P&L Distribution
            {hasFilter && <span className="ml-2 text-blue-400 text-xs font-normal">(filtered)</span>}
          </h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={mf.distribution} margin={{ top: 4, right: 8, left: -22, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} tickLine={false} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} allowDecimals={false} />
              <Tooltip formatter={(v) => [v, 'Holdings']}
                contentStyle={{ background: '#1e293b', border: '1px solid #475569', fontSize: 12 }} />
              <Bar dataKey="count" radius={[3, 3, 0, 0]}>
                {mf.distribution.map((d, i) => (
                  <Cell key={i} fill={d.positive ? '#10b981' : '#ef4444'} fillOpacity={0.8} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
          <h3 className="text-slate-300 text-sm font-semibold mb-3">
            ⚖️ Concentration — Top by Weight
            {hasFilter && <span className="ml-2 text-blue-400 text-xs font-normal">(filtered)</span>}
          </h3>
          <div className="space-y-2">
            {mf.topByWeight.map((h, i) => (
              <div key={h.symbol} className="flex items-center gap-2">
                <span className="text-slate-600 text-[10px] w-4 shrink-0 text-right">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-slate-300 text-xs font-medium truncate">{h.symbol}</span>
                    <span className={`text-xs shrink-0 ml-2 ${clr(h.net_change_pct)}`}>{fmtPct(h.net_change_pct)}</span>
                  </div>
                  <div className="relative h-1.5 bg-slate-700 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${h.net_change_pct >= 0 ? 'bg-emerald-500' : 'bg-red-500'}`}
                      style={{ width: `${Math.min(h.portfolio_weight || 0, 100)}%` }} />
                  </div>
                </div>
                <span className="text-slate-400 text-[10px] w-10 shrink-0 text-right">
                  {(h.portfolio_weight || 0).toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      </>)}  {/* end mf && */}

    </div>
  );
}

