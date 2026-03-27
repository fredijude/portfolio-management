"""
Rebalancing service — computes target vs current allocation and
emits actionable buy/sell suggestions to reach the target model.
"""
from typing import List, Dict, Any

# Strategic 15-year allocation model (Phase 1 targets)
TARGET_ALLOCATION: Dict[str, float] = {
    "Banking": 10.0,
    "IT": 8.0,
    "Pharma": 7.0,
    "FMCG/Consumer": 6.0,
    "Gold ETF": 10.0,
    "InvIT/Infra": 5.0,
    "Intl Equity ETF": 5.0,
    "Auto": 5.0,
    "Real Estate": 3.0,
    "NBFC/Finance": 4.0,
    "Mutual Fund": 25.0,
    "MF-ELSS": 8.0,
    "Steel/Metals": 2.0,
    "Renewables/Energy": 2.0,
    "Consumer Discretionary": 3.0,
    "Hotels/Hospitality": 0.0,
    "IT ETF": 2.0,
    "Pharma ETF": 2.0,
    "Auto Ancillary": 2.0,
    "Other": 1.0,
}


def compute_rebalance(holdings: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Given a list of holding dicts (with current_value, sector, etc.),
    return a list of rebalance suggestions.
    """
    total_current = sum(h.get("current_value", 0) for h in holdings)
    if total_current == 0:
        return []

    # Current allocation by sector
    sector_current: Dict[str, float] = {}
    for h in holdings:
        sector = h.get("sector", "Other") or "Other"
        sector_current[sector] = sector_current.get(sector, 0) + h.get("current_value", 0)

    suggestions = []
    for h in holdings:
        sector = h.get("sector", "Other") or "Other"
        current_weight = (h.get("current_value", 0) / total_current) * 100
        target_sector_weight = TARGET_ALLOCATION.get(sector, 2.0)

        # Approximate per-holding target based on sector weight and number of holdings in sector
        sector_holdings = [x for x in holdings if x.get("sector") == sector]
        target_weight = target_sector_weight / max(len(sector_holdings), 1)

        delta = target_weight - current_weight

        if delta < -2:
            action = "SELL"
            reasoning = (
                f"Overweight in {sector} ({current_weight:.1f}% vs {target_weight:.1f}% target). "
                f"Trim by ~{abs(delta):.1f}% to rebalance."
            )
        elif delta > 2:
            action = "BUY"
            reasoning = (
                f"Underweight in {sector} ({current_weight:.1f}% vs {target_weight:.1f}% target). "
                f"Add ~{delta:.1f}% to reach allocation target."
            )
        else:
            action = "HOLD"
            reasoning = f"Within target band for {sector}. No action needed."

        suggestions.append({
            "symbol": h.get("symbol"),
            "name": h.get("name") or h.get("symbol"),
            "current_weight": round(current_weight, 2),
            "target_weight": round(target_weight, 2),
            "action": action,
            "delta_pct": round(delta, 2),
            "reasoning": reasoning,
        })

    suggestions.sort(key=lambda x: abs(x["delta_pct"]), reverse=True)
    return suggestions


def compute_sector_momentum(holdings: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Aggregate holdings by sector and emit a momentum signal for each sector.
    Signals:
      - "mean-reversion"  avg_daily < -1.5% AND avg_net < -5%  (deep multi-day red)
      - "dip-buy"         avg_daily < -0.5%                    (short-term pullback)
      - "bullish"         avg_daily >  0.5%                    (strong daily perf)
      - "neutral"         otherwise
    """
    sectors: Dict[str, Dict] = {}
    for h in holdings:
        s = h.get("sector") or "Other"
        if s not in sectors:
            sectors[s] = {
                "asset_types": set(),
                "daily_changes": [],
                "net_changes": [],
                "weight": 0.0,
                "symbols": [],
            }
        sectors[s]["asset_types"].add(h.get("asset_type", ""))
        sectors[s]["daily_changes"].append(h.get("daily_change_pct", 0.0))
        sectors[s]["net_changes"].append(h.get("net_change_pct", 0.0))
        sectors[s]["weight"] += h.get("portfolio_weight", 0.0)
        sectors[s]["symbols"].append(h.get("symbol", ""))

    result = []
    for sector, vals in sectors.items():
        n = len(vals["daily_changes"])
        avg_daily = sum(vals["daily_changes"]) / n if n else 0.0
        avg_net   = sum(vals["net_changes"])   / n if n else 0.0

        if avg_daily < -1.5 and avg_net < -5:
            signal = "mean-reversion"
        elif avg_daily < -0.5:
            signal = "dip-buy"
        elif avg_daily > 0.5:
            signal = "bullish"
        else:
            signal = "neutral"

        result.append({
            "sector": sector,
            "asset_types": sorted(vals["asset_types"]),
            "holding_count": n,
            "avg_daily_change_pct": round(avg_daily, 3),
            "avg_net_change_pct": round(avg_net, 3),
            "total_weight_pct": round(vals["weight"], 2),
            "signal": signal,
            "top_holdings": vals["symbols"][:3],
        })

    # Sort worst daily performers first (most urgent for mean-reversion/dip-buy)
    result.sort(key=lambda x: x["avg_daily_change_pct"])
    return result


def compute_sector_allocation(holdings: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    total = sum(h.get("current_value", 0) for h in holdings)
    sectors: Dict[str, Dict[str, float]] = {}
    for h in holdings:
        s = h.get("sector", "Other") or "Other"
        if s not in sectors:
            sectors[s] = {"invested": 0, "current": 0, "pnl": 0}
        sectors[s]["invested"] += h.get("invested_value", 0)
        sectors[s]["current"] += h.get("current_value", 0)
        sectors[s]["pnl"] += h.get("pnl", 0)

    result = []
    for sector, vals in sorted(sectors.items(), key=lambda x: -x[1]["current"]):
        result.append({
            "sector": sector,
            "invested": round(vals["invested"], 2),
            "current": round(vals["current"], 2),
            "pnl": round(vals["pnl"], 2),
            "weight_pct": round((vals["current"] / total * 100) if total else 0, 2),
        })
    return result

