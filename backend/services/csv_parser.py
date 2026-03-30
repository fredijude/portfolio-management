"""
Parses CSV formats exported from Tickertape / Zerodha / Groww:
  1. Tickertape Holdings export  (stocks + ETFs)
  2. Zerodha Kite MF Holdings export
  3. Groww / CAMS Detailed MF Statement  (contains actual XIRR per fund)
  4. Zerodha Kite Tradebook              (buy/sell history for XIRR calc)
  5. Groww MF Orders                     (MF transaction history)
"""
import io
import re
import math
from datetime import date, datetime
import pandas as pd
from typing import List, Dict, Any, Optional, Tuple

# ── Tradebook / orders result types ──────────────────────────────────────────
# parse_tradebook_csv returns:
#   {
#     "transactions": [ {symbol, trade_date, trade_type, quantity, price, amount, source}, … ],
#     "format": "zerodha_tradebook" | "groww_mf_orders",
#   }
# parse_groww_mf returns holdings list AND sets _groww_portfolio_xirr as a
# module-level side-channel so upload.py can retrieve it without changing the
# list return type used by the existing upload endpoints.


# ── Pure-Python XIRR via Newton-Raphson ──────────────────────────────────────
def _calc_xirr(
    cash_flows: List[Tuple[date, float]],
    max_iter: int = 300,
    tol: float = 1e-7,
) -> Optional[float]:
    """Return XIRR as a percentage (e.g. 15.3) or None on failure.

    cash_flows: list of (date, amount) where
        amount < 0  → cash outflow (purchase)
        amount > 0  → cash inflow  (sale / current market value)
    """
    if not cash_flows or len(cash_flows) < 2:
        return None
    dates, amounts = zip(*cash_flows)
    t0 = min(dates)
    t_yr = [(d - t0).days / 365.25 for d in dates]

    def npv(r):
        return sum(a / (1.0 + r) ** t for a, t in zip(amounts, t_yr))

    def dnpv(r):
        return sum(-t * a / (1.0 + r) ** (t + 1) for a, t in zip(amounts, t_yr))

    for guess in (0.10, 0.0, -0.05, 0.30, 0.50, -0.30):
        r = guess
        try:
            for _ in range(max_iter):
                f, df = npv(r), dnpv(r)
                if abs(df) < 1e-12:
                    break
                r_new = r - f / df
                if not math.isfinite(r_new) or r_new <= -1:
                    break
                if abs(r_new - r) < tol:
                    return round(r_new * 100, 4)
                r = r_new
        except Exception:
            continue
    return None


def _to_date(val) -> Optional[date]:
    """Try common date formats and return a date object or None."""
    if val is None or (isinstance(val, float) and math.isnan(val)):
        return None
    s = str(val).strip()
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%d %b %Y", "%d-%b-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None

ETF_SYMBOLS = {
    "GOLDBEES", "ITBEES", "PHARMABEES", "MON100", "NIFTYBEES",
    "JUNIORBEES", "BANKBEES", "LIQUIDBEES", "CPSEETF", "SILVERBEES",
    "SETFNIF50", "ICICIB22", "LOWVOLIETF", "MAFANG",
}

SECTOR_MAP: Dict[str, str] = {
    "DRREDDY": "Pharma", "GOLDBEES": "Gold ETF", "HDFCBANK": "Banking",
    "IDFCFIRSTB": "Banking", "INFY": "IT", "ITBEES": "IT ETF",
    "ITC": "FMCG/Consumer", "ITCHOTELS": "Hotels/Hospitality", "KTKBANK": "Banking",
    "MANAPPURAM": "NBFC/Finance", "MON100": "Intl Equity ETF", "NATCOPHARM": "Pharma",
    "PGINVIT": "InvIT/Infra", "PHARMABEES": "Pharma ETF", "SOUTHBANK": "Banking",
    "TCS": "IT", "TITAN": "Consumer Discretionary", "TMCV": "Auto",
    "TMPV": "Auto", "WIPRO": "IT", "ZYDUSLIFE": "Pharma",
    "BRIGADE": "Real Estate", "CIPLA": "Pharma", "CROMPTON": "Consumer Discretionary",
    "ICICIBANK": "Banking", "JYOTHYLAB": "FMCG/Consumer", "SUZLON": "Renewables/Energy",
    "GALLANTT": "Steel/Metals", "MSUMI": "Auto Ancillary", "NUVAMA": "NBFC/Finance",
}


