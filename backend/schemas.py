from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class AISuggestionOut(BaseModel):
    id: int
    action: str
    reasoning: Optional[str]
    confidence: float
    target_weight: Optional[float]
    fundamental_analysis: Optional[str] = None
    technical_outlook: Optional[str] = None
    risk_assessment: Optional[str] = None
    swot: Optional[str] = None   # JSON string parsed by the frontend
    sector_tailwind: Optional[str] = None
    macro_sensitivity: Optional[str] = None
    tax_note: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class HoldingOut(BaseModel):
    id: int
    portfolio_id: int
    symbol: str
    name: Optional[str]
    asset_type: str
    sector: Optional[str]
    quantity: float
    avg_cost: float
    ltp: float
    invested_value: float
    current_value: float
    pnl: float
    net_change_pct: float
    daily_change: float
    daily_change_pct: float
    portfolio_weight: float
    created_at: datetime
    updated_at: Optional[datetime]
    suggestions: List[AISuggestionOut] = []

    model_config = {"from_attributes": True}


class PortfolioSummaryOut(BaseModel):
    id: int
    name: str
    total_invested: float
    total_current: float
    total_pnl: float
    total_pnl_pct: float
    holding_count: int
    last_updated: Optional[datetime]
    has_tradebook: bool = False   # True when ≥1 holding has XIRR from tradebook

    model_config = {"from_attributes": True}


class PortfolioSnapshotOut(BaseModel):
    id: int
    portfolio_id: int
    total_invested: float
    total_current: float
    total_pnl: float
    total_pnl_pct: float
    snapshot_date: datetime

    model_config = {"from_attributes": True}


class SectorAllocation(BaseModel):
    sector: str
    invested: float
    current: float
    pnl: float
    weight_pct: float


class RebalanceSuggestion(BaseModel):
    symbol: str
    name: Optional[str]
    current_weight: float
    target_weight: float
    action: str
    delta_pct: float
    reasoning: str


class UploadResponse(BaseModel):
    portfolio_id: int
    holdings_count: int
    message: str
    mode: str   # "fresh" | "rebalance"


class SectorMomentumItem(BaseModel):
    sector: str
    asset_types: List[str]           # e.g. ["Stock", "ETF"]
    holding_count: int
    avg_daily_change_pct: float      # mean of daily_change_pct across holdings
    avg_net_change_pct: float        # mean of net_change_pct across holdings
    total_weight_pct: float          # sum of portfolio_weight for this sector
    signal: str                      # "mean-reversion" | "dip-buy" | "bullish" | "neutral"
    top_holdings: List[str]          # up to 3 symbol names

