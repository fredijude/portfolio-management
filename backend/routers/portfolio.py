from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List, Dict, Any, Optional
import math
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

from database import get_db
from models import Portfolio, Holding, Transaction, CorporateAction
from schemas import SectorAllocation, RebalanceSuggestion, SectorMomentumItem
from services.rebalance_service import compute_rebalance, compute_sector_allocation, compute_sector_momentum
from services.csv_parser import _calc_xirr

router = APIRouter(prefix="/analytics", tags=["analytics"])

# ── In-memory cache for multi-period returns (TTL = 1 hour) ──────────────────
_mpr_cache: Dict[str, Any] = {}   # {"data": [...], "ts": float}
_MPR_TTL = 3600  # seconds

# ── In-memory cache for benchmark returns (TTL = 1 hour) ─────────────────────
_benchmark_cache: Dict[str, Any] = {}
_BENCHMARK_TTL = 3600  # seconds

# Benchmark indices: yfinance symbol → display label
_BENCHMARKS = {
    "^NSEI":    "Nifty 50",
    "^CNX100":  "Nifty 100",
    "^NSMIDCP": "Nifty Midcap 50",
    "^CNXSC":   "Nifty Smallcap 100",
    "^BSESN":   "Sensex",
    "^NSEBANK": "Bank Nifty",
}

# Timeframe → (yfinance period string, approximate days back)
_PERIODS = {
    "1d":  ("5d",  1),
    "1w":  ("1mo", 7),
    "1m":  ("3mo", 30),
    "3m":  ("6mo", 90),
    "6m":  ("1y",  182),
    "1y":  ("2y",  365),
    "3y":  ("5y",  365 * 3),
    "5y":  ("10y", 365 * 5),
    "10y": ("10y", 365 * 10),
}


def _safe_float(v: Any) -> Optional[float]:
    """Return None if v is NaN/Inf/None; otherwise the float value."""
    if v is None:
        return None
    try:
        f = float(v)
        return None if (math.isnan(f) or math.isinf(f)) else f
    except (TypeError, ValueError):
        return None


def _fetch_returns_for_symbol(symbol: str, asset_type: str) -> Dict[str, Any]:
    """Fetch multi-period returns + 52W high/low data for a single symbol via yfinance."""
    null_returns = {k: None for k in _PERIODS}
    base_result = {
        "returns": null_returns,
        "w52_high": None,
        "w52_low": None,
        "pct_from_high": None,
        "pct_from_low": None,
        "range_position": None,  # 0.0 = at 52W low, 1.0 = at 52W high
    }
    if asset_type == "MF":
        return base_result  # MF NAVs not available on yfinance

    try:
        import yfinance as yf
    except ImportError:
        return base_result

    # Try NSE first, then BSE
    for suffix in [".NS", ".BO"]:
        ticker_sym = symbol + suffix
        try:
            ticker = yf.Ticker(ticker_sym)
            hist = ticker.history(period="10y", auto_adjust=True)
            if hist.empty or len(hist) < 2:
                continue

            # Normalise to tz-naive UTC dates
            idx = hist.index
            if hasattr(idx, "tz") and idx.tz is not None:
                idx = idx.tz_convert("UTC").tz_localize(None)
            hist.index = idx

            now = datetime.utcnow()
            current_px = _safe_float(hist["Close"].iloc[-1])
            if current_px is None:
                continue

            # ── Multi-period returns ────────────────────────────────────────
            period_returns: Dict[str, Optional[float]] = {}
            for key, (_, days) in _PERIODS.items():
                cutoff = now - timedelta(days=days)
                subset = hist[hist.index >= cutoff]
                if len(subset) < 2:
                    period_returns[key] = None
                    continue
                start_px = _safe_float(subset["Close"].iloc[0])
                end_px   = _safe_float(subset["Close"].iloc[-1])
                if not start_px:
                    period_returns[key] = None
                else:
                    period_returns[key] = _safe_float((end_px - start_px) / start_px * 100)

            # ── 52-week high / low ──────────────────────────────────────────
            cutoff_52w = now - timedelta(days=365)
            hist_52w = hist[hist.index >= cutoff_52w]
            if not hist_52w.empty:
                w52_high = _safe_float(hist_52w["High"].max())
                w52_low  = _safe_float(hist_52w["Low"].min())
                pct_from_high = _safe_float((current_px - w52_high) / w52_high * 100) if w52_high else None
                pct_from_low  = _safe_float((current_px - w52_low)  / w52_low  * 100) if w52_low  else None
                price_range = (w52_high - w52_low) if (w52_high and w52_low) else 0
                range_pos = _safe_float((current_px - w52_low) / price_range) if price_range > 0 else None
            else:
                w52_high = w52_low = pct_from_high = pct_from_low = range_pos = None

            return {
                "returns": period_returns,
                "w52_high": w52_high,
                "w52_low": w52_low,
                "pct_from_high": pct_from_high,
                "pct_from_low": pct_from_low,
                "range_position": range_pos,
            }
        except Exception:
            continue

    return base_result


