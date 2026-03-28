import { useState, useRef } from 'react';
import { Upload, X, FileText, AlertCircle } from 'lucide-react';
import { api } from '../services/api';
import toast from 'react-hot-toast';

export default function UploadModal({ mode, onClose, onSuccess }) {
  const [file, setFile] = useState(null);
  const [name, setName] = useState('My Portfolio');
  const [replace, setReplace] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef();

  const isFresh = mode === 'fresh';
  const isTradebook = mode === 'tradebook';

  const title = isFresh ? 'Upload New Portfolio'
    : isTradebook ? '📊 Upload Tradebook / MF Orders'
    : 'Upload Rebalance Data';

  const hint = isFresh
    ? 'Replaces the current portfolio. Accepts Tickertape, Kite MF, or Groww CSV exports.'
    : isTradebook
    ? 'Zerodha Kite Tradebook or Groww MF Orders CSV. Enables actual XIRR calculation.'
    : 'Updates existing holdings. Accepts Tickertape, Kite MF, or Groww CSV exports.';

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f && f.name.endsWith('.csv')) { setFile(f); setError(''); }
    else setError('Please drop a .csv file.');
  };

  const handleFile = (e) => {
    const f = e.target.files[0];
    if (f) { setFile(f); setError(''); }
  };

  const handleSubmit = async () => {
    if (!file) { setError('Please select a CSV file.'); return; }
    setLoading(true);
    setError('');
    try {
      let result;
      if (isFresh) {
        result = await api.uploadFresh(file, name);
        toast.success(`Loaded ${result.holdings_count ?? '?'} holdings`);
      } else if (isTradebook) {
        result = await api.uploadTradebook(file, replace);
        toast.success(
          `Stored ${result.transactions_inserted ?? 0} transactions · Rebuilt ${result.holdings_reconstructed ?? 0} holdings`
        );
      } else {
        result = await api.uploadRebalance(file);
        toast.success(`Updated ${result.holdings_count ?? '?'} holdings`);
      }
      onSuccess();
      onClose();
    } catch (err) {
      const msg = err?.response?.data?.detail || err.message || 'Upload failed';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-slate-800 border border-slate-700 rounded-2xl w-full max-w-md mx-4 p-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-white font-semibold text-lg">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition">
            <X size={20} />
          </button>
        </div>

        <p className="text-slate-400 text-sm mb-5">{hint}</p>

        {/* Portfolio name (fresh only) */}
        {isFresh && (
          <div className="mb-4">
            <label className="block text-slate-400 text-xs mb-1">Portfolio Name</label>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full bg-slate-700 text-white text-sm rounded-lg px-3 py-2 outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>
        )}

        {/* Drop zone */}
        <div
          onClick={() => inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition mb-4
            ${dragging ? 'border-emerald-400 bg-emerald-900/20' : 'border-slate-600 hover:border-slate-500'}
            ${file ? 'border-emerald-600 bg-emerald-900/10' : ''}`}
        >
          <input ref={inputRef} type="file" accept=".csv" onChange={handleFile} className="hidden" />
          {file ? (
            <div className="flex items-center justify-center gap-3 text-emerald-400">
              <FileText size={24} />
              <div className="text-left">
                <div className="font-medium text-sm">{file.name}</div>
                <div className="text-xs text-slate-400">{(file.size / 1024).toFixed(1)} KB</div>
              </div>
            </div>
          ) : (
            <div className="text-slate-500">
              <Upload size={28} className="mx-auto mb-2" />
              <div className="text-sm">Drop CSV here or <span className="text-emerald-400">browse</span></div>
              <div className="text-xs mt-1">
                {isTradebook ? 'Zerodha Tradebook · Groww MF Orders' : 'Tickertape · Kite MF · Groww'}
              </div>
            </div>
          )}
        </div>

        {/* Tradebook options */}
        {isTradebook && (
          <label className="flex items-center gap-2 text-sm text-slate-300 mb-4 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={replace}
              onChange={e => setReplace(e.target.checked)}
              className="accent-amber-500"
            />
            Replace existing transactions (re-import from scratch)
          </label>
        )}

        {/* Error */}
        {error && (
          <div className="flex items-start gap-2 text-red-400 text-sm bg-red-900/20 rounded-lg px-3 py-2 mb-4">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Reconstruct shortcut (tradebook mode only — no file needed) */}
        {isTradebook && (
          <button
            onClick={async () => {
              setLoading(true); setError('');
              try {
                const r = await api.reconstructFromTransactions(false);
                toast.success(`Rebuilt ${r.holdings_rebuilt ?? 0} holdings from stored transactions`);
                onSuccess(); onClose();
              } catch (err) {
                const msg = err?.response?.data?.detail || err.message || 'Reconstruct failed';
                setError(msg); toast.error(msg);
              } finally { setLoading(false); }
            }}
            disabled={loading}
            className="w-full mb-3 bg-violet-700 hover:bg-violet-600 disabled:opacity-50 text-white text-sm py-2 rounded-lg transition font-medium"
          >
            {loading ? 'Rebuilding…' : '🔄 Rebuild Holdings from Stored Transactions'}
          </button>
        )}

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 bg-slate-700 hover:bg-slate-600 text-white text-sm py-2 rounded-lg transition"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={loading || !file}
            className="flex-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm py-2 rounded-lg transition font-medium"
          >
            {loading ? 'Uploading…' : isFresh ? 'Upload & Replace' : isTradebook ? 'Import Transactions' : 'Upload & Merge'}
          </button>
        </div>
      </div>
    </div>
  );
}

