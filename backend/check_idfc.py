import sys
sys.path.insert(0, '.')
from database import SessionLocal
from models import Holding, Transaction
from datetime import date

db = SessionLocal()

h = db.query(Holding).filter(Holding.symbol == 'IDFCFIRSTB').first()
print('=== HOLDINGS ROW ===')
print(f'  quantity:       {h.quantity}')
print(f'  avg_cost:       {h.avg_cost}')
print(f'  invested_value: {h.invested_value}')
print(f'  ltp:            {h.ltp}')
print(f'  current_value:  {h.current_value}')
print(f'  net_change_pct: {h.net_change_pct}')
print(f'  xirr (stored):  {h.xirr}')
print()

txns = db.query(Transaction).filter(Transaction.symbol == 'IDFCFIRSTB').order_by(Transaction.trade_date).all()
print('=== TRANSACTIONS ===')
total_buy_qty = 0
total_sell_qty = 0
for t in txns:
    print(f'  {t.trade_date}  {t.trade_type:4}  qty={t.quantity:7.2f}  price={t.price:8.2f}  amount={t.amount:10.2f}')
    if t.trade_type == 'BUY':
        total_buy_qty += t.quantity
    else:
        total_sell_qty += t.quantity

print()
print(f'  Total BUY qty:  {total_buy_qty}')
print(f'  Total SELL qty: {total_sell_qty}')
print(f'  Net (buy-sell): {total_buy_qty - total_sell_qty}')
print(f'  Holdings qty:   {h.quantity}')
print()

# Simulate FIFO
buy_txns  = sorted([t for t in txns if t.trade_type == 'BUY'],  key=lambda x: x.trade_date)
sell_txns = sorted([t for t in txns if t.trade_type == 'SELL'], key=lambda x: x.trade_date)

open_lots = [[t.trade_date, t.price, t.quantity] for t in buy_txns]
for sell in sell_txns:
    remaining = sell.quantity
    for lot in open_lots:
        if remaining <= 0:
            break
        consumed = min(lot[2], remaining)
        lot[2] -= consumed
        remaining -= consumed

open_lots = [lot for lot in open_lots if lot[2] > 1e-6]

print('=== FIFO OPEN LOTS ===')
open_buy_cost = 0
open_lot_qty = 0
today = date.today()
for d_, price, qty in open_lots:
    cost = qty * price
    open_buy_cost += cost
    open_lot_qty += qty
    print(f'  {d_}  qty={qty:.2f}  price={price:.2f}  lot_cost={cost:.2f}')

print()
print(f'  open_lot_qty:   {open_lot_qty:.2f}')
print(f'  open_buy_cost:  {open_buy_cost:.2f}')
print(f'  current_value:  {h.current_value}')
print(f'  invested_value: {h.invested_value}  (broker: qty x avg_cost)')
print()
cv = h.current_value or 0
print(f'  Abs return (FIFO cost):      {(cv - open_buy_cost) / open_buy_cost * 100:.2f}%')
iv = h.invested_value or 0
if iv:
    print(f'  Abs return (invested_value): {(cv - iv) / iv * 100:.2f}%')
print(f'  Net change (broker):         {h.net_change_pct:.2f}%')

wahp_num = sum((qty * price) * (today - d_).days for d_, price, qty in open_lots)
holding_days = int(wahp_num / open_buy_cost) if open_buy_cost else 0
print(f'  WAHP (open lots):            {holding_days} days')

db.close()

