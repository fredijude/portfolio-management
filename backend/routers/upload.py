"""
CSV Upload router — supports fresh start and rebalancing mode.
"""
import io
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from fastapi import APIRouter, UploadFile, File, Form, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import Portfolio, Holding, PortfolioSnapshot, Transaction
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


def _get_nse_session():
    """Return a warmed-up requests.Session for NSE API calls.

    The session is initialised once (visiting the homepage to collect cookies)
    and then reused. If the session has gone stale it is re-initialised.
    Thread-safe via a lock during creation only.
    """
    global _nse_session
    if _nse_session is not None:
        return _nse_session
    with _nse_session_lock:
        if _nse_session is not None:          # double-checked locking
            return _nse_session
        try:
            import requests
            s = requests.Session()
            s.headers.update(_NSE_HEADERS)
            s.get("https://www.nseindia.com/", timeout=10)
            time.sleep(0.5)                    # let cookies settle
            _nse_session = s
        except Exception:
            pass
    return _nse_session


def _fetch_nse_quote(symbol: str):
    """Hit the NSE equity quote API and return (ltp, prev_close, pchange) or None.

    NSE distinguishes two price fields:
      - lastPrice : last tick in the continuous session (3:30 PM cut-off)
      - close     : official closing-auction price (3:40-4:00 PM call auction)

    After market hours the `close` field is set to the official closing price.
    This is the value shown by Tickertape, Zerodha, and Screener.
    During intraday (before the auction completes) `close` is 0 / null, so we
    fall back to `lastPrice`.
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
        return ltp, prev_close, pchange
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
        ltp, prev_close, pchange = nse
        daily_change = _safe_float(ltp - prev_close)
        daily_change_pct = pchange if pchange is not None else _safe_float(
            (ltp - prev_close) / prev_close * 100
        )
        return {"ltp": ltp, "daily_change": daily_change, "daily_change_pct": daily_change_pct}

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


def _reconstruct_holdings_from_transactions(db: Session, portfolio: Portfolio) -> dict:
    """Rebuild holdings entirely from stored transactions using weighted-average-cost.

    Algorithm per symbol:
      1. Walk transactions chronologically.
      2. BUY  → weighted-average cost update; add to net quantity.
      3. SELL → reduce net quantity (avg cost unchanged under WAC method).
      4. Skip symbols where net quantity ≤ 0 (fully exited positions).
      5. Fetch live LTP via NSE/yfinance for STOCK/ETF; use last known NAV for MF.
      6. Compute invested_value, current_value, P&L, net_change_pct, and XIRR.
      7. Upsert into holdings table; leave holdings without matching transactions alone.

    Returns dict with upserted count and list of symbols rebuilt.
    """
    from collections import defaultdict
    from datetime import date as _date

    all_txns = (
        db.query(Transaction)
        .filter(Transaction.portfolio_id == portfolio.id)
        .order_by(Transaction.trade_date)
        .all()
    )
    if not all_txns:
        return {"upserted": 0, "symbols": []}

    # ── Group by symbol ───────────────────────────────────────────────────────
    by_symbol: dict = defaultdict(list)
    for t in all_txns:
        by_symbol[t.symbol].append(t)

    # ── Compute open positions ────────────────────────────────────────────────
    def _asset_type(symbol: str, source: str) -> str:
        if source in ("groww_mf_orders", "mf_orders"):
            return "MF"
        return "ETF" if symbol in _csv_parser.ETF_SYMBOLS else "STOCK"

    open_positions = {}
    for symbol, txns in by_symbol.items():
        net_qty = 0.0
        avg_cost = 0.0
        last_name = symbol
        last_source = "tradebook"
        last_nav = 0.0

        for t in sorted(txns, key=lambda x: x.trade_date):
            if getattr(t, "name", None):
                last_name = t.name
            last_source = t.source or last_source
            if t.price > 0:
                last_nav = t.price

            if t.trade_type == "BUY":
                new_total = net_qty + t.quantity
                if new_total > 0:
                    avg_cost = (net_qty * avg_cost + t.quantity * t.price) / new_total
                net_qty = new_total
            elif t.trade_type == "SELL":
                net_qty = max(0.0, net_qty - t.quantity)

        if net_qty < 0.001:
            continue  # fully exited — skip

        open_positions[symbol] = {
            "net_qty": net_qty,
            "avg_cost": avg_cost,
            "name": last_name,
            "source": last_source,
            "last_nav": last_nav,
            "txns": txns,
        }

    # ── Parallel live-price fetch for STOCK / ETF ─────────────────────────────
    live_prices: dict = {}
    fetch_targets = {
        sym: _asset_type(sym, pos["source"])
        for sym, pos in open_positions.items()
        if _asset_type(sym, pos["source"]) != "MF"
    }
    if fetch_targets:
        with ThreadPoolExecutor(max_workers=8) as ex:
            futures = {
                ex.submit(_fetch_live_price, sym, atype): sym
                for sym, atype in fetch_targets.items()
            }
            for fut in as_completed(futures):
                sym = futures[fut]
                try:
                    live_prices[sym] = fut.result()
                except Exception:
                    live_prices[sym] = None

    # ── Upsert holdings ───────────────────────────────────────────────────────
    upserted_symbols = []
    for symbol, pos in open_positions.items():
        net_qty = pos["net_qty"]
        avg_cost = pos["avg_cost"]
        atype = _asset_type(symbol, pos["source"])

        live = live_prices.get(symbol)
        ltp = (live["ltp"] if live else None) or pos["last_nav"]
        daily_change = live["daily_change"] if live else 0.0
        daily_change_pct = live["daily_change_pct"] if live else 0.0

        invested_value = round(net_qty * avg_cost, 2)
        current_value = round(net_qty * ltp, 2)
        pnl = round(current_value - invested_value, 2)
        net_change_pct = round(pnl / invested_value * 100, 4) if invested_value else 0.0

        # XIRR from transaction cash-flows + terminal market value
        cash_flows = []
        for t in sorted(pos["txns"], key=lambda x: x.trade_date):
            sign = -1 if t.trade_type == "BUY" else 1
            cash_flows.append((t.trade_date, sign * t.amount))
        if current_value > 0:
            cash_flows.append((_date.today(), current_value))
        xirr = _calc_xirr(cash_flows)

        sector = _csv_parser.SECTOR_MAP.get(
            symbol, "Mutual Fund" if atype == "MF" else "Other"
        )

        holding_data = {
            "symbol": symbol,
            "name": pos["name"],
            "asset_type": atype,
            "sector": sector,
            "quantity": round(net_qty, 6),
            "avg_cost": round(avg_cost, 4),
            "ltp": round(ltp, 4),
            "invested_value": invested_value,
            "current_value": current_value,
            "pnl": pnl,
            "net_change_pct": net_change_pct,
            "daily_change": daily_change,
            "daily_change_pct": daily_change_pct,
            "portfolio_weight": 0.0,  # recomputed below
            "xirr": xirr,
        }

        existing = (
            db.query(Holding)
            .filter(Holding.portfolio_id == portfolio.id, Holding.symbol == symbol)
            .first()
        )
        if existing:
            for k, v in holding_data.items():
                setattr(existing, k, v)
        else:
            db.add(Holding(portfolio_id=portfolio.id, **holding_data))
        upserted_symbols.append(symbol)

    db.commit()
    _recompute_all_weights(db, portfolio)
    return {"upserted": len(upserted_symbols), "symbols": upserted_symbols}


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
    db: Session = Depends(get_db),
):
    """Upload a Zerodha tradebook or Groww MF orders CSV.

    Parses transactions, stores them in the `transactions` table, then
    recalculates per-symbol XIRR using all stored transactions + current
    holding value. Updates `holdings.xirr` and (for Groww statements)
    `portfolios.xirr_actual`.

    Query params:
      replace=true  → delete all existing transactions before inserting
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

    # Insert new transactions (skip duplicates naively by symbol+date+type+price)
    existing_keys = {
        (t.symbol, str(t.trade_date), t.trade_type, t.price)
        for t in db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).all()
    }
    inserted = 0
    for txn in result["transactions"]:
        key = (txn["symbol"], str(txn["trade_date"]), txn["trade_type"], txn["price"])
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

    # ── Reconstruct all holdings from the full transaction ledger ─────────────
    recon = _reconstruct_holdings_from_transactions(db, portfolio)

    # ── Portfolio-level XIRR (Groww statement side-channel) ──────────────────
    portfolio_xirr = _csv_parser._groww_portfolio_xirr
    if portfolio_xirr is not None:
        portfolio.xirr_actual = portfolio_xirr
        db.commit()

    return {
        "format": result["format"],
        "transactions_inserted": inserted,
        "holdings_reconstructed": recon["upserted"],
        "symbols_rebuilt": recon["symbols"],
        "portfolio_xirr": portfolio_xirr,
        "message": (
            f"Stored {inserted} new transactions. "
            f"Reconstructed {recon['upserted']} holdings from transaction ledger."
        ),
    }


