
# ── PORTFOLIO ANALYSIS — 27-Mar-2026 ────────────────────────────────────────
L = 100_000

stocks = [
    ("DRREDDY",    14,  1225.53, 1300.70,  17157.42,  18209.80,   1052.38,   6.13),
    ("GOLDBEES",  2499,   65.46,  119.29, 163595.03, 298105.71, 134510.68,  82.22),
    ("HDFCBANK",    49,  819.63,  782.30,  40161.80,  38332.70,  -1829.10,  -4.55),
    ("IDFCFIRSTB", 516,   67.41,   63.24,  34785.28,  32631.84,  -2153.44,  -6.19),
    ("INFY",        33, 1395.32, 1279.10,  46045.62,  42210.30,  -3835.32,  -8.33),
    ("ITBEES",     235,   37.01,   32.78,   8697.35,   7703.30,   -994.05, -11.43),
    ("ITC",        203,  365.43,  295.70,  74181.91,  60027.10, -14154.81, -19.08),
    ("ITCHOTELS",   12,  407.60,  148.72,   4891.20,   1784.64,  -3106.56, -63.51),
    ("KTKBANK",    209,  209.74,  226.48,  43835.66,  47334.32,   3498.66,   7.98),
    ("MANAPPURAM",  99,  194.53,  262.35,  19258.47,  25972.65,   6714.18,  34.86),
    ("MON100",     117,  181.70,  236.18,  21259.02,  27633.06,   6374.04,  29.98),
    ("NATCOPHARM",  29,  856.40,  973.70,  24835.58,  28237.30,   3401.72,  13.70),
    ("PGINVIT",    677,   88.76,   90.44,  60090.52,  61227.88,   1137.36,   1.89),
    ("PHARMABEES", 527,   20.88,   23.28,  11003.76,  12268.56,   1264.80,  11.49),
    ("SOUTHBANK",  451,   27.25,   36.99,  12290.08,  16682.49,   4392.41,  35.74),
    ("TCS",         14, 2640.90, 2377.40,  36972.60,  33283.60,  -3689.00,  -9.98),
    ("TITAN",        5, 3452.70, 4039.30,  17263.52,  20196.50,   2932.98,  16.99),
    ("TMCV",        80,  291.37,  431.85,  23309.70,  34548.00,  11238.30,  48.21),
    ("TMPV",        83,  464.33,  317.95,  38539.26,  26389.85, -12149.41, -31.52),
    ("WIPRO",      127,  206.18,  189.05,  26184.96,  24009.35,  -2175.61,  -8.31),
    ("ZYDUSLIFE",   18,  885.04,  903.70,  15930.68,  16266.60,    335.92,   2.11),
    ("BRIGADE",     10,  814.35,  670.85,   8143.50,   6708.50,  -1435.00, -17.62),
    ("CIPLA",        5, 1325.60, 1244.40,   6628.00,   6222.00,   -406.00,  -6.13),
    ("CROMPTON",    55,  252.64,  242.55,  13895.20,  13340.25,   -554.95,  -3.99),
    ("ICICIBANK",    4, 1368.42, 1259.70,   5473.68,   5038.80,   -434.88,  -7.94),
    ("JYOTHYLAB",   94,  259.38,  214.45,  24381.72,  20158.30,  -4223.42, -17.32),
    ("SUZLON",     195,   49.74,   42.27,   9699.30,   8242.65,  -1456.65, -15.02),
    ("GALLANTT",   114,   58.06,  539.75,   6618.84,  61531.50,  54912.66, 829.64),
    ("MSUMI",       45,   11.53,   37.98,    518.85,   1709.10,   1190.25, 229.40),
    ("NUVAMA",       5,  392.42, 1201.00,   1962.10,   6005.00,   4042.90, 206.05),
]

flexi_mf = [
    ("HDFC Flexi Cap",          72993.99,  69786.24,  -3207.75, -4.39),
    ("Kotak Multicap",          66496.68,  64335.06,  -2161.62, -3.25),
    ("Mahindra Manulife MC",    19998.98,  20865.22,    866.24,  4.33),
    ("Nippon India Multi Cap",  53497.38,  51376.58,  -2120.80, -3.96),
    ("Parag Parikh Flexi Cap",  60996.99,  58270.82,  -2726.17, -4.47),
]

elss_mf = [
    ("Axis ELSS Tax Saver Direct",   84995.76, 127851.04,  42855.28,  9.01),
    ("Tata ELSS Direct Growth",      69996.48, 115569.30,  45572.82, 13.77),
    ("Kotak ELSS Tax Saver Direct",  74996.29, 124182.95,  49186.67, 13.88),
    ("DSP ELSS Tax Saver Direct",    77496.16, 139298.85,  61802.69, 16.90),
]

