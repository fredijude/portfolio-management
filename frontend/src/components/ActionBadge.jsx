const CONFIG = {
  BUY:       { bg: 'bg-emerald-900/60', text: 'text-emerald-300', border: 'border-emerald-600', dot: 'bg-emerald-400' },
  SELL:      { bg: 'bg-red-900/60',     text: 'text-red-300',     border: 'border-red-600',     dot: 'bg-red-400'     },
  HOLD:      { bg: 'bg-blue-900/60',    text: 'text-blue-300',    border: 'border-blue-600',    dot: 'bg-blue-400'    },
  REBALANCE: { bg: 'bg-amber-900/60',   text: 'text-amber-300',   border: 'border-amber-600',   dot: 'bg-amber-400'   },
};

export default function ActionBadge({ action, confidence }) {
  const c = CONFIG[action] || CONFIG.HOLD;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${c.bg} ${c.text} ${c.border}`}
      title={confidence ? `Confidence: ${confidence}%` : undefined}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot}`} />
      {action}
      {confidence !== undefined && (
        <span className="opacity-70 font-normal ml-0.5">{confidence}%</span>
      )}
    </span>
  );
}

