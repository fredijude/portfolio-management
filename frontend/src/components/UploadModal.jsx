import { useState, useRef, useEffect } from 'react';
import { Upload, X, FileText, AlertCircle, ChevronRight, ShieldCheck, BarChart2 } from 'lucide-react';
import { api } from '../services/api';
import toast from 'react-hot-toast';

/** Generate a short random job ID */
const makeJobId = () => Math.random().toString(36).slice(2, 10);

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
  const [tbMode,  setTbMode]  = useState('fresh');   // 'fresh' | 'append' | 'clear'
  const [portfolioName, setPortfolioName] = useState('My Portfolio');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState('');        // per-file status message
  const [jobProgress, setJobProgress] = useState(null); // {pct, message} from SSE
  const [error, setError] = useState('');

  const tbRef  = useRef();
  const hRef   = useRef();
  const sseRef = useRef(null); // holds the active EventSource

  // Clean up SSE on unmount
  useEffect(() => () => sseRef.current?.close(), []);

  const clearError = () => setError('');

  const addTbFiles = (incoming) =>
    setTbFiles(prev => [...prev, ...dedup(prev, incoming)]);
  const removeTbFile = (i) =>
    setTbFiles(prev => prev.filter((_, idx) => idx !== i));

  const addHFiles = (incoming) =>
    setHFiles(prev => [...prev, ...dedup(prev, incoming)]);
  const removeHFile = (i) =>
    setHFiles(prev => prev.filter((_, idx) => idx !== i));

  // ── Helper: open an SSE progress stream for a job_id ──────────────────────
  const openProgressStream = (jobId) => {
    sseRef.current?.close();
    const es = new EventSource(api.uploadProgressUrl(jobId));
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        setJobProgress({ pct: data.pct, message: data.message });
        if (data.done) { es.close(); sseRef.current = null; }
      } catch (_) { /* ignore malformed events */ }
    };
    es.onerror = () => { es.close(); sseRef.current = null; };
    sseRef.current = es;
  };

  // ── Tradebook submit — sequential loop ─────────────────────────────────────
  const handleTradebook = async () => {
    if (!tbFiles.length) { setError('Please select at least one CSV file.'); return; }
    setLoading(true); setJobProgress(null); clearError();
    let totalTx = 0, totalHoldings = 0, failed = [];
    try {
      for (let i = 0; i < tbFiles.length; i++) {
        const f = tbFiles[i];
        setProgress(`Uploading ${i + 1} / ${tbFiles.length}: ${f.name}…`);
        setJobProgress(null);

        // Generate a unique job_id per file and open SSE stream BEFORE posting
        const jobId = makeJobId();
        openProgressStream(jobId);

        try {
          // Fresh mode: first file wipes existing transactions; Append: never replace
          const form = new FormData();
          form.append('file', f);
          form.append('replace', tbMode === 'fresh' && i === 0 ? 'true' : 'false');
          form.append('job_id', jobId);
          const r = await fetch('/upload/tradebook', { method: 'POST', body: form })
            .then(res => { if (!res.ok) throw new Error(res.statusText); return res.json(); });
          totalTx       += r.transactions_inserted ?? 0;
          totalHoldings  = r.holdings_reconstructed ?? totalHoldings;
        } catch (err) {
          sseRef.current?.close(); sseRef.current = null;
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
    } finally {
      setLoading(false);
      setProgress('');
      setJobProgress(null);
      sseRef.current?.close();
      sseRef.current = null;
    }
  };

  // ── Clear all transactions + holdings ───────────────────────────────────────
  const handleClearAll = async () => {
    setLoading(true); clearError();
    try {
      const r = await api.clearTradebookData();
      toast.success(`Cleared ${r.transactions_deleted} transactions & ${r.holdings_deleted} holdings`);
      onSuccess(); onClose();
    } catch (err) {
      const msg = err?.response?.data?.detail || err.message || 'Clear failed';
      setError(msg); toast.error(msg);
    } finally { setLoading(false); }
  };

  // ── Rebuild from stored transactions (no file needed) ───────────────────────
  const handleRebuild = async () => {
    setLoading(true); setJobProgress(null); clearError();
    const jobId = makeJobId();
    openProgressStream(jobId);
    try {
      const r = await fetch(`/upload/reconstruct?full=false&job_id=${jobId}`, { method: 'POST' })
        .then(res => { if (!res.ok) throw new Error(res.statusText); return res.json(); });
      toast.success(`Rebuilt ${r.holdings_rebuilt ?? 0} holdings from stored transactions`);
      onSuccess(); onClose();
    } catch (err) {
      const msg = err.message || 'Rebuild failed';
      setError(msg); toast.error(msg);
    } finally {
      setLoading(false);
      setJobProgress(null);
      sseRef.current?.close();
      sseRef.current = null;
    }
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-slate-800 border border-slate-700 rounded-2xl w-full max-w-lg mx-4 shadow-2xl overflow-hidden">

        {/* ── Header ── */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-slate-700">
          <div>
            <h2 className="text-white font-semibold text-lg leading-tight">Import Portfolio Data</h2>
            <p className="text-slate-500 text-xs mt-0.5">Start with your current holdings, then add trade history for returns</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition">
            <X size={20} />
          </button>
        </div>

        {/* ── Step indicator ── */}
        <div className="px-6 py-3 bg-slate-900/60 border-b border-slate-700/50 flex items-center justify-center gap-3 text-[11px]">
          <span className={`flex items-center gap-1.5 font-medium ${tab === 'holdings' ? 'text-emerald-400' : 'text-slate-500'}`}>
            <ShieldCheck size={11} />
            Step 1 · Current Holdings
          </span>
          <ChevronRight size={10} className="text-slate-600" />
          <span className={`flex items-center gap-1.5 font-medium ${tab === 'tradebook' ? 'text-blue-400' : 'text-slate-500'}`}>
            <BarChart2 size={11} />
            Step 2 · Trade History
          </span>
        </div>

        {/* ── Tab bar ── */}
        <div className="flex border-b border-slate-700">
          {[
            { id: 'holdings',  step: '① ', label: 'Current Holdings', active: 'emerald' },
            { id: 'tradebook', step: '② ', label: 'Trade History',     active: 'blue' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => { setTab(t.id); clearError(); }}
              className={`flex-1 py-2.5 px-3 text-sm font-medium transition border-b-2 -mb-px text-left
                ${tab === t.id
                  ? t.active === 'emerald'
                    ? 'text-emerald-400 border-emerald-500 bg-emerald-950/20'
                    : 'text-blue-400 border-blue-500 bg-blue-950/20'
                  : 'text-slate-400 border-transparent hover:text-slate-200'}`}
            >
              <span className="text-xs opacity-60">{t.step}</span>{t.label}
            </button>
          ))}
        </div>

        <div className="px-6 py-5 space-y-4">

          {/* ══ HOLDINGS TAB — Step 1 ══════════════════════════════════════════ */}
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
                      ? 'bg-emerald-900/50 text-emerald-200 ring-1 ring-emerald-700/50'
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

            <div className="text-xs text-slate-500 bg-emerald-950/20 border border-emerald-900/30 rounded-lg px-3 py-2.5 space-y-1">
              <p className="text-emerald-400 font-medium text-[11px]">⬡ Sets your current quantities, average cost &amp; prices</p>
              <p>{holdingsMode === 'fresh'
                ? 'Upload a CSV from Tickertape, Kite MF, or Groww. This replaces your current portfolio — do this first before importing trade history.'
                : 'Merges new positions into your existing portfolio. Accepts Tickertape, Kite MF, or Groww CSV exports.'}</p>
            </div>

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
              className="w-full bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-sm py-2.5 rounded-xl transition font-medium"
            >
              {loading
                ? progress || 'Uploading…'
                : holdingsMode === 'fresh'
                  ? `↑ Upload Holdings — Replace Portfolio${hFiles.length > 1 ? ` (${hFiles.length} files)` : ''}`
                  : `↑ Upload Holdings — Merge${hFiles.length > 1 ? ` (${hFiles.length} files)` : ''}`}
            </button>

            <p className="text-[10px] text-slate-600 text-center">Upload your current holdings first, then go to Step ② to add trade history for returns &amp; XIRR</p>
          </>)}

          {/* ══ TRADEBOOK TAB — Step 2 ══════════════════════════════════════════ */}
          {tab === 'tradebook' && (<>

            {/* Fresh / Append / Clear sub-toggle */}
            <div className="flex bg-slate-900 rounded-xl p-1 gap-1">
              {[
                { id: 'fresh',  label: '✦ Fresh Import',   sub: 'Replaces all transactions' },
                { id: 'append', label: '➕ Append',          sub: 'Merges into existing' },
                { id: 'clear',  label: '🗑 Clear All',       sub: 'Wipes everything' },
              ].map(m => (
                <button
                  key={m.id}
                  onClick={() => { setTbMode(m.id); clearError(); }}
                  className={`flex-1 rounded-lg py-2 px-3 text-left transition
                    ${tbMode === m.id
                      ? m.id === 'clear'
                        ? 'bg-red-900/60 text-red-300'
                        : 'bg-slate-700 text-white'
                      : 'text-slate-500 hover:text-slate-300'}`}
                >
                  <div className="text-xs font-medium">{m.label}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{m.sub}</div>
                </button>
              ))}
            </div>

            {/* Mode description info box */}
            <div className="text-xs text-slate-500 bg-blue-950/20 border border-blue-900/30 rounded-lg px-3 py-2.5 space-y-1">
              <p className="text-blue-400 font-medium text-[11px]">◈ Used to calculate returns, XIRR &amp; P&amp;L history</p>
              <p>{tbMode === 'fresh'
                ? 'Replaces your existing trade history. Your holdings quantities and costs stay unchanged — only returns are recalculated.'
                : tbMode === 'append'
                  ? 'Adds new trades to your existing history. Duplicates are skipped automatically.'
                  : 'Permanently deletes all transactions and holdings. Use this to start completely fresh.'}</p>
            </div>

            {/* Drop zone — hidden in clear mode */}
            {tbMode !== 'clear' && (
              <DropZone
                files={tbFiles}
                onAddFiles={f => { addTbFiles(f); clearError(); }}
                onRemoveFile={removeTbFile}
                hint="Zerodha Tradebook · Groww MF Orders — select multiple"
                inputRef={tbRef}
              />
            )}

            {/* Clear-mode warning banner */}
            {tbMode === 'clear' && (
              <div className="flex items-start gap-2 text-amber-400 text-xs bg-amber-900/20 border border-amber-800/40 rounded-lg px-3 py-2.5">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>This will permanently delete <strong>all transactions and holdings</strong> for the active portfolio. This cannot be undone.</span>
              </div>
            )}

            {/* Per-file text progress */}
            {progress && !jobProgress && (
              <div className="text-xs text-blue-400 bg-blue-900/20 rounded-lg px-3 py-2">{progress}</div>
            )}

            {/* SSE progress bar — shown while reconstruction is running */}
            {jobProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400 truncate">{jobProgress.message}</span>
                  <span className="text-blue-400 font-medium ml-2 shrink-0">{jobProgress.pct}%</span>
                </div>
                <div className="w-full bg-slate-700 rounded-full h-2 overflow-hidden">
                  <div
                    className="h-2 rounded-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all duration-300 ease-out"
                    style={{ width: `${jobProgress.pct}%` }}
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 text-red-400 text-xs bg-red-900/20 rounded-lg px-3 py-2">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Primary action button */}
            {tbMode === 'clear' ? (
              <button
                onClick={handleClearAll}
                disabled={loading}
                className="w-full bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm py-2.5 rounded-xl transition font-medium"
              >
                {loading ? 'Clearing…' : '🗑 Clear All Transactions & Holdings'}
              </button>
            ) : (
              <button
                onClick={handleTradebook}
                disabled={loading || !tbFiles.length}
                className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm py-2.5 rounded-xl transition font-medium"
              >
                {loading
                  ? progress || 'Importing…'
                  : tbMode === 'fresh'
                    ? `↑ Import & Replace${tbFiles.length > 1 ? ` (${tbFiles.length} files)` : ''}`
                    : `↑ Append${tbFiles.length > 1 ? ` (${tbFiles.length} files)` : ' Transactions'} & Rebuild`}
              </button>
            )}

            {tbMode !== 'clear' && (<>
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
                {loading ? 'Rebuilding…' : '🔄 Recompute Returns from Stored Transactions'}
              </button>
            </>)}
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

