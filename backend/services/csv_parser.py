"""
Parses three CSV formats exported from Tickertape / Zerodha / Groww:
  1. Tickertape Holdings export  (stocks + ETFs)
  2. Zerodha Kite MF Holdings export
  3. Groww / CAMS Detailed MF Statement
"""
import io
import re
import pandas as pd
from typing import List, Dict, Any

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


def parse_groww_mf(content: str) -> List[Dict[str, Any]]:
    """Parse Groww / CAMS detailed MF statement CSV."""
    lines = content.splitlines()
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
        xirr_raw = str(row.get("XIRR", "0")).replace("%", "").strip()
        net_chg = float(xirr_raw) if xirr_raw else 0.0
        holdings.append({
            "symbol": re.sub(r"[^A-Z0-9]", "", name.upper())[:20],
            "name": name,
            "asset_type": "MF",
            "sector": f"MF-{str(row.get('Sub-category', 'Equity')).strip()}",
            "quantity": _to_float(row.get("Units")),
            "avg_cost": inv / max(_to_float(row.get("Units")), 1),
            "ltp": cur / max(_to_float(row.get("Units")), 1),
            "invested_value": inv,
            "current_value": cur,
            "pnl": pnl,
            "net_change_pct": net_chg,
            "daily_change": 0.0,
            "daily_change_pct": 0.0,
            "portfolio_weight": 0.0,
        })
    return holdings


def parse_csv(content: str) -> List[Dict[str, Any]]:
    fmt = _detect_format(content)
    if fmt == "tickertape":
        return parse_tickertape(content)
    elif fmt == "kite_mf":
        return parse_kite_mf(content)
    elif fmt == "groww_mf":
        return parse_groww_mf(content)
    return []

