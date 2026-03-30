"""Diagnose IDFCFIRSTB: check transactions per portfolio."""
import sys; sys.path.insert(0, '.')
from database import SessionLocal
from models import Holding, Transaction, Portfolio

db = SessionLocal()

portfolios = db.query(Portfolio).all()
print("=== ALL PORTFOLIOS ===")
for p in portfolios:
    cnt = db.query(Transaction).filter(
        Transaction.portfolio_id == p.id,
        Transaction.symbol == 'IDFCFIRSTB'
    ).count()
    print(f"  id={p.id} name='{p.name}' active={p.is_active}  IDFCFIRSTB txns: {cnt}")

print()
active = db.query(Portfolio).filter(Portfolio.is_active == True).first()
print(f"Active portfolio: id={active.id}")

txns = (
    db.query(Transaction)
    .filter(Transaction.portfolio_id == active.id, Transaction.symbol == 'IDFCFIRSTB')
    .order_by(Transaction.trade_date)
    .all()
)
print(f"IDFCFIRSTB txns in active portfolio: {len(txns)}")

buy_total = sum(t.quantity for t in txns if t.trade_type == 'BUY')
sell_total = sum(t.quantity for t in txns if t.trade_type == 'SELL')
print(f"  BUY total:  {buy_total}")
print(f"  SELL total: {sell_total}")
print(f"  Net:        {buy_total - sell_total}")

h = db.query(Holding).filter(
    Holding.portfolio_id == active.id, Holding.symbol == 'IDFCFIRSTB'
).first()
print(f"  Broker qty: {h.quantity if h else 'N/A'}")
if h:
    print(f"  Gap:        {h.quantity - (buy_total - sell_total)}")

print()
print("=== ACTIVE PORTFOLIO TRANSACTIONS (raw) ===")
for t in txns:
    print(f"  id={t.id:6d}  {t.trade_date}  {t.trade_type:4}  qty={t.quantity:7.2f}  price={t.price:8.2f}")

db.close()