@router.post("/reconstruct")
def reconstruct_holdings(
    full: bool = False,
    db: Session = Depends(get_db),
):
    """Rebuild holdings entirely from stored transactions.

    Query params:
      full=true  → delete holdings that have NO transactions before rebuilding
                   (i.e. fully transaction-led portfolio, no manually-uploaded rows kept)
      full=false → only upsert holdings that appear in transactions; leave others intact
    """
    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(status_code=404, detail="No active portfolio. Upload a tradebook first.")

    tx_count = db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).count()
    if tx_count == 0:
        raise HTTPException(status_code=400, detail="No transactions stored yet. Upload a tradebook or MF orders CSV first.")

    if full:
        # Delete holdings that have no matching transactions so the portfolio is 100% transaction-led
        from sqlalchemy import select
        tx_symbols = {
            r[0] for r in db.execute(
                select(Transaction.symbol).where(Transaction.portfolio_id == portfolio.id).distinct()
            )
        }
        for h in db.query(Holding).filter(Holding.portfolio_id == portfolio.id).all():
            if h.symbol not in tx_symbols:
                db.delete(h)
        db.commit()

    recon = _reconstruct_holdings_from_transactions(db, portfolio)

    return {
        "message": f"Reconstructed {recon['upserted']} holdings from {tx_count} transactions.",
        "holdings_rebuilt": recon["upserted"],
        "symbols": recon["symbols"],
        "full_rebuild": full,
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

