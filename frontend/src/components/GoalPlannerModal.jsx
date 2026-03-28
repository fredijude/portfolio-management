import { useMemo, useState, useEffect } from 'react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Legend,
} from 'recharts';

// ── Formatters ────────────────────────────────────────────────────────────────
const fmtInr = (n) => {
  if (n == null || isNaN(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1_00_00_000) return `₹${(n / 1_00_00_000).toFixed(2)}Cr`;
  if (abs >= 1_00_000)    return `₹${(n / 1_00_000).toFixed(2)}L`;
  if (abs >= 1000)        return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${n.toFixed(0)}`;
};

// ── Finance helpers ───────────────────────────────────────────────────────────
const fvCorpus = (corpus, cagrPct, years) =>
  corpus * Math.pow(1 + cagrPct / 100, years);

const fvSip = (sipMonthly, cagrPct, years) => {
  const rm = cagrPct / 100 / 12;
  const nm = years * 12;
  if (rm === 0) return sipMonthly * nm;
  return sipMonthly * ((Math.pow(1 + rm, nm) - 1) / rm) * (1 + rm);
};

const requiredSip = (corpus, cagrPct, years, goal) => {
  const rm  = cagrPct / 100 / 12;
  const nm  = years * 12;
  const gap = goal - fvCorpus(corpus, cagrPct, years);
  if (gap <= 0) return 0;
  if (rm === 0) return gap / nm;
  return gap / (((Math.pow(1 + rm, nm) - 1) / rm) * (1 + rm));
};

const requiredLumpsum = (corpus, cagrPct, years, goal) =>
  Math.max(0, goal / Math.pow(1 + cagrPct / 100, years) - corpus);

// ── Slider sub-component ──────────────────────────────────────────────────────
function Slider({ label, value, min, max, step, onChange, fmt, color = 'accent-emerald-500' }) {
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-[11px]">
        <span className="text-slate-400">{label}</span>
        <span className="text-slate-200 font-semibold">{fmt ? fmt(value) : value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        className={`w-full h-1.5 rounded-lg cursor-pointer ${color}`} />
      <div className="flex justify-between text-[10px] text-slate-600">
        <span>{fmt ? fmt(min) : min}</span>
        <span>{fmt ? fmt(max) : max}</span>
      </div>
    </div>
  );
}

// ── Result card ───────────────────────────────────────────────────────────────
function ResultCard({ label, value, sub, highlight = false, icon }) {
  return (
    <div className={`rounded-xl border p-4 space-y-1 ${
      highlight ? 'bg-emerald-900/30 border-emerald-700/60' : 'bg-slate-800/80 border-slate-700/60'
    }`}>
      <div className="text-[10px] text-slate-500 uppercase tracking-wider font-medium">{icon} {label}</div>
      <div className={`text-lg font-bold leading-tight ${highlight ? 'text-emerald-400' : 'text-slate-200'}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function GoalPlannerModal({ onClose, summary, holdings = [], multiPeriodReturns = [] }) {
  const { corpusBase, port1y } = useMemo(() => {
    const corpusBase = summary?.total_current
      ?? holdings.reduce((s, h) => s + (h.current_value ?? 0), 0);
    const mprMap = Object.fromEntries((multiPeriodReturns || []).map(r => [r.symbol, r]));
    let ws = 0, wr = 0;
    holdings.forEach(h => {
      const r = mprMap[h.symbol];
      if (r?.returns?.['1y'] != null) {
        wr += r.returns['1y'] * (h.portfolio_weight || 0);
        ws += h.portfolio_weight || 0;
      }
    });
    return { corpusBase, port1y: ws > 0 ? wr / ws : null };
  }, [summary, holdings, multiPeriodReturns]);

  const defaultCagr = Math.min(30, Math.max(6, Math.round(port1y ?? 12)));
  const [goalCr,    setGoalCr]    = useState(5);
  const [horizon,   setHorizon]   = useState(15);
  const [cagr,      setCagr]      = useState(defaultCagr);
  const [sipMode,   setSipMode]   = useState('auto');   // 'auto' | 'custom'
  const [customSip, setCustomSip] = useState(10000);

  useEffect(() => {
    if (port1y != null) setCagr(Math.min(30, Math.max(6, Math.round(port1y))));
  }, [port1y]);

  const calc = useMemo(() => {
    const goal    = goalCr * 1e7;
    const corpus  = corpusBase;
    const fvcEnd  = fvCorpus(corpus, cagr, horizon);
    const reqSip  = requiredSip(corpus, cagr, horizon, goal);
    const reqLs   = requiredLumpsum(corpus, cagr, horizon, goal);
    const sipUsed = sipMode === 'custom' ? customSip : reqSip;
    const fvsEnd  = fvSip(sipUsed, cagr, horizon);
    const totalEnd = fvcEnd + fvsEnd;
    const onTrack  = totalEnd >= goal;
    const shortfall = Math.max(0, goal - totalEnd);
    let goalHitYear = null;
    for (let y = 1; y <= 50; y++) {
      if (fvCorpus(corpus, cagr, y) + fvSip(sipUsed, cagr, y) >= goal) { goalHitYear = y; break; }
    }
    return { goal, corpus, fvcEnd, reqSip, reqLs, sipUsed, fvsEnd, totalEnd, onTrack, shortfall, goalHitYear };
  }, [goalCr, horizon, cagr, corpusBase, sipMode, customSip]);

  const chartData = useMemo(() => {
    const maxY = Math.max(horizon, (calc.goalHitYear ?? horizon) + 2, 20);
    const data = [];
    for (let y = 0; y <= maxY; y++) {
      const cv = fvCorpus(calc.corpus, cagr, y) / 1e5;
      const sv = fvSip(calc.sipUsed, cagr, y) / 1e5;
      data.push({
        year:   y === 0 ? 'Now' : `Y${y}`,
        corpus: parseFloat(cv.toFixed(2)),
        sip:    parseFloat(sv.toFixed(2)),
        goal:   parseFloat((calc.goal / 1e5).toFixed(2)),
      });
    }
    return data;
  }, [calc, horizon, cagr]);

  const milestones = useMemo(() => {
    const years = [...new Set([1, 3, 5, 7, 10, 15, horizon])].filter(y => y <= 40).sort((a, b) => a - b);
    return years.map(y => {
      const cv = fvCorpus(calc.corpus, cagr, y);
      const sv = fvSip(calc.sipUsed, cagr, y);
      const total = cv + sv;
      return { year: y, corpus: cv, sip: sv, total, pct: (total / calc.goal) * 100 };
    });
  }, [calc, horizon, cagr]);

  const { reqSip, reqLs, fvcEnd, totalEnd, onTrack, shortfall, goalHitYear } = calc;
  const goalL = calc.goal / 1e5;
  const fmtY  = v => v >= 100 ? `₹${(v / 100).toFixed(1)}Cr` : `₹${v.toFixed(0)}L`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] overflow-y-auto">

        {/* Header */}
        <div className="sticky top-0 bg-slate-900 border-b border-slate-700 rounded-t-2xl px-6 py-4 flex items-center justify-between z-10">
          <div>
            <h2 className="text-white font-bold text-lg">🎯 Goal Planner</h2>
            <p className="text-slate-500 text-xs mt-0.5">How much do you need to invest — and for how long — to reach your target corpus?</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition text-2xl font-light px-2 leading-none">✕</button>
        </div>

        <div className="p-6 space-y-6">

          {/* ── Input controls ─────────────────────────────────────────── */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-slate-800/50 border border-slate-700/60 rounded-xl p-5">
            {/* Goal corpus */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-slate-400 uppercase tracking-wider font-medium">🏁 Goal Corpus</label>
              <div className="flex items-center gap-1">
                <span className="text-slate-400 text-sm">₹</span>
                <input type="number" min={0.1} max={1000} step={0.5} value={goalCr}
                  onChange={e => setGoalCr(Math.max(0.1, Number(e.target.value)))}
                  className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                <span className="text-slate-400 text-sm whitespace-nowrap">Cr</span>
              </div>
              <div className="text-[10px] text-slate-500">= {fmtInr(goalCr * 1e7)}</div>
            </div>

            <Slider label="⏳ Time Horizon" value={horizon} min={1} max={40} step={1}
              onChange={setHorizon} fmt={v => `${v} yrs`} />
            <Slider label="📈 Expected CAGR" value={cagr} min={4} max={30} step={0.5}
              onChange={setCagr} fmt={v => `${v.toFixed(1)}%`} color="accent-blue-500" />

            {/* SIP input */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-slate-400 uppercase tracking-wider font-medium">💸 Monthly SIP</span>
                <button
                  onClick={() => setSipMode(m => m === 'auto' ? 'custom' : 'auto')}
                  className={`text-[10px] px-2 py-0.5 rounded font-medium transition ${
                    sipMode === 'custom' ? 'bg-violet-700 text-violet-200' : 'bg-slate-700 text-slate-400 hover:bg-slate-600'
                  }`}
                >
                  {sipMode === 'custom' ? 'Custom ✎' : 'Auto-calc'}
                </button>
              </div>
              {sipMode === 'custom' ? (
                <div className="flex items-center gap-1">
                  <span className="text-slate-400 text-sm">₹</span>
                  <input type="number" min={0} max={1000000} step={500} value={customSip}
                    onChange={e => setCustomSip(Math.max(0, Number(e.target.value)))}
                    className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-1 focus:ring-violet-500" />
                </div>
              ) : (
                <div className="bg-slate-700/60 border border-slate-600/50 rounded-lg px-3 py-2 text-emerald-400 font-semibold text-sm">
                  {fmtInr(reqSip)}<span className="text-slate-500 font-normal text-[10px]">/mo</span>
                </div>
              )}
              <div className="text-[10px] text-slate-500">
                {sipMode === 'auto' ? 'Required to hit goal exactly' : `Outcome for ${fmtInr(calc.sipUsed)}/mo`}
              </div>
            </div>
          </div>

          {/* ── Result cards ───────────────────────────────────────────── */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <ResultCard icon="💰" label="Current Corpus"
              value={fmtInr(corpusBase)} sub={`Grows to ${fmtInr(fvcEnd)} in ${horizon}y`} />
            <ResultCard icon="📅" label="Required SIP"
              value={`${fmtInr(reqSip)}/mo`} sub={`Annual outflow: ${fmtInr(reqSip * 12)}`}
              highlight={sipMode === 'auto'} />
            <ResultCard icon="💎" label="Lump Sum (no SIP)"
              value={reqLs <= 0 ? '✅ Not needed' : fmtInr(reqLs)}
              sub={reqLs <= 0 ? 'Corpus alone reaches goal' : 'One-time top-up today'} />
            <ResultCard icon={onTrack ? '🚀' : '⚠️'} label={`At Y${horizon}`}
              value={fmtInr(totalEnd)}
              sub={onTrack ? `Goal hit Y${goalHitYear ?? horizon} 🎉` : `Shortfall ${fmtInr(shortfall)}`}
              highlight={onTrack} />
          </div>

          {/* ── Area chart ─────────────────────────────────────────────── */}
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-slate-200 text-sm font-semibold">📊 Corpus Growth vs Goal</h3>
              <span className="text-[11px] text-slate-500">
                CAGR {cagr}% · SIP {fmtInr(calc.sipUsed)}/mo · Goal {fmtInr(calc.goal)}
              </span>
            </div>
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={chartData} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="gcCorpus" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#3b82f6" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.05} />
                  </linearGradient>
                  <linearGradient id="gcSip" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#10b981" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="year" tick={{ fill: '#94a3b8', fontSize: 10 }} tickLine={false} interval={2} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickLine={false}
                  tickFormatter={fmtY} width={72} />
                <Tooltip
                  formatter={(v, name) => [`₹${v.toFixed(1)}L`, name]}
                  contentStyle={{ background: '#1e293b', border: '1px solid #475569', fontSize: 11 }}
                  labelStyle={{ color: '#94a3b8' }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <ReferenceLine y={goalL} stroke="#f59e0b" strokeDasharray="6 3" strokeWidth={2}
                  label={{ value: `Goal ${fmtInr(calc.goal)}`, fill: '#f59e0b', fontSize: 10, position: 'insideTopRight' }} />
                <Area type="monotone" dataKey="corpus" stackId="1" name="Corpus Growth"
                  stroke="#3b82f6" fill="url(#gcCorpus)" strokeWidth={2} dot={false} />
                <Area type="monotone" dataKey="sip" stackId="1" name="SIP Accumulated"
                  stroke="#10b981" fill="url(#gcSip)" strokeWidth={2} dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* ── Milestone table ─────────────────────────────────────────── */}
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <h3 className="text-slate-200 text-sm font-semibold mb-3">📅 Year-by-Year Milestones</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-700">
                    <th className="text-left py-2 font-medium">Year</th>
                    <th className="text-right py-2 px-3 font-medium">Corpus</th>
                    <th className="text-right py-2 px-3 font-medium">SIP Pot</th>
                    <th className="text-right py-2 px-3 font-medium">Total Wealth</th>
                    <th className="text-right py-2 px-3 font-medium">% of Goal</th>
                    <th className="text-right py-2 pl-3 font-medium">Gap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/40">
                  {milestones.map(({ year, corpus, sip, total, pct }) => {
                    const hit = total >= calc.goal;
                    return (
                      <tr key={year} className={`transition ${year === horizon ? 'bg-emerald-900/20' : 'hover:bg-slate-700/30'}`}>
                        <td className="py-2 font-medium text-slate-300">
                          Y{year}{year === horizon && <span className="text-[10px] text-emerald-400 ml-1">← Horizon</span>}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-400">{fmtInr(corpus)}</td>
                        <td className="py-2 px-3 text-right text-emerald-400">{fmtInr(sip)}</td>
                        <td className="py-2 px-3 text-right text-slate-200 font-semibold">{fmtInr(total)}</td>
                        <td className={`py-2 px-3 text-right font-medium ${hit ? 'text-emerald-400' : 'text-amber-400'}`}>
                          {pct.toFixed(0)}%
                        </td>
                        <td className="py-2 pl-3 text-right">
                          {hit
                            ? <span className="text-emerald-400">✅ Hit</span>
                            : <span className="text-slate-500">{fmtInr(calc.goal - total)} short</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <p className="text-[10px] text-slate-600 text-center">
            Assumes {cagr}% CAGR (annualised) · Monthly SIP at beginning of period · No tax / inflation adjustment ·
            Current corpus: {fmtInr(corpusBase)} · Goal: {fmtInr(calc.goal)}
          </p>
        </div>
      </div>
    </div>
  );
}

