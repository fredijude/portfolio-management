"""
AI suggestions router — generates BUY/SELL/HOLD/REBALANCE for each holding
and streams progress via Server-Sent Events.
"""
import asyncio
import json
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from typing import List

from database import get_db, SessionLocal
from models import Holding, AISuggestion, Portfolio
from schemas import AISuggestionOut
from services.ai_service import get_ai_suggestion
from services.rebalance_service import TARGET_ALLOCATION

router = APIRouter(prefix="/suggestions", tags=["suggestions"])


def _active_portfolio_id(db: Session) -> int:
    p = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not p:
        raise HTTPException(404, "No active portfolio. Upload a CSV first.")
    return p.id


def _compute_target_weights(holdings) -> dict:
    """
    Return a dict of {holding_id: target_weight_pct} based on TARGET_ALLOCATION.
    The sector's target % is split evenly among all holdings in that sector.
    """
    from collections import Counter
    sector_counts = Counter(
        (h.sector or "Other") for h in holdings
    )
    result = {}
    for h in holdings:
        sector = h.sector or "Other"
        sector_target = TARGET_ALLOCATION.get(sector, TARGET_ALLOCATION.get("Other", 1.0))
        count = max(sector_counts[sector], 1)
        result[h.id] = round(sector_target / count, 2)
    return result


@router.get("/{holding_id}", response_model=List[AISuggestionOut])
def list_suggestions(holding_id: int, db: Session = Depends(get_db)):
    return (
        db.query(AISuggestion)
        .filter(AISuggestion.holding_id == holding_id)
        .order_by(AISuggestion.created_at.desc())
        .all()
    )


@router.post("/generate", response_model=dict)
async def generate_all(horizon: int = Query(15, ge=1, le=50), db: Session = Depends(get_db)):
    """Trigger AI suggestion generation for all holdings (non-streaming)."""
    pid = _active_portfolio_id(db)
    holdings = db.query(Holding).filter(Holding.portfolio_id == pid).all()
    if not holdings:
        raise HTTPException(400, "No holdings found.")

    total_current = sum(h.current_value for h in holdings)
    total_holdings = len(holdings)
    target_weights = _compute_target_weights(holdings)

    generated = 0
    for h in holdings:
        data = await get_ai_suggestion(
            h.__dict__,
            total_current,
            target_weight=target_weights.get(h.id, 0.0),
            total_holdings=total_holdings,
            horizon=horizon,
        )
        suggestion = AISuggestion(holding_id=h.id, **data)
        db.add(suggestion)
        generated += 1
    db.commit()
    return {"generated": generated, "message": f"Generated {generated} suggestions."}


@router.get("/stream/generate")
async def stream_generate(horizon: int = Query(15, ge=1, le=50)):
    """
    SSE endpoint — generates suggestions one-by-one and streams progress.
    Client connects here; each event carries the symbol + suggestion.
    """
    async def event_generator():
        db = SessionLocal()
        try:
            portfolio = db.query(Portfolio).filter(Portfolio.is_active == True).first()
            if not portfolio:
                yield _sse({"error": "No active portfolio"})
                return

            holdings = (
                db.query(Holding)
                .filter(Holding.portfolio_id == portfolio.id)
                .all()
            )
            total_current = sum(h.current_value for h in holdings)
            total = len(holdings)
            target_weights = _compute_target_weights(holdings)

            yield _sse({"event": "start", "total": total})

            for idx, h in enumerate(holdings):
                holding_dict = {
                    "symbol": h.symbol,
                    "name": h.name,
                    "asset_type": h.asset_type,
                    "sector": h.sector,
                    "quantity": h.quantity,
                    "avg_cost": h.avg_cost,
                    "ltp": h.ltp,
                    "invested_value": h.invested_value,
                    "current_value": h.current_value,
                    "pnl": h.pnl,
                    "net_change_pct": h.net_change_pct,
                    "daily_change": h.daily_change,
                    "daily_change_pct": h.daily_change_pct,
                    "portfolio_weight": h.portfolio_weight,
                }
                result = await get_ai_suggestion(
                    holding_dict,
                    total_current,
                    target_weight=target_weights.get(h.id, 0.0),
                    total_holdings=total,
                    horizon=horizon,
                )
                suggestion = AISuggestion(holding_id=h.id, **result)
                db.add(suggestion)
                db.commit()
                db.refresh(suggestion)

                payload = {
                    "event": "suggestion",
                    "index": idx + 1,
                    "total": total,
                    "holding_id": h.id,
                    "symbol": h.symbol,
                    "action": result["action"],
                    "reasoning": result["reasoning"],
                    "confidence": result["confidence"],
                    "target_weight": result["target_weight"],
                    "fundamental_analysis": result.get("fundamental_analysis"),
                    "technical_outlook":    result.get("technical_outlook"),
                    "risk_assessment":      result.get("risk_assessment"),
                    "swot":                 result.get("swot"),
                    "sector_tailwind":      result.get("sector_tailwind"),
                    "macro_sensitivity":    result.get("macro_sensitivity"),
                    "tax_note":             result.get("tax_note"),
                }
                yield _sse(payload)
                await asyncio.sleep(0.1)

            yield _sse({"event": "done", "total": total})
        finally:
            db.close()

    return StreamingResponse(event_generator(), media_type="text/event-stream")


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data)}\n\n"

