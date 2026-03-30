"""
CSV Upload router — supports fresh start and rebalancing mode.
"""
import asyncio
import io
import json
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from fastapi import APIRouter, UploadFile, File, Form, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from database import get_db
from models import Portfolio, Holding, PortfolioSnapshot, Transaction, CorporateAction
from schemas import UploadResponse
import services.csv_parser as _csv_parser
from services.csv_parser import parse_csv, parse_tradebook_csv, _calc_xirr


def _safe_float(v):
    """Return None if v is NaN/Inf/None; otherwise the float value."""
    if v is None:
        return None
    try:
        f = float(v)
        return None if (math.isnan(f) or math.isinf(f)) else f
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------------------
# NSE session — initialised once, reused across threads (read-only after init)
# ---------------------------------------------------------------------------
_nse_session = None
_nse_session_lock = threading.Lock()
_NSE_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.nseindia.com/",
}

# ---------------------------------------------------------------------------
# Progress tracking — keyed by job_id, consumed by SSE endpoint
# ---------------------------------------------------------------------------
_progress_store: dict = {}   # job_id → {"pct": int, "stage": str, "message": str, "done": bool}
_progress_lock = threading.Lock()




def _emit_progress(job_id, pct: int, stage: str, message: str, done: bool = False):
    """Update the progress store for *job_id*. No-op when job_id is None."""
    if not job_id:
        return
    with _progress_lock:
        _progress_store[job_id] = {
            "pct": pct,
            "stage": stage,
            "message": message,
            "done": done,
        }


# ---------------------------------------------------------------------------
# NSE industry → broad sector normalisation
# Keys are lowercase substrings; first match wins (order matters for specifics
# that must be checked before their broader parent, e.g. "auto ancillaries"
# before "auto").
# ---------------------------------------------------------------------------
_NSE_INDUSTRY_SECTOR_MAP = [
    # IT / Tech
    ("it - software",           "IT"),
    ("it - hardware",           "IT"),
    ("software",                "IT"),
    ("information technology",  "IT"),
    # Banking
    ("banks",                   "Banking"),
    ("bank",                    "Banking"),
    # NBFC / Finance (after banking so "bank" doesn't catch "finance")
    ("nbfc",                    "NBFC/Finance"),
    ("financial institution",   "NBFC/Finance"),
    ("investment",              "NBFC/Finance"),
    ("finance",                 "NBFC/Finance"),
    # Insurance
    ("insurance",               "Insurance"),
    # Pharma
    ("pharmaceuticals",         "Pharma"),
    ("biotechnology",           "Pharma"),
    ("pharma",                  "Pharma"),
    # Healthcare (hospitals, diagnostics)
    ("healthcare",              "Healthcare"),
    ("hospital",                "Healthcare"),
    ("medical",                 "Healthcare"),
    ("diagnostics",             "Healthcare"),
    # FMCG / Consumer Staples
    ("consumer non durables",   "FMCG/Consumer"),
    ("food & beverages",        "FMCG/Consumer"),
    ("food and beverages",      "FMCG/Consumer"),
    ("beverages",               "FMCG/Consumer"),
    ("cigarettes",              "FMCG/Consumer"),
    ("tobacco",                 "FMCG/Consumer"),
    ("personal care",           "FMCG/Consumer"),
    ("household products",      "FMCG/Consumer"),
    ("fmcg",                    "FMCG/Consumer"),
    # Consumer Discretionary
    ("consumer durables",       "Consumer Discretionary"),
    ("retailing",               "Consumer Discretionary"),
    ("retail",                  "Consumer Discretionary"),
    ("jewellery",               "Consumer Discretionary"),
    ("apparel",                 "Consumer Discretionary"),
    ("textile",                 "Consumer Discretionary"),
    # Auto Ancillary (before "auto" so it matches first)
    ("auto ancillar",           "Auto Ancillary"),
    # Auto
    ("automobiles",             "Auto"),
    ("two wheelers",            "Auto"),
    ("passenger cars",          "Auto"),
    ("commercial vehicles",     "Auto"),
    ("auto",                    "Auto"),
    # Renewables (before generic "power"/"energy")
    ("renewable",               "Renewables/Energy"),
    ("solar",                   "Renewables/Energy"),
    ("wind energy",             "Renewables/Energy"),
    # Oil & Gas / Energy
    ("oil & gas",               "Energy"),
    ("oil and gas",             "Energy"),
    ("petroleum",               "Energy"),
    ("power",                   "Energy"),
    ("energy",                  "Energy"),
    # Metals / Steel / Mining
    ("steel",                   "Steel/Metals"),
    ("metals",                  "Steel/Metals"),
    ("aluminium",               "Steel/Metals"),
    ("copper",                  "Steel/Metals"),
    ("mining",                  "Steel/Metals"),
    # Real Estate / Housing
    ("real estate",             "Real Estate"),
    ("housing",                 "Real Estate"),
    ("construction",            "Real Estate"),
    # Infrastructure / Cement / Capital Goods
    ("cement",                  "Infrastructure"),
    ("infrastructure",          "Infrastructure"),
    ("capital goods",           "Capital Goods"),
    ("engineering",             "Capital Goods"),
    ("industrial machinery",    "Capital Goods"),
    # Hotels / Hospitality
    ("hotels",                  "Hotels/Hospitality"),
    ("restaurants",             "Hotels/Hospitality"),
    ("tourism",                 "Hotels/Hospitality"),
    # Telecom
    ("telecom",                 "Telecom"),
    ("telecommunication",       "Telecom"),
    # Media / Entertainment
    ("media",                   "Media"),
    ("entertainment",           "Media"),
    ("broadcasting",            "Media"),
    # Chemicals / Agrochemicals
    ("fertilisers",             "Chemicals"),
    ("agrochemicals",           "Chemicals"),
    ("pesticides",              "Chemicals"),
    ("chemicals",               "Chemicals"),
    # Logistics / Transport
    ("logistics",               "Logistics"),
    ("shipping",                "Logistics"),
    ("transport",               "Logistics"),
    # Diversified / Conglomerate
    ("diversified",             "Diversified"),
    ("conglomerate",            "Diversified"),
]