s_inv = sum(s[4] for s in stocks); s_cur = sum(s[5] for s in stocks); s_pnl = s_cur - s_inv
f_inv = sum(m[1] for m in flexi_mf); f_cur = sum(m[2] for m in flexi_mf); f_pnl = f_cur - f_inv
e_inv = sum(m[1] for m in elss_mf);  e_cur = sum(m[2] for m in elss_mf);  e_pnl = e_cur - e_inv
g_inv = s_inv + f_inv + e_inv; g_cur = s_cur + f_cur + e_cur; g_pnl = g_cur - g_inv

# ── 1. PORTFOLIO SUMMARY ─────────────────────────────────────────────────────
print("=" * 74)
print("  PORTFOLIO SNAPSHOT — 27-Mar-2026                          (Jude Frederic)")
print("=" * 74)
print(f"  {'Category':<36} {'Invested':>9} {'Current':>9} {'P&L':>10} {'Ret%':>7}")
print(f"  {'-'*36} {'-'*9} {'-'*9} {'-'*10} {'-'*7}")
print(f"  {'Direct Stocks & ETFs (30 pos.)':<36} {s_inv/L:>8.2f}L {s_cur/L:>8.2f}L {s_pnl/L:>+9.2f}L {s_pnl/s_inv*100:>+6.1f}%")
print(f"  {'Flexi / Multi-Cap MFs (5 funds)':<36} {f_inv/L:>8.2f}L {f_cur/L:>8.2f}L {f_pnl/L:>+9.2f}L {f_pnl/f_inv*100:>+6.1f}%")
print(f"  {'ELSS Tax-Saver Funds (4 funds)':<36} {e_inv/L:>8.2f}L {e_cur/L:>8.2f}L {e_pnl/L:>+9.2f}L {e_pnl/e_inv*100:>+6.1f}%")
print(f"  {'='*36} {'='*9} {'='*9} {'='*10} {'='*7}")
print(f"  {'GRAND TOTAL':<36} {g_inv/L:>8.2f}L {g_cur/L:>8.2f}L {g_pnl/L:>+9.2f}L {g_pnl/g_inv*100:>+6.1f}%")

# ── 2. ASSET CLASS VIEW ───────────────────────────────────────────────────────
gold_cur  = next(s[5] for s in stocks if s[0]=="GOLDBEES")
invit_cur = next(s[5] for s in stocks if s[0]=="PGINVIT")
intl_cur  = next(s[5] for s in stocks if s[0]=="MON100")
eq_dir    = s_cur - gold_cur - invit_cur - intl_cur
eq_mf     = f_cur + e_cur
eq_tot    = eq_dir + eq_mf

print("\n" + "=" * 74)
print("  ASSET CLASS ALLOCATION (Current Value)")
print("=" * 74)
rows = [
    ("Indian Equity — Direct Stocks",   eq_dir),
    ("Indian Equity — Flexi/Multi MFs", f_cur),
    ("Indian Equity — ELSS MFs",        e_cur),
    ("Gold ETF (GOLDBEES)",             gold_cur),
    ("InvIT (PGINVIT)",                 invit_cur),
    ("Intl Equity ETF (MON100)",        intl_cur),
    ("Fixed Income / Debt",             0.0),
]
for label, val in rows:
    bar = "█" * int(val/g_cur*30)
    print(f"  {label:<36} {val/L:>6.2f}L  {val/g_cur*100:>5.1f}%  {bar}")
print(f"  {'─'*36} {'─'*6}   {'─'*5}")
print(f"  {'TOTAL':<36} {g_cur/L:>6.2f}L  100.0%")
print(f"\n  ⚠  CRITICAL GAP: Fixed Income = 0.0% — entire portfolio is at market risk")

