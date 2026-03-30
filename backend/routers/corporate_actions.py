"""
Corporate Actions router — manage symbol conversion rules for mergers, splits, bonuses, demergers.

These records are used by the XIRR / FIFO engine to synthesise BUY transactions for shares
received via corporate actions (which never appear as BUY rows in a Zerodha tradebook).

Conversion applied per qualifying source transaction (trade_date < effective_date):
    converted_qty   = original_qty   × ratio
    converted_price = original_price / ratio   (total cost preserved)
    converted_date  = effective_date            (when the conversion took place)
"""
import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from database import get_db
from models import CorporateAction

router = APIRouter(prefix="/corporate-actions", tags=["corporate_actions"])


# ── Pydantic schemas ──────────────────────────────────────────────────────────

class CorporateActionCreate(BaseModel):
    from_symbol:    str   = Field(..., description="Source ticker before the corporate action, e.g. 'IDFC'")
    to_symbol:      str   = Field(..., description="Target ticker after the corporate action, e.g. 'IDFCFIRSTB'")
    action_type:    str   = Field(..., description="MERGER | DEMERGER | SPLIT | BONUS")
    ratio:          float = Field(..., gt=0, description="Quantity multiplier: 1 from_symbol → ratio to_symbol shares")
    effective_date: str   = Field(..., description="ISO date when the action took effect, e.g. '2023-10-01'")
    notes:          Optional[str] = Field(None, description="Optional human-readable description")


class CorporateActionOut(BaseModel):
    id:             int
    from_symbol:    str
    to_symbol:      str
    action_type:    str
    ratio:          float
    effective_date: str
    notes:          Optional[str]

    class Config:
        from_attributes = True


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("", response_model=list[CorporateActionOut])
def list_corporate_actions(db: Session = Depends(get_db)):
    """Return all configured corporate actions, ordered by effective date descending."""
    actions = (
        db.query(CorporateAction)
        .order_by(CorporateAction.effective_date.desc())
        .all()
    )
    return [
        CorporateActionOut(
            id=a.id,
            from_symbol=a.from_symbol,
            to_symbol=a.to_symbol,
            action_type=a.action_type,
            ratio=a.ratio,
            effective_date=str(a.effective_date),
            notes=a.notes,
        )
        for a in actions
    ]


@router.post("", response_model=CorporateActionOut, status_code=201)
def add_corporate_action(payload: CorporateActionCreate, db: Session = Depends(get_db)):
    """Add a new corporate action mapping.

    Example body for the IDFC → IDFCFIRSTB merger:
    ```json
    {
      "from_symbol": "IDFC",
      "to_symbol": "IDFCFIRSTB",
      "action_type": "MERGER",
      "ratio": 1.55,
      "effective_date": "2023-10-01",
      "notes": "IDFC Ltd merged into IDFC First Bank"
    }
    ```
    """
    try:
        eff_date = datetime.date.fromisoformat(payload.effective_date)
    except ValueError:
        raise HTTPException(status_code=422, detail="effective_date must be ISO format: YYYY-MM-DD")

    # Prevent exact duplicates
    existing = (
        db.query(CorporateAction)
        .filter(
            CorporateAction.from_symbol == payload.from_symbol.upper(),
            CorporateAction.to_symbol == payload.to_symbol.upper(),
            CorporateAction.effective_date == eff_date,
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"A corporate action from {payload.from_symbol} → {payload.to_symbol} on {eff_date} already exists (id={existing.id}).",
        )

    action = CorporateAction(
        from_symbol=payload.from_symbol.upper(),
        to_symbol=payload.to_symbol.upper(),
        action_type=payload.action_type.upper(),
        ratio=payload.ratio,
        effective_date=eff_date,
        notes=payload.notes,
    )
    db.add(action)
    db.commit()
    db.refresh(action)

    return CorporateActionOut(
        id=action.id,
        from_symbol=action.from_symbol,
        to_symbol=action.to_symbol,
        action_type=action.action_type,
        ratio=action.ratio,
        effective_date=str(action.effective_date),
        notes=action.notes,
    )


@router.delete("/{action_id}", status_code=200)
def delete_corporate_action(action_id: int, db: Session = Depends(get_db)):
    """Delete a corporate action by id."""
    action = db.query(CorporateAction).filter(CorporateAction.id == action_id).first()
    if not action:
        raise HTTPException(status_code=404, detail=f"Corporate action id={action_id} not found.")
    db.delete(action)
    db.commit()
    return {"message": f"Corporate action id={action_id} ({action.from_symbol} → {action.to_symbol}) deleted."}

