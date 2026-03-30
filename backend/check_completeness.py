import sys
sys.path.insert(0, '.')
from database import SessionLocal
from models import Holding, Transaction, Portfolio

db = SessionLocal()
active = db.query(Portfolio).filter(Portfolio.is_active == True).first()

symbols_to_check = ['IDFCFIRSTB', 'ICICIBANK', 'GOLDBEES', 'ITBEES']

for sym in symbols_to_check:
    txns = db.query(Transaction).filter(
        Transaction.portfolio_id == active.id,
        Transaction.symbol == sym
    ).all()

    holding = db.query(Holding).filter(
        Holding.portfolio_id == active.id,
        Holding.symbol == sym
    ).first()

    if not holding:
        print(f'{sym}: no holding in DB')
        continue

    buy_txns  = [t for t in txns if t.trade_type == 'BUY']
    sell_txns = [t for t in txns if t.trade_type == 'SELL']

    tb_buy_qty   = sum(t.quantity or 0 for t in buy_txns)
    tb_sell_qty  = sum(t.quantity or 0 for t in sell_txns)
    tb_implied   = round(tb_buy_qty - tb_sell_qty, 4)
    holdings_qty = round(holding.quantity or 0, 4)
    missing_sell_qty   = round(tb_implied - holdings_qty, 4)
    has_txns           = len(txns) > 0
    tradebook_complete = (not has_txns) or (missing_sell_qty < 0.5)

    print(f'{sym:20s} | tb_buy={tb_buy_qty:.2f} tb_sell={tb_sell_qty:.2f} '
          f'| tb_implied={tb_implied:.2f} | holdings={holdings_qty:.2f} '
          f'| missing={missing_sell_qty:.4f} | complete={tradebook_complete}')

db.close()

