import sys
sys.path.insert(0, '.')
from database import SessionLocal
from models import Transaction, Holding, Portfolio

db = SessionLocal()
portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
h = db.query(Holding).filter(Holding.portfolio_id == portfolio.id, Holding.symbol == 'GOLDBEES').first()
txns = db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id, Transaction.symbol == 'GOLDBEES').all()
buy_txns = [t for t in txns if t.trade_type == 'BUY']
sell_txns = [t for t in txns if t.trade_type == 'SELL']
total_buy_qty = sum(t.quantity for t in buy_txns)
total_buy_cost = sum(t.amount for t in buy_txns)
print(f'Holdings qty:           {h.quantity}')
print(f'Holdings invested_value:{h.invested_value}')
print(f'Holdings current_value: {h.current_value}')
print(f'Holdings net_change_pct:{h.net_change_pct}')
print(f'TB total_buy_qty:       {total_buy_qty}')
print(f'TB total_buy_cost:      {total_buy_cost:.2f}')
print(f'buy_qty > holdings*1.05?: {total_buy_qty > h.quantity * 1.05}  ({total_buy_qty} vs {h.quantity * 1.05:.1f})')
print()
print('XIRR using total_buy_cost:', round((h.current_value - total_buy_cost) / total_buy_cost * 100, 2))
print('XIRR using invested_value:', round((h.current_value - h.invested_value) / h.invested_value * 100, 2))
db.close()

