import sys
sys.path.insert(0, '.')
from database import SessionLocal
from models import Transaction, Holding, Portfolio

db = SessionLocal()

portfolios = db.query(Portfolio).all()
print(f'Total portfolios: {len(portfolios)}')
for p in portfolios:
    h_count = db.query(Holding).filter(Holding.portfolio_id == p.id).count()
    t_count = db.query(Transaction).filter(Transaction.portfolio_id == p.id).count()
    print(f'  Portfolio {p.id}: name={p.name}, active={p.is_active}, holdings={h_count}, txns={t_count}')

active = db.query(Portfolio).filter(Portfolio.is_active == True).first()
print(f'\nActive portfolio id: {active.id}')

txns = db.query(Transaction).filter(
    Transaction.portfolio_id == active.id,
    Transaction.symbol.like('%IDFC%')
).order_by(Transaction.trade_date).all()
print(f'IDFC* transactions in active portfolio: {len(txns)}')
for t in txns:
    print(f'  {t.trade_date} {t.symbol} {t.trade_type} qty={t.quantity} price={t.price} amount={t.amount}')

h = db.query(Holding).filter(Holding.portfolio_id == active.id, Holding.symbol == 'IDFCFIRSTB').first()
if h:
    print(f'\nHolding IDFCFIRSTB: stored_xirr={h.xirr}, invested={h.invested_value}, current={h.current_value}, qty={h.quantity}')

# Also check total txn count per symbol in active portfolio
from sqlalchemy import func
sym_counts = db.query(Transaction.symbol, func.count().label('cnt')).filter(
    Transaction.portfolio_id == active.id
).group_by(Transaction.symbol).order_by(func.count().desc()).all()
print(f'\nAll symbols with transactions (top 10):')
for sym, cnt in sym_counts[:10]:
    print(f'  {sym}: {cnt} txns')

db.close()

