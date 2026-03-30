import { Cpu, RefreshCw } from 'lucide-react';

export default function Navbar({ onUpload, onRebalance, onGenerate, generating, hasHoldings, hasTradebook }) {
  return (
    <nav className="bg-slate-900 border-b border-slate-700 px-6 py-3 flex items-center justify-between sticky top-0 z-50">
      <div className="flex items-center gap-3">
        <Cpu className="text-emerald-400" size={22} />
        <div className="flex flex-col leading-tight">
          <span className="text-white font-bold text-base tracking-tight">Portfolio AI Dashboard</span>
        </div>
        {/* Data source status pills */}
        <div className="hidden sm:flex items-center gap-1.5 ml-2">
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium border ${
            hasHoldings
              ? 'bg-emerald-950/60 text-emerald-400 border-emerald-800/50'
              : 'bg-slate-800 text-slate-600 border-slate-700'
          }`}>
            {hasHoldings ? '⬡ Holdings ✓' : '⬡ Holdings —'}
          </span>
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium border ${
            hasTradebook
              ? 'bg-blue-950/60 text-blue-400 border-blue-800/50'
              : 'bg-slate-800 text-slate-600 border-slate-700'
          }`}>
            {hasTradebook ? '◈ Tradebook ✓' : '◈ Tradebook —'}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={onUpload}
          className="bg-slate-700 hover:bg-slate-600 text-white text-sm px-4 py-1.5 rounded-lg transition border border-slate-600/50 hover:border-slate-400 flex items-center gap-1.5"
          title="Import Holdings or Tradebook CSV"
        >
          ↑ Import Data
        </button>
        <button
          onClick={onGenerate}
          disabled={generating}
          className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm px-4 py-1.5 rounded-lg transition flex items-center gap-2"
        >
          {generating && <RefreshCw size={14} className="animate-spin" />}
          {generating ? 'Generating…' : '✦ Get AI Insights'}
        </button>
        <button
          onClick={onRebalance}
          className="bg-violet-700 hover:bg-violet-600 text-white text-sm px-4 py-1.5 rounded-lg transition"
        >
          ⚖ Rebalance
        </button>
      </div>
    </nav>
  );
}