# ── 3. SECTOR BREAKDOWN (Direct Stocks) ──────────────────────────────────────
sector_map = {
    "DRREDDY":"Pharma","GOLDBEES":"Gold ETF","HDFCBANK":"Banking",
    "IDFCFIRSTB":"Banking","INFY":"IT","ITBEES":"IT ETF",
    "ITC":"FMCG/Consumer","ITCHOTELS":"Hotels/Hospitality","KTKBANK":"Banking",
    "MANAPPURAM":"NBFC/Finance","MON100":"Intl Equity ETF","NATCOPHARM":"Pharma",
    "PGINVIT":"InvIT/Infra","PHARMABEES":"Pharma ETF","SOUTHBANK":"Banking",
    "TCS":"IT","TITAN":"Consumer Discretionary","TMCV":"Auto",
    "TMPV":"Auto","WIPRO":"IT","ZYDUSLIFE":"Pharma",
    "BRIGADE":"Real Estate","CIPLA":"Pharma","CROMPTON":"Consumer Discretionary",
    "ICICIBANK":"Banking","JYOTHYLAB":"FMCG/Consumer","SUZLON":"Renewables/Energy",
    "GALLANTT":"Steel/Metals","MSUMI":"Auto Ancillary","NUVAMA":"NBFC/Finance",
}
sec = {}
for t,_,_,_,inv,cur,pnl,_ in stocks:
    s = sector_map[t]
    sec.setdefault(s, [0,0,0])
    sec[s][0] += inv; sec[s][1] += cur; sec[s][2] += pnl

print("\n" + "=" * 74)
print("  SECTOR BREAKDOWN — DIRECT PORTFOLIO")
print("=" * 74)
print(f"  {'Sector':<26} {'Invested':>9} {'Current':>9} {'P&L':>10} {'Ret%':>7} {'Wt%':>6}")
print(f"  {'-'*26} {'-'*9} {'-'*9} {'-'*10} {'-'*7} {'-'*6}")
for sn, (inv,cur,pnl) in sorted(sec.items(), key=lambda x: -x[1][1]):
    print(f"  {sn:<26} {inv/1000:>7.1f}K {cur/1000:>7.1f}K {pnl/1000:>+8.1f}K {pnl/inv*100:>+6.1f}% {cur/s_cur*100:>5.1f}%")

# ── 4. TAX-LOSS HARVESTING ────────────────────────────────────────────────────
losers  = [(t,inv,cur,pnl,pp) for t,_,_,_,inv,cur,pnl,pp in stocks if pnl<0]
winners = [(t,inv,cur,pnl,pp) for t,_,_,_,inv,cur,pnl,pp in stocks if pnl>0]
losers.sort(key=lambda x: x[3])
winners.sort(key=lambda x: -x[3])
total_loss = sum(x[3] for x in losers)

print("\n" + "=" * 74)
print("  TAX-LOSS HARVESTING CANDIDATES (short-term losses to offset gains)")
print("=" * 74)
print(f"  {'Ticker':<14} {'Invested':>9} {'Current':>9} {'Loss ₹':>11} {'Loss%':>7}")
print(f"  {'-'*14} {'-'*9} {'-'*9} {'-'*11} {'-'*7}")
for t,inv,cur,pnl,pp in losers:
    print(f"  {t:<14} {inv/1000:>7.1f}K {cur/1000:>7.1f}K {pnl/1000:>+9.1f}K {pp:>+6.1f}%")
print(f"  {'─'*14} {'─'*9} {'─'*9} {'─'*11}")
print(f"  {'TOTAL LOSSES':<14} {'':>9} {'':>9} {total_loss/1000:>+9.1f}K")

# ── 5. TOP WINNERS ────────────────────────────────────────────────────────────
print("\n" + "=" * 74)
print("  TOP WINNERS — Profit-Booking / Re-sizing Candidates")
print("=" * 74)
print(f"  {'Ticker':<14} {'Invested':>9} {'Current':>9} {'Gain ₹':>10} {'Gain%':>7}")
print(f"  {'-'*14} {'-'*9} {'-'*9} {'-'*10} {'-'*7}")
for t,inv,cur,pnl,pp in winners[:8]:
    print(f"  {t:<14} {inv/1000:>7.1f}K {cur/1000:>7.1f}K {pnl/1000:>+8.1f}K {pp:>+6.1f}%")

# ── 6. ELSS FUND COMPARISON ───────────────────────────────────────────────────
print("\n" + "=" * 74)
print("  ELSS FUND PERFORMANCE (XIRR Comparison)")
print("=" * 74)
print(f"  {'Fund':<36} {'Invested':>9} {'Current':>9} {'Gain':>9} {'XIRR':>6}")
print(f"  {'-'*36} {'-'*9} {'-'*9} {'-'*9} {'-'*6}")
for name,inv,cur,pnl,xirr in sorted(elss_mf, key=lambda x: -x[4]):
    print(f"  {name:<36} {inv/1000:>7.1f}K {cur/1000:>7.1f}K {pnl/1000:>+7.1f}K {xirr:>5.2f}%")
