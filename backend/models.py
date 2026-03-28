from sqlalchemy import Column, Integer, String, Float, DateTime, Boolean, ForeignKey, Text, Date
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from database import Base


class Portfolio(Base):
    __tablename__ = "portfolios"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, default="My Portfolio")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    is_active = Column(Boolean, default=True)
    xirr_actual = Column(Float, nullable=True)   # portfolio-level XIRR from Groww statement (%)

    holdings = relationship("Holding", back_populates="portfolio", cascade="all, delete-orphan")
    snapshots = relationship("PortfolioSnapshot", back_populates="portfolio", cascade="all, delete-orphan")
    transactions = relationship("Transaction", back_populates="portfolio", cascade="all, delete-orphan")


class Holding(Base):
    __tablename__ = "holdings"

    id = Column(Integer, primary_key=True, index=True)
    portfolio_id = Column(Integer, ForeignKey("portfolios.id"), nullable=False)
    symbol = Column(String, nullable=False, index=True)
    name = Column(String)
    asset_type = Column(String, nullable=False)   # STOCK | ETF | MF
    sector = Column(String)
    quantity = Column(Float, default=0)
    avg_cost = Column(Float, default=0)
    ltp = Column(Float, default=0)
    invested_value = Column(Float, default=0)
    current_value = Column(Float, default=0)
    pnl = Column(Float, default=0)
    net_change_pct = Column(Float, default=0)
    daily_change = Column(Float, default=0)
    daily_change_pct = Column(Float, default=0)
    portfolio_weight = Column(Float, default=0)
    xirr = Column(Float, nullable=True)          # actual XIRR from CSV / tradebook (%)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    portfolio = relationship("Portfolio", back_populates="holdings")
    suggestions = relationship(
        "AISuggestion", back_populates="holding", cascade="all, delete-orphan",
        order_by="desc(AISuggestion.created_at)"
    )


class AISuggestion(Base):
    __tablename__ = "ai_suggestions"

    id = Column(Integer, primary_key=True, index=True)
    holding_id = Column(Integer, ForeignKey("holdings.id"), nullable=False)
    action = Column(String, nullable=False)    # BUY | SELL | HOLD | REBALANCE
    reasoning = Column(Text)
    confidence = Column(Float, default=0)
    target_weight = Column(Float, nullable=True)
    # Deep-dive analysis fields (added in v2)
    fundamental_analysis = Column(Text, nullable=True)
    technical_outlook = Column(Text, nullable=True)
    risk_assessment = Column(Text, nullable=True)
    swot = Column(Text, nullable=True)         # JSON string: {S, W, O, T}
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    holding = relationship("Holding", back_populates="suggestions")


class PortfolioSnapshot(Base):
    __tablename__ = "portfolio_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    portfolio_id = Column(Integer, ForeignKey("portfolios.id"), nullable=False)
    total_invested = Column(Float, default=0)
    total_current = Column(Float, default=0)
    total_pnl = Column(Float, default=0)
    total_pnl_pct = Column(Float, default=0)
    snapshot_date = Column(DateTime(timezone=True), server_default=func.now())

    portfolio = relationship("Portfolio", back_populates="snapshots")

class Transaction(Base):
    """Raw tradebook / MF-order records — used to calculate XIRR."""
    __tablename__ = "transactions"

    id = Column(Integer, primary_key=True, index=True)
    portfolio_id = Column(Integer, ForeignKey("portfolios.id"), nullable=False)
    symbol = Column(String, nullable=False, index=True)
    name = Column(String, nullable=True)           # full instrument name (esp. MF fund name)
    trade_date = Column(Date, nullable=False)
    trade_type = Column(String, nullable=False)   # BUY | SELL
    quantity = Column(Float, nullable=False)
    price = Column(Float, nullable=False)
    amount = Column(Float, nullable=False)         # quantity × price
    source = Column(String, default="tradebook")   # tradebook | mf_orders
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    portfolio = relationship("Portfolio", back_populates="transactions")
