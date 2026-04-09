"""
AI suggestion service — sends each holding to OpenAI and returns a
structured deep-dive analysis (action, reasoning, confidence, target_weight,
fundamental_analysis, technical_outlook, risk_assessment, swot,
sector_tailwind, macro_sensitivity, tax_note).
Falls back to a rich rule-based analysis when OPENAI_API_KEY is unset.
"""
import os
import json
import asyncio
from typing import Dict, Any, Optional
from dotenv import load_dotenv

load_dotenv()

OPENAI_API_KEY: Optional[str] = os.getenv("OPENAI_API_KEY")

DIWORSIFICATION_THRESHOLD = 25   # flag if total_holdings exceeds this

# ---------------------------------------------------------------------------
# Sector-specific knowledge tables (used by rule-based fallback)
# ---------------------------------------------------------------------------
_SECTOR_RISKS: Dict[str, str] = {
    "Banking & Finance": "NPA cycle risk; RBI rate decisions and credit-deposit ratio tightening.",
    "Information Technology": "USD/INR currency headwinds; client discretionary-spend cuts and visa cost pressures.",
    "Pharmaceuticals": "USFDA inspection risk; pricing pressure in the US generics market.",
    "FMCG": "Rural demand softness; rising input costs squeezing gross margins.",
    "Energy": "Crude-oil price volatility; government-mandated price caps on downstream products.",
    "Metals & Mining": "Chinese demand slowdown and global over-capacity weighing on realisation prices.",
    "Automobile": "EV transition capex overhang; supply-chain semiconductor dependency.",
    "Real Estate": "Affordability constraints in metro markets; developer execution and inventory risk.",
    "Infrastructure": "Long gestation periods; interest-rate sensitivity on leveraged project SPVs.",
    "Gold": "Fed policy pivot uncertainty; USD strength can depress INR-denominated returns.",
    "International": "Hedging costs erode returns; foreign regulatory and geopolitical exposure.",
    "ELSS / Tax Saver": "3-year lock-in limits liquidity; equity market risk with no capital guarantee.",
    "Mutual Fund": "Expense ratio drag compounds over time; manager alpha not guaranteed.",
    "Diversified": "Broad market risk; performance correlated to index during corrections.",
}

_SECTOR_OPPORTUNITIES: Dict[str, str] = {
    "Banking & Finance": "Credit-cycle upcycle post-NPL clean-up; rate-cut tailwinds for NIMs.",
    "Information Technology": "AI-led deal revival and cloud migration pipelines; strong dividend yields.",
    "Pharmaceuticals": "Biosimilar market expansion; CDMO opportunity from China+1 supply-chain shifts.",
    "FMCG": "Rural recovery and premiumisation trend; distribution network as a structural moat.",
    "Energy": "Green-energy transition investments and LNG import infrastructure buildout.",
    "Metals & Mining": "India's infrastructure capex supercycle driving domestic steel consumption.",
    "Automobile": "EV adoption acceleration; export expansion into ASEAN and African markets.",
    "Real Estate": "Supply constraints in Tier-1 cities; strong NRI demand and RERA-driven trust.",
    "Infrastructure": "Government's ₹11 lakh-crore capex pipeline; InvIT monetisation opportunities.",
    "Gold": "Central bank accumulation and geopolitical safe-haven demand; INR depreciation hedge.",
    "International": "Rupee depreciation hedge; exposure to global tech secular growth themes.",
    "ELSS / Tax Saver": "80C tax benefit enhances effective return by up to 30%; compounding equity returns.",
    "Mutual Fund": "Diversification and professional management; SIP discipline smooths entry cost.",
    "Diversified": "Broad participation in India's multi-decade growth story.",
}

_SECTOR_FUNDAMENTALS: Dict[str, str] = {
    "Banking & Finance": "Evaluate NIM expansion vs. credit-cost trend; GNPA/NNPA ratios and PCR are key.",
    "Information Technology": "Revenue-growth consistency and deal-TCV are primary valuation drivers.",
    "Pharmaceuticals": "Pipeline depth, ANDA approvals, and domestic formulation mix matter most.",
    "FMCG": "Volume growth ex-price is the core metric; watch distribution reach and brand strength.",
    "Energy": "Refining margins (GRMs) and upstream reserve-replacement ratios drive valuations.",
    "Metals & Mining": "EBITDA per tonne and capacity utilisation are the primary operating metrics.",
    "Automobile": "EV mix shift, ASP improvement, and export revenue diversification are key.",
    "Real Estate": "Pre-sales, collections, and net-debt-to-equity are the critical metrics.",
    "Infrastructure": "Order-book coverage and execution track record determine earnings visibility.",
    "Gold": "Tracks international spot price (USD/oz) adjusted for INR; no earnings multiple applies.",
    "International": "Underlying index or fund category determines applicable valuation framework.",
    "ELSS / Tax Saver": "Compare 3-yr CAGR against category average; assess fund-manager tenure stability.",
    "Mutual Fund": "Review rolling returns, Sharpe ratio, and AUM growth vs. category peers.",
    "Diversified": "Broad index valuation (Nifty P/E, P/B) relative to long-run averages.",
}