print(f"\n  Portfolio XIRR (per statement): 12.56%  |  Nifty 50 long-run avg: ~12-13%")
print(f"  Best performer: DSP ELSS (16.90%)  |  Worst: Axis ELSS (9.01%)")

# ── 7. FLEXI/MULTI MF COMPARISON ─────────────────────────────────────────────
print("\n" + "=" * 74)
print("  FLEXI / MULTI-CAP MF PERFORMANCE")
print("=" * 74)
print(f"  {'Fund':<28} {'Invested':>9} {'Current':>9} {'P&L':>9} {'Ret%':>6}")
print(f"  {'-'*28} {'-'*9} {'-'*9} {'-'*9} {'-'*6}")
for name,inv,cur,pnl,ret in sorted(flexi_mf, key=lambda x: -x[4]):
    print(f"  {name:<28} {inv/1000:>7.1f}K {cur/1000:>7.1f}K {pnl/1000:>+7.1f}K {ret:>+5.2f}%")
print(f"\n  ⚠  All 5 funds are currently negative — market pullback from ATH")
print(f"  ⚠  ~60-75% stock overlap across all 5 funds (HDFC Bank, Infosys, ICICI, etc.)")

# ── 8. KEY RISK FLAGS ─────────────────────────────────────────────────────────
gold_pct  = gold_cur/g_cur*100
invit_pct = invit_cur/g_cur*100
eq_pct    = (eq_dir+eq_mf)/g_cur*100

print("\n" + "=" * 74)
print("  KEY RISK FLAGS")
print("=" * 74)
print(f"  Total Equity Exposure:           {eq_pct:.1f}%  (target for 15yr growth: 80-85%)")
print(f"  Gold Allocation:                 {gold_pct:.1f}%")
print(f"  InvIT Allocation:                {invit_pct:.1f}%")
print(f"  Fixed Income / Debt:             0.0%  ⛔ CRITICAL GAP")
print(f"  GALLANTT concentration:          ₹{61531.50/1000:.1f}K = {61531.50/g_cur*100:.1f}% of portfolio")
print(f"  ITC position loss:               ₹{14154.81/1000:.1f}K (-19.1%) — candidate for harvest")
print(f"  TMPV position loss:              ₹{12149.41/1000:.1f}K (-31.5%) — candidate for harvest")
print(f"  ITCHOTELS position loss:         ₹{3106.56/1000:.1f}K (-63.5%) — candidate for exit")
print(f"  Mutual fund schemes:             9 (5 flexi/multi + 4 ELSS) — HIGH OVERLAP")
print(f"  Single-country risk:             >95% India-centric")

# ── 9. 15-YEAR STRATEGIC ALLOCATION MODEL ────────────────────────────────────
print("\n" + "=" * 74)
print("  15-YEAR STRATEGIC ALLOCATION MODEL (Capital Appreciation Focus)")
print("=" * 74)
print("""
  PHASE 1 — YEARS 1-3: Consolidate & Rebalance (from current state)
  ──────────────────────────────────────────────────────────────────
  Target Allocation:
    Large-Cap Equity (MFs/ETFs)        35%   Nifty50 / Flexi-cap MF
    Mid-Cap Equity (MFs)               20%   Nifty Midcap 150 index / active
    Small-Cap Equity (MFs)             10%   DSP/Nippon Small Cap
    International Equity               05%   MON100 / Nasdaq100 ETF
    Gold                               10%   GOLDBEES / SGBs
    InvIT / REIT                       05%   PGINVIT / Embassy REIT
    Debt / Fixed Income                10%   Short-term debt MF / PPF / NPS
    Liquid / Emergency Buffer          05%   Liquid fund / FD

  Actions in Phase 1:
    ✅ Harvest losses in ITC (₹14.2K), TMPV (₹12.1K), ITCHOTELS (₹3.1K)
    ✅ Book partial profits in GALLANTT (51K gain — single-stock risk)
    ✅ Consolidate 5 Flexi/Multi MFs → 2 core (Parag Parikh + 1 midcap)
    ✅ Start SIP in Short-Term Debt MF (₹10-15K/month) — build FI buffer
    ✅ Redirect SIP from Axis ELSS → DSP ELSS (best performer at 16.9%)
    ✅ Add NPS Tier 1 (80CCD) for additional ₹50K tax deduction + debt exposure
    ✅ Add International exposure via MON100 SIP (₹5K/month)

  PHASE 2 — YEARS 4-8: Aggressive Growth (Compounding Phase)
  ──────────────────────────────────────────────────────────────────
  Target Allocation (adjusted for higher corpus):
    Large-Cap Equity                   30%
    Mid-Cap Equity                     25%
    Small-Cap Equity                   15%
    International Equity               10%
    Gold / Commodities                 08%
    InvIT / REIT                       05%
    Debt / FI                          07%

  Actions in Phase 2:
    ✅ Annual rebalancing (sell outperformers, add to underweights)
    ✅ Shift direct stock selection → index/ETF (reduce stock-picking risk)
    ✅ Migrate ELSS SIP proceeds (post lock-in) into flexi-cap/midcap MFs
    ✅ Keep GALLANTT proceeds → diversify into Banking ETF or Nifty BeES
    ✅ Increase international allocation to 10% (USD hedge)

  PHASE 3 — YEARS 9-15: Harvest & Protect
  ──────────────────────────────────────────────────────────────────
  Target Allocation (capital protection begins Year 12+):
    Large-Cap Equity                   25%
    Mid-Cap Equity                     15%
    Small-Cap Equity                   05%
    International Equity               10%
    Gold / Commodities                 10%
    InvIT / REIT                       08%
    Debt / Fixed Income                20%   (rising as horizon shortens)
    Liquid / Short-term                07%

  PROJECTED PORTFOLIO VALUE (assuming 12% CAGR, 15 years):
  ──────────────────────────────────────────────────────────────────""")

