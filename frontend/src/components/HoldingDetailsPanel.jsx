import { X, TrendingUp, TrendingDown, Layers, Landmark, Info } from 'lucide-react';

const fmtINR = (n) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n);
const fmtPct = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
const fmtL   = (v) => `₹${(v / 100_000).toFixed(2)}L`;

const ASSET_ICONS = { STOCK: TrendingUp, ETF: Layers, MF: Landmark };
const ASSET_STYLE = {
  STOCK: { bg: 'bg-blue-900/60',   text: 'text-blue-300',   border: 'border-blue-700' },
  ETF:   { bg: 'bg-purple-900/60', text: 'text-purple-300', border: 'border-purple-700' },
  MF:    { bg: 'bg-amber-900/60',  text: 'text-amber-300',  border: 'border-amber-700' },
};

function MetricCard({ label, value, color }) {
  return (
    <div className="bg-slate-800 rounded-lg p-2.5 border border-slate-700">
      <div className="text-slate-500 text-xs mb-1">{label}</div>
      <div className={`text-sm font-semibold ${color || 'text-white'}`}>{value}</div>
    </div>
  );
}

export default function HoldingDetailsPanel({ holding, onClose }) {
  if (!holding) return null;

  const pnlPos  = holding.pnl >= 0;
  const dayPos  = holding.daily_change_pct >= 0;
  const AssetIcon   = ASSET_ICONS[holding.asset_type] || Info;
  const typeStyle   = ASSET_STYLE[holding.asset_type] || { bg: 'bg-slate-700', text: 'text-slate-300', border: 'border-slate-600' };

  const maxVal      = Math.max(holding.invested_value, holding.current_value, 1);
  const investedPct = (holding.invested_value / maxVal) * 100;
  const currentPct  = (holding.current_value  / maxVal) * 100;
  // Allocation bar: scale so 20%+ portfolio weight fills the bar
  const allocBarW   = Math.min(holding.portfolio_weight * 5, 100);

  return (
    <div className="fixed right-0 inset-y-0 w-80 bg-slate-900 border-l border-slate-700 z-50 flex flex-col shadow-2xl">
      {/* ── Header ── */}
      <div className="flex items-start justify-between px-5 py-4 border-b border-slate-700 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <AssetIcon size={18} className={typeStyle.text} />
          <div className="min-w-0">
            <h3 className="text-white font-bold text-base">{holding.symbol}</h3>
            <p className="text-slate-400 text-xs mt-0.5 truncate">{holding.name || '—'}</p>
          </div>
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-white transition rounded-lg p-1 hover:bg-slate-700 shrink-0 ml-2">
          <X size={16} />
        </button>
      </div>

      {/* ── Scrollable body ── */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">

        {/* Badges */}
        <div className="flex flex-wrap gap-2">
          <span className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border font-medium ${typeStyle.bg} ${typeStyle.text} ${typeStyle.border}`}>
            <AssetIcon size={11} />{holding.asset_type}
          </span>
          {holding.sector && (
            <span className="text-xs px-2.5 py-1 rounded-full bg-slate-700 text-slate-300 border border-slate-600">
              {holding.sector}
            </span>
          )}
        </div>

        {/* P&L Banner */}
        <div className={`rounded-xl p-4 border ${pnlPos ? 'bg-emerald-900/30 border-emerald-700/50' : 'bg-red-900/30 border-red-700/50'}`}>
          <div className="flex items-center gap-1.5 mb-1">
            {pnlPos
              ? <TrendingUp  size={14} className="text-emerald-400" />
              : <TrendingDown size={14} className="text-red-400" />}
            <span className={`text-xs font-medium ${pnlPos ? 'text-emerald-400' : 'text-red-400'}`}>Total P&amp;L</span>
          </div>
          <div className={`text-2xl font-bold ${pnlPos ? 'text-emerald-400' : 'text-red-400'}`}>
            {pnlPos ? '+' : ''}₹{fmtINR(holding.pnl)}
          </div>
          <div className={`text-sm mt-0.5 ${pnlPos ? 'text-emerald-500' : 'text-red-500'}`}>
            {fmtPct(holding.net_change_pct)} overall return
          </div>
        </div>

        {/* Current vs Invested */}
        <div className="space-y-3">
          <h4 className="text-slate-400 text-xs font-semibold uppercase tracking-wide">Value Comparison</h4>
          {[
            { label: 'Invested', value: holding.invested_value, pct: investedPct, barCls: 'bg-blue-500',   textCls: 'text-slate-200' },
            { label: 'Current',  value: holding.current_value,  pct: currentPct,  barCls: pnlPos ? 'bg-emerald-500' : 'bg-red-500', textCls: pnlPos ? 'text-emerald-400' : 'text-red-400' },
          ].map(({ label, value, pct, barCls, textCls }) => (
            <div key={label}>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-400">{label}</span>
                <span className={`font-medium ${textCls}`}>₹{fmtINR(value)}</span>
              </div>
              <div className="h-2 bg-slate-700 rounded-full overflow-hidden">
                <div className={`h-full ${barCls} rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          ))}
        </div>

        {/* Allocation */}
        <div className="space-y-2">
          <h4 className="text-slate-400 text-xs font-semibold uppercase tracking-wide">Portfolio Allocation</h4>
          <div className="flex items-center justify-between">
            <span className="text-slate-300 text-sm">Weight</span>
            <span className="text-white font-bold text-lg">{holding.portfolio_weight.toFixed(2)}%</span>
          </div>
          <div className="h-3 bg-slate-700 rounded-full overflow-hidden">
            <div className="h-full bg-indigo-500 rounded-full transition-all duration-500" style={{ width: `${allocBarW}%` }} />
          </div>
          <p className="text-slate-500 text-xs">{fmtL(holding.current_value)} of total portfolio</p>
        </div>

        {/* Key Metrics Grid */}
        <div className="space-y-2">
          <h4 className="text-slate-400 text-xs font-semibold uppercase tracking-wide">Key Metrics</h4>
          <div className="grid grid-cols-2 gap-2">
            <MetricCard label="Quantity"       value={holding.quantity.toLocaleString('en-IN')} />
            <MetricCard label="Avg Cost"       value={`₹${fmtINR(holding.avg_cost)}`} />
            <MetricCard label="LTP"            value={`₹${fmtINR(holding.ltp)}`} />
            <MetricCard label="Today's Change" value={fmtPct(holding.daily_change_pct)}
              color={dayPos ? 'text-emerald-400' : 'text-red-400'} />
          </div>
        </div>
      </div>
    </div>
  );
}

