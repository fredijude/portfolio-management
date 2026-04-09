#!/bin/bash

set -e

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo -e "${BLUE}=== Starting Investment Portfolio Development Servers ===${NC}\n"

# Function to cleanup on exit
cleanup() {
    echo -e "\n${YELLOW}Shutting down servers...${NC}"
    kill $BACKEND_PID 2>/dev/null || true
    kill $FRONTEND_PID 2>/dev/null || true
    wait 2>/dev/null || true
    echo -e "${GREEN}✓ Shutdown complete${NC}"
}

trap cleanup EXIT

# Start Backend
echo -e "${BLUE}Starting backend (FastAPI/Uvicorn)...${NC}"
cd "$PROJECT_DIR/backend"
source venv/bin/activate 2>/dev/null || true
python main.py &
BACKEND_PID=$!
echo -e "${GREEN}✓ Backend started (PID: $BACKEND_PID)${NC}"
echo "  Running on http://localhost:8000"
echo "  Docs: http://localhost:8000/docs"

# Wait a moment for backend to initialize
sleep 2

# Start Frontend
echo -e "${BLUE}Starting frontend (Vite dev server)...${NC}"
cd "$PROJECT_DIR/frontend"
npm run dev &
FRONTEND_PID=$!
echo -e "${GREEN}✓ Frontend started (PID: $FRONTEND_PID)${NC}"

echo ""
echo -e "${GREEN}=== Both servers are running ===${NC}"
echo -e "Frontend:  http://localhost:5173"
echo -e "Backend:   http://localhost:8000"
echo -e "API Docs:  http://localhost:8000/docs"
echo -e "\n${YELLOW}Press Ctrl+C to stop both servers${NC}\n"

# Wait for both processes
wait $BACKEND_PID $FRONTEND_PID
