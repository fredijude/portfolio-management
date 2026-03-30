import json

with open('/tmp/xirr_out.json') as f:
    d = json.load(f)

rows = d.get('holdings', [])
print(f"Total holdings: {len(rows)}")
print()
for r in rows:
    complete = r.get('tradebook_complete')
    missing = r.get('missing_sell_qty', 0)
    if complete is False or 'ICICI' in r['symbol'] or 'IDFC' in r['symbol']:
        print(
            f"{r['symbol']:20s} | complete={str(complete):5s} | missing_qty={missing} "
            f"| xirr={r.get('xirr')} | abs_return={r.get('abs_return_pct')} | net_pct={r.get('net_change_pct')}"
        )

