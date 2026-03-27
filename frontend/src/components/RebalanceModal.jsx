import { X, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ReferenceLine, ResponsiveContainer, Cell,
} from 'recharts';
import { useRebalance } from '../hooks/usePortfolio';

const fmtPct = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
const ACTION_COLOR = { BUY: '#10b981', SELL: '#ef4444', HOLD: '#3b82f6' };

function ActionIcon({ action }) {
  if (action === 'BUY') return <TrendingUp size={14} className="text-emerald-400" />;
  if (action === 'SELL') return <TrendingDown size={14} className="text-red-400" />;
  return <Minus size={14} className="text-blue-400" />;
}

export default function RebalanceModal({ onClose }) {
  const { data: items, isLoading } = useRebalance();

  // Show only top-20 by delta size
  const chartData = (items || [])
    .slice(0, 20)
    .map(i => ({ name: i.symbol, delta: i.delta_pct, action: i.action }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-slate-800 border border-slate-700 rounded-2xl w-full max-w-4xl mx-4 max-h-[90vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700 shrink-0">
          <div>
            <h2 className="text-white font-semibold text-lg">⚖ Rebalance Analysis</h2>
            <p className="text-slate-400 text-xs mt-0.5">
              Delta between current and strategic target allocation
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition">
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-6 py-4">
          {isLoading && (
            <div className="text-slate-500 text-sm text-center py-12">Loading analysis…</div>
          )}

          {!isLoading && chartData.length > 0 && (
            <div className="mb-6">
              <h3 className="text-slate-300 text-sm font-medium mb-3">
                Allocation Delta (Current − Target) — top 20 by deviation
              </h3>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={chartData} margin={{ left: 0, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#94a3b8', fontSize: 10 }}
                    tickFormatter={s => s.length > 10 ? s.slice(0, 10) + '…' : s}
                    interval={0}
                    angle={-35}
                    textAnchor="end"
                    height={55}
                  />
                  <YAxis
                    tickFormatter={v => `${v}%`}
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                  />
                  <Tooltip
                    formatter={(v) => [`${v.toFixed(2)}%`, 'Delta']}
                    contentStyle={{ background: '#1e293b', border: '1px solid #475569', fontSize: 12 }}
                  />
                  <ReferenceLine y={0} stroke="#64748b" />
                  <Bar dataKey="delta" radius={[3, 3, 0, 0]}>
                    {chartData.map((entry, i) => (
                      <Cell key={i} fill={ACTION_COLOR[entry.action] || '#64748b'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Table */}
          {!isLoading && items?.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-700">
                    {['Symbol', 'Name', 'Current %', 'Target %', 'Delta', 'Action', 'Note'].map(h => (
                      <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, i) => (
                    <tr key={i} className="border-b border-slate-700/40 hover:bg-slate-700/20">
                      <td className="px-3 py-2 font-semibold text-white">{item.symbol}</td>
                      <td className="px-3 py-2 text-slate-400 max-w-[140px] truncate" title={item.name}>{item.name}</td>
                      <td className="px-3 py-2 text-slate-300">{item.current_weight.toFixed(1)}%</td>
                      <td className="px-3 py-2 text-slate-300">{item.target_weight.toFixed(1)}%</td>
                      <td className={`px-3 py-2 font-medium ${item.delta_pct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {fmtPct(item.delta_pct)}
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-1">
                          <ActionIcon action={item.action} />
                          <span style={{ color: ACTION_COLOR[item.action] }} className="font-semibold">
                            {item.action}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-500 max-w-[200px] truncate" title={item.reasoning}>
                        {item.reasoning}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-700 shrink-0 flex justify-end">
          <button onClick={onClose}
            className="bg-slate-700 hover:bg-slate-600 text-white text-sm px-6 py-2 rounded-lg transition">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

