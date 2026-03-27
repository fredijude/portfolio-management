import { useState } from 'react';
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from 'recharts';

const COLORS = [
  '#10b981','#3b82f6','#f59e0b','#8b5cf6','#ef4444',
  '#06b6d4','#84cc16','#f97316','#ec4899','#6366f1',
  '#14b8a6','#a78bfa',
];

const fmtL = (v) => `₹${(v / 100000).toFixed(1)}L`;

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-slate-900 border border-slate-600 rounded-lg p-3 text-xs shadow-xl">
      <div className="font-semibold text-white mb-1">{d.sector || d.asset_class || d.asset_type}</div>
      <div className="text-slate-300">Current: {fmtL(d.current)}</div>
      <div className="text-slate-300">Weight: {d.weight_pct?.toFixed(1)}%</div>
      <div className={d.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
        P&L: {d.pnl >= 0 ? '+' : ''}{fmtL(d.pnl)}
      </div>
      <div className="text-slate-500 mt-1 italic">Click to filter table</div>
    </div>
  );
}

/**
 * SectorPieChart
 * @param {object[]} data          - Array with { sector|asset_type, current, invested, pnl, weight_pct }
 * @param {string}   chartKey      - Field used as the slice key: 'sector' | 'asset_type'
 * @param {object}   selectedSlice - { label, field } currently selected slice, or null
 * @param {function} onSliceClick  - called with { label, field } or null (toggle-off)
 * @param {function} onSliceHover  - called with { label, field } on enter, null on leave
 */
export function SectorPieChart({ data, chartKey = 'sector', selectedSlice, onSliceClick, onSliceHover }) {
  const [activeIndex, setActiveIndex] = useState(null);

  if (!data?.length) return <div className="text-slate-500 text-sm p-4">No data</div>;

  const hasSelection = selectedSlice !== null && selectedSlice !== undefined;

  return (
    <ResponsiveContainer width="100%" height={280}>
      <PieChart>
        <Pie
          data={data}
          dataKey="current"
          nameKey={chartKey}
          cx="50%"
          cy="50%"
          outerRadius={100}
          innerRadius={55}
          paddingAngle={2}
          isAnimationActive={false}
          style={{ cursor: 'pointer' }}
          label={(props) => {
            const name = (props[chartKey] || '').split('/')[0];
            return props.weight_pct > 4 ? `${name} ${props.weight_pct.toFixed(0)}%` : '';
          }}
          labelLine={false}
          onMouseEnter={(entryData, index) => {
            setActiveIndex(index);
            onSliceHover?.({ label: entryData[chartKey], field: chartKey });
          }}
          onMouseLeave={() => {
            setActiveIndex(null);
            onSliceHover?.(null);
          }}
          onClick={(entryData) => {
            const label = entryData[chartKey];
            if (selectedSlice?.label === label && selectedSlice?.field === chartKey) {
              onSliceClick?.(null);   // toggle off
            } else {
              onSliceClick?.({ label, field: chartKey });
            }
          }}
        >
          {data.map((entry, i) => {
            const isSelected = hasSelection && selectedSlice.label === entry[chartKey];
            const isHovered  = activeIndex === i;
            return (
              <Cell
                key={i}
                fill={COLORS[i % COLORS.length]}
                stroke={isSelected ? '#ffffff' : isHovered ? '#94a3b8' : 'transparent'}
                strokeWidth={isSelected ? 2.5 : isHovered ? 1 : 0}
                opacity={hasSelection && !isSelected ? 0.35 : 1}
              />
            );
          })}
        </Pie>
        <Tooltip content={<CustomTooltip />} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function SectorBarChart({ data }) {
  if (!data?.length) return null;
  const top = [...data].sort((a, b) => b.current - a.current).slice(0, 10);
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={top} layout="vertical" margin={{ left: 10, right: 30 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
        <XAxis type="number" tickFormatter={fmtL} tick={{ fill: '#94a3b8', fontSize: 11 }} />
        <YAxis
          type="category"
          dataKey="sector"
          width={110}
          tick={{ fill: '#94a3b8', fontSize: 11 }}
          tickFormatter={s => s.length > 14 ? s.slice(0, 14) + '…' : s}
        />
        <Tooltip
          formatter={(v) => fmtL(v)}
          contentStyle={{ background: '#1e293b', border: '1px solid #475569', fontSize: 12 }}
        />
        <Bar dataKey="invested" name="Invested" fill="#3b82f6" radius={[0, 3, 3, 0]} />
        <Bar dataKey="current" name="Current" fill="#10b981" radius={[0, 3, 3, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

