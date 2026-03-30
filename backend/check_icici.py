import sys, os
sys.path.insert(0, os.path.dirname(__file__))

from database import SessionLocal
from models import Transaction, Holding, Portfolio

db = SessionLocal()
active = db.query(Portfolio).filter(Portfolio.is_active == True).first()
print(f"Active portfolio: {active.id} — {active.name}\n")

for sym in ['ICICIBANK', 'ICICIGI']:
    txns = db.query(Transaction).filter(
        Transaction.portfolio_id == active.id,
        Transaction.symbol == sym
    ).order_by(Transaction.trade_date).all()

    if not txns:
        print(f"{sym}: no transactions\n")
        continue

    buy_qty  = sum(t.quantity for t in txns if t.trade_type == 'BUY')
    sell_qty = sum(t.quantity for t in txns if t.trade_type == 'SELL')
    buy_cost = sum(t.amount   for t in txns if t.trade_type == 'BUY')
    sell_proc = sum(t.amount  for t in txns if t.trade_type == 'SELL')

    print(f"=== {sym} tradebook ({len(txns)} rows) ===")
    for t in txns:
        print(f"  {t.trade_date}  {t.trade_type:4s}  qty={t.quantity}  amt=Rs{t.amount:.2f}")
    print(f"  BUY total:  qty={buy_qty}  cost=Rs{buy_cost:.2f}")
    print(f"  SELL total: qty={sell_qty}  proceeds=Rs{sell_proc:.2f}")
    print(f"  Tradebook-implied remaining qty: {buy_qty - sell_qty}")

    h = db.query(Holding).filter(
        Holding.portfolio_id == active.id,
        Holding.symbol == sym
    ).first()

    if h:
        price = (h.current_value / h.quantity) if h.quantity else 0
        print(f"  Holdings CSV: qty={h.quantity}  invested=Rs{h.invested_value:.2f}  current=Rs{h.current_value:.2f}  implied_price=Rs{price:.2f}")
        diff = (buy_qty - sell_qty) - h.quantity
        if abs(diff) > 0.01:
            print(f"  *** MISMATCH: tradebook implies {buy_qty - sell_qty} shares, holdings has {h.quantity} => {diff} shares missing from tradebook sells ***")
        else:
            print(f"  OK: tradebook and holdings agree on quantity")
    else:
        print(f"  No Holdings CSV row for {sym}")
    print()

db.close()

