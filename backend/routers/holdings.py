from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload
from typing import List

from database import get_db
from models import Portfolio, Holding
from schemas import HoldingOut, PortfolioSummaryOut, PortfolioSnapshotOut

router = APIRouter(prefix="/portfolio", tags=["portfolio"])


def _active_portfolio(db: Session) -> Portfolio:
    p = db.query(Portfolio).filter(Portfolio.is_active == True).first()
    if not p:
        raise HTTPException(status_code=404, detail="No active portfolio. Upload a CSV first.")
    return p


@router.get("/summary", response_model=PortfolioSummaryOut)
def get_summary(db: Session = Depends(get_db)):
    portfolio = _active_portfolio(db)
    holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio.id).all()

    total_invested = sum(h.invested_value for h in holdings)
    total_current = sum(h.current_value for h in holdings)
    total_pnl = total_current - total_invested
    last_updated = max((h.updated_at or h.created_at for h in holdings), default=portfolio.created_at)
    has_tradebook = any(h.xirr is not None for h in holdings)

    return PortfolioSummaryOut(
        id=portfolio.id,
        name=portfolio.name,
        total_invested=round(total_invested, 2),
        total_current=round(total_current, 2),
        total_pnl=round(total_pnl, 2),
        total_pnl_pct=round(total_pnl / total_invested * 100 if total_invested else 0, 2),
        holding_count=len(holdings),
        last_updated=last_updated,
        has_tradebook=has_tradebook,
    )


@router.get("/holdings", response_model=List[HoldingOut])
def get_holdings(db: Session = Depends(get_db)):
    portfolio = _active_portfolio(db)
    holdings = (
        db.query(Holding)
        .options(joinedload(Holding.suggestions))
        .filter(Holding.portfolio_id == portfolio.id)
        .order_by(Holding.current_value.desc())
        .all()
    )
    # Always recompute portfolio_weight against the true global total in-memory.
    # This guarantees correct weights even when the DB contains stale batch-relative
    # values (e.g. uploaded across multiple CSV batches before the global fix).
    total_cv = sum(h.current_value for h in holdings)
    for h in holdings:
        h.portfolio_weight = round(h.current_value / total_cv * 100, 4) if total_cv else 0.0
    return holdings


@router.get("/holdings/{holding_id}", response_model=HoldingOut)
def get_holding(holding_id: int, db: Session = Depends(get_db)):
    holding = (
        db.query(Holding)
        .options(joinedload(Holding.suggestions))
        .filter(Holding.id == holding_id)
        .first()
    )
    if not holding:
        raise HTTPException(status_code=404, detail="Holding not found")
    # Compute the portfolio-wide total to express this holding's correct global weight.
    total_cv = (
        db.query(func.sum(Holding.current_value))
        .filter(Holding.portfolio_id == holding.portfolio_id)
        .scalar()
    ) or 0.0
    holding.portfolio_weight = round(holding.current_value / total_cv * 100, 4) if total_cv else 0.0
    return holding


@router.get("/snapshots", response_model=List[PortfolioSnapshotOut])
def get_snapshots(db: Session = Depends(get_db)):
    portfolio = _active_portfolio(db)
    return (
        db.query(__import__("models").PortfolioSnapshot)
        .filter(__import__("models").PortfolioSnapshot.portfolio_id == portfolio.id)
        .order_by(__import__("models").PortfolioSnapshot.snapshot_date.asc())
        .all()
    )

