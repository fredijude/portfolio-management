import sys
sys.path.insert(0, '.')
from database import SessionLocal
from models import Holding, Transaction

db = SessionLocal()

h = db.query(Holding).filter(Holding.symbol == 'IDFCFIRSTB').first()
print('=== HOLDINGS ROW ===')
print(f'  quantity:        {h.quantity}')
print(f'  avg_cost:        {h.avg_cost}')
print(f'  invested_value:  {h.invested_value}')
print(f'  current_value:   {h.current_value}')
print(f'  ltp:             {h.ltp}')
print()

txns = (
    db.query(Transaction)
    .filter(Transaction.symbol == 'IDFCFIRSTB')
    .order_by(Transaction.trade_date)
    .all()
)
print('=== ALL TRANSACTIONS (including BONUS/SPLIT) ===')
totals = {}
for t in txns:
    ttype = t.trade_type
    totals[ttype] = totals.get(ttype, 0) + t.quantity
    print(f'  {t.trade_date}  {ttype:6}  qty={t.quantity:8.2f}  price={t.price:8.2f}  amount={t.amount:10.2f}')

print()
print('=== TOTALS BY TYPE ===')
for k, v in totals.items():
    print(f'  {k:6}: {v:.2f}')

print()
buy_qty = totals.get('BUY', 0)
sell_qty = totals.get('SELL', 0)
bonus_qty = totals.get('BONUS', 0)
split_qty = totals.get('SPLIT', 0)
net = buy_qty + bonus_qty + split_qty - sell_qty
print(f'  BUY:   {buy_qty:.2f}')
print(f'  SELL:  {sell_qty:.2f}')
print(f'  BONUS: {bonus_qty:.2f}')
print(f'  SPLIT: {split_qty:.2f}')
print(f'  Net shares (BUY+BONUS+SPLIT-SELL): {net:.2f}')
print(f'  Broker holdings qty:               {h.quantity}')
print(f'  Gap (unaccounted):                 {h.quantity - net:.2f}')
db.close()

