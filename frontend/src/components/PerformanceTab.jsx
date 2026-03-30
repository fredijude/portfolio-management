import { useMemo, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell,
  LineChart, Line, Legend, ReferenceLine,
} from 'recharts';
import { useXirrSummary } from '../hooks/usePortfolio';

// ── Constants ─────────────────────────────────────────────────────────────────
const GOLD_SYMBOLS = new Set(['GOLDBEES', 'GOLDIETF', 'SGBMAR25', 'SGBJUN24']);
const TARGET = { Equity: 40, MF: 30, Gold: 10, International: 20 };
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
  { key: '1m',  label: '1M'  },
  { key: '3m',  label: '3M'  },
  { key: '6m',  label: '6M'  },
  { key: '1y',  label: '1Y'  },
  { key: '3y',  label: '3Y'  },
  { key: '5y',  label: '5Y'  },
  { key: '10y', label: '10Y' },
];
const HURDLE = 12;          // minimum annual return target (%)
const NIFTY_KEY = '^NSEI';  // primary benchmark key in the backend response

// Selectable benchmark options (keys must match backend _BENCHMARKS dict)
const BENCHMARKS = [
  { key: '^NSEI',    label: 'Nifty 50',     color: '#6366f1' },
  { key: '^CNX100',  label: 'Nifty 100',    color: '#8b5cf6' },
  { key: '^NSMIDCP', label: 'Midcap 50',    color: '#06b6d4' },
  { key: '^CNXSC',   label: 'Smallcap',     color: '#f43f5e' },
  { key: '^BSESN',   label: 'Sensex',       color: '#f97316' },
  { key: '^NSEBANK', label: 'Bank Nifty',   color: '#a78bfa' },
];

// Annualise a period return to a 1Y equivalent for hurdle comparison
function annualise(ret, key) {
  if (ret == null) return null;
  const months = { '1m': 1, '3m': 3, '6m': 6, '1y': 12, '3y': 36, '5y': 60, '10y': 120 }[key];
  if (!months) return ret;
  return ((1 + ret / 100) ** (12 / months) - 1) * 100;
}