def _get_holdings_dicts(db: Session) -> list:
    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(404, "No active portfolio.")
    holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio.id).all()
    return [
        {
            "symbol": h.symbol,
            "name": h.name,
            "asset_type": h.asset_type,
            "sector": h.sector,
            "quantity": h.quantity,
            "avg_cost": h.avg_cost,
            "ltp": h.ltp,
            "invested_value": h.invested_value,
            "current_value": h.current_value,
            "pnl": h.pnl,
            "net_change_pct": h.net_change_pct,
            "daily_change_pct": h.daily_change_pct,
            "portfolio_weight": h.portfolio_weight,
        }
        for h in holdings
    ]


@router.get("/sectors", response_model=List[SectorAllocation])
def get_sectors(db: Session = Depends(get_db)):
    holdings = _get_holdings_dicts(db)
    return compute_sector_allocation(holdings)


@router.get("/rebalance", response_model=List[RebalanceSuggestion])
def get_rebalance(db: Session = Depends(get_db)):
    holdings = _get_holdings_dicts(db)
    return compute_rebalance(holdings)


@router.get("/sector-momentum", response_model=list)
def get_sector_momentum(db: Session = Depends(get_db)):
    holdings = _get_holdings_dicts(db)
    return compute_sector_momentum(holdings)


@router.get("/summary/asset-class")
def get_asset_class_summary(db: Session = Depends(get_db)):
    holdings = _get_holdings_dicts(db)
    total = sum(h["current_value"] for h in holdings)
    if not total:
        return []

    buckets = {}
    for h in holdings:
        atype = h["asset_type"]
        buckets.setdefault(atype, {"invested": 0, "current": 0, "pnl": 0})
        buckets[atype]["invested"] += h["invested_value"]
        buckets[atype]["current"] += h["current_value"]
        buckets[atype]["pnl"] += h["pnl"]

    return [
        {
            "asset_type": k,
            "invested": round(v["invested"], 2),
            "current": round(v["current"], 2),
            "pnl": round(v["pnl"], 2),
            "weight_pct": round(v["current"] / total * 100, 2),
        }
        for k, v in sorted(buckets.items(), key=lambda x: -x[1]["current"])
    ]


@router.get("/multi-period-returns")
def get_multi_period_returns(db: Session = Depends(get_db)):
    """Return 1d/1w/1m/3m/6m/1y/3y/5y/10y returns for every holding.

    Results are cached for 1 hour to avoid hammering yfinance on every refresh.
    Mutual funds return null for all periods (NAVs not on yfinance).
    """
    global _mpr_cache
    now = time.time()
    if _mpr_cache.get("data") and (now - _mpr_cache.get("ts", 0)) < _MPR_TTL:
        return _mpr_cache["data"]

    holdings = _get_holdings_dicts(db)

    results = []
    with ThreadPoolExecutor(max_workers=10) as pool:
        future_map = {
            pool.submit(_fetch_returns_for_symbol, h["symbol"], h["asset_type"]): h
            for h in holdings
        }
        for future in as_completed(future_map):
            h = future_map[future]
            try:
                data = future.result(timeout=30)
            except Exception:
                data = {
                    "returns": {k: None for k in _PERIODS},
                    "w52_high": None, "w52_low": None,
                    "pct_from_high": None, "pct_from_low": None,
                    "range_position": None,
                }
            results.append({
                "symbol": h["symbol"],
                "returns": data["returns"],
                "w52_high": data["w52_high"],
                "w52_low": data["w52_low"],
                "pct_from_high": data["pct_from_high"],
                "pct_from_low": data["pct_from_low"],
                "range_position": data["range_position"],
            })

    _mpr_cache = {"data": results, "ts": now}
    return results