def _to_float(val) -> float:
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return 0.0
    return float(str(val).replace(",", "").replace("₹", "").strip() or 0)


def _detect_format(content: str) -> str:
    if "tickertape" in content.lower() or "Portfolio Weight" in content:
        return "tickertape"
    first_line = content.splitlines()[0].lower()
    if "instrument" in first_line and "qty" in first_line:
        return "kite_mf"
    if "scheme name" in content.lower() and "amc" in content.lower():
        return "groww_mf"
    # Fallback: try tickertape
    return "tickertape"


def parse_tickertape(content: str) -> List[Dict[str, Any]]:
    """Parse Tickertape Holdings CSV (stocks/ETFs section only)."""
    lines = content.splitlines()
    # Find the header row (contains "Security" and "Quantity")
    header_idx = None
    for i, line in enumerate(lines):
        if "Security" in line and "Quantity" in line:
            header_idx = i
            break
    if header_idx is None:
        return []

    data_lines = []
    for line in lines[header_idx:]:
        stripped = line.strip()
        if not stripped or stripped.startswith("Stocks") or stripped.startswith("Visit"):
            continue
        data_lines.append(line)

    if len(data_lines) < 2:
        return []

    df = pd.read_csv(io.StringIO("\n".join(data_lines)))
    df.columns = [c.strip() for c in df.columns]

    holdings = []
    for _, row in df.iterrows():
        symbol = str(row.get("Security", "")).strip()
        if not symbol or symbol.lower() in ("nan", "security", "stocks/etfs"):
            continue
        try:
            qty = _to_float(row.get("Quantity"))
            avg = _to_float(row.get("Average Cost ₹") or row.get("Average Cost"))
            ltp = _to_float(row.get("LTP ₹") or row.get("LTP"))
            inv = _to_float(row.get("Invested Value ₹") or row.get("Invested Value"))
            cur = _to_float(row.get("Current Value ₹") or row.get("Current Value"))
            pnl = _to_float(row.get("P & L ₹") or row.get("P & L") or row.get("P&L"))
            net_chg = _to_float(row.get("Net Change %"))
            daily = _to_float(row.get("Daily Change ₹") or row.get("Daily Change"))
            daily_pct = _to_float(row.get("Daily Change %"))
            weight = _to_float(row.get("Portfolio Weight %"))
        except Exception:
            continue

        asset_type = "ETF" if symbol.upper() in ETF_SYMBOLS else "STOCK"
        holdings.append({
            "symbol": symbol.upper(),
            "name": symbol.upper(),
            "asset_type": asset_type,
            "sector": SECTOR_MAP.get(symbol.upper(), "Other"),
            "quantity": qty, "avg_cost": avg, "ltp": ltp,
            "invested_value": inv, "current_value": cur,
            "pnl": pnl, "net_change_pct": net_chg,
            "daily_change": daily, "daily_change_pct": daily_pct,
            "portfolio_weight": weight,
        })
    return holdings


def parse_kite_mf(content: str) -> List[Dict[str, Any]]:
    """Parse Zerodha Kite MF Holdings CSV."""
    df = pd.read_csv(io.StringIO(content))
    df.columns = [c.strip().strip('"') for c in df.columns]
    holdings = []
    for _, row in df.iterrows():
        name = str(row.get("Instrument", "")).strip().strip('"')
        if not name or name.lower() == "nan":
            continue
        inv = _to_float(row.get("Invested") or row.get("Invested Value"))
        cur = _to_float(row.get("Cur. val") or row.get("Current Value"))
        holdings.append({
            "symbol": re.sub(r"[^A-Z0-9]", "", name.upper())[:20],
            "name": name,
            "asset_type": "MF",
            "sector": "Mutual Fund",
            "quantity": _to_float(row.get("Qty.")),
            "avg_cost": _to_float(row.get("Avg. cost")),
            "ltp": _to_float(row.get("LTP")),
            "invested_value": inv,
            "current_value": cur,
            "pnl": _to_float(row.get("P&L")),
            "net_change_pct": _to_float(row.get("Net chg.")),
            "daily_change": 0.0,
            "daily_change_pct": _to_float(row.get("Day chg.")),
            "portfolio_weight": 0.0,
        })
    return holdings