_SECTOR_TAILWIND: Dict[str, str] = {
    "Banking & Finance": "Strong — India's credit-to-GDP (~56%) has significant headroom vs. EM peers; formalisation, GST compliance, and RBI's financial-inclusion push support 15%+ credit CAGR over 15 years.",
    "Information Technology": "Moderate — AI-led deal revival and cloud migration underpin medium-term growth, but automation compresses headcount billing and pricing power over a 15-year horizon.",
    "Pharmaceuticals": "Strong — India's CDMO boom, US generics market-share gain, and rising domestic healthcare spend (~3% of GDP) provide multi-decade structural growth drivers.",
    "FMCG": "Moderate — rural consumption recovery and premiumisation are structural, but input-cost inflation and slower rural income growth moderate the tailwind.",
    "Energy": "Moderate — India's energy-transition investments support long-run capex, but fossil-fuel regulatory risk and subsidy overhang create medium-term headwinds.",
    "Metals & Mining": "Moderate — India's ₹11 lakh-crore infrastructure capex pipeline is a structural demand driver, but cyclical commodity price swings moderate the long-term tailwind.",
    "Automobile": "Strong — India's vehicle penetration (31/1,000 people) is among the lowest globally; EV policy support and export ambitions underpin a decade-long volume upcycle.",
    "Real Estate": "Moderate — urbanisation and housing deficit are structural positives, but affordability constraints in metro markets and developer execution risk limit the rating.",
    "Infrastructure": "Strong — PM Gati Shakti initiative, NIP (₹111 lakh Cr), and InvIT monetisation create a 15-year visible capex pipeline with strong policy commitment.",
    "Gold": "Weak — gold provides inflation hedging and portfolio ballast, but structural equity outperformance over 15+ years makes it tactical rather than a strategic core holding.",
    "International": "Moderate — rupee depreciation hedge and global tech exposure are positive, but hedging costs and geopolitical risk moderate the tailwind for Indian retail investors.",
    "ELSS / Tax Saver": "Strong — 80C tax shield amplifies effective CAGR; 3-year lock-in enforces discipline; equity compounding over 15 years makes this a high-utility vehicle.",
    "Mutual Fund": "Moderate — professional management and SIP discipline are structural advantages; long-run tailwind depends on underlying sector and fund-manager consistency.",
    "Diversified": "Moderate — broad India equity exposure participates in the structural growth story; tailwind reflects the diversified nature of underlying drivers.",
}

_SECTOR_MACRO_SENSITIVITY: Dict[str, str] = {
    "Banking & Finance": "High — directly exposed to RBI rate cycles (NIMs contract/expand), INR depreciation (imported-inflation affects credit cost), and global risk-off (FII sell-off drives valuation de-rating).",
    "Information Technology": "Medium — USD revenue provides INR depreciation hedge, but global risk-off reduces client tech budgets; rate sensitivity is indirect via valuation multiple compression.",
    "Pharmaceuticals": "Low — domestic formulations insulated from macro shocks; US generics are USD-denominated (INR depreciation is a tailwind); RBI rate changes have minimal direct impact.",
    "FMCG": "Low — demand is non-cyclical; rural sensitivity to monsoon and agri-income is higher than RBI rates; INR depreciation raises import input costs marginally.",
    "Energy": "High — crude oil prices are USD-denominated (INR depreciation is directly inflationary); RBI rate hikes compress consumer discretionary spend on fuel.",
    "Metals & Mining": "High — commodity prices are globally determined; INR depreciation raises import costs; Chinese demand and US rate cycles drive global metal prices.",
    "Automobile": "Medium — steel and semiconductor costs are import-linked (INR-sensitive); consumer financing rates are RBI-sensitive; export revenue provides partial macro hedge.",
    "Real Estate": "High — home-loan rates are directly linked to RBI repo rate; construction input costs rise with INR depreciation; FII outflows trigger broader sentiment risk.",
    "Infrastructure": "Medium — long-gestation projects are financed at floating rates (RBI-sensitive); government commitment provides policy stability offsetting some macro sensitivity.",
    "Gold": "Medium — inversely correlated with US real rates; INR depreciation is a tailwind for INR-denominated returns; global risk-off events are a positive catalyst.",
    "International": "High — full exposure to global risk-off events, USD/INR movements, and foreign regulatory changes; hedging costs linked to interest-rate differentials.",
    "ELSS / Tax Saver": "Medium — equity market beta makes this RBI-rate-sensitive via valuation multiples; 3-year lock-in limits forced selling during risk-off, reducing behavioural sensitivity.",
    "Mutual Fund": "Medium — sensitivity depends on underlying holdings; equity MFs are rate-sensitive via valuation; debt MFs are directly rate-sensitive via bond prices.",
    "Diversified": "Medium — broad market exposure mirrors Nifty50; RBI rate decisions and FII/DII flows are the primary macro drivers.",
}


def _sector_key(sector: Optional[str]) -> str:
    if not sector:
        return "Diversified"
    s = sector.lower()
    for key in _SECTOR_RISKS:
        if any(word in s for word in key.lower().split()):
            return key
    return "Diversified"


