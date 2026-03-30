import { TrendingUp, TrendingDown, Layers, ShieldCheck, BarChart2 } from 'lucide-react';

function Card({ label, value, sub, color, icon: Icon }) {
  return (
    <div className="bg-slate-800 rounded-xl p-5 flex flex-col gap-2 border border-slate-700">
      <div className="flex items-center justify-between">
        <span className="text-slate-400 text-sm">{label}</span>
        <Icon size={18} className={color} />
      </div>
      <div className={`text-2xl font-bold ${color}`}>{value}</div>
      {sub && <div className="text-slate-500 text-xs">{sub}</div>}
    </div>
  );
}

function DataSourcesCard({ summary }) {
  const hasHoldings  = summary && summary.holding_count > 0;
  const hasTradebook = summary && summary.has_tradebook;
  const lastUpdated  = summary?.last_updated
    ? new Date(summary.last_updated).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })
    : null;
  return (
    <div className="bg-slate-800 rounded-xl p-5 flex flex-col gap-2 border border-slate-700">
      <div className="flex items-center justify-between">
        <span className="text-slate-400 text-sm">Data Sources</span>
        <ShieldCheck size={18} className="text-slate-500" />
      </div>
      <div className="flex flex-col gap-1.5 mt-0.5">
        <div className="flex items-center gap-2">
          <ShieldCheck size={12} className={hasHoldings ? 'text-emerald-400' : 'text-slate-600'} />
          <span className={`text-xs font-medium ${hasHoldings ? 'text-emerald-400' : 'text-slate-600'}`}>
            Holdings {hasHoldings ? '✓' : '—'}
          </span>
          <span className="text-[10px] text-slate-600">Current state</span>
        </div>
        <div className="flex items-center gap-2">
          <BarChart2 size={12} className={hasTradebook ? 'text-blue-400' : 'text-slate-600'} />
          <span className={`text-xs font-medium ${hasTradebook ? 'text-blue-400' : 'text-slate-600'}`}>
            Tradebook {hasTradebook ? '✓' : '—'}
          </span>
          <span className="text-[10px] text-slate-600">Performance data</span>
        </div>
      </div>
      {lastUpdated && <div className="text-slate-600 text-[10px] mt-auto">Updated {lastUpdated}</div>}
    </div>
  );
}

function fmt(n) {
  if (Math.abs(n) >= 1_00_000)
    return `₹${(n / 1_00_000).toFixed(2)}L`;
  if (Math.abs(n) >= 1000)
    return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${n.toFixed(0)}`;
}

export default function SummaryCards({ summary }) {
  if (!summary) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="bg-slate-800 rounded-xl p-5 h-28 animate-pulse border border-slate-700" />
        ))}
      </div>
    );
  }

  const pnlPositive = summary.total_pnl >= 0;

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <Card
        label="Total Invested"
        value={fmt(summary.total_invested)}
        sub={`${summary.holding_count} holdings`}
        color="text-slate-200"
        icon={Layers}
      />
      <Card
        label="Current Value"
        value={fmt(summary.total_current)}
        sub={summary.name}
        color="text-blue-400"
        icon={TrendingUp}
      />
      <Card
        label="Total P&L"
        value={`${pnlPositive ? '+' : ''}${fmt(summary.total_pnl)}`}
        sub={`${pnlPositive ? '+' : ''}${summary.total_pnl_pct.toFixed(2)}% overall`}
        color={pnlPositive ? 'text-emerald-400' : 'text-red-400'}
        icon={pnlPositive ? TrendingUp : TrendingDown}
      />
      <DataSourcesCard summary={summary} />
    </div>
  );
}

