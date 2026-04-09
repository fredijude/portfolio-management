#!/bin/bash

set -e

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${BLUE}=== Investment Portfolio App Startup ===${NC}\n"

# Check for Python
if ! command -v python3 &> /dev/null; then
    echo -e "${YELLOW}Python 3 is not installed. Please install Python 3.9 or higher.${NC}"
    exit 1
fi

# Check for Node.js
if ! command -v node &> /dev/null; then
    echo -e "${YELLOW}Node.js is not installed. Please install Node.js 16 or higher.${NC}"
    exit 1
fi

echo -e "${GREEN}✓ Python and Node.js found${NC}\n"

# Setup Python backend
echo -e "${BLUE}Setting up backend...${NC}"
cd "$(dirname "$0")/backend"

# Create virtual environment if it doesn't exist
if [ ! -d "venv" ]; then
    echo "Creating Python virtual environment..."
    python3 -m venv venv
fi

# Activate virtual environment
source venv/bin/activate

# Install Python dependencies
echo "Installing Python dependencies..."
pip install -q -r requirements.txt

echo -e "${GREEN}✓ Backend setup complete${NC}\n"

# Setup Frontend
echo -e "${BLUE}Setting up frontend...${NC}"
cd ../frontend

if [ ! -d "node_modules" ]; then
    echo "Installing Node dependencies..."
    npm install
fi

echo -e "${GREEN}✓ Frontend setup complete${NC}\n"

# Create .env file for backend if it doesn't exist
if [ ! -f "../backend/.env" ]; then
    echo -e "${YELLOW}Creating .env file for backend...${NC}"
    cat > ../backend/.env << EOF
# Add your environment variables here
# Example:
# OPENAI_API_KEY=your_key_here
EOF
    echo -e "${GREEN}✓ .env file created${NC}\n"
fi

# Display startup instructions
echo -e "${BLUE}=== Ready to Start ===${NC}\n"
echo "To start both servers, run in separate terminals:\n"
echo -e "${YELLOW}Terminal 1 (Backend):${NC}"
echo "  cd backend"
echo "  source venv/bin/activate"
echo "  python main.py"
echo ""
echo -e "${YELLOW}Terminal 2 (Frontend):${NC}"
echo "  cd frontend"
echo "  npm run dev"
echo ""
echo -e "${GREEN}Or run this script to start both:${NC}"
echo "  ./start-dev.sh"
echo ""