# ---------------------------------------------------------------------------
# Mutual-Fund AUM reference table (approximate, as of 2024-25)
# Key = partial symbol / fund-family prefix; Value = (aum_cr, comment)
# ---------------------------------------------------------------------------
_MF_AUM: Dict[str, tuple] = {
    "HDFCMIDCAP":       (80000,  "one of India's largest mid-cap funds — size-drag risk on nimble stock-picking is elevated"),
    "HDFCFLEXI":        (65000,  "mega-cap flexi-fund — large AUM constrains meaningful small/mid-cap positions"),
    "SBIMAGNUM":        (35000,  "large ELSS fund — 3-yr lock-in provides stability; AUM manageable for blend strategy"),
    "SBIBLUECHIP":      (50000,  "large-cap focussed; AUM suits index-like deployment without significant drag"),
    "ICICIPRUFLEXICAP": (55000,  "seasoned flexi-cap with diversified mandate — AUM broadly manageable"),
    "AXISNIFTY50":      (20000,  "passive Nifty50 index fund — AUM irrelevant to alpha; track error is key metric"),
    "MIRAEASSET":       (45000,  "established multi-cap — AUM within comfortable range for large-cap tilt"),
    "PPFAS":            (90000,  "Parag Parikh flexi-cap — very large AUM; manager has guided on capacity constraints"),
    "AXISMIDCAP":       (30000,  "mid-cap mandate under capacity pressure; watch category-relative alpha erosion"),
    "KOTAKEMERGENT":    (28000,  "emerging-equity/mid-small focus; large AUM limits agility in small-cap picks"),
    "NIPPONINDIASMALL": (55000,  "one of India's largest small-cap funds — manager has soft-closed inflows; alpha erosion risk"),
    "HDFCSMALLCAP":     (30000,  "small-cap fund with high AUM; deployment in illiquid counters can move prices"),
    "SBISMALLCAP":      (32000,  "small-cap — temporarily paused fresh lump-sum; size-drag is a documented concern"),
    "UTINIFTY50":       (22000,  "passive; AUM not a drag — expense ratio and tracking error are the only metrics"),
    "DSPNIFTY":         (8000,   "passive index; AUM manageable with no active-management drag"),
}


def _mf_aum_insight(symbol: str) -> Optional[str]:
    """Return an AUM commentary string if the fund symbol matches a known entry."""
    sym_up = symbol.upper().replace(" ", "").replace("-", "")
    for key, (aum_cr, comment) in _MF_AUM.items():
        if key in sym_up or sym_up.startswith(key[:10]):
            aum_label = f"₹{aum_cr:,} Cr" if aum_cr >= 1000 else f"₹{aum_cr} Cr"
            return (
                f"AUM ≈ {aum_label}: {comment}. "
                "Compare rolling 1/3/5-yr returns against category median — "
                "persistent alpha erosion vs. category average is an early warning sign of size-drag."
            )
    return None


def get_aum_flag(aum_cr: float, mf_category: str) -> str:
    """
    Returns a human-readable AUM risk flag based on category thresholds.

    Thresholds (empirically observed alpha-drag breakpoints):
      Mid/Small-cap   : >₹30,000 Cr  → High drag risk (liquidity constraints)
      Flexi/Large-cap : >₹60,000 Cr  → Moderate drag risk
      Debt/Liquid     : AUM rarely constrains alpha; flag only if >₹2,00,000 Cr
    """
    category_lower = mf_category.lower()
    if any(k in category_lower for k in ("mid", "small", "micro")):
        threshold, label = 30_000, "mid/small-cap"
        if aum_cr > threshold:
            return (f"⚠ HIGH — ₹{aum_cr:,.0f} Cr exceeds ₹{threshold:,} Cr {label} "
                    "threshold; liquidity drag likely")
    elif any(k in category_lower for k in ("flexi", "large", "multi", "focused")):
        threshold, label = 60_000, "flexi/large-cap"
        if aum_cr > threshold:
            return (f"⚠ MODERATE — ₹{aum_cr:,.0f} Cr exceeds ₹{threshold:,} Cr {label} "
                    "threshold; watch alpha decay")
    elif any(k in category_lower for k in ("debt", "liquid", "overnight", "gilt")):
        threshold = 2_00_000
        if aum_cr > threshold:
            return "⚠ ELEVATED — unusually large for debt category; re-check fund objectives"
    return f"✓ OK — ₹{aum_cr:,.0f} Cr within acceptable range for {mf_category}"


def er_drag_example(expense_ratio: float, horizon: int, gross_cagr: float = 12.0) -> str:
    """
    Illustrates total wealth erosion from expense ratio over the horizon.
    Compares (gross_cagr - ER) compounded vs gross_cagr compounded.
    Returns a formatted string e.g. '~18% of terminal corpus'.
    """
    net_cagr = gross_cagr - expense_ratio
    gross_corpus = (1 + gross_cagr / 100) ** horizon
    net_corpus   = (1 + net_cagr   / 100) ** horizon
    drag_pct     = (gross_corpus - net_corpus) / gross_corpus * 100
    return f"~{drag_pct:.0f}% of terminal corpus"


# ---------------------------------------------------------------------------
# Rule-based deep-dive helpers
# ---------------------------------------------------------------------------