def _normalize_nse_sector(industry) -> str:
    """Map a granular NSE industry string to a broad sector label.

    Uses ordered substring matching so that e.g. ``"Pharmaceuticals &
    Biotechnology"`` → ``"Pharma"`` and ``"Auto Ancillaries"`` → ``"Auto
    Ancillary"`` rather than just ``"Auto"``.  Returns ``None`` if the
    industry string is empty or unrecognised (caller should fall back to the
    static SECTOR_MAP or a generic label).
    """
    if not industry:
        return None
    lower = industry.lower().strip()
    for key, sector in _NSE_INDUSTRY_SECTOR_MAP:
        if key in lower:
            return sector
    return None


def _get_nse_session(force_refresh: bool = False):
    """Return a warmed-up requests.Session for NSE API calls.

    The session is initialised once (visiting the homepage to collect cookies)
    and then reused. Pass force_refresh=True to drop the cached session and
    build a fresh one (useful when the server returns 403/stale-cookie).
    Thread-safe via a lock during creation only.
    """
    global _nse_session
    if force_refresh:
        _nse_session = None
    if _nse_session is not None:
        return _nse_session
    with _nse_session_lock:
        if _nse_session is not None:          # double-checked locking
            return _nse_session
        try:
            import requests
            s = requests.Session()
            s.headers.update(_NSE_HEADERS)
            # Warm up: visit homepage so NSE sets the required cookies
            s.get("https://www.nseindia.com/", timeout=10)
            time.sleep(1.0)                    # let cookies settle
            # Second warm-up hit to a lighter page to refresh cookies further
            s.get("https://www.nseindia.com/market-data/live-equity-market", timeout=10)
            time.sleep(0.5)
            _nse_session = s
        except Exception:
            pass
    return _nse_session


def _fetch_nse_quote(symbol: str):
    """Hit the NSE equity quote API and return (ltp, prev_close, pchange, sector) or None.

    NSE distinguishes two price fields:
      - lastPrice : last tick in the continuous session (3:30 PM cut-off)
      - close     : official closing-auction price (3:40-4:00 PM call auction)

    After market hours the `close` field is set to the official closing price.
    This is the value shown by Tickertape, Zerodha, and Screener.
    During intraday (before the auction completes) `close` is 0 / null, so we
    fall back to `lastPrice`.

    The `sector` is extracted from `metadata.industry` in the NSE response
    (e.g. "IT - Software", "Banks", "Pharmaceuticals").  Returns None if the
    API call fails or the symbol is not found.
    """
    session = _get_nse_session()
    if session is None:
        return None
    try:
        url = f"https://www.nseindia.com/api/quote-equity?symbol={symbol}"
        r = session.get(url, timeout=8)
        if r.status_code != 200:
            return None
        data = r.json()
        pi = data.get("priceInfo", {})
        # Prefer official closing-auction price; fall back to last traded price
        official_close = _safe_float(pi.get("close"))
        last_price     = _safe_float(pi.get("lastPrice"))
        ltp = official_close if (official_close and official_close != 0) else last_price
        prev_close = _safe_float(pi.get("previousClose"))
        if ltp is None or prev_close is None or prev_close == 0:
            return None
        # Always recompute pChange from the chosen ltp so it is consistent
        pchange = _safe_float((ltp - prev_close) / prev_close * 100)
        # Extract sector / industry from NSE metadata and normalise to broad label
        metadata = data.get("metadata", {})
        raw_industry = metadata.get("industry") or None
        sector = _normalize_nse_sector(raw_industry)
        return ltp, prev_close, pchange, sector
    except Exception:
        return None





