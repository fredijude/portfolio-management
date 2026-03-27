"""
AI suggestion service — sends each holding to OpenAI and returns a
structured deep-dive analysis (action, reasoning, confidence, target_weight,
fundamental_analysis, technical_outlook, risk_assessment, swot).
Falls back to a rich rule-based analysis when OPENAI_API_KEY is unset.
"""
import os
import json
import asyncio
from typing import Dict, Any, Optional
from dotenv import load_dotenv

load_dotenv()

OPENAI_API_KEY: Optional[str] = os.getenv("OPENAI_API_KEY")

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
    return {
        "action": action,
        "reasoning": reasoning,
        "confidence": confidence,
        "target_weight": suggested_tw,
        "fundamental_analysis": _fundamental_analysis(holding, horizon),
        "technical_outlook": _technical_outlook(holding, horizon),
        "risk_assessment": _risk_assessment(holding, target_weight, total_holdings, horizon),
        "swot": _swot(holding, target_weight, horizon),
    }


# ---------------------------------------------------------------------------
# Prompt templates for OpenAI path
# ---------------------------------------------------------------------------

SYSTEM_PROMPT_TEMPLATE = """You are a senior Indian equity and mutual-fund portfolio manager with 20+ years of experience.
The investor has a {horizon}-YEAR wealth-creation horizon with a strategic target allocation model.

Given a holding's quantitative details, return a JSON object with EXACTLY these 8 keys:
  action              : one of BUY | SELL | HOLD | REBALANCE
  reasoning           : 2–3 sentences explicitly referencing avg_cost, ltp, net_change_pct, portfolio_weight, daily_change_pct, and allocation gap vs {horizon}-year target weight
  confidence          : integer 0–100 reflecting conviction level
  target_weight       : your suggested portfolio weight as a float percentage (e.g. 5.0) — anchor near the provided {horizon}-year target
  fundamental_analysis: 3 sentences covering:
                         (a) valuation health using avg_cost vs ltp and net_change_pct — P/E vs sector median for stocks; Expense Ratio + Category Alpha for MFs
                         (b) AUM analysis for MFs: if AUM is very large (>₹30,000 Cr for mid/small-cap; >₹60,000 Cr for flexi/large), flag size-drag risk
                         (c) {horizon}-year compounding potential and earnings-growth runway
  technical_outlook   : 2–3 sentences on price-action momentum using net_change_pct and daily_change_pct (ltp vs avg_cost); close with a {horizon}-year perspective
  risk_assessment     : 3 sentences covering:
                         (a) sector-specific risk for Indian markets
                         (b) allocation gap risk — state clearly if OVERWEIGHT or UNDERWEIGHT vs the {horizon}-year target weight, citing portfolio_weight and delta
                         (c) diworsification risk — if total_holdings > 25, flag that portfolio breadth reduces alpha contribution of each position
  swot                : a JSON object with exactly 4 string keys — Strengths, Weaknesses, Opportunities, Threats — each a single sentence grounded in Indian market context and referencing the actual metrics

Rules:
- ALWAYS cite actual numbers: avg_cost, ltp, net_change_pct (%), portfolio_weight (%), daily_change_pct (%)
- Always quantify the allocation gap: "current X.X% vs target Y.Y% — delta Z.Z%"
- For MFs, always comment on Expense Ratio impact and whether AUM impairs alpha generation
- Frame all analysis within the {horizon}-year wealth-creation goal
- Use Indian market norms: NSE/BSE, SEBI, RBI policy, INR/USD, domestic consumption
- action must be REBALANCE when |portfolio_weight - target_weight| > 3%

Reply with valid JSON only — no markdown fences, no extra text."""

PORTFOLIO_CONTEXT_TEMPLATE = """
Portfolio total current value: ₹{total_current:.0f}
Total holdings count        : {total_holdings}{diworsi_warning}
Investment horizon          : {horizon} years

Holding: {symbol} | Type: {asset_type} | Sector: {sector}
  Quantity         : {quantity}
  Avg buy cost     : ₹{avg_cost:.2f}
  Last traded price: ₹{ltp:.2f}   (net change: {net_change_pct:+.1f}% from cost)
  Amount invested  : ₹{invested_value:.0f}
  Current value    : ₹{current_value:.0f}
  Overall P&L      : ₹{pnl:.0f}  ({net_change_pct:+.1f}%)
  Portfolio weight : {portfolio_weight:.2f}%
  {horizon}-yr target wt: {target_weight_ctx:.2f}%
  Allocation gap   : {allocation_gap:+.2f}%  ({allocation_status})
  Today's change   : {daily_change_pct:+.2f}%

Context: Indian retail investor portfolio — {horizon}-year strategic horizon.
Apply NSE/BSE norms, SEBI regulations, RBI policy cycles, and INR/USD dynamics.
"""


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
            "  ⚠ DIWORSIFICATION RISK — consider consolidating tail positions"
            if total_holdings > 25 else ""
        )

        system_prompt = SYSTEM_PROMPT_TEMPLATE.format(horizon=horizon)
        user_msg = PORTFOLIO_CONTEXT_TEMPLATE.format(
            total_current=total_current,
            total_holdings=total_holdings,
            diworsi_warning=diworsi_warning,
            horizon=horizon,
            target_weight_ctx=target_weight,
            allocation_gap=allocation_gap,
            allocation_status=allocation_status,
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
            max_tokens=900,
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
        }
    except Exception as exc:
        print(f"[ai_service] OpenAI error for {holding.get('symbol')}: {exc}")
        return _rule_based_suggestion(holding, target_weight, total_holdings, horizon)