# Module-level side-channel so upload.py can read the portfolio-level XIRR
# that Groww embeds in its statement header without changing existing API types.
_groww_portfolio_xirr: Optional[float] = None


def parse_groww_mf(content: str) -> List[Dict[str, Any]]:
    """Parse Groww / CAMS detailed MF statement CSV.

    Side-effect: sets _groww_portfolio_xirr to the portfolio-level XIRR (%)
    extracted from the statement header (line 15 in the sample file).

    net_change_pct = absolute return %  → (current - invested) / invested × 100
    xirr           = annualised return % from the XIRR column in the table
    """
    global _groww_portfolio_xirr
    _groww_portfolio_xirr = None

    lines = content.splitlines()

    # ── 1. Extract portfolio-level XIRR from the header section ──────────────
    # Header pattern:  "Total Investments,Current Portfolio Value,...,XIRR,..."
    # Values row immediately below that header row.
    for i, line in enumerate(lines):
        if "Total Investments" in line and "XIRR" in line:
            # Next non-empty line has the values
            for j in range(i + 1, min(i + 5, len(lines))):
                val_line = lines[j].strip()
                if val_line and not all(c == ',' for c in val_line):
                    parts = val_line.split(",")
                    # XIRR is the 5th column (index 4)
                    if len(parts) > 4:
                        raw = parts[4].strip().replace("%", "")
                        try:
                            _groww_portfolio_xirr = float(raw)
                        except ValueError:
                            pass
                    break
            break

    # ── 2. Find the holdings table header ────────────────────────────────────
    header_idx = None
    for i, line in enumerate(lines):
        if "Scheme Name" in line and "AMC" in line:
            header_idx = i
            break
    if header_idx is None:
        return []

    df = pd.read_csv(io.StringIO("\n".join(lines[header_idx:])))
    df.columns = [c.strip() for c in df.columns]

    holdings = []
    for _, row in df.iterrows():
        name = str(row.get("Scheme Name", "")).strip()
        if not name or name.lower() == "nan":
            continue
        inv = _to_float(row.get("Invested Value"))
        cur = _to_float(row.get("Current Value"))
        pnl = _to_float(row.get("Returns"))
        units = _to_float(row.get("Units"))

        # Absolute return % (not annualised)
        net_chg = round((cur - inv) / inv * 100, 4) if inv else 0.0

        # Per-fund annualised XIRR from the statement column
        xirr_raw = str(row.get("XIRR", "")).replace("%", "").strip()
        try:
            fund_xirr = float(xirr_raw) if xirr_raw else None
        except ValueError:
            fund_xirr = None

        holdings.append({
            "symbol": re.sub(r"[^A-Z0-9]", "", name.upper())[:20],
            "name": name,
            "asset_type": "MF",
            "sector": f"MF-{str(row.get('Sub-category', 'Equity')).strip()}",
            "quantity": units,
            "avg_cost": round(inv / units, 4) if units else 0.0,
            "ltp": round(cur / units, 4) if units else 0.0,
            "invested_value": inv,
            "current_value": cur,
            "pnl": pnl,
            "net_change_pct": net_chg,
            "xirr": fund_xirr,
            "daily_change": 0.0,
            "daily_change_pct": 0.0,
            "portfolio_weight": 0.0,
        })
    return holdings


# ── Tradebook / Order-history parsers ────────────────────────────────────────

def _detect_tradebook_format(content: str) -> str:
    """Return 'zerodha_tradebook' | 'groww_mf_orders' | 'unknown'."""
    first = content[:2000].lower()
    if "trade_type" in first or ("symbol" in first and "trade_date" in first):
        return "zerodha_tradebook"
    if "transaction type" in first and "fund name" in first:
        return "groww_mf_orders"
    # Zerodha uses "buy/sell" in trade_type col; check header
    header = content.splitlines()[0].lower() if content.strip() else ""
    if "trade_type" in header or ("qty" in header and "trade_date" in header):
        return "zerodha_tradebook"
    return "unknown"


