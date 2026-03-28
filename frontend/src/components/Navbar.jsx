import { TrendingUp, RefreshCw } from 'lucide-react';

export default function Navbar({ onUpload, onRebalance, onGenerate, generating }) {
  return (
    <nav className="bg-slate-900 border-b border-slate-700 px-6 py-3 flex items-center justify-between sticky top-0 z-50">
      <div className="flex items-center gap-3">
        <TrendingUp className="text-emerald-400" size={24} />
        <span className="text-white font-bold text-lg tracking-tight">
          Portfolio AI Dashboard
        </span>
        <span className="text-slate-400 text-xs bg-slate-800 px-2 py-0.5 rounded-full">
          Live
        </span>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={() => onUpload('fresh')}
          className="bg-slate-700 hover:bg-slate-600 text-white text-sm px-4 py-1.5 rounded-lg transition"
        >
          ＋ Fresh Upload
        </button>
        <button
          onClick={() => onUpload('rebalance')}
          className="bg-slate-700 hover:bg-slate-600 text-white text-sm px-4 py-1.5 rounded-lg transition"
        >
          ↺ Rebalance Upload
        </button>
        <button
          onClick={() => onUpload('tradebook')}
          className="bg-blue-800 hover:bg-blue-700 text-blue-200 hover:text-white text-sm px-4 py-1.5 rounded-lg transition border border-blue-700/60 hover:border-blue-500"
          title="Upload Zerodha Tradebook or Groww MF Orders for actual XIRR calculation"
        >
          📊 Upload Tradebook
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

