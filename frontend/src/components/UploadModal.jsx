import { useState, useRef } from 'react';
import { Upload, X, FileText, AlertCircle, BookOpen, Database } from 'lucide-react';
import { api } from '../services/api';
import toast from 'react-hot-toast';

// ── Reusable drop-zone ────────────────────────────────────────────────────────
function DropZone({ file, onFile, hint, inputRef }) {
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e) => {
    e.preventDefault(); setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f?.name.endsWith('.csv')) onFile(f);
  };

  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`border-2 border-dashed rounded-xl p-7 text-center cursor-pointer transition
        ${dragging ? 'border-blue-400 bg-blue-900/20' : 'border-slate-600 hover:border-slate-500'}
        ${file ? 'border-emerald-600 bg-emerald-900/10' : ''}`}
    >
      <input ref={inputRef} type="file" accept=".csv" onChange={e => onFile(e.target.files[0])} className="hidden" />
      {file ? (
        <div className="flex items-center justify-center gap-3 text-emerald-400">
          <FileText size={22} />
          <div className="text-left">
            <div className="font-medium text-sm">{file.name}</div>
            <div className="text-xs text-slate-400">{(file.size / 1024).toFixed(1)} KB</div>
          </div>
        </div>
      ) : (
        <div className="text-slate-500">
          <Upload size={26} className="mx-auto mb-2" />
          <div className="text-sm">Drop CSV here or <span className="text-blue-400">browse</span></div>
          <div className="text-xs mt-1 text-slate-600">{hint}</div>
        </div>
      )}
    </div>
  );
}

// ── Main modal ────────────────────────────────────────────────────────────────
export default function UploadModal({ onClose, onSuccess }) {
  const [tab, setTab] = useState('tradebook');            // 'tradebook' | 'holdings'
  const [holdingsMode, setHoldingsMode] = useState('fresh'); // 'fresh' | 'rebalance'

  const [tbFile, setTbFile] = useState(null);
  const [hFile, setHFile] = useState(null);
  const [replace, setReplace] = useState(false);
  const [portfolioName, setPortfolioName] = useState('My Portfolio');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const tbRef = useRef();
  const hRef  = useRef();

  const clearError = () => setError('');

  // ── Tradebook submit ────────────────────────────────────────────────────────
  const handleTradebook = async () => {
    if (!tbFile) { setError('Please select a CSV file.'); return; }
    setLoading(true); clearError();
    try {
      const r = await api.uploadTradebook(tbFile, replace);
      toast.success(`${r.transactions_inserted ?? 0} transactions imported · ${r.holdings_reconstructed ?? 0} holdings rebuilt`);
      onSuccess(); onClose();
    } catch (err) {
      const msg = err?.response?.data?.detail || err.message || 'Upload failed';
      setError(msg); toast.error(msg);
    } finally { setLoading(false); }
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

  // ── Holdings CSV submit ─────────────────────────────────────────────────────
  const handleHoldings = async () => {
    if (!hFile) { setError('Please select a CSV file.'); return; }
    setLoading(true); clearError();
    try {
      let r;
      if (holdingsMode === 'fresh') {
        r = await api.uploadFresh(hFile, portfolioName);
        toast.success(`Loaded ${r.holdings_count ?? '?'} holdings`);
      } else {
        r = await api.uploadRebalance(hFile);
        toast.success(`Updated ${r.holdings_count ?? '?'} holdings`);
      }
      onSuccess(); onClose();
    } catch (err) {
      const msg = err?.response?.data?.detail || err.message || 'Upload failed';
      setError(msg); toast.error(msg);
    } finally { setLoading(false); }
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
              file={tbFile}
              onFile={f => { setTbFile(f); clearError(); }}
              hint="Zerodha Tradebook · Groww MF Orders"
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

            {error && (
              <div className="flex items-start gap-2 text-red-400 text-xs bg-red-900/20 rounded-lg px-3 py-2">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              onClick={handleTradebook}
              disabled={loading || !tbFile}
              className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm py-2.5 rounded-xl transition font-medium"
            >
              {loading ? 'Importing…' : '↑ Import Transactions & Rebuild Holdings'}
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
              file={hFile}
              onFile={f => { setHFile(f); clearError(); }}
              hint="Tickertape · Kite MF · Groww"
              inputRef={hRef}
            />

            {error && (
              <div className="flex items-start gap-2 text-red-400 text-xs bg-red-900/20 rounded-lg px-3 py-2">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              onClick={handleHoldings}
              disabled={loading || !hFile}
              className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm py-2.5 rounded-xl transition font-medium"
            >
              {loading ? 'Uploading…' : holdingsMode === 'fresh' ? '↑ Upload & Replace Portfolio' : '↑ Upload & Merge Holdings'}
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

