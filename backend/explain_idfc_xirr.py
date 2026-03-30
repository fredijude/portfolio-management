import sys
sys.path.insert(0, '.')
from database import SessionLocal
from models import Holding, Transaction, Portfolio
from datetime import date

db = SessionLocal()
active = db.query(Portfolio).filter(Portfolio.is_active == True).first()

sym = 'IDFCFIRSTB'

txns = db.query(Transaction).filter(
    Transaction.portfolio_id == active.id,
    Transaction.symbol == sym
).order_by(Transaction.trade_date).all()

holding = db.query(Holding).filter(
    Holding.portfolio_id == active.id,
    Holding.symbol == sym
).first()

print(f"=== {sym} Transactions ===")
print(f"{'Date':<12} {'Type':<5} {'Qty':>8} {'Price':>10} {'Amount':>12}  (negative=cash out, positive=cash in)")
print("-" * 65)

total_invested = 0
total_sell_proceeds = 0
for t in txns:
    amount = t.amount or (t.quantity * t.price)
    if t.trade_type == 'BUY':
        total_invested += amount
        sign = '-'  # cash going out
    else:
        total_sell_proceeds += amount
        sign = '+'  # cash coming in
    print(f"{str(t.trade_date):<12} {t.trade_type:<5} {t.quantity:>8.2f} {t.price:>10.2f} {sign}{amount:>11.2f}")

print("-" * 65)
print(f"\nSummary:")
print(f"  Total BUY cost (cash out):      ₹{total_invested:>12,.2f}")
print(f"  Total SELL proceeds (cash in):  ₹{total_sell_proceeds:>12,.2f}")

if holding:
    current_val = holding.current_value or 0
    remaining_qty = holding.quantity or 0
    print(f"  Remaining qty in holdings:       {remaining_qty:.2f} shares")
    print(f"  Current market value (today):   ₹{current_val:>12,.2f}")

    net_gain = total_sell_proceeds + current_val - total_invested
    simple_return = (net_gain / total_invested) * 100 if total_invested else 0
    print(f"\n  Net P&L (sells + current - invested): ₹{net_gain:>10,.2f}")
    print(f"  Simple total return:                  {simple_return:.2f}%")
    print(f"\n  XIRR cash flows that get computed:")
    print(f"    Each BUY date → negative (cash out)")
    print(f"    Each SELL date → positive (cash in)")
    print(f"    Today → +₹{current_val:,.2f} (current value as terminal cash flow)")

db.close()