def _fetch_live_price(symbol: str, asset_type: str):
    """
    Fetch live LTP, daily_change, and daily_change_pct.

    Strategy (in order):
      1. NSE official API  — same source as Tickertape / Screener / Zerodha
      2. yfinance history(period='5d')  — fallback for BSE-only / InvIT instruments

    Returns a dict with ltp / daily_change / daily_change_pct, or None on failure.
    """
    if asset_type == "MF":
        return None  # MF NAVs not on NSE equity API

    # --- 1. Try NSE official API ---
    nse = _fetch_nse_quote(symbol)
    if nse is not None:
        ltp, prev_close, pchange, sector = nse
        daily_change = _safe_float(ltp - prev_close)
        daily_change_pct = pchange if pchange is not None else _safe_float(
            (ltp - prev_close) / prev_close * 100
        )
        return {"ltp": ltp, "daily_change": daily_change, "daily_change_pct": daily_change_pct, "sector": sector}

    # --- 2. Fallback: yfinance history (BSE-listed InvITs, SGBs, etc.) ---
    try:
        import yfinance as yf
    except ImportError:
        return None

    for suffix in [".NS", ".BO"]:
        try:
            ticker = yf.Ticker(symbol + suffix)
            hist = ticker.history(period="5d", auto_adjust=True)
            if hist.empty or len(hist) < 2:
                continue
            ltp = _safe_float(hist["Close"].iloc[-1])
            prev_close = _safe_float(hist["Close"].iloc[-2])
            if ltp is None or prev_close is None or prev_close == 0:
                continue
            daily_change = _safe_float(ltp - prev_close)
            daily_change_pct = _safe_float((ltp - prev_close) / prev_close * 100)
            return {"ltp": ltp, "daily_change": daily_change, "daily_change_pct": daily_change_pct}
        except Exception:
            continue
    return None

router = APIRouter(prefix="/upload", tags=["upload"])


def _upsert_holdings(db: Session, portfolio: Portfolio, parsed: list) -> int:
    """Insert or update holdings; returns count of processed rows.

    NOTE: portfolio_weight from the CSV is intentionally ignored here.
    Tickertape reports weight relative to the stocks/ETFs slice only, not the
    whole portfolio (which includes MF uploads).  We always recalculate from
    the global total via _recompute_all_weights() after every upload.
    """
    total_current = sum(h.get("current_value", 0) for h in parsed)
    total_invested = sum(h.get("invested_value", 0) for h in parsed)

    count = 0
    for row in parsed:
        symbol = row["symbol"]
        # Temporarily assign weight from batch total; _recompute_all_weights
        # will overwrite this with the true global total after the commit.
        row["portfolio_weight"] = (
            round(row["current_value"] / total_current * 100, 4) if total_current else 0.0
        )

        existing = (
            db.query(Holding)
            .filter(Holding.portfolio_id == portfolio.id, Holding.symbol == symbol)
            .first()
        )
        if existing:
            for k, v in row.items():
                setattr(existing, k, v)
        else:
            holding = Holding(portfolio_id=portfolio.id, **row)
            db.add(holding)
        count += 1

    # Save portfolio snapshot
    pnl = total_current - total_invested
    snap = PortfolioSnapshot(
        portfolio_id=portfolio.id,
        total_invested=total_invested,
        total_current=total_current,
        total_pnl=pnl,
        total_pnl_pct=(pnl / total_invested * 100) if total_invested else 0,
    )
    db.add(snap)
    db.commit()
    return count


def _recompute_all_weights(db: Session, portfolio: Portfolio) -> None:
    """Recompute portfolio_weight for every holding against the true global total.

    This must be called after every upload so that cross-file uploads (e.g.
    stocks via Tickertape + MFs via Kite) produce correct global percentages.
    """
    all_holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio.id).all()
    total_current = sum(h.current_value for h in all_holdings)
    for h in all_holdings:
        h.portfolio_weight = (
            round(h.current_value / total_current * 100, 4) if total_current else 0.0
        )
    db.commit()