@router.post("/multi-period-returns/invalidate")
def invalidate_mpr_cache():
    """Force-clear the multi-period-returns cache so next GET refetches from yfinance."""
    global _mpr_cache
    _mpr_cache = {}
    return {"status": "cache cleared"}


def _fetch_benchmark_returns(yf_symbol: str) -> Dict[str, Optional[float]]:
    """Fetch 1m/3m/6m/1y/3y/5y/10y returns for an index symbol via yfinance."""
    _BM_PERIODS = [("1m", 30), ("3m", 90), ("6m", 182), ("1y", 365),
                   ("3y", 365 * 3), ("5y", 365 * 5), ("10y", 365 * 10)]
    null_returns = {k: None for k, _ in _BM_PERIODS}
    try:
        import yfinance as yf
        ticker = yf.Ticker(yf_symbol)
        hist = ticker.history(period="10y", auto_adjust=True)
        if hist.empty or len(hist) < 2:
            return null_returns
        # Normalise to tz-naive
        idx = hist.index
        if hasattr(idx, "tz") and idx.tz is not None:
            idx = idx.tz_convert("UTC").tz_localize(None)
        hist.index = idx
        now = datetime.utcnow()
        current_px = _safe_float(hist["Close"].iloc[-1])
        if current_px is None:
            return null_returns
        results: Dict[str, Optional[float]] = {}
        for key, days in _BM_PERIODS:
            cutoff = now - timedelta(days=days)
            subset = hist[hist.index >= cutoff]
            if len(subset) < 2:
                results[key] = None
                continue
            start_px = _safe_float(subset["Close"].iloc[0])
            results[key] = _safe_float((current_px - start_px) / start_px * 100) if start_px else None
        return results
    except Exception:
        return null_returns


@router.get("/benchmark")
def get_benchmark():
    """Return all benchmark returns for 1m/3m/6m/1y/3y/5y/10y.

    Cached for 1 hour. Used by the frontend to compute alpha vs benchmark
    and evaluate the 12% minimum hurdle rate.
    """
    global _benchmark_cache
    now = time.time()
    if _benchmark_cache.get("data") and (now - _benchmark_cache.get("ts", 0)) < _BENCHMARK_TTL:
        return _benchmark_cache["data"]

    data = {}
    with ThreadPoolExecutor(max_workers=len(_BENCHMARKS)) as pool:
        futures = {pool.submit(_fetch_benchmark_returns, sym): (sym, label)
                   for sym, label in _BENCHMARKS.items()}
        for future in as_completed(futures):
            sym, label = futures[future]
            try:
                returns = future.result(timeout=30)
            except Exception:
                returns = {"1m": None, "3m": None, "6m": None, "1y": None,
                           "3y": None, "5y": None, "10y": None}
            data[sym] = {"label": label, "returns": returns}

    _benchmark_cache = {"data": data, "ts": now}
    return data


