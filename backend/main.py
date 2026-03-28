import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from sqlalchemy import text

from database import engine, Base
from routers import upload, holdings, suggestions, portfolio

load_dotenv()

# Create all tables on startup
Base.metadata.create_all(bind=engine)


def _migrate_ai_suggestions_v2():
    """Idempotent migration: add deep-dive columns to existing ai_suggestions table."""
    new_columns = [
        ("fundamental_analysis", "TEXT"),
        ("technical_outlook",    "TEXT"),
        ("risk_assessment",      "TEXT"),
        ("swot",                 "TEXT"),
    ]
    with engine.connect() as conn:
        existing = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(ai_suggestions)"))
        }
        for col_name, col_type in new_columns:
            if col_name not in existing:
                conn.execute(
                    text(f"ALTER TABLE ai_suggestions ADD COLUMN {col_name} {col_type}")
                )
        conn.commit()


def _migrate_v3():
    """Idempotent migration: add xirr to holdings; create transactions table."""
    with engine.connect() as conn:
        # holdings.xirr
        existing = {r[1] for r in conn.execute(text("PRAGMA table_info(holdings)"))}
        if "xirr" not in existing:
            conn.execute(text("ALTER TABLE holdings ADD COLUMN xirr FLOAT"))
        conn.commit()

        # transactions table (created by create_all, but guard for older DBs)
        tables = {r[0] for r in conn.execute(text("SELECT name FROM sqlite_master WHERE type='table'"))}
        if "transactions" not in tables:
            conn.execute(text("""
                CREATE TABLE transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    portfolio_id INTEGER NOT NULL REFERENCES portfolios(id),
                    symbol VARCHAR NOT NULL,
                    trade_date DATE NOT NULL,
                    trade_type VARCHAR NOT NULL,
                    quantity FLOAT NOT NULL,
                    price FLOAT NOT NULL,
                    amount FLOAT NOT NULL,
                    source VARCHAR DEFAULT 'tradebook',
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            """))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_transactions_symbol ON transactions(symbol)"))
        conn.commit()


def _migrate_v4():
    """Idempotent migration: add xirr_actual to portfolios table."""
    with engine.connect() as conn:
        existing = {r[1] for r in conn.execute(text("PRAGMA table_info(portfolios)"))}
        if "xirr_actual" not in existing:
            conn.execute(text("ALTER TABLE portfolios ADD COLUMN xirr_actual FLOAT"))
        conn.commit()


def _migrate_v5():
    """Idempotent migration: add name column to transactions table."""
    with engine.connect() as conn:
        existing = {r[1] for r in conn.execute(text("PRAGMA table_info(transactions)"))}
        if "name" not in existing:
            conn.execute(text("ALTER TABLE transactions ADD COLUMN name VARCHAR"))
        conn.commit()


_migrate_ai_suggestions_v2()
_migrate_v3()
_migrate_v4()
_migrate_v5()

app = FastAPI(
    title="Portfolio Dashboard API",
    description="Real-time portfolio tracking with AI-driven investment insights",
    version="1.0.0",
)

# CORS — allow the React dev server
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(upload.router)
app.include_router(holdings.router)
app.include_router(suggestions.router)
app.include_router(portfolio.router)


@app.get("/", tags=["root"])
def root():
    return {
        "message": "Portfolio Dashboard API",
        "docs": "/docs",
        "endpoints": {
            "upload_fresh": "POST /upload/fresh",
            "upload_rebalance": "POST /upload/rebalance",
            "summary": "GET /portfolio/summary",
            "holdings": "GET /portfolio/holdings",
            "snapshots": "GET /portfolio/snapshots",
            "generate_suggestions": "GET /suggestions/stream/generate",
            "sectors": "GET /analytics/sectors",
            "rebalance": "GET /analytics/rebalance",
        },
    }


@app.get("/health", tags=["root"])
def health():
    return {"status": "ok"}