def _compute_performance_from_transactions(
    db: Session, portfolio: Portfolio, job_id=None
) -> dict:
    """Compute XIRR / Absolute Return for each holding using the transaction ledger.

    This is a performance-only calculation — it ONLY updates the `xirr` column on
    existing Holding rows.  It never creates new holdings nor modifies quantity,
    avg_cost, or ltp (those come from the Holdings CSV upload, which is the source
    of truth for current position state).

    Algorithm per symbol:
      1. Find the matching Holding row — skip if none exists (tradebook-only symbols
         that were never imported via Holdings CSV are ignored).
      2. Collect only BUY cash flows (SELLs are intentionally excluded — they
         represent a separate realized-P&L event unrelated to the current open
         position.  Including them distorts the annualised rate for the shares
         the user is actually holding today).
             BUY  → negative amount (capital deployed / outflow)
      3. Append holding.current_value as a terminal positive cash flow dated today
         (represents the unrealised market value of the remaining open position).
         If current_value is 0 (fully exited or zero LTP) the terminal is omitted.
      4. Determine holding period via WAHP = Σ(buy_cost_i × days_i) / Σ(buy_cost_i).
           WAHP < 365 days  →  Absolute Return %
                               = (current_value − Σbuy_cost) / Σbuy_cost × 100
           WAHP ≥ 365 days  →  XIRR (Newton-Raphson over BUY cash flows + terminal);
                               falls back to Absolute Return if XIRR fails to converge.
      5. Store the result in holding.xirr (percentage, e.g. 15.3 for 15.3 %).

    Corner cases handled:
      • Symbol in tradebook but no Holdings row → skipped (Holdings CSV not yet uploaded).
      • Only SELL transactions, no BUY → skipped (can't compute cost basis).
      • Total buy cost ≤ 0 → skipped.
      • Fully exited position (current_value = 0) → terminal value omitted; absolute
        return computed purely from buy/sell cash flows.
      • XIRR non-convergence → falls back to Absolute Return.
      • Single cash flow (no sells, no current value) → result is None (not stored).

    Returns dict with count of updated holdings and list of symbols updated.
    """
    from collections import defaultdict
    from datetime import date as _date

    _emit_progress(job_id, 5, "loading", "Loading transactions from database…")

    all_txns = (
        db.query(Transaction)
        .filter(Transaction.portfolio_id == portfolio.id)
        .order_by(Transaction.trade_date)
        .all()
    )
    if not all_txns:
        _emit_progress(job_id, 100, "done", "No transactions found.", done=True)
        return {"updated": 0, "symbols": []}

    # ── Group by symbol ───────────────────────────────────────────────────────
    by_symbol: dict = defaultdict(list)
    for t in all_txns:
        by_symbol[t.symbol].append(t)

    # ── Corporate-action conversion (DB-driven, date-aware) ──────────────────
    # For each configured corporate action, inject synthetic transactions into the
    # target symbol's ledger so FIFO / XIRR correctly accounts for shares received
    # via mergers, splits, or bonus issues without a BUY entry in the tradebook.
    #
    # Rules per source transaction:
    #   • Only convert if trade_date < effective_date  (pre-action buys only)
    #   • converted_qty   = original_qty   × ratio
    #   • converted_price = original_price / ratio     (total cost is preserved)
    #   • converted_date  = effective_date             (when the conversion occurred)
    from types import SimpleNamespace as _NS
    corp_actions = db.query(CorporateAction).all()
    for _ca in corp_actions:
        _src, _tgt, _ratio = _ca.from_symbol, _ca.to_symbol, _ca.ratio
        _eff_date = _ca.effective_date
        if _src not in by_symbol:
            continue
        _converted = []
        for _t in by_symbol[_src]:
            if _t.trade_type not in ("BUY", "SELL"):
                continue
            if _t.trade_date >= _eff_date:
                # Transaction happened on/after the action date — not eligible
                continue
            _converted.append(_NS(
                trade_date=_eff_date,                          # conversion date for XIRR
                trade_type=_t.trade_type,
                price=round(_t.price / _ratio, 6),
                quantity=round(_t.quantity * _ratio, 6),
            ))
        if _converted:
            by_symbol[_tgt].extend(_converted)
            print(
                f"[CORP_ACTION] {_ca.action_type} {_src}→{_tgt} "
                f"(ratio={_ratio}, effective={_eff_date}): "
                f"injected {len(_converted)} synthetic txn(s)"
            )

    # ── Load existing holdings keyed by symbol ────────────────────────────────
    holdings_map = {
        h.symbol: h
        for h in db.query(Holding).filter(Holding.portfolio_id == portfolio.id).all()
    }

    today = _date.today()
    updated_symbols = []
    total_syms = len(by_symbol)
    _emit_progress(job_id, 10, "computing",
                   f"Computing performance for {total_syms} symbol(s)…")

    for idx, (symbol, txns) in enumerate(by_symbol.items()):
        pct = 10 + int((idx + 1) / total_syms * 85)
        _emit_progress(job_id, pct, "computing",
                       f"Performance: {idx + 1}/{total_syms} — {symbol}")

        holding = holdings_map.get(symbol)
        if holding is None:
            # No Holdings CSV row for this symbol — skip silently.
            # The user should upload a Holdings CSV first to create the row.
            continue

        # ── Deduplicate transactions in-memory before FIFO ────────────────────
        # Guard against stale DB duplicates (e.g. tradebook uploaded twice before
        # the per-upload dedup key included quantity).  Keep one copy of each
        # (date, type, price, qty) tuple per symbol.
        seen_txn_keys: set = set()
        deduped_txns = []
        for t in txns:
            tk = (str(t.trade_date), t.trade_type, t.price, t.quantity)
            if tk not in seen_txn_keys:
                seen_txn_keys.add(tk)
                deduped_txns.append(t)
        txns = deduped_txns

        # ── Separate BUY / SELL transactions ──────────────────────────────────
        buy_txns  = sorted([t for t in txns if t.trade_type == "BUY"],  key=lambda x: x.trade_date)
        sell_txns = sorted([t for t in txns if t.trade_type == "SELL"], key=lambda x: x.trade_date)

        if not buy_txns:
            # Only sell records — no cost basis to compute return against.
            continue

        current_value = holding.current_value or 0.0

        # ── FIFO lot matching — isolate the open (current) position ───────────
        # Match each SELL against the earliest BUY lots in date order.  Whatever
        # BUY quantity remains unmatched is the current open position.  This
        # eliminates all closed-trade history (including profitable quick trades)
        # so that XIRR only reflects the shares the user actually holds today.
        #
        # Each entry in `open_lots` is (trade_date, price_per_share, qty_remaining).
        open_lots = [[t.trade_date, t.price, t.quantity] for t in buy_txns]
        for sell in sell_txns:
            sell_qty_remaining = sell.quantity
            for lot in open_lots:
                if sell_qty_remaining <= 0:
                    break
                consumed = min(lot[2], sell_qty_remaining)
                lot[2] -= consumed
                sell_qty_remaining -= consumed
        # Discard fully consumed lots
        open_lots = [lot for lot in open_lots if lot[2] > 1e-6]

        if not open_lots:
            # All lots were matched by SELLs — position fully closed, nothing to compute.
            continue

        open_buy_cost = sum(qty * price for _, price, qty in open_lots)
        if open_buy_cost <= 0:
            continue

        open_lot_qty  = sum(qty for _, _, qty in open_lots)
        holdings_qty  = holding.quantity or 0.0

        # ── Post-FIFO missing-sell guard ───────────────────────────────────────
        # After FIFO matching, if the remaining open-lot quantity still greatly
        # exceeds actual holdings, it means SELL records are absent from the
        # tradebook.  The cost basis of those phantom open lots would produce
        # misleadingly negative returns.
        #
        # Fallback: use the Holdings CSV's invested_value (qty × avg_cost), which
        # reflects ONLY the currently held shares — the broker's accurate cost.
        # The stored method is forced to "absolute" since we have no valid dates
        # for a true XIRR in this case.
        if open_lot_qty > holdings_qty * 1.05 and holdings_qty > 0:
            invested_value = holding.invested_value or 0.0
            if invested_value > 0 and current_value > 0:
                abs_rp = _safe_float((current_value - invested_value) / invested_value * 100)
                holding.xirr = abs_rp
                updated_symbols.append(symbol)
                print(
                    f"[PERF] {symbol}: holdings_fallback (open_lot_qty={open_lot_qty:.1f} "
                    f"> held={holdings_qty:.1f} → missing sells) = {abs_rp:.2f}%"
                )
            continue

        # ── Money-Weighted Average Holding Period (WAHP) on open lots only ────
        # WAHP = Σ(cost_i × days_since_buy_i) / Σ(cost_i)  for open lots only.
        wahp_num = sum((qty * price) * (today - date).days for date, price, qty in open_lots)
        holding_days = int(wahp_num / open_buy_cost)

        # ── Absolute Return on open position ──────────────────────────────────
        net_gain       = current_value - open_buy_cost
        abs_return_pct = _safe_float(net_gain / open_buy_cost * 100)

        # ── Choose metric based on WAHP ────────────────────────────────────────
        if holding_days < 365:
            xirr_result = abs_return_pct
            method = "absolute"
        else:
            # Build XIRR cash flows from open lots only — closed lots are excluded.
            cash_flows = []
            for date, price, qty in open_lots:
                cash_flows.append((date, -(qty * price)))   # outflow

            if current_value > 0:
                cash_flows.append((today, current_value))   # terminal inflow

            if len(cash_flows) >= 2:
                xirr_val = _calc_xirr(cash_flows)
            else:
                xirr_val = None

            if xirr_val is not None:
                xirr_result = xirr_val
                method = "xirr"
            else:
                xirr_result = abs_return_pct
                method = "absolute_fallback"

        val_str = f"{xirr_result:.2f}%" if xirr_result is not None else "None"
        print(
            f"[PERF] {symbol}: {method} = {val_str} "
            f"(held {holding_days}d, open_cost ₹{open_buy_cost:.0f}, "
            f"current ₹{current_value:.0f}, open_lots={len(open_lots)})"
        )
        holding.xirr = _safe_float(xirr_result)
        updated_symbols.append(symbol)

    db.commit()
    _emit_progress(
        job_id, 100, "done",
        f"Done! Computed performance for {len(updated_symbols)} holding(s).",
        done=True,
    )
    return {"updated": len(updated_symbols), "symbols": updated_symbols}


