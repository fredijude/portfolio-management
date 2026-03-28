import { useState, useRef } from 'react';
import { Upload, X, FileText, AlertCircle, BookOpen, Database } from 'lucide-react';
import { api } from '../services/api';
import toast from 'react-hot-toast';

// ── Helpers ───────────────────────────────────────────────────────────────────
const dedup = (existing, incoming) => {
  const keys = new Set(existing.map(f => `${f.name}:${f.size}`));
  return incoming.filter(f => !keys.has(`${f.name}:${f.size}`));
};

// ── Multi-file drop-zone ──────────────────────────────────────────────────────
function DropZone({ files, onAddFiles, onRemoveFile, hint, inputRef }) {
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e) => {
    e.preventDefault(); setDragging(false);
    const dropped = Array.from(e.dataTransfer.files).filter(f => f.name.endsWith('.csv'));
    if (dropped.length) onAddFiles(dropped);
  };

  const handleInput = (e) => {
    const chosen = Array.from(e.target.files);
    if (chosen.length) onAddFiles(chosen);
    e.target.value = '';          // reset so the same file can be re-picked
  };

  return (
    <div className="space-y-2">
      {/* Drop target */}
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition
          ${dragging ? 'border-blue-400 bg-blue-900/20' : 'border-slate-600 hover:border-slate-500'}`}
      >
        <input ref={inputRef} type="file" accept=".csv" multiple onChange={handleInput} className="hidden" />
        <Upload size={24} className="mx-auto mb-1.5 text-slate-500" />
        <div className="text-sm text-slate-400">
          Drop CSV files here or <span className="text-blue-400">browse</span>
        </div>
        <div className="text-xs mt-1 text-slate-600">{hint}</div>
      </div>

      {/* File list */}
      {files.length > 0 && (
        <div className="space-y-1">
          {files.map((f, i) => (
            <div key={i} className="flex items-center gap-2 bg-slate-900 rounded-lg px-3 py-2">
              <FileText size={13} className="text-emerald-400 shrink-0" />
              <span className="text-sm text-slate-200 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-slate-500 shrink-0">{(f.size / 1024).toFixed(1)} KB</span>
              <button
                onClick={e => { e.stopPropagation(); onRemoveFile(i); }}
                className="text-slate-600 hover:text-red-400 transition shrink-0"
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main modal ────────────────────────────────────────────────────────────────
export default function UploadModal({ onClose, onSuccess }) {
  const [tab, setTab] = useState('tradebook');
  const [holdingsMode, setHoldingsMode] = useState('fresh');

  const [tbFiles, setTbFiles] = useState([]);
  const [hFiles,  setHFiles]  = useState([]);
  const [replace, setReplace] = useState(false);
  const [portfolioName, setPortfolioName] = useState('My Portfolio');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState('');   // per-file status message
  const [error, setError] = useState('');

  const tbRef = useRef();
  const hRef  = useRef();

  const clearError = () => setError('');

  const addTbFiles = (incoming) =>
    setTbFiles(prev => [...prev, ...dedup(prev, incoming)]);
  const removeTbFile = (i) =>
    setTbFiles(prev => prev.filter((_, idx) => idx !== i));

  const addHFiles = (incoming) =>
    setHFiles(prev => [...prev, ...dedup(prev, incoming)]);
  const removeHFile = (i) =>
    setHFiles(prev => prev.filter((_, idx) => idx !== i));

  // ── Tradebook submit — sequential loop ─────────────────────────────────────
  const handleTradebook = async () => {
    if (!tbFiles.length) { setError('Please select at least one CSV file.'); return; }
    setLoading(true); clearError();
    let totalTx = 0, totalHoldings = 0, failed = [];
    try {
      for (let i = 0; i < tbFiles.length; i++) {
        const f = tbFiles[i];
        setProgress(`Uploading ${i + 1} / ${tbFiles.length}: ${f.name}…`);
        try {
          // replace=true only on the first file when the flag is set
          const r = await api.uploadTradebook(f, replace && i === 0);
          totalTx       += r.transactions_inserted ?? 0;
          totalHoldings  = r.holdings_reconstructed ?? totalHoldings;
        } catch (err) {
          failed.push(f.name);
        }
      }
      setProgress('');
      if (failed.length) {
        const msg = `Failed: ${failed.join(', ')}`;
        setError(msg); toast.error(msg);
      } else {
        toast.success(`${totalTx} transactions imported · ${totalHoldings} holdings rebuilt`);
        onSuccess(); onClose();
      }
    } finally { setLoading(false); setProgress(''); }
  };

  // ── Rebuild from stored transactions (no file needed) ───────────────────────
  const handleRebuild = async () => {
    setLoading(true); clearError();
    try {
      const r = await api.reconstructFromTransactions(false);
      toast.success(`Rebuilt ${r.holdings_rebuilt ?? 0} holdings from stored transactions`);
      onSuccess(); onClose();
    } catch (err) {
      const msg = err?.response?.data?.detail || err.message || 'Rebuild failed';
      setError(msg); toast.error(msg);
    } finally { setLoading(false); }
  };

  // ── Holdings CSV submit — sequential loop ───────────────────────────────────
  const handleHoldings = async () => {
    if (!hFiles.length) { setError('Please select at least one CSV file.'); return; }
    setLoading(true); clearError();
    let totalHoldings = 0, failed = [];
    try {
      for (let i = 0; i < hFiles.length; i++) {
        const f = hFiles[i];
        setProgress(`Uploading ${i + 1} / ${hFiles.length}: ${f.name}…`);
        try {
          // Fresh mode: first file replaces, rest merge; Rebalance: all merge
          let r;
          if (holdingsMode === 'fresh' && i === 0) {
            r = await api.uploadFresh(f, portfolioName);
          } else {
            r = await api.uploadRebalance(f);
          }
          totalHoldings = r.holdings_count ?? totalHoldings;
        } catch (err) {
          failed.push(f.name);
        }
      }
      setProgress('');
      if (failed.length) {
        const msg = `Failed: ${failed.join(', ')}`;
        setError(msg); toast.error(msg);
      } else {
        toast.success(`${totalHoldings} holdings loaded`);
        onSuccess(); onClose();
      }
    } finally { setLoading(false); setProgress(''); }
  };

  const TABS = [
    { id: 'tradebook', label: '📊 Tradebooks', icon: BookOpen },
    { id: 'holdings',  label: '📁 Holdings CSV', icon: Database },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-slate-800 border border-slate-700 rounded-2xl w-full max-w-lg mx-4 shadow-2xl overflow-hidden">

        {/* ── Header ── */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-slate-700">
          <div>
            <h2 className="text-white font-semibold text-lg leading-tight">Upload Data</h2>
            <p className="text-slate-500 text-xs mt-0.5">Tradebooks reconstruct your full portfolio automatically</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition">
            <X size={20} />
          </button>
        </div>

        {/* ── Tab bar ── */}
        <div className="flex border-b border-slate-700">
          {TABS.map(t => (
            <button
              key={t.id}
              onClick={() => { setTab(t.id); clearError(); }}
              className={`flex-1 py-3 text-sm font-medium transition border-b-2 -mb-px
                ${tab === t.id
                  ? 'text-blue-400 border-blue-500 bg-blue-950/30'
                  : 'text-slate-400 border-transparent hover:text-slate-200'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="px-6 py-5 space-y-4">

          {/* ══ TRADEBOOK TAB ══════════════════════════════════════════════════ */}
          {tab === 'tradebook' && (<>
            <p className="text-slate-400 text-xs leading-relaxed">
              Drop your <span className="text-slate-200">Zerodha Kite Tradebook</span> or{' '}
              <span className="text-slate-200">Groww MF Orders</span> CSV — the format is detected automatically.
              Holdings, quantities, average costs and XIRR are all reconstructed from the transaction ledger.
            </p>

            <DropZone
              files={tbFiles}
              onAddFiles={f => { addTbFiles(f); clearError(); }}
              onRemoveFile={removeTbFile}
              hint="Zerodha Tradebook · Groww MF Orders — select multiple"
              inputRef={tbRef}
            />

            <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={replace}
                onChange={e => setReplace(e.target.checked)}
                className="accent-amber-500"
              />
              Replace existing transactions (re-import from scratch)
            </label>

            {progress && (
              <div className="text-xs text-blue-400 bg-blue-900/20 rounded-lg px-3 py-2">{progress}</div>
            )}

            {error && (
              <div className="flex items-start gap-2 text-red-400 text-xs bg-red-900/20 rounded-lg px-3 py-2">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              onClick={handleTradebook}
              disabled={loading || !tbFiles.length}
              className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm py-2.5 rounded-xl transition font-medium"
            >
              {loading
                ? progress || 'Importing…'
                : `↑ Import ${tbFiles.length > 1 ? `${tbFiles.length} Files` : 'Transactions'} & Rebuild Holdings`}
            </button>

            <div className="relative flex items-center gap-3">
              <div className="flex-1 h-px bg-slate-700" />
              <span className="text-slate-600 text-xs">or, no file needed</span>
              <div className="flex-1 h-px bg-slate-700" />
            </div>

            <button
              onClick={handleRebuild}
              disabled={loading}
              className="w-full bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-200 text-sm py-2.5 rounded-xl transition"
            >
              {loading ? 'Rebuilding…' : '🔄 Rebuild Holdings from Stored Transactions'}
            </button>
          </>)}

          {/* ══ HOLDINGS CSV TAB ═══════════════════════════════════════════════ */}
          {tab === 'holdings' && (<>
            {/* Fresh / Rebalance sub-toggle */}
            <div className="flex bg-slate-900 rounded-xl p-1 gap-1">
              {[
                { id: 'fresh',     label: '✦ Fresh Upload',    sub: 'Replaces entire portfolio' },
                { id: 'rebalance', label: '↺ Rebalance Upload', sub: 'Merges into existing' },
              ].map(m => (
                <button
                  key={m.id}
                  onClick={() => { setHoldingsMode(m.id); clearError(); }}
                  className={`flex-1 rounded-lg py-2 px-3 text-left transition
                    ${holdingsMode === m.id
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-500 hover:text-slate-300'}`}
                >
                  <div className="text-xs font-medium">{m.label}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{m.sub}</div>
                </button>
              ))}
            </div>

            {holdingsMode === 'fresh' && (
              <div>
                <label className="block text-slate-400 text-xs mb-1">Portfolio Name</label>
                <input
                  value={portfolioName}
                  onChange={e => setPortfolioName(e.target.value)}
                  className="w-full bg-slate-700 text-white text-sm rounded-lg px-3 py-2 outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
            )}

            <p className="text-slate-500 text-xs">
              {holdingsMode === 'fresh'
                ? 'Accepts Tickertape, Kite MF, or Groww CSV exports. Replaces current portfolio.'
                : 'Merges new positions into the existing portfolio. Accepts Tickertape, Kite MF, or Groww CSV exports.'}
            </p>

            <DropZone
              files={hFiles}
              onAddFiles={f => { addHFiles(f); clearError(); }}
              onRemoveFile={removeHFile}
              hint="Tickertape · Kite MF · Groww — select multiple"
              inputRef={hRef}
            />

            {progress && (
              <div className="text-xs text-emerald-400 bg-emerald-900/20 rounded-lg px-3 py-2">{progress}</div>
            )}

            {error && (
              <div className="flex items-start gap-2 text-red-400 text-xs bg-red-900/20 rounded-lg px-3 py-2">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              onClick={handleHoldings}
              disabled={loading || !hFiles.length}
              className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm py-2.5 rounded-xl transition font-medium"
            >
              {loading
                ? progress || 'Uploading…'
                : holdingsMode === 'fresh'
                  ? `↑ Upload & Replace Portfolio${hFiles.length > 1 ? ` (${hFiles.length} files)` : ''}`
                  : `↑ Upload & Merge Holdings${hFiles.length > 1 ? ` (${hFiles.length} files)` : ''}`}
            </button>
          </>)}

        </div>

        {/* ── Footer cancel ── */}
        <div className="px-6 pb-5">
          <button
            onClick={onClose}
            className="w-full bg-slate-750 border border-slate-700 hover:bg-slate-700 text-slate-400 hover:text-white text-sm py-2 rounded-xl transition"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