def _fundamental_analysis(holding: Dict[str, Any], horizon: int = 15) -> str:
    sym = holding.get("symbol", "This asset")
    asset = holding.get("asset_type", "STOCK")
    avg_cost = holding.get("avg_cost", 0)
    ltp = holding.get("ltp", 0)
    pnl_pct = holding.get("net_change_pct", 0)
    invested = holding.get("invested_value", 0)
    current = holding.get("current_value", 0)
    sk = _sector_key(holding.get("sector"))
    base = _SECTOR_FUNDAMENTALS.get(sk, _SECTOR_FUNDAMENTALS["Diversified"])

    price_vs_cost = (
        f"Avg cost ₹{avg_cost:,.2f} vs LTP ₹{ltp:,.2f} "
        f"({pnl_pct:+.1f}% cumulative return; ₹{invested:,.0f} → ₹{current:,.0f})."
    )
    horizon_note = (
        f"In a {horizon}-year compounding journey, sustained double-digit CAGR is the wealth-creation benchmark."
    )

    if asset == "MF":
        aum_note = _mf_aum_insight(sym)
        aum_line = f" {aum_note}" if aum_note else (
            f" Verify AUM against category peers — outsized AUM in mid/small-cap mandates "
            f"can impair alpha generation over a {horizon}-year horizon."
        )
        return (
            f"{sym} is a Mutual Fund. {base} {price_vs_cost} {horizon_note}"
            f"{aum_line} "
            "Key metrics: Expense Ratio vs. direct-plan category average; 5-yr rolling Sharpe ratio; "
            "fund-manager tenure and consistency of alpha over market cycles."
        )
    elif asset == "ETF":
        return (
            f"{sym} is an ETF — a passive vehicle ideal for long-horizon core allocation. "
            f"Tracking error and liquidity (bid-ask spread) are the primary metrics. "
            f"{base} {price_vs_cost} {horizon_note} "
            f"Over {horizon} years, low-cost index exposure typically outperforms most active peers net-of-fees."
        )
    else:
        return (
            f"{sym} is an Indian equity. {base} {price_vs_cost} {horizon_note} "
            f"For a {horizon}-year hold, prioritise earnings-growth runway, debt-to-equity trajectory, "
            "and competitive moat depth over short-term P/E. "
            "Cross-check current P/E vs. 5-yr sector median and Debt/Equity trend for valuation discipline."
        )


def _technical_outlook(holding: Dict[str, Any], horizon: int = 15) -> str:
    sym = holding.get("symbol", "This asset")
    avg_cost = holding.get("avg_cost", 0)
    ltp = holding.get("ltp", 0)
    pnl_pct = holding.get("net_change_pct", 0)
    daily = holding.get("daily_change_pct", 0)

    price_ctx = f"avg cost ₹{avg_cost:,.2f}, LTP ₹{ltp:,.2f}, net {pnl_pct:+.1f}%; today {daily:+.2f}%"

    if pnl_pct >= 30 and daily >= 0:
        trend = "confirmed uptrend above cost basis"
        signal = "momentum is intact; trail a stop-loss at −8% from current levels."
        horizon_note = f"Over a {horizon}-year horizon, strong momentum stocks tend to sustain outperformance if fundamentals remain intact — avoid over-trimming winners."
    elif pnl_pct >= 10 and daily < 0:
        trend = "medium-term uptrend but experiencing a short-term pullback"
        signal = "watch the 20-DMA; a bounce here would confirm the trend is still valid."
        horizon_note = f"Short-term dips in quality compounders are often buying opportunities in a {horizon}-year wealth plan — do not let short-term noise trigger premature exits."
    elif pnl_pct < 0 and daily > 0:
        trend = "below cost basis but showing intraday recovery"
        signal = "look for two consecutive positive closes above the purchase price before adding."
        horizon_note = f"Evaluate whether the underlying thesis is intact; averaging down is only justified if the {horizon}-year conviction hasn't changed."
    elif pnl_pct < -15:
        trend = "in a sustained downtrend well below cost basis"
        signal = "risk of further downside; wait for a confirmed base (3 weeks of sideways action) before re-evaluating."
        horizon_note = f"For a {horizon}-year goal, capital preservation takes priority — a loss cut and redeployment into a stronger compounder often outperforms 'hope' averaging."
    else:
        trend = "range-bound near cost basis"
        signal = "no clear directional bias; accumulate gradually on dips below −3% from cost."
        horizon_note = f"Gradual accumulation at fair value is a sound strategy for a {horizon}-year investor — avoid lump-sum deployment in sideways markets."

    return (
        f"{sym} is in a {trend} ({price_ctx}). "
        f"Short-term signal: {signal} "
        f"{horizon}-year perspective: {horizon_note}"
    )


def _risk_assessment(holding: Dict[str, Any], target_weight: float = 0.0, total_holdings: int = 0, horizon: int = 15) -> str:
    sym = holding.get("symbol", "This asset")
    weight = holding.get("portfolio_weight", 0)
    pnl_pct = holding.get("net_change_pct", 0)
    daily = holding.get("daily_change_pct", 0)
    sk = _sector_key(holding.get("sector"))
    sector_risk = _SECTOR_RISKS.get(sk, "General market and liquidity risk.")

    # Concentration check with quantitative context
    if weight > 10:
        concentration = (
            f" HIGH CONCENTRATION ALERT: {sym} at {weight:.1f}% (net P&L {pnl_pct:+.1f}%, today {daily:+.2f}%) "
            "is a top-heavy position — single-asset failure risk is elevated; trim toward 8% or below."
        )
    elif weight > 8:
        concentration = (
            f" Concentration note: {sym} represents {weight:.1f}% (net {pnl_pct:+.1f}%) — approaching the upper "
            "safety band; monitor for further appreciation before trimming."
        )
    else:
        concentration = f" Portfolio weight {weight:.1f}% (net {pnl_pct:+.1f}%, today {daily:+.2f}%) is within healthy diversification limits."

    # Allocation gap vs target
    if target_weight > 0:
        delta = weight - target_weight
        if delta > 2:
            alloc = (
                f" Allocation gap: {weight:.1f}% current vs {target_weight:.1f}% target — "
                f"OVERWEIGHT by {delta:.1f}%; consider trimming to reach the {horizon}-year model."
            )
        elif delta < -2:
            alloc = (
                f" Allocation gap: {weight:.1f}% current vs {target_weight:.1f}% target — "
                f"UNDERWEIGHT by {abs(delta):.1f}%; incremental additions aligned with the {horizon}-year plan."
            )
        else:
            alloc = f" Allocation at {weight:.1f}% is OPTIMAL relative to the {target_weight:.1f}% {horizon}-year target."
        concentration += alloc

    # Diworsification check
    if total_holdings > 25:
        diworsi = (
            f" DIWORSIFICATION RISK: Portfolio holds {total_holdings} positions — "
            "beyond 20–25 holdings, marginal diversification benefit collapses while monitoring overhead rises. "
            "Consider consolidating tail positions (<1%) into higher-conviction ideas."
        )
        concentration += diworsi
    elif total_holdings > 20:
        concentration += (
            f" Portfolio breadth ({total_holdings} holdings) is at the upper limit; "
            "avoid adding new positions without removing a weaker one."
        )

    return f"Sector-specific risk: {sector_risk}{concentration}"