@router.get("/progress/{job_id}")
async def upload_progress(job_id: str):
    """SSE stream — client subscribes before uploading and receives progress updates.

    Emits JSON lines:  data: {"pct":int,"stage":str,"message":str,"done":bool}

    Streams until the job marks itself done or 10 minutes elapse.
    """
    async def _generate():
        deadline = time.time() + 600  # 10-minute safety cutoff
        while time.time() < deadline:
            with _progress_lock:
                state = _progress_store.get(job_id)
            if state:
                yield f"data: {json.dumps(state)}\n\n"
                if state.get("done"):
                    # Clean up store after delivering the final event
                    with _progress_lock:
                        _progress_store.pop(job_id, None)
                    break
            else:
                # Job hasn't started yet — send a heartbeat so the connection
                # stays open and the browser doesn't time out.
                yield "data: {\"pct\":0,\"stage\":\"waiting\",\"message\":\"Waiting for job to start…\",\"done\":false}\n\n"
            await asyncio.sleep(0.4)

    return StreamingResponse(
        _generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/fresh", response_model=UploadResponse)
async def upload_fresh(
    file: UploadFile = File(...),
    portfolio_name: str = Form("My Portfolio"),
    db: Session = Depends(get_db),
):
    """Drop all existing holdings and load from CSV (fresh start)."""
    raw = await file.read()
    content = raw.decode("utf-8", errors="replace")
    parsed = parse_csv(content)

    if not parsed:
        raise HTTPException(status_code=400, detail="Could not parse any holdings from CSV.")

    # Deactivate previous portfolios
    db.query(Portfolio).filter(Portfolio.is_active == True).update({"is_active": False})
    db.flush()

    portfolio = Portfolio(name=portfolio_name, is_active=True)
    db.add(portfolio)
    db.flush()   # get portfolio.id

    count = _upsert_holdings(db, portfolio, parsed)
    _recompute_all_weights(db, portfolio)

    # If a Groww statement was uploaded, persist the portfolio-level XIRR
    if _csv_parser._groww_portfolio_xirr is not None:
        portfolio.xirr_actual = _csv_parser._groww_portfolio_xirr
        db.commit()

    return UploadResponse(
        portfolio_id=portfolio.id,
        holdings_count=count,
        message=f"Fresh portfolio '{portfolio_name}' created with {count} holdings.",
        mode="fresh",
    )


@router.post("/recompute-weights")
def recompute_weights(db: Session = Depends(get_db)):
    """Persist globally-correct portfolio_weight values for every holding.

    Useful for fixing stale batch-relative weights that were stored before the
    global recomputation logic was in place.  Safe to call at any time.
    """
    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(status_code=404, detail="No active portfolio found.")
    _recompute_all_weights(db, portfolio)
    all_holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio.id).all()
    total_cv = sum(h.current_value for h in all_holdings)
    return {
        "message": f"Recomputed weights for {len(all_holdings)} holdings.",
        "total_current_value": round(total_cv, 2),
        "holdings_count": len(all_holdings),
    }