// Cumulative hurdle return for a given period key (12% p.a. compounded)
function hurdleForPeriod(key) {
  const months = { '1m': 1, '3m': 3, '6m': 6, '1y': 12, '3y': 36, '5y': 60, '10y': 120 }[key];
  if (!months) return null;
  return (Math.pow(1 + 0.12, months / 12) - 1) * 100;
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
  const [sortKey,      setSortKey]      = useState('net_change_pct');
  const [sortDir,      setSortDir]      = useState('desc');
  const [expandedRow,  setExpandedRow]  = useState(null);
  const [goalYear,        setGoalYear]        = useState(15);   // projection horizon in years
  const [selectedBenchmark, setSelectedBenchmark] = useState(NIFTY_KEY);

  // ── Actual XIRR data from tradebook / MF orders ──────────────────────────
  const { data: xirrData } = useXirrSummary();

  // ── Filter XIRR holdings to match the globally-filtered holdings set ──────
  // `holdings` is already filtered by asset class / sector from Dashboard.
  // We mirror that filter onto the XIRR data so the panel is consistent.
  const filteredSymbols = useMemo(
    () => new Set((holdings || []).map(h => h.symbol)),
    [holdings],
  );

  const filteredXirrHoldings = useMemo(() => {
    if (!xirrData?.holdings) return [];
    return xirrData.holdings.filter(r => filteredSymbols.has(r.symbol));
  }, [xirrData, filteredSymbols]);

  // Weighted portfolio XIRR for the filtered set (value-weighted by current_value)
  const filteredPortfolioXirr = useMemo(() => {
    const rows = filteredXirrHoldings.filter(r => r.xirr != null);
    if (!rows.length) return null;
    const totalCv = rows.reduce((s, r) => s + (r.current_value || 0), 0);
    if (!totalCv) return null;
    return rows.reduce((s, r) => s + r.xirr * (r.current_value || 0), 0) / totalCv;
  }, [filteredXirrHoldings]);

  // Detect whether a filter is active (so we can show an indicator)
  const isFiltered = holdings.length < allHoldings.length;

  // mprMap: symbol → { returns, w52_high, w52_low, range_position, … }
  const mprMap = useMemo(
    () => Object.fromEntries((multiPeriodReturns || []).map(r => [r.symbol, r])),
    [multiPeriodReturns],
  );

  // Sorted holdings for the drill-down table (holdings prop is already globally filtered)
  const sortedHoldings = useMemo(() => {
    return [...(holdings || [])].sort((a, b) => {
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
  }, [holdings, sortKey, sortDir, mprMap]);

  const handleSort = (key) => {
    if (key === sortKey) setSortDir(d => d === 'desc' ? 'asc' : 'desc');
    else { setSortKey(key); setSortDir('desc'); }
  };

  // ── Analytics — computed directly from filtered holdings prop ────────────────
  const m = useMemo(() => {
    if (!holdings.length) return null;
    const totalInvested = holdings.reduce((s, h) => s + h.invested_value, 0);
    const totalCurrent  = holdings.reduce((s, h) => s + h.current_value,  0);
    const totalPnl      = totalCurrent - totalInvested;
    const totalPnlPct   = totalInvested ? totalPnl / totalInvested * 100 : 0;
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

  // ── Filtered analytics (driven by globally filtered holdings prop) ──────────
  const mf = useMemo(() => {
    const hs = holdings || [];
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
  }, [holdings, mprMap]);

  // ── Benchmark returns (selectedBenchmark drives chart; Nifty 50 drives signals) ──
  const niftyReturns  = benchmark?.[NIFTY_KEY]?.returns || {};
  const benchReturns  = benchmark?.[selectedBenchmark]?.returns || {};
  const benchMeta     = BENCHMARKS.find(b => b.key === selectedBenchmark) ?? BENCHMARKS[0];
  const benchLabel    = benchMeta.label;
  const benchColor    = benchMeta.color;

  // ── Corpus Projection — historic + projected (uses FILTERED corpus from m) ──
  const projection = useMemo(() => {
    // Use m.totalCurrent so the chart reacts to the Portfolio Lens filter
    const corpusBase = m?.totalCurrent ?? 0;
    if (!corpusBase || corpusBase <= 0) return null;

    // 1Y CAGR: prefer filtered XIRR (respects global filter) → market-price 1Y → all-time P&L
    // filteredPortfolioXirr is the value-weighted XIRR of only the currently visible holdings.
    const actualXirr = filteredPortfolioXirr ?? xirrData?.portfolio_xirr ?? null;
    let cagr = actualXirr ?? m?.portMprGlobal?.['1y'];
    if (cagr == null) {
      const inv = m?.totalInvested ?? 0;
      cagr = inv > 0 ? ((corpusBase - inv) / inv) * 100 : null;
    }
    const cagrSource = actualXirr != null ? 'actual' : 'estimated';

    const hurdleCagr = HURDLE; // 12%
    const portMpr    = m?.portMprGlobal || {};
    const L = v => parseFloat((v / 1e5).toFixed(2));

    // ── Historical section: work backwards from today's corpus ──────────────
    // "If the portfolio returned X% over the period, it was worth C/(1+r) at the start"
    const histPoints = [
      { key: '1y',  label: '−1Y',  frac: 1    },
      { key: '6m',  label: '−6M',  frac: 0.5  },
      { key: '3m',  label: '−3M',  frac: 0.25 },
    ];
    const histRows = histPoints.map(({ key, label, frac }) => ({
      label,
      isHistoric: true,
      // portfolio value at that point (rebase from corpus)
      portfolioHist: portMpr[key] != null ? L(corpusBase / (1 + portMpr[key] / 100)) : null,
      // benchmark rebased to same corpus (shows relative performance)
      benchHist: benchReturns[key] != null ? L(corpusBase / (1 + benchReturns[key] / 100)) : null,
      // where the 12%-hurdle line was at that point
      hurdle: L(corpusBase / Math.pow(1 + hurdleCagr / 100, frac)),
    }));

    // ── "Today" — junction point (both historic and projected lines meet here) ──
    const todayRow = {
      label: 'Today',
      isHistoric: false,
      year: 0,
      portfolioHist: L(corpusBase),
      portfolioProj: L(corpusBase),
      benchHist:     L(corpusBase),  // benchmark rebased to today
      hurdle:        L(corpusBase),
    };

    // ── Future section: compound forward ────────────────────────────────────
    const futureRows = Array.from({ length: goalYear }, (_, i) => {
      const yr = i + 1;
      return {
        label: `Y${yr}`,
        year: yr,
        isHistoric: false,
        portfolioProj: cagr != null ? L(corpusBase * Math.pow(1 + cagr / 100, yr)) : null,
        hurdle:        L(corpusBase * Math.pow(1 + hurdleCagr / 100, yr)),
      };
    });

    const rows = [...histRows, todayRow, ...futureRows];
    const finalPortfolio = (rows[rows.length - 1]?.portfolioProj ?? 0) * 1e5;
    const finalHurdle    = (rows[rows.length - 1]?.hurdle ?? 0) * 1e5;
    const onTrack        = cagr != null && cagr >= hurdleCagr;
    const gap            = cagr != null ? (cagr - hurdleCagr).toFixed(1) : null;

    return { rows, cagr, cagrSource, corpusBase, finalPortfolio, finalHurdle, onTrack, gap };
  }, [m, benchReturns, goalYear, xirrData, filteredPortfolioXirr]);

  // ── Per-holding signal engine ─────────────────────────────────────────────
  const signals = useMemo(() => {
    return (holdings || []).map(h => {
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
  }, [holdings, mprMap, niftyReturns]);

  if (!m) return (
    <div className="p-12 text-slate-500 text-center text-sm">
      No holdings data — upload a portfolio to see performance insights.
    </div>
  );

  const { totalInvested, totalCurrent, totalPnl, totalPnlPct, todayPnl, todayPct,
    winners, losers, neutral, winRate, assetActual, globalReturn1y } = m;

  return (
    <div className="space-y-5 pb-8">

      {/* ── Scorecard — reacts to global filter (filtered holdings) ─────────── */}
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

      {/* ── Actual Returns (XIRR) panel — only when tradebook data is present ── */}
      {xirrData?.has_any_actual_data && (() => {
        // Use filtered holdings so the panel reacts to Portfolio Lens filters
        const displayXirr    = filteredPortfolioXirr ?? xirrData?.portfolio_xirr;
        const portSrc        = isFiltered ? 'computed_weighted' : xirrData?.portfolio_xirr_source;
        const holdingsWithXirr = filteredXirrHoldings.filter(r => r.xirr != null);
        const hasHoldings = holdingsWithXirr.length > 0;

        const srcBadge = (src) => {
          if (!src) return null;
          const label = src === 'tradebook' ? 'Tradebook'
                      : src === 'groww_statement' ? 'MF Statement'
                      : src === 'computed_weighted' ? 'Weighted avg'
                      : src;
          const cls = src === 'tradebook'
            ? 'bg-blue-900/50 text-blue-300 border-blue-700'
            : src === 'groww_statement'
              ? 'bg-amber-900/50 text-amber-300 border-amber-700'
              : 'bg-slate-700 text-slate-400 border-slate-600';
          return <span className={`text-[9px] px-1.5 py-0.5 rounded border font-medium ml-1.5 ${cls}`}>{label}</span>;
        };

        // Method badge: shows HOW the return was calculated for each holding.
        // `days` is the Money-Weighted Average Holding Period (WAHP) — the cost-weighted
        // average age of all BUY lots, so it correctly reflects mixed-vintage positions
        // (e.g. ₹5k bought 4 years ago + ₹1L last month → WAHP ≈ 30 days, not 4 years).
        const methodBadge = (method, days) => {
          if (!method) return null;
          const isAbsolute = method === 'absolute' || method === 'absolute_fallback';
          const isFallback = method === 'absolute_fallback';
          // Show weighted-average days so users understand the basis of the decision
          const dayStr = days != null
            ? ` · avg ${days >= 365
                ? `${(days / 365).toFixed(1)}y`
                : `${days}d`}`
            : '';
          const label  = isAbsolute ? `Abs${dayStr}` : `XIRR${dayStr}`;
          const tip    = isAbsolute
            ? `Capital-weighted avg holding: ${days ?? '?'} days (<1yr) — absolute return used` +
              (isFallback ? ' because XIRR failed to converge' : '')
            : `Capital-weighted avg holding: ${days ?? '?'} days (≥1yr) — annualised XIRR`;
          const cls = isAbsolute
            ? 'bg-amber-900/40 text-amber-300 border-amber-700/60'
            : 'bg-indigo-900/40 text-indigo-300 border-indigo-700/60';
          return (
            <span title={tip} className={`text-[9px] px-1.5 py-0.5 rounded border font-medium cursor-help ${cls}`}>
              {label}
            </span>
          );
        };

        return (
          <div className="bg-slate-900 rounded-xl border border-emerald-700/60 p-5 space-y-4">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-emerald-400 font-semibold text-sm flex items-center gap-2">
                  ✅ Actual Returns — Transaction-based
                  {isFiltered && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full border border-blue-600/60 bg-blue-900/30 text-blue-300 font-medium">
                      🔍 Filtered · {holdings.length} of {allHoldings.length}
                    </span>
                  )}
                </h3>
                <p className="text-slate-500 text-[11px] mt-0.5">
                  Calculated from your uploaded tradebook / MF orders ·{' '}
                  <span className="text-amber-400/80">Amber = Absolute return</span>{' '}
                  · <span className="text-indigo-400/80">Indigo = XIRR</span>{' '}
                  · Period shown is capital-weighted avg age of all buy lots
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                {displayXirr != null && (
                  <div className={`px-4 py-2 rounded-xl font-semibold text-sm border
                    ${displayXirr >= HURDLE ? 'bg-emerald-900/50 border-emerald-600 text-emerald-300'
                                            : 'bg-red-900/40 border-red-600 text-red-300'}`}>
                    <div className="text-[10px] font-normal opacity-70 mb-0.5 flex items-center gap-1">
                      Portfolio Return {srcBadge(portSrc)}
                    </div>
                    <div className="text-xl">{displayXirr.toFixed(2)}%</div>
                    <div className="text-[10px] font-normal opacity-70">
                      {displayXirr >= HURDLE
                        ? `✓ +${(displayXirr - HURDLE).toFixed(1)}% vs hurdle`
                        : `✗ ${(displayXirr - HURDLE).toFixed(1)}% vs hurdle`}
                    </div>
                  </div>
                )}
                {xirrData.transaction_count > 0 && (
                  <div className="px-4 py-2 rounded-xl font-semibold text-sm border border-slate-600 bg-slate-800">
                    <div className="text-[10px] font-normal text-slate-500 mb-0.5">Transactions</div>
                    <div className="text-xl text-slate-300">{xirrData.transaction_count.toLocaleString('en-IN')}</div>
                    <div className="text-[10px] font-normal text-slate-500">in tradebook</div>
                  </div>
                )}
              </div>
            </div>

            {/* Per-holding table */}
            {hasHoldings && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-700 text-[10px] uppercase tracking-wider">
                      <th className="text-left py-2 pr-3 font-medium">Symbol</th>
                      <th className="text-right py-2 px-2 font-medium">Return %</th>
                      <th className="text-center py-2 px-2 font-medium">Method</th>
                      <th
                        className="text-right py-2 px-2 font-medium cursor-help"
                        title="Open-position return: (current value − total buy cost) / total buy cost. Reflects only the current holding, not realized gains from past sells."
                      >
                        Return %
                      </th>
                      <th className="text-right py-2 px-2 font-medium">Invested</th>
                      <th className="text-right py-2 px-2 font-medium">Current</th>
                      <th className="text-left py-2 pl-2 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/40">
                    {[...holdingsWithXirr]
                      .sort((a, b) => (b.xirr ?? -Infinity) - (a.xirr ?? -Infinity))
                      .map(row => {
                        // Open-position return from tradebook BUYs; fall back to Holdings CSV P&L
                        const openReturnPct = row.abs_return_pct ?? row.net_change_pct;
                        return (
                        <tr key={row.symbol} className="hover:bg-slate-800/60 transition">
                          <td className="py-2 pr-3">
                            <div className="font-semibold text-slate-200 flex items-center gap-1 flex-wrap">
                              {row.symbol}
                            </div>
                            {row.name && (
                              <div className="text-[10px] text-slate-500 truncate max-w-[90px]">{row.name}</div>
                            )}
                          </td>
                          <td className={`py-2 px-2 text-right font-bold text-sm ${clr(row.xirr)}`}>
                            {row.xirr != null ? `${row.xirr.toFixed(2)}%` : '—'}
                          </td>
                          <td className="py-2 px-2 text-center">
                            {methodBadge(row.xirr_method, row.holding_days)}
                          </td>
                          <td className={`py-2 px-2 text-right ${clr(openReturnPct)}`}>
                            <span title="Current open-position return: (current value − total buy cost) / total buy cost">
                              {fmtPct(openReturnPct)}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right text-slate-400">
                            {fmtInr(row.invested_value)}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-300">
                            {fmtInr(row.current_value)}
                          </td>
                          <td className="py-2 pl-2">{srcBadge(row.xirr_source)}</td>
                        </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Nudge when only portfolio-level XIRR but no per-holding breakdown */}
            {displayXirr != null && !hasHoldings && (
              <p className="text-slate-500 text-xs italic">
                Portfolio return extracted from MF statement header. Upload a Zerodha tradebook for per-stock breakdown.
              </p>
            )}
          </div>
        );
      })()}

      {/* ── Benchmark vs Hurdle ────────────────────────────────────────────── */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-slate-300 text-sm font-semibold">📊 Portfolio vs Benchmark vs 12% Hurdle</h3>
            <p className="text-slate-500 text-[11px] mt-0.5">
              12% p.a. is your minimum return hurdle · Alpha = Portfolio − {benchLabel}
            </p>
          </div>
          {/* Benchmark selector pills */}
          <div className="flex flex-wrap gap-1.5 shrink-0">
            {BENCHMARKS.map(b => {
              const isAvail = benchmark?.[b.key] != null;
              return (
                <button key={b.key} onClick={() => { setSelectedBenchmark(b.key); }}
                  disabled={!isAvail}
                  style={selectedBenchmark === b.key ? { borderColor: b.color, color: b.color, backgroundColor: b.color + '22' } : {}}
                  className={`text-[10px] px-2.5 py-1 rounded-full border font-medium transition
                    ${selectedBenchmark === b.key
                      ? 'font-semibold'
                      : isAvail
                        ? 'border-slate-600 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                        : 'border-slate-700 text-slate-600 cursor-not-allowed opacity-50'}`}>
                  {b.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-700">
                <th className="text-left py-2 pr-4 font-medium">Period</th>
                <th className="text-right py-2 px-3 font-medium">Your Portfolio</th>
                <th className="text-right py-2 px-3 font-medium" style={{ color: benchColor }}>{benchLabel}</th>
                <th className="text-right py-2 px-3 font-medium">12% Hurdle</th>
                <th className="text-right py-2 px-3 font-medium">Alpha vs {benchLabel}</th>
                <th className="text-right py-2 pl-3 font-medium">vs Hurdle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/40">
              {PERIODS.map(({ key, label }) => {
                const portRet   = m.portMprGlobal?.[key] ?? null;
                const benchRet  = benchReturns[key] ?? null;
                const hurdleRet = hurdleForPeriod(key);
                const alpha     = portRet != null && benchRet != null ? portRet - benchRet : null;
                const vsHurdle  = portRet != null ? portRet - hurdleRet : null;
                const alphaGood = alpha != null && alpha >= 0;
                const hurdleOk  = vsHurdle != null && vsHurdle >= 0;
                return (
                  <tr key={key} className="hover:bg-slate-700/20">
                    <td className="py-2.5 pr-4 font-semibold text-slate-200">{label}</td>
                    <td className={`py-2.5 px-3 text-right font-bold ${clr(portRet)}`}>{fmtPct(portRet)}</td>
                    <td className={`py-2.5 px-3 text-right ${clr(benchRet)}`}>{fmtPct(benchRet)}</td>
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

      {/* ── Corpus Projection — Historic + Projected ─────────────────────── */}
      {projection && (() => {
        const fmtL = v => `₹${(v / 1e5).toFixed(1)}L`;
        const todayIdx = projection.rows.findIndex(r => r.label === 'Today');
        return (
          <div className="bg-slate-800 rounded-xl border border-slate-700 p-5 space-y-4">
            {/* Header row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-slate-200 font-semibold text-sm">📈 Historic vs Projected Corpus</h3>
                <p className="text-slate-500 text-[11px] mt-0.5">
                  Corpus today: <span className="text-slate-300">{fmtL(projection.corpusBase)}</span>
                  {' '}· CAGR used:{' '}
                  <span className={projection.cagr != null
                    ? projection.cagr >= HURDLE ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'
                    : 'text-slate-400'}>
                    {projection.cagr != null ? `${projection.cagr.toFixed(1)}%` : 'n/a'}
                  </span>
                  {projection.cagrSource === 'actual' && (
                    <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded border bg-emerald-900/50 text-emerald-300 border-emerald-700 font-medium">
                      ✅ Actual XIRR
                    </span>
                  )}
                  {projection.cagrSource === 'estimated' && (
                    <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded border bg-slate-700 text-slate-400 border-slate-600 font-medium">
                      ~ Estimated
                    </span>
                  )}
                  {' '}· 12% hurdle · vs{' '}
                  <span style={{ color: benchColor }}>{benchLabel}</span>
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

            {/* Chart — solid lines = actual history, dashed = projection */}
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={projection.rows} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} tickLine={false} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={v => `₹${v}L`} width={60} />
                <Tooltip
                  formatter={(v, name) => v != null ? [`₹${v.toFixed(1)}L`, name] : [null, name]}
                  contentStyle={{ background: '#1e293b', border: '1px solid #475569', fontSize: 11 }}
                  labelStyle={{ color: '#94a3b8', fontSize: 11 }}
                />
                <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
                {/* "Today" vertical marker */}
                {todayIdx >= 0 && (
                  <ReferenceLine x="Today" stroke="#475569" strokeDasharray="4 4"
                    label={{ value: '◀ Actual  Projected ▶', fill: '#64748b', fontSize: 9, position: 'top' }} />
                )}
                {/* Historical portfolio — solid green */}
                <Line type="monotone" dataKey="portfolioHist" name="Portfolio (actual)"
                  stroke="#10b981" strokeWidth={2.5} dot={false} connectNulls={false} />
                {/* Projected portfolio — dashed green */}
                <Line type="monotone" dataKey="portfolioProj" name="Portfolio (proj.)"
                  stroke="#10b981" strokeWidth={2} dot={false} strokeDasharray="6 3" connectNulls={false} />
                {/* Historical benchmark — solid colored, stops at Today */}
                <Line type="monotone" dataKey="benchHist" name={benchLabel}
                  stroke={benchColor} strokeWidth={2} dot={false} connectNulls={false} />
                {/* 12% hurdle — dashed amber across the full span */}
                <Line type="monotone" dataKey="hurdle" name="12% Hurdle"
                  stroke="#f59e0b" strokeWidth={1.5} dot={false} strokeDasharray="5 4" connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>

            {/* Key milestone cards (future only) */}
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-1">
              {projection.rows
                .filter(r => r.year != null && r.year > 0 && [1, 3, 5, 10, goalYear].includes(r.year))
                .map(r => {
                  const proj = r.portfolioProj ?? 0;
                  const diff = proj - r.hurdle;
                  const good = diff >= 0;
                  return (
                    <div key={r.year} className={`rounded-lg border p-2.5 text-center
                      ${r.year === goalYear ? 'border-blue-600 bg-blue-900/20' : 'border-slate-700 bg-slate-800/50'}`}>
                      <div className="text-[10px] text-slate-500 uppercase font-medium">Y{r.year}</div>
                      <div className={`text-sm font-bold mt-0.5 ${projection.onTrack ? 'text-emerald-400' : 'text-red-400'}`}>
                        ₹{proj.toFixed(1)}L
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

      {mf && (<>

      {/* ── Multi-period returns (filtered) ────────────────────────────────── */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <h3 className="text-slate-300 text-sm font-semibold mb-3">
          📈 Returns — Weighted Average
        </h3>
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-3">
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
          </h3>
          <span className="text-[11px] text-slate-500 italic">Sector breakdown for selected holdings</span>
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
                return (
                  <tr key={r.sector} className="hover:bg-slate-700/30 transition">
                    <td className="py-2 pr-4">
                      <span className="font-medium text-slate-300">{r.sector}</span>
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
                <tr><td colSpan={13} className="px-3 py-8 text-center text-slate-500 text-xs">No holdings match the current filters.</td></tr>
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