def _swot(holding: Dict[str, Any], target_weight: float = 0.0, horizon: int = 15) -> str:
    sym = holding.get("symbol", "This asset")
    pnl_pct = holding.get("net_change_pct", 0)
    weight = holding.get("portfolio_weight", 0)
    avg_cost = holding.get("avg_cost", 0)
    ltp = holding.get("ltp", 0)
    sk = _sector_key(holding.get("sector"))

    strength = (
        f"Strong positive return of {pnl_pct:.1f}% (avg cost ₹{avg_cost:,.2f} → LTP ₹{ltp:,.2f}) with disciplined position sizing — "
        f"a compounding asset well-suited to a {horizon}-year growth mandate."
        if pnl_pct >= 10
        else f"Defensive sector exposure; position size of {weight:.1f}% limits downside impact in volatile markets."
    )
    weakness = (
        f"Underperformance of {pnl_pct:.1f}% vs. cost (avg ₹{avg_cost:,.2f}); may signal execution risk or structural sector headwinds."
        if pnl_pct < 0
        else (
            f"High concentration ({weight:.1f}%) amplifies single-stock volatility in drawdown scenarios."
            if weight > 8
            else "Limited near-term catalysts visible from quantitative data alone; thesis requires qualitative validation."
        )
    )
    opportunity = _SECTOR_OPPORTUNITIES.get(sk, "Participation in India's multi-decade growth narrative.")

    # Enhance threat with allocation context
    threat_base = _SECTOR_RISKS.get(sk, "General market and liquidity risk.")
    if target_weight > 0 and weight - target_weight > 3:
        threat = f"{threat_base} Additionally, overweight position ({weight:.1f}% vs {target_weight:.1f}% target) magnifies sector drawdown impact."
    else:
        threat = threat_base

    return json.dumps({
        "Strengths": strength,
        "Weaknesses": weakness,
        "Opportunities": opportunity,
        "Threats": threat,
    })


def _tax_note(action: str, pnl_pct: float) -> str:
    """Rule-based STCG/LTCG guidance based on action and P&L sign."""
    if action == "HOLD":
        return "N/A — HOLD"
    if action == "BUY":
        return (
            "No immediate tax implication on purchase; plan future exits post 12 months "
            "to qualify for LTCG at 10% (above ₹1L exemption) rather than STCG at 15%."
        )
    # SELL or REBALANCE
    if pnl_pct > 0:
        return (
            "Realising gains: if holding period < 12 months, STCG at 15% applies; "
            "if ≥12 months, LTCG at 10% (above ₹1L annual exemption) — "
            "plan the exit in the new financial year to optimise tax timing."
        )
    return (
        "Realising a loss: tax-loss harvesting can offset capital gains elsewhere — "
        "confirm holding period for STCL vs. LTCL classification before executing."
    )


def _sector_tailwind_note(sector: Optional[str], horizon: int) -> str:
    """Return a sector tailwind sentence for the rule-based path."""
    sk = _sector_key(sector)
    return _SECTOR_TAILWIND.get(
        sk,
        f"Moderate — broad India equity participation captures the {horizon}-year "
        "structural growth story; specific tailwind depends on underlying holdings.",
    )


def _sector_macro_sensitivity_note(sector: Optional[str]) -> str:
    """Return a macro sensitivity sentence for the rule-based path."""
    sk = _sector_key(sector)
    return _SECTOR_MACRO_SENSITIVITY.get(
        sk,
        "Medium — sensitivity mirrors broad market indices; RBI rate decisions "
        "and FII/DII flows are the primary macro drivers.",
    )