@router.post("/rebalance", response_model=UploadResponse)
async def upload_rebalance(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Update existing active portfolio holdings from CSV (rebalancing mode)."""
    raw = await file.read()
    content = raw.decode("utf-8", errors="replace")
    parsed = parse_csv(content)

    if not parsed:
        raise HTTPException(status_code=400, detail="Could not parse any holdings from CSV.")

    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(status_code=404, detail="No active portfolio found. Upload a fresh CSV first.")

    count = _upsert_holdings(db, portfolio, parsed)
    _recompute_all_weights(db, portfolio)

    # If a Groww statement was uploaded, persist the portfolio-level XIRR
    if _csv_parser._groww_portfolio_xirr is not None:
        portfolio.xirr_actual = _csv_parser._groww_portfolio_xirr
        db.commit()

    return UploadResponse(
        portfolio_id=portfolio.id,
        holdings_count=count,
        message=f"Portfolio updated with {count} holdings (rebalancing mode).",
        mode="rebalance",
    )


@router.post("/tradebook")
async def upload_tradebook(
    file: UploadFile = File(...),
    replace: bool = Form(False),
    job_id: str = Form(""),
    db: Session = Depends(get_db),
):
    """Upload a Zerodha tradebook or Groww MF orders CSV.

    Parses transactions, stores them in the `transactions` table, then
    recalculates per-symbol XIRR using all stored transactions + current
    holding value. Updates `holdings.xirr` and (for Groww statements)
    `portfolios.xirr_actual`.

    Form params:
      replace=true  → delete all existing transactions before inserting
      job_id        → optional; if provided, progress is emitted to SSE endpoint
    """
    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        # Create a default portfolio so tradebook-only users don't need a Holdings CSV
        portfolio = Portfolio(name="My Portfolio", is_active=True)
        db.add(portfolio)
        db.commit()
        db.refresh(portfolio)

    raw = await file.read()
    content = raw.decode("utf-8", errors="replace")
    result = parse_tradebook_csv(content)

    if result["error"]:
        raise HTTPException(status_code=400, detail=f"Parse error: {result['error']}")
    if not result["transactions"]:
        raise HTTPException(status_code=400, detail="No transactions found in the file.")

    # Optionally clear existing transactions
    if replace:
        db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).delete()
        db.flush()

    # Insert new transactions — deduplicate by symbol+date+type+price+quantity.
    # Including quantity correctly handles multiple partial fills at the same price
    # on the same day (they are distinct trades that must all be recorded).
    existing_keys = {
        (t.symbol, str(t.trade_date), t.trade_type, t.price, t.quantity)
        for t in db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).all()
    }
    inserted = 0
    for txn in result["transactions"]:
        key = (txn["symbol"], str(txn["trade_date"]), txn["trade_type"], txn["price"], txn["quantity"])
        if key in existing_keys:
            continue
        db.add(Transaction(
            portfolio_id=portfolio.id,
            symbol=txn["symbol"],
            name=txn.get("name"),
            trade_date=txn["trade_date"],
            trade_type=txn["trade_type"],
            quantity=txn["quantity"],
            price=txn["price"],
            amount=txn["amount"],
            source=txn["source"],
        ))
        existing_keys.add(key)
        inserted += 1
    db.commit()

    # ── Compute performance metrics from the full transaction ledger ─────────
    # Run in a thread executor so the event loop stays free to serve SSE events.
    _jid = job_id or None
    loop = asyncio.get_event_loop()
    perf = await loop.run_in_executor(
        None, _compute_performance_from_transactions, db, portfolio, _jid
    )

    # ── Portfolio-level XIRR (Groww statement side-channel) ──────────────────
    portfolio_xirr = _csv_parser._groww_portfolio_xirr
    if portfolio_xirr is not None:
        portfolio.xirr_actual = portfolio_xirr
        db.commit()

    return {
        "format": result["format"],
        "transactions_inserted": inserted,
        "performance_updated": perf["updated"],
        "symbols_updated": perf["symbols"],
        "portfolio_xirr": portfolio_xirr,
        "message": (
            f"Stored {inserted} new transaction(s). "
            f"Performance computed for {perf['updated']} holding(s)."
        ),
    }


@router.post("/clear-transactions")
def clear_transactions(db: Session = Depends(get_db)):
    """Delete ALL transactions and reconstructed holdings for the active portfolio.

    This is a destructive reset — use when you want to start the tradebook
    ledger completely from scratch (e.g. before re-importing all history).
    """
    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(status_code=404, detail="No active portfolio found.")

    tx_deleted = db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).delete()
    h_deleted  = db.query(Holding).filter(Holding.portfolio_id == portfolio.id).delete()
    db.commit()

    return {
        "message": f"Cleared {tx_deleted} transactions and {h_deleted} holdings.",
        "transactions_deleted": tx_deleted,
        "holdings_deleted": h_deleted,
    }


@router.post("/reconstruct")
async def reconstruct_holdings(
    job_id: str = "",
    db: Session = Depends(get_db),
):
    """Recompute performance (XIRR / Absolute Return) for all holdings.

    Holdings CSV remains the source of truth for quantity, avg_cost, and ltp.
    This endpoint only refreshes the `xirr` field on each holding using the
    stored transaction ledger.

    Query params:
      job_id → optional; if provided, progress is emitted to SSE endpoint
    """
    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(status_code=404, detail="No active portfolio. Upload a Holdings CSV first.")

    tx_count = db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).count()
    if tx_count == 0:
        raise HTTPException(status_code=400, detail="No transactions stored yet. Upload a Tradebook CSV first.")

    _jid = job_id or None
    loop = asyncio.get_event_loop()
    perf = await loop.run_in_executor(
        None, _compute_performance_from_transactions, db, portfolio, _jid
    )

    return {
        "message": f"Performance recomputed for {perf['updated']} holding(s) from {tx_count} transaction(s).",
        "performance_updated": perf["updated"],
        "symbols": perf["symbols"],
    }


@router.post("/dedup-transactions")
def dedup_transactions(db: Session = Depends(get_db)):
    """Remove duplicate transactions from the database.

    Duplicates are rows with identical (symbol, trade_date, trade_type, price, quantity).
    The oldest row (lowest id) is kept for each unique tuple.
    Returns counts of duplicates removed per symbol.
    """
    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(status_code=404, detail="No active portfolio found.")

    all_txns = (
        db.query(Transaction)
        .filter(Transaction.portfolio_id == portfolio.id)
        .order_by(Transaction.id)
        .all()
    )

    seen: dict = {}          # key → first-seen transaction id
    to_delete: list = []
    removed_by_symbol: dict = {}

    for t in all_txns:
        key = (t.symbol, str(t.trade_date), t.trade_type, t.price, t.quantity)
        if key in seen:
            to_delete.append(t.id)
            removed_by_symbol[t.symbol] = removed_by_symbol.get(t.symbol, 0) + 1
        else:
            seen[key] = t.id

    if to_delete:
        db.query(Transaction).filter(Transaction.id.in_(to_delete)).delete(synchronize_session=False)
        db.commit()

    return {
        "removed": len(to_delete),
        "removed_by_symbol": removed_by_symbol,
        "message": f"Removed {len(to_delete)} duplicate transaction(s).",
    }


@router.post("/refresh-live-prices")
def refresh_live_prices(db: Session = Depends(get_db)):
    """
    Fetch current LTP, daily_change, and daily_change_pct from yfinance for all
    STOCK/ETF holdings and persist them to the database.
    Also recomputes current_value and pnl based on the live LTP.
    """
    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(status_code=404, detail="No active portfolio found.")

    holdings = (
        db.query(Holding)
        .filter(
            Holding.portfolio_id == portfolio.id,
            Holding.asset_type.in_(["STOCK", "ETF"]),
        )
        .all()
    )

    if not holdings:
        return {"updated": 0, "failed": 0, "message": "No STOCK/ETF holdings to refresh."}

    updated, failed = 0, 0

    def fetch_and_update(h):
        return h.id, h.symbol, h.asset_type, h.quantity, h.invested_value, _fetch_live_price(h.symbol, h.asset_type)

    with ThreadPoolExecutor(max_workers=8) as ex:
        futures = {ex.submit(fetch_and_update, h): h for h in holdings}
        results = {}
        for fut in as_completed(futures):
            hid, sym, atype, qty, inv, live = fut.result()
            results[hid] = (sym, atype, qty, inv, live)

    for h in holdings:
        sym, atype, qty, inv, live = results[h.id]
        if live is None:
            failed += 1
            continue
        h.ltp = live["ltp"]
        h.daily_change = live["daily_change"]
        h.daily_change_pct = live["daily_change_pct"]
        # Recompute derived fields
        h.current_value = round(live["ltp"] * qty, 2)
        h.pnl = round(h.current_value - inv, 2)
        updated += 1

    if updated:
        db.commit()
        _recompute_all_weights(db, portfolio)

    return {
        "updated": updated,
        "failed": failed,
        "message": f"Refreshed {updated} holdings with live prices ({failed} failed).",
    }