import math
cagr_12 = g_cur * (1.12**15)
cagr_14 = g_cur * (1.14**15)
cagr_10 = g_cur * (1.10**15)
print(f"  Current Portfolio Value:          ₹{g_cur/L:.2f}L  (~₹{g_cur/L:.0f} Lakh)")
print(f"  At 10% CAGR (conservative):       ₹{cagr_10/L:.1f}L  (~₹{cagr_10/100:.1f} Cr)")
print(f"  At 12% CAGR (base case):          ₹{cagr_12/L:.1f}L  (~₹{cagr_12/100:.1f} Cr)")
print(f"  At 14% CAGR (optimistic):         ₹{cagr_14/L:.1f}L  (~₹{cagr_14/100:.1f} Cr)")
print(f"\n  Note: Excludes future SIP additions. With ₹25K/month SIP at 12%,")
sip_fv = 25000 * ((((1+0.01)**180)-1)/0.01) * 1.01  # monthly SIP approx
print(f"        additional SIP corpus alone ~₹{sip_fv/100:.1f} Cr over 15 years.")

# ── 10. IMMEDIATE ACTION CHECKLIST ───────────────────────────────────────────
print("\n" + "=" * 74)
print("  IMMEDIATE ACTION CHECKLIST (Next 30 Days)")
print("=" * 74)
print("""
  Priority 1 — TAX EFFICIENCY (Before FY end / next tax filing):
    [ ] Sell ITCHOTELS (12 shares) — realize ₹3,107 loss, exit poor business
    [ ] Sell ITBEES ETF (235 units) — realize ₹994 loss; replace with NIFTYBEES
    [ ] Sell partial ITC (100 of 203 shares) — realize ~₹7K loss; keep rest
    [ ] Sell partial TMPV — realize ~₹6K loss; evaluate fundamentals first

  Priority 2 — CONCENTRATION RISK:
    [ ] Book 50% profits in GALLANTT (sell ~57 shares) — realize ~₹27K gain
        Reinvest proceeds into: NIFTY50 index fund or Parag Parikh Flexi Cap
    [ ] Book partial profits in GOLDBEES — it's 29.7% of direct portfolio

  Priority 3 — MUTUAL FUND CONSOLIDATION:
    [ ] Stop SIPs in HDFC Flexi Cap, Nippon India Multi Cap (high overlap)
    [ ] Redirect SIP to: Parag Parikh Flexi Cap + 1 midcap fund
    [ ] Shift Axis ELSS SIP → DSP ELSS (16.9% XIRR vs 9.0%)

  Priority 4 — FILL THE DEBT GAP:
    [ ] Start ₹10-15K/month SIP in HDFC Short Duration Fund / ICICI Prudential ST
    [ ] Open NPS Tier 1 account (₹50K extra deduction under 80CCD(1B))
    [ ] Consider Sovereign Gold Bond (SGB) for next tranche of gold allocation

  Priority 5 — INTERNATIONAL DIVERSIFICATION:
    [ ] Increase MON100 (Nasdaq100 ETF) SIP to ₹5K/month
    [ ] Consider Motilal Oswal S&P 500 ETF for US Large-Cap exposure
""")
print("=" * 74)
print("  END OF ANALYSIS")
print("=" * 74)


