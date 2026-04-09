import { useState } from 'react';
import { X, TrendingUp, TrendingDown, Layers, Landmark, Info } from 'lucide-react';
import ActionBadge from './ActionBadge';

const fmtINR = (n) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n ?? 0);
const fmtPct = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;

const ASSET_ICONS = { STOCK: TrendingUp, ETF: Layers, MF: Landmark };
const TYPE_COLOR  = { STOCK: 'text-blue-300', ETF: 'text-purple-300', MF: 'text-amber-300' };
const TYPE_BADGE  = {
  STOCK: 'bg-blue-900/60 border-blue-700/50 text-blue-300',
  ETF:   'bg-purple-900/60 border-purple-700/50 text-purple-300',
  MF:    'bg-amber-900/60 border-amber-700/50 text-amber-300',
};
const TABS = ['Overview', 'Fundamentals', 'Technical', 'Risk', 'SWOT', 'Strategy', 'India Macro'];

// ── Helpers ──────────────────────────────────────────────────────────────────
function ConfidenceGauge({ confidence = 0 }) {
  const pct   = Math.min(Math.max(confidence, 0), 100);
  const color = pct >= 75 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-red-500';
  const label = pct >= 75 ? 'High' : pct >= 50 ? 'Medium' : 'Low';
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-2 bg-slate-700 rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full transition-all duration-700`} style={{ width: `${pct}%` }} />
      </div>
      <span className={`text-xs font-semibold w-20 text-right ${pct >= 75 ? 'text-emerald-400' : pct >= 50 ? 'text-amber-400' : 'text-red-400'}`}>
        {label} · {pct}%
      </span>
    </div>
  );
}

function MetricCard({ label, value, color = 'slate' }) {
  const textColor = { emerald: 'text-emerald-400', red: 'text-red-400', amber: 'text-amber-400', slate: 'text-slate-200' }[color] ?? 'text-slate-200';
  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-lg p-2.5">
      <p className="text-slate-500 text-xs mb-1">{label}</p>
      <p className={`text-sm font-semibold ${textColor}`}>{value}</p>
    </div>
  );
}

function SwotGrid({ raw }) {
  let swot = {};
  try { swot = typeof raw === 'string' ? JSON.parse(raw) : (raw || {}); } catch { swot = {}; }
  const cells = [
    { label: 'Strengths',     key: 'Strengths',     bg: 'bg-emerald-900/40', border: 'border-emerald-700/50', text: 'text-emerald-300' },
    { label: 'Weaknesses',    key: 'Weaknesses',    bg: 'bg-red-900/40',     border: 'border-red-700/50',     text: 'text-red-300'     },
    { label: 'Opportunities', key: 'Opportunities', bg: 'bg-sky-900/40',     border: 'border-sky-700/50',     text: 'text-sky-300'     },
    { label: 'Threats',       key: 'Threats',       bg: 'bg-amber-900/40',   border: 'border-amber-700/50',   text: 'text-amber-300'   },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 mt-1">
      {cells.map(({ label, key, bg, border, text }) => (
        <div key={key} className={`rounded-lg border ${bg} ${border} p-3`}>
          <p className={`text-xs font-semibold mb-1 ${text}`}>{label}</p>
          <p className="text-xs text-slate-300 leading-relaxed">{swot[key] || <span className="text-slate-500 italic">—</span>}</p>
        </div>
      ))}
    </div>
  );
}

function getRSILabel(pct) { return pct > 30 ? 'Overbought (est. >70)' : pct < -15 ? 'Oversold (est. <30)' : 'Neutral (est. 30–70)'; }
function getRSIColor(pct)  { return pct > 30 ? 'red' : pct < -15 ? 'emerald' : 'amber'; }

function StrategyPanel({ suggestion, holding, horizon }) {
  const cur = holding?.portfolio_weight ?? 0;
  const tgt = suggestion?.target_weight ?? 0;
  const delta = cur - tgt;
  let statusLabel, statusColor, statusBg, statusBorder, advice;
  if (tgt === 0) {
    statusLabel = 'No Target Set'; statusColor = 'text-slate-400'; statusBg = 'bg-slate-700/40'; statusBorder = 'border-slate-600/50';
    advice = `Run AI analysis to calculate a ${horizon}-year target weight for this holding.`;
  } else if (delta > 2) {
    statusLabel = `Overweight +${delta.toFixed(1)}%`; statusColor = 'text-red-300'; statusBg = 'bg-red-900/30'; statusBorder = 'border-red-700/50';
    advice = `This holding is ${Math.abs(delta).toFixed(1)}% above the ${horizon}-year model target. Consider trimming incrementally to restore balance.`;
  } else if (delta < -2) {
    statusLabel = `Underweight ${delta.toFixed(1)}%`; statusColor = 'text-amber-300'; statusBg = 'bg-amber-900/30'; statusBorder = 'border-amber-700/50';
    advice = `This holding is ${Math.abs(delta).toFixed(1)}% below the ${horizon}-year model target. Add on dips to close the gap.`;
  } else {
    statusLabel = 'Optimal'; statusColor = 'text-emerald-300'; statusBg = 'bg-emerald-900/30'; statusBorder = 'border-emerald-700/50';
    advice = `Current weight is within ±2% of the ${horizon}-year model target. Maintain and review quarterly.`;
  }
  const maxBar = Math.max(cur, tgt, 1);
  return (
    <div className="space-y-3 mt-1">
      <div className={`inline-flex items-center px-3 py-1.5 rounded-lg border ${statusBg} ${statusBorder}`}>
        <span className={`text-sm font-semibold ${statusColor}`}>{statusLabel}</span>
      </div>
      <div className="space-y-2">
        {[{ label: 'Current weight', val: cur, barCls: 'bg-sky-500' }, { label: `${horizon}-yr target`, val: tgt, barCls: 'bg-emerald-500', textCls: 'text-emerald-400' }]
          .map(({ label, val, barCls, textCls }) => (
            <div key={label}>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-400">{label}</span>
                <span className={`font-medium ${textCls ?? 'text-slate-200'}`}>{val.toFixed(2)}%</span>
              </div>
              <div className="h-2 bg-slate-700 rounded-full overflow-hidden">
                <div className={`h-full ${barCls} rounded-full transition-all duration-500`} style={{ width: `${Math.min((val / maxBar) * 100, 100)}%` }} />
              </div>
            </div>
          ))}
      </div>
      <p className="text-xs text-slate-300 leading-relaxed border-l-2 border-slate-600 pl-3">{advice}</p>
    </div>
  );
}

// ── Main AIResearchPanel ──────────────────────────────────────────────────────
export default function AIResearchPanel({ holding, suggestion, horizon = 15, onClose }) {
  const [tab, setTab] = useState('Overview');
  if (!holding) return null;

  const AssetIcon = ASSET_ICONS[holding.asset_type] || Info;
  const pnlPos    = (holding.pnl ?? 0) >= 0;
  const dayPos    = (holding.daily_change_pct ?? 0) >= 0;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Panel */}
      <div className="fixed right-0 inset-y-0 w-[560px] max-w-full bg-slate-900 border-l border-slate-700 z-50 flex flex-col shadow-2xl overflow-hidden">

        {/* ── Header ── */}
        <div className="flex items-start justify-between px-5 py-4 border-b border-slate-700 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`p-2 rounded-lg ${TYPE_BADGE[holding.asset_type] ?? 'bg-slate-700/60 border-slate-600 text-slate-300'} border`}>
              <AssetIcon size={16} />
            </div>
            <div className="min-w-0">
              <h3 className="text-white font-bold text-lg leading-tight">{holding.symbol}</h3>
              <p className="text-slate-400 text-xs mt-0.5 truncate">{holding.name || holding.sector || '—'}</p>
            </div>
            {suggestion && (
              <div className="ml-2 shrink-0">
                <ActionBadge action={suggestion.action} confidence={suggestion.confidence} />
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white transition rounded-lg p-1.5 hover:bg-slate-700 shrink-0 ml-2"
          >
            <X size={16} />
          </button>
        </div>

        {/* ── Quick stats bar ── */}
        <div className="grid grid-cols-4 divide-x divide-slate-700 border-b border-slate-700 shrink-0">
          {[
            { label: 'LTP',       value: `₹${fmtINR(holding.ltp)}`,               color: 'text-white' },
            { label: 'Day Chg',   value: fmtPct(holding.daily_change_pct ?? 0),    color: dayPos ? 'text-emerald-400' : 'text-red-400' },
            { label: 'P&L',       value: fmtPct(holding.net_change_pct ?? 0),      color: pnlPos ? 'text-emerald-400' : 'text-red-400' },
            { label: 'Wt %',      value: `${(holding.portfolio_weight ?? 0).toFixed(2)}%`, color: 'text-slate-200' },
          ].map(({ label, value, color }) => (
            <div key={label} className="px-4 py-2.5 text-center">
              <p className="text-slate-500 text-[10px] uppercase tracking-wider mb-0.5">{label}</p>
              <p className={`text-sm font-semibold ${color}`}>{value}</p>
            </div>
          ))}
        </div>

        {/* ── Tab bar ── */}
        <div className="flex items-center gap-1 px-4 py-2.5 border-b border-slate-700 shrink-0 overflow-x-auto">
          {TABS.map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`text-xs px-3 py-1.5 rounded-md whitespace-nowrap transition ${
                tab === t
                  ? 'bg-emerald-700 text-white font-medium'
                  : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
              }`}
            >
              {t}
            </button>
          ))}
          {suggestion && (
            <span className="ml-auto text-xs text-slate-500 whitespace-nowrap shrink-0">
              {horizon}-yr horizon
            </span>
          )}
        </div>

        {/* ── Confidence bar (always visible) ── */}
        {suggestion && (
          <div className="px-5 py-2.5 border-b border-slate-700/50 shrink-0 flex items-center gap-3">
            <span className="text-xs text-slate-500 w-24 shrink-0">AI Confidence</span>
            <ConfidenceGauge confidence={suggestion.confidence} />
          </div>
        )}

        {/* ── Tab content (scrollable) ── */}
        <div className="flex-1 overflow-y-auto px-5 py-4 text-xs text-slate-300 leading-relaxed">

          {tab === 'Overview' && (
            <div className="space-y-3">
              {suggestion?.reasoning
                ? <p>{suggestion.reasoning}</p>
                : <p className="text-slate-500 italic">No AI reasoning available. Run AI analysis first.</p>
              }
              {suggestion?.tax_note && suggestion.tax_note !== 'N/A — HOLD' && (
                <div className="p-3 bg-violet-900/20 border border-violet-700/40 rounded-lg">
                  <p className="text-violet-300 font-semibold text-xs mb-1">🧾 Tax Note</p>
                  <p className="text-slate-300">{suggestion.tax_note}</p>
                </div>
              )}
              {suggestion?.trade_qty != null && (
                <div className="mt-3 p-3 bg-emerald-900/20 border border-emerald-700/40 rounded-lg">
                  <p className="text-emerald-400 font-semibold text-xs mb-1">Suggested Trade</p>
                  <p className="text-slate-300">
                    {suggestion.action} {suggestion.trade_qty} units
                    {suggestion.trade_amount ? ` · ₹${fmtINR(suggestion.trade_amount)}` : ''}
                  </p>
                </div>
              )}
            </div>
          )}

          {tab === 'Fundamentals' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <MetricCard label="Avg Cost"      value={`₹${fmtINR(holding.avg_cost)}`} />
                <MetricCard label="LTP"           value={`₹${fmtINR(holding.ltp)}`} />
                <MetricCard label="Quantity"      value={(holding.quantity ?? 0).toLocaleString('en-IN')} />
                <MetricCard label="Invested"      value={`₹${fmtINR(holding.invested_value)}`} />
                <MetricCard label="Current Value" value={`₹${fmtINR(holding.current_value)}`} />
                <MetricCard label="Abs. P&L"      value={`₹${fmtINR(holding.pnl)}`} color={pnlPos ? 'emerald' : 'red'} />
                <MetricCard label="Total Return"  value={fmtPct(holding.net_change_pct ?? 0)} color={pnlPos ? 'emerald' : 'red'} />
              </div>
              {suggestion?.fundamental_analysis
                ? <div className="border-l-2 border-slate-600 pl-3"><p className="text-slate-500 font-medium mb-1">AI Fundamental Analysis</p><p>{suggestion.fundamental_analysis}</p></div>
                : <p className="text-slate-500 italic">Run AI analysis for deeper fundamental insights.</p>
              }
            </div>
          )}

          {tab === 'Technical' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <MetricCard label="Price vs Avg"    value={holding.ltp >= holding.avg_cost ? '↑ Above' : '↓ Below'} color={holding.ltp >= holding.avg_cost ? 'emerald' : 'red'} />
                <MetricCard label="RSI Estimate"    value={getRSILabel(holding.net_change_pct ?? 0)} color={getRSIColor(holding.net_change_pct ?? 0)} />
                <MetricCard label="Daily Momentum"  value={fmtPct(holding.daily_change_pct ?? 0)} color={dayPos ? 'emerald' : 'red'} />
                <MetricCard label="Portfolio Wt"    value={`${(holding.portfolio_weight ?? 0).toFixed(2)}%`} />
                <MetricCard label="Target Wt"       value={suggestion?.target_weight != null ? `${suggestion.target_weight}%` : '—'} />
                <MetricCard label="Sector"          value={holding.sector || '—'} />
              </div>
              {suggestion?.technical_outlook
                ? <div className="border-l-2 border-slate-600 pl-3"><p className="text-slate-500 font-medium mb-1">AI Technical Outlook</p><p>{suggestion.technical_outlook}</p></div>
                : <p className="text-slate-500 italic">Run AI analysis for technical outlook insights.</p>
              }
            </div>
          )}

          {tab === 'Risk' && (
            <p>{suggestion?.risk_assessment || <span className="text-slate-500 italic">Run AI analysis to populate risk assessment.</span>}</p>
          )}

          {tab === 'SWOT' && <SwotGrid raw={suggestion?.swot} />}

          {tab === 'Strategy' && <StrategyPanel suggestion={suggestion} holding={holding} horizon={horizon} />}

          {tab === 'India Macro' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3">
                <div className="p-3 bg-sky-900/20 border border-sky-700/40 rounded-lg">
                  <p className="text-sky-300 font-semibold text-xs mb-1.5">🌱 Sector Tailwind</p>
                  <p className="text-slate-300 leading-relaxed">
                    {suggestion?.sector_tailwind || <span className="text-slate-500 italic">Run AI analysis to populate sector tailwind.</span>}
                  </p>
                </div>
                <div className="p-3 bg-amber-900/20 border border-amber-700/40 rounded-lg">
                  <p className="text-amber-300 font-semibold text-xs mb-1.5">🏦 Macro Sensitivity</p>
                  <p className="text-slate-300 leading-relaxed">
                    {suggestion?.macro_sensitivity || <span className="text-slate-500 italic">Run AI analysis to populate macro sensitivity.</span>}
                  </p>
                </div>
                <div className="p-3 bg-violet-900/20 border border-violet-700/40 rounded-lg">
                  <p className="text-violet-300 font-semibold text-xs mb-1.5">🧾 Tax Note</p>
                  <p className="text-slate-300 leading-relaxed">
                    {suggestion?.tax_note || <span className="text-slate-500 italic">Run AI analysis to populate tax note.</span>}
                  </p>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </>
  );
}