def parse_zerodha_tradebook(content: str) -> List[Dict[str, Any]]:
    """Parse Zerodha Kite equity tradebook CSV.

    Expected columns (may vary slightly by export version):
      symbol, isin, trade_date, exchange, segment, series,
      trade_type, quantity, price, trade_id, order_id, order_execution_time
    """
    df = pd.read_csv(io.StringIO(content))
    df.columns = [c.strip().lower().replace(" ", "_") for c in df.columns]

    transactions = []
    for _, row in df.iterrows():
        symbol = str(row.get("symbol", "")).strip().upper()
        if not symbol or symbol == "NAN":
            continue
        trade_date = _to_date(row.get("trade_date") or row.get("order_execution_time"))
        if trade_date is None:
            continue
        trade_type_raw = str(row.get("trade_type", "")).strip().upper()
        if trade_type_raw in ("BUY", "B"):
            trade_type = "BUY"
        elif trade_type_raw in ("BONUS",):
            trade_type = "BONUS"
        elif trade_type_raw in ("SPLIT",):
            trade_type = "SPLIT"
        else:
            trade_type = "SELL"
        qty = _to_float(row.get("quantity") or row.get("qty"))
        price = _to_float(row.get("price"))
        # Bonus/split shares are issued at ₹0; amount is always 0 for these
        amount = round(qty * price, 2) if trade_type in ("BUY", "SELL") else 0.0
        transactions.append({
            "symbol": symbol,
            "name": symbol,   # for stocks/ETFs the NSE ticker is the name
            "trade_date": trade_date,
            "trade_type": trade_type,
            "quantity": qty,
            "price": price,
            "amount": amount,
            "source": "zerodha_tradebook",
        })
    return transactions


def parse_groww_mf_orders(content: str) -> List[Dict[str, Any]]:
    """Parse Groww MF order history CSV.

    Expected columns:
      Fund Name, Transaction Type, Amount, Units, NAV, Date, Status
    """
    df = pd.read_csv(io.StringIO(content))
    df.columns = [c.strip().lower().replace(" ", "_") for c in df.columns]

    transactions = []
    for _, row in df.iterrows():
        name = str(row.get("fund_name", "")).strip()
        if not name or name.lower() == "nan":
            continue
        symbol = re.sub(r"[^A-Z0-9]", "", name.upper())[:20]

        # Filter only completed orders
        status = str(row.get("status", "")).strip().upper()
        if status and status not in ("EXECUTED", "COMPLETED", "SUCCESS", "ALLOTTED"):
            continue

        trade_date = _to_date(row.get("date") or row.get("order_date"))
        if trade_date is None:
            continue

        tx_type_raw = str(row.get("transaction_type", "")).strip().upper()
        trade_type = "BUY" if "PURCHASE" in tx_type_raw or "BUY" in tx_type_raw or "SIP" in tx_type_raw else "SELL"

        amount = _to_float(row.get("amount"))
        units = _to_float(row.get("units"))
        nav = _to_float(row.get("nav"))
        if nav == 0 and units:
            nav = round(amount / units, 4) if units else 0.0
        price = nav if nav else (round(amount / units, 4) if units else 0.0)

        transactions.append({
            "symbol": symbol,
            "name": name,     # full fund name preserved for holdings reconstruction
            "trade_date": trade_date,
            "trade_type": trade_type,
            "quantity": units,
            "price": price,
            "amount": amount,
            "source": "groww_mf_orders",
        })
    return transactions


def parse_tradebook_csv(content: str) -> Dict[str, Any]:
    """Auto-detect and parse tradebook / MF-orders CSV.

    Returns:
        {
          "transactions": [...],
          "format": "zerodha_tradebook" | "groww_mf_orders" | "unknown",
          "error": None | str,
        }
    """
    fmt = _detect_tradebook_format(content)
    try:
        if fmt == "zerodha_tradebook":
            txns = parse_zerodha_tradebook(content)
        elif fmt == "groww_mf_orders":
            txns = parse_groww_mf_orders(content)
        else:
            return {"transactions": [], "format": fmt, "error": "Unknown tradebook format"}
        return {"transactions": txns, "format": fmt, "error": None}
    except Exception as exc:
        return {"transactions": [], "format": fmt, "error": str(exc)}


def parse_csv(content: str) -> List[Dict[str, Any]]:
    fmt = _detect_format(content)
    if fmt == "tickertape":
        return parse_tickertape(content)
    elif fmt == "kite_mf":
        return parse_kite_mf(content)
    elif fmt == "groww_mf":
        return parse_groww_mf(content)
    return []