def _rule_based_suggestion(
    holding: Dict[str, Any],
    target_weight: float = 0.0,
    total_holdings: int = 0,
    horizon: int = 15,
) -> Dict[str, Any]:
    """Rich deterministic fallback when no OpenAI key is configured."""
    pnl_pct = holding.get("net_change_pct", 0)
    weight = holding.get("portfolio_weight", 0)
    avg_cost = holding.get("avg_cost", 0)
    ltp = holding.get("ltp", 0)
    daily = holding.get("daily_change_pct", 0)
    sym = holding.get("symbol", "This asset")

    # Allocation-aware action selection
    alloc_delta = weight - target_weight if target_weight > 0 else 0.0

    if pnl_pct <= -20:
        action, confidence = "SELL", 75
        reasoning = (
            f"{sym} has lost {pnl_pct:.1f}% from avg cost ₹{avg_cost:,.2f} (LTP ₹{ltp:,.2f}) — "
            f"severe underperformance. Exiting and redeploying into higher-conviction {horizon}-year "
            "compounders is recommended."
        )
    elif pnl_pct <= -8:
        action, confidence = "HOLD", 60
        reasoning = (
            f"{sym} is down {pnl_pct:.1f}% (avg ₹{avg_cost:,.2f} → LTP ₹{ltp:,.2f}). "
            f"Monitor closely; short-term weakness may recover if the sector thesis for "
            f"the next {horizon} years remains intact."
        )
    elif pnl_pct >= 80 and weight > 5:
        action, confidence = "REBALANCE", 80
        reasoning = (
            f"{sym} has surged {pnl_pct:.1f}% (avg ₹{avg_cost:,.2f} → LTP ₹{ltp:,.2f}) and now "
            f"represents {weight:.1f}% of the portfolio (target: {target_weight:.1f}%). "
            f"Concentration risk is elevated — trim to lock in partial gains and restore {horizon}-year model alignment."
        )
    elif alloc_delta > 3:
        action, confidence = "REBALANCE", 72
        reasoning = (
            f"{sym} is OVERWEIGHT at {weight:.1f}% vs. the {target_weight:.1f}% {horizon}-year target "
            f"(delta: +{alloc_delta:.1f}%; net P&L {pnl_pct:+.1f}%, today {daily:+.2f}%). "
            "Trim incrementally to realign without triggering tax events."
        )
    elif alloc_delta < -3 and pnl_pct >= 0:
        action, confidence = "BUY", 68
        reasoning = (
            f"{sym} is UNDERWEIGHT at {weight:.1f}% vs. the {target_weight:.1f}% {horizon}-year target "
            f"(gap: {alloc_delta:.1f}%; LTP ₹{ltp:,.2f}, net {pnl_pct:+.1f}%). "
            "Incremental addition aligns with the strategic model and benefits from rupee-cost averaging."
        )
    elif pnl_pct >= 15:
        action, confidence = "HOLD", 70
        reasoning = (
            f"{sym} is up {pnl_pct:.1f}% (LTP ₹{ltp:,.2f} vs avg ₹{avg_cost:,.2f}) — a strong performer. "
            f"Hold unless weight materially exceeds the {target_weight:.1f}% target; "
            f"let compounding work over the {horizon}-year horizon."
        )
    else:
        action, confidence = "HOLD", 65
        reasoning = (
            f"{sym} is within normal range at {pnl_pct:.1f}% (LTP ₹{ltp:,.2f}, avg ₹{avg_cost:,.2f}), "
            f"portfolio weight {weight:.1f}% (target: {target_weight:.1f}%). "
            "No immediate action; review at next quarterly rebalancing."
        )

    # Suggested target_weight: respect caller's target if provided, else cap at 8%
    suggested_tw = round(target_weight, 1) if target_weight > 0 else round(max(1.0, min(weight, 8.0)), 1)
    pnl_pct = holding.get("net_change_pct", 0)
    return {
        "action": action,
        "reasoning": reasoning,
        "confidence": confidence,
        "target_weight": suggested_tw,
        "fundamental_analysis": _fundamental_analysis(holding, horizon),
        "technical_outlook": _technical_outlook(holding, horizon),
        "risk_assessment": _risk_assessment(holding, target_weight, total_holdings, horizon),
        "swot": _swot(holding, target_weight, horizon),
        "sector_tailwind":   _sector_tailwind_note(holding.get("sector"), horizon),
        "macro_sensitivity": _sector_macro_sensitivity_note(holding.get("sector")),
        "tax_note":          _tax_note(action, pnl_pct),
    }


# ---------------------------------------------------------------------------
# Prompt templates for OpenAI path  —  v2
# ---------------------------------------------------------------------------