@router.get("/xirr-summary")
def get_xirr_summary(db: Session = Depends(get_db)):
    """Return per-holding XIRR and portfolio-level XIRR aggregates.

    Data sources:
      - holdings.xirr      → set when Groww MF statement uploaded (per-fund XIRR)
                            OR recalculated from tradebook transactions
      - portfolios.xirr_actual → portfolio-level XIRR from Groww statement header

    Response shape:
    {
      "portfolio_xirr":   12.56,          # from Groww statement (or null)
      "portfolio_xirr_source": "groww_statement",
      "holdings": [
        {
          "symbol":    "AXISELTXSG",
          "name":      "Axis ELSS Tax ...",
          "asset_type": "MF",
          "sector":     "Technology",
          "xirr":      9.01,
          "xirr_source": "groww_statement",
          "xirr_method": "xirr",          # "absolute" | "xirr" | "absolute_fallback" | null
          "holding_days": 542,            # days since first BUY
          "net_change_pct": 50.42,
          "invested_value": 84995.76,
          "current_value":  127851.04,
          "pnl":            42855.28,
          "has_transactions": false,
        },
        ...
      ],
      "has_any_actual_data": true,
    }
    """
    from datetime import date as _date
    from collections import defaultdict

    portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not portfolio:
        raise HTTPException(404, "No active portfolio.")

    holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio.id).all()

    # Load all transactions; build per-symbol WAHP (money-weighted average holding period)
    # This mirrors the logic in upload.py _compute_performance_from_transactions so that
    # holding_days and xirr_method in this API response are always consistent with the
    # stored holding.xirr value.
    #
    # WAHP = Σ(buy_cost_i × days_since_buy_i) / Σ(buy_cost_i)
    # Using the date of the *first* buy is wrong when later top-ups dominate in value.
    all_txns = db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).all()
    today = _date.today()

    txn_counts: dict = defaultdict(int)
    # Group raw transactions per symbol for FIFO processing
    sym_txns: dict = defaultdict(list)

    from datetime import datetime as _dt

    for t in all_txns:
        txn_counts[t.symbol] += 1
        sym_txns[t.symbol].append(t)

    # ── Corporate-action conversion (DB-driven, date-aware) ──────────────────
    # For each configured corporate action, inject synthetic transactions into the
    # target symbol's ledger so FIFO correctly accounts for shares received via
    # mergers, splits, or bonus issues without a BUY entry in the tradebook.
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
        if _src not in sym_txns:
            continue
        _converted = []
        for _t in sym_txns[_src]:
            if _t.trade_type not in ("BUY", "SELL"):
                continue
            if _t.trade_date >= _eff_date:
                continue
            _converted.append(_NS(
                trade_date=_eff_date,
                trade_type=_t.trade_type,
                price=round(_t.price / _ratio, 6),
                quantity=round(_t.quantity * _ratio, 6),
            ))
        if _converted:
            sym_txns[_tgt].extend(_converted)
            print(
                f"[CORP_ACTION] {_ca.action_type} {_src}→{_tgt} "
                f"(ratio={_ratio}, effective={_eff_date}): "
                f"injected {len(_converted)} synthetic txn(s)"
            )

    # ── Per-symbol FIFO open-position calculation ─────────────────────────────
    # Match SELLs against earliest BUY lots (FIFO).  Whatever remains is the
    # current open position.  WAHP and abs_return_pct are computed on open lots
    # only, matching the logic in upload.py _compute_performance_from_transactions.
    sym_open_cost: dict = {}   # symbol → open-position buy cost (FIFO)
    sym_holding_days: dict = {}
    sym_xirr_method: dict = {}

    for sym, txns in sym_txns.items():
        # Deduplicate in-memory before FIFO — guard against stale DB duplicates
        # (tradebook uploaded twice before the dedup key included quantity).
        seen_tk: set = set()
        deduped: list = []
        for t in txns:
            tk = (str(t.trade_date), t.trade_type, t.price, t.quantity)
            if tk not in seen_tk:
                seen_tk.add(tk)
                deduped.append(t)
        txns = deduped

        buy_txns  = sorted([t for t in txns if t.trade_type == "BUY"],  key=lambda x: x.trade_date)
        sell_txns = sorted([t for t in txns if t.trade_type == "SELL"], key=lambda x: x.trade_date)

        if not buy_txns:
            continue

        # FIFO lot matching
        open_lots = [[t.trade_date, t.price, t.quantity] for t in buy_txns]
        for sell in sell_txns:
            remaining = sell.quantity
            for lot in open_lots:
                if remaining <= 0:
                    break
                consumed = min(lot[2], remaining)
                lot[2] -= consumed
                remaining -= consumed
        open_lots = [lot for lot in open_lots if lot[2] > 1e-6]

        if not open_lots:
            continue

        open_buy_cost = sum(qty * price for _, price, qty in open_lots)
        if open_buy_cost <= 0:
            continue

        open_lot_qty = sum(qty for _, _, qty in open_lots)

        # Post-FIFO missing-sell guard: if open-lot qty still greatly exceeds
        # actual holdings, SELL records are missing from the tradebook.
        # Mark symbol so the holding loop can fall back to invested_value.
        h_obj = next((h for h in holdings if h.symbol == sym), None)
        hold_qty = (h_obj.quantity or 0.0) if h_obj else 0.0
        if open_lot_qty > hold_qty * 1.05 and hold_qty > 0:
            # Signal fallback — no open_cost stored; xirr_method forced to absolute
            sym_xirr_method[sym] = "absolute_fallback_iv"
            continue

        # WAHP on open lots only
        wahp_num = sum((qty * price) * (today - date).days for date, price, qty in open_lots)
        holding_days = int(wahp_num / open_buy_cost)

        sym_open_cost[sym]    = open_buy_cost
        sym_holding_days[sym] = holding_days
        sym_xirr_method[sym]  = "absolute" if holding_days < 365 else "xirr"

    holding_rows = []
    for h in holdings:
        has_txns = txn_counts.get(h.symbol, 0) > 0

        # Determine XIRR source badge
        if h.xirr is not None:
            xirr_source = "tradebook" if has_txns else "groww_statement"
        else:
            xirr_source = None

        # WAHP-based holding_days and xirr_method from FIFO open-position calculation
        holding_days  = sym_holding_days.get(h.symbol)
        raw_method    = sym_xirr_method.get(h.symbol)
        cv            = h.current_value or 0.0
        open_buy_cost = sym_open_cost.get(h.symbol)

        # Post-FIFO guard: if open lots >> holdings, SELLs are missing.
        # Fall back to invested_value (broker avg cost × qty) and force "absolute".
        if raw_method == "absolute_fallback_iv":
            iv = h.invested_value or 0.0
            abs_return_pct = round((cv - iv) / iv * 100, 2) if iv > 0 else None
            xirr_method    = "absolute"
            holding_days   = None   # WAHP not meaningful when using fallback cost
        elif has_txns and open_buy_cost and open_buy_cost > 0:
            abs_return_pct = round((cv - open_buy_cost) / open_buy_cost * 100, 2)
            xirr_method    = raw_method
        else:
            abs_return_pct = None
            xirr_method    = raw_method

        holding_rows.append({
            "symbol":           h.symbol,
            "name":             h.name,
            "asset_type":       h.asset_type,
            "sector":           h.sector,
            "xirr":             round(h.xirr, 2) if h.xirr is not None else None,
            "xirr_source":      xirr_source,
            "xirr_method":      xirr_method,
            "holding_days":     holding_days,
            "net_change_pct":   round(h.net_change_pct, 2) if h.net_change_pct is not None else None,
            "abs_return_pct":   abs_return_pct,   # open-position return (BUYs only)
            "invested_value":   h.invested_value,
            "current_value":    h.current_value,
            "pnl":              h.pnl,
            "portfolio_weight": h.portfolio_weight,
            "has_transactions": has_txns,
        })

    # Weighted portfolio XIRR (only if we have per-holding XIRRs)
    holdings_with_xirr = [r for r in holding_rows if r["xirr"] is not None]
    computed_portfolio_xirr = None
    if holdings_with_xirr:
        total_cv = sum(r["current_value"] or 0 for r in holdings_with_xirr)
        if total_cv:
            computed_portfolio_xirr = round(
                sum(r["xirr"] * (r["current_value"] or 0) for r in holdings_with_xirr) / total_cv, 2
            )

    portfolio_xirr = portfolio.xirr_actual
    portfolio_xirr_source = "groww_statement" if portfolio_xirr is not None else None

    # Fall back to weighted computed XIRR if no statement-level value
    if portfolio_xirr is None and computed_portfolio_xirr is not None:
        portfolio_xirr = computed_portfolio_xirr
        portfolio_xirr_source = "computed_weighted"

    return {
        "portfolio_xirr":        portfolio_xirr,
        "portfolio_xirr_source": portfolio_xirr_source,
        "computed_portfolio_xirr": computed_portfolio_xirr,
        "holdings":              holding_rows,
        "has_any_actual_data":   len(holdings_with_xirr) > 0,
        "transaction_count":     len(all_txns),
    }