SYSTEM_PROMPT_TEMPLATE = """
You are a senior Indian equity and mutual-fund portfolio manager with 20+ years of
experience managing HNI and retail wealth on NSE/BSE. Your mandate is long-term
wealth creation, not short-term trading.

\u2501\u2501\u2501 INVESTOR MANDATE \u2501\u2501\u2501
Horizon  : {horizon} years
Goal     : Maximise risk-adjusted compounding within a strategic target-allocation model.
           Every recommendation must explicitly serve this {horizon}-year goal.

\u2501\u2501\u2501 REASONING PROTOCOL \u2501\u2501\u2501
Before producing the final JSON, silently work through these steps (do NOT output the steps):
  1. Compare ltp vs avg_cost \u2192 classify the position: deep-profit / moderate-profit /
     at-cost / moderate-loss / deep-loss (>30% loss).
  2. Compare portfolio_weight vs target_weight \u2192 derive allocation_status and gap magnitude.
  3. For STOCKS  : check P/E vs sector median, net_change_pct trend, daily momentum.
  4. For MF/ETFs : check expense_ratio drag, AUM-size risk, rolling-alpha vs category peers.
  5. Decide action using the decision matrix below.
  6. Draft each JSON field, ensuring EVERY field cites at least one actual number.

\u2501\u2501\u2501 ACTION DECISION MATRIX \u2501\u2501\u2501
  BUY       \u2192 fundamentally sound AND (underweight by >2% OR ltp meaningfully below intrinsic value)
  SELL      \u2192 fundamentally impaired OR deep-loss with no recovery thesis OR overweight by >5%
  HOLD      \u2192 within \xb12% of target weight AND no fundamental red flag
  REBALANCE \u2192 |portfolio_weight - target_weight| > 3%  [hard rule \u2014 overrides other signals]
              Exception: do NOT trigger REBALANCE on a position with unrealised STCG < 12 months
              old unless the gap exceeds 6%; note the tax implication in tax_note.

\u2501\u2501\u2501 OUTPUT SCHEMA \u2501\u2501\u2501
Return a single valid JSON object with EXACTLY these 10 keys.
No markdown fences. No text outside the JSON. No trailing commas.

{{
  "action"              : "<BUY|SELL|HOLD|REBALANCE>",

  "reasoning"           : "<2\u20133 sentences. MUST cite: avg_cost, ltp, net_change_pct,
                            portfolio_weight, target_weight, allocation_gap, and daily_change_pct.
                            State the {horizon}-year implication in the final sentence.>",

  "confidence"          : <integer 0\u2013100>,

  "target_weight"       : <float \u2014 suggested portfolio weight %; anchor near provided {horizon}-yr target;
                           adjust \xb11.5% max from provided target based on your conviction>,

  "fundamental_analysis": "<3 sentences covering in order:
                            (a) STOCKS: valuation \u2014 P/E vs sector median, net_change_pct vs earnings growth;
                                MFs: expense_ratio drag on net returns, category alpha vs peers;
                            (b) STOCKS: earnings quality \u2014 ROE, ROCE, debt-to-equity trend, promoter holding;
                                MFs: AUM-size risk \u2014 flag if AUM > \u20b930,000 Cr for mid/small-cap or
                                     > \u20b960,000 Cr for flexi/large-cap as liquidity-drag risk;
                            (c) {horizon}-year compounding potential \u2014 earnings-growth runway,
                                sector penetration headroom, or fund manager alpha sustainability.>",

  "technical_outlook"   : "<2\u20133 sentences. Use net_change_pct (overall) and daily_change_pct (today).
                            Identify momentum regime: bullish / bearish / consolidating.
                            Close with a {horizon}-year perspective on whether current price is
                            an attractive accumulation zone or a distribution risk.>",

  "risk_assessment"     : "<3 sentences covering in order:
                            (a) sector-specific risk in Indian macro context
                                (RBI rate cycle, INR/USD, SEBI regulations, GST, commodity prices);
                            (b) allocation risk \u2014 state OVERWEIGHT or UNDERWEIGHT, cite
                                'current X.X% vs target Y.Y% \u2014 delta Z.Z%';
                            (c) concentration / diworsification risk \u2014 if total_holdings > {diworsification_threshold},
                                flag alpha dilution; else assess single-position concentration risk.>",

  "swot"                : {{
                            "Strengths"    : "<one sentence grounded in actual metrics>",
                            "Weaknesses"   : "<one sentence grounded in actual metrics>",
                            "Opportunities": "<one sentence citing Indian market/macro tailwind>",
                            "Threats"      : "<one sentence citing Indian market/macro headwind>"
                          }},

  "sector_tailwind"     : "<1 sentence: rate this holding's sector tailwind for the next {horizon} years
                            on a 3-point scale (Strong / Moderate / Weak) with a one-line rationale
                            citing India-specific structural drivers (demography, policy, capex cycle).>",

  "macro_sensitivity"   : "<1 sentence: classify this holding's sensitivity to RBI rate changes,
                            INR depreciation, and global risk-off events as High / Medium / Low,
                            with a brief reason specific to this stock or fund category.>",

  "tax_note"            : "<1 sentence: advise on STCG (15%) vs LTCG (10% above \u20b91L) or exit-load
                            implications if action is BUY/SELL/REBALANCE. Write 'N/A \u2014 HOLD' if action
                            is HOLD.>"
}}

\u2501\u2501\u2501 HARD RULES \u2501\u2501\u2501
\u2022 Always cite actual numbers in every field \u2014 no vague statements like "the stock has risen".
\u2022 Never suggest a SELL purely on short-term price weakness for a {horizon}-year horizon.
\u2022 For MFs, always quantify expense_ratio drag: '0.8% ER erodes ~{er_drag_example} of gross return compounded over {horizon} yrs'.
\u2022 Use Indian market vocabulary: NSE, BSE, SEBI, RBI, NIFTY50, INR, Sensex, FII/DII flows.
\u2022 confidence must reflect genuine uncertainty \u2014 avoid clustering at 70\u201380; use the full 0\u2013100 range.
""".strip()

# ---------------------------------------------------------------------------
# MF-specific block — inject into {mf_block} when asset_type in ("MF","ETF")
# ---------------------------------------------------------------------------
MF_BLOCK_TEMPLATE = """
\u2500\u2500 Mutual Fund Details \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
Expense ratio   : {expense_ratio:.2f}%
AUM             : \u20b9{aum:,.0f} Cr
3-yr alpha      : {alpha_3yr:+.2f}%  vs category peers
Category        : {mf_category}
AUM size flag   : {aum_flag}
\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
""".strip()

PORTFOLIO_CONTEXT_TEMPLATE = """
\u2501\u2501\u2501 PORTFOLIO SNAPSHOT \u2501\u2501\u2501
Total current value : \u20b9{total_current:,.0f}
Total holdings      : {total_holdings}{diworsi_warning}
Investment horizon  : {horizon} years

\u2501\u2501\u2501 HOLDING UNDER ANALYSIS \u2501\u2501\u2501
Symbol      : {symbol}
Type        : {asset_type}          | Sector / Category : {sector}
Quantity    : {quantity}
Avg buy cost: \u20b9{avg_cost:.2f}
LTP         : \u20b9{ltp:.2f}           | Net change from cost : {net_change_pct:+.1f}%
Invested    : \u20b9{invested_value:,.0f}
Current val : \u20b9{current_value:,.0f} | Overall P&L        : \u20b9{pnl:,.0f}  ({net_change_pct:+.1f}%)
Port. weight: {portfolio_weight:.2f}%
{horizon}-yr target : {target_weight_ctx:.2f}%
Alloc. gap  : {allocation_gap:+.2f}%  ({allocation_status})
Today's \u0394   : {daily_change_pct:+.2f}%
{mf_block}
\u2501\u2501\u2501 MANDATE REMINDER \u2501\u2501\u2501
Indian retail investor. {horizon}-year strategic horizon.
Apply: NSE/BSE norms \xb7 SEBI regulations \xb7 RBI rate cycle \xb7 INR/USD dynamics \xb7
       FII/DII flow trends \xb7 India consumption & capex megatrends.
""".strip()


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------

async def get_ai_suggestion(
    holding: Dict[str, Any],
    total_current: float,
    target_weight: float = 0.0,
    total_holdings: int = 0,
    horizon: int = 15,
) -> Dict[str, Any]:
    """Return a full deep-dive suggestion dict for one holding."""
    if not OPENAI_API_KEY:
        await asyncio.sleep(0.05)   # simulate network latency
        return _rule_based_suggestion(holding, target_weight, total_holdings, horizon)

    try:
        from openai import AsyncOpenAI
        client = AsyncOpenAI(api_key=OPENAI_API_KEY)

        weight = holding.get("portfolio_weight", 0.0)
        allocation_gap = weight - target_weight if target_weight > 0 else 0.0
        if target_weight > 0:
            if allocation_gap > 2:
                allocation_status = f"OVERWEIGHT by {allocation_gap:+.1f}%"
            elif allocation_gap < -2:
                allocation_status = f"UNDERWEIGHT by {allocation_gap:.1f}%"
            else:
                allocation_status = "OPTIMAL"
        else:
            allocation_status = "target not set"

        diworsi_warning = (
            f"  \u26a0 DIWORSIFICATION RISK \u2014 {total_holdings} holdings exceeds the "
            f"{DIWORSIFICATION_THRESHOLD}-position threshold; consider consolidating tail positions"
            if total_holdings > DIWORSIFICATION_THRESHOLD else ""
        )

        # Build MF block for mutual fund / ETF holdings
        asset_type = holding.get("asset_type", "STOCK")
        if asset_type in ("MF", "ETF"):
            aum_insight = _mf_aum_insight(holding.get("symbol", ""))
            # Use a rough AUM estimate from the lookup table; default to 0 if unknown
            aum_cr = 0.0
            sym_up = holding.get("symbol", "").upper().replace(" ", "").replace("-", "")
            for key, (a, _) in _MF_AUM.items():
                if key in sym_up or sym_up.startswith(key[:10]):
                    aum_cr = float(a)
                    break
            mf_category = holding.get("sector", "Mutual Fund")
            aum_flag = get_aum_flag(aum_cr, mf_category) if aum_cr > 0 else "N/A \u2014 AUM data unavailable"
            mf_block = MF_BLOCK_TEMPLATE.format(
                expense_ratio=holding.get("expense_ratio", 0.0),
                aum=aum_cr if aum_cr > 0 else 0,
                alpha_3yr=holding.get("alpha_3yr", 0.0),
                mf_category=mf_category,
                aum_flag=aum_flag,
            )
        else:
            mf_block = ""

        # Compute ER drag example for system prompt (use 0.8% as illustrative default)
        er_drag = er_drag_example(0.8, horizon)

        system_prompt = SYSTEM_PROMPT_TEMPLATE.format(
            horizon=horizon,
            diworsification_threshold=DIWORSIFICATION_THRESHOLD,
            er_drag_example=er_drag,
        )
        user_msg = PORTFOLIO_CONTEXT_TEMPLATE.format(
            total_current=total_current,
            total_holdings=total_holdings,
            diworsi_warning=diworsi_warning,
            horizon=horizon,
            target_weight_ctx=target_weight,
            allocation_gap=allocation_gap,
            allocation_status=allocation_status,
            mf_block=mf_block,
            **{k: v for k, v in holding.items()},
        )
        resp = await client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user",   "content": user_msg},
            ],
            temperature=0.3,
            response_format={"type": "json_object"},
            max_tokens=1200,
        )
        raw = resp.choices[0].message.content
        data = json.loads(raw)

        # Normalise SWOT: if the model returned a dict, serialise it back to a string
        swot_raw = data.get("swot", {})
        swot_str = json.dumps(swot_raw) if isinstance(swot_raw, dict) else str(swot_raw)

        return {
            "action":               str(data.get("action", "HOLD")).upper(),
            "reasoning":            str(data.get("reasoning", "")),
            "confidence":           float(data.get("confidence", 60)),
            "target_weight":        float(data.get("target_weight", target_weight or holding.get("portfolio_weight", 2.0))),
            "fundamental_analysis": str(data.get("fundamental_analysis", "")),
            "technical_outlook":    str(data.get("technical_outlook", "")),
            "risk_assessment":      str(data.get("risk_assessment", "")),
            "swot":                 swot_str,
            "sector_tailwind":      str(data.get("sector_tailwind", "")),
            "macro_sensitivity":    str(data.get("macro_sensitivity", "")),
            "tax_note":             str(data.get("tax_note", "")),
        }
    except Exception as exc:
        print(f"[ai_service] OpenAI error for {holding.get('symbol')}: {exc}")
        return _rule_based_suggestion(holding, target_weight, total_holdings, horizon)

