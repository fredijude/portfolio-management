# Startup Guide

This repo contains scripts to help you set up and run the Investment Portfolio application.

## Prerequisites

- **Python 3.9+** 
- **Node.js 16+**
- **npm** (comes with Node.js)

## Initial Setup

Run the setup script once to install all dependencies:

```bash
./startup.sh
```

This will:
1. ✓ Check for Python 3 and Node.js
2. ✓ Create a Python virtual environment in `backend/venv`
3. ✓ Install Python dependencies from `backend/requirements.txt`
4. ✓ Install Node dependencies in `frontend/node_modules`
5. ✓ Create a `.env` file in the backend directory

## Running the Application

### Option 1: Start Both Servers Together (Recommended)

```bash
./start-dev.sh
```

This starts both the backend and frontend servers in parallel:
- **Frontend**: http://localhost:5173
- **Backend API**: http://localhost:8000
- **API Documentation**: http://localhost:8000/docs

Press `Ctrl+C` to stop both servers.

### Option 2: Start Servers Separately

**Terminal 1 - Backend:**
```bash
cd backend
source venv/bin/activate  # On Windows: venv\Scripts\activate
python main.py
```

**Terminal 2 - Frontend:**
```bash
cd frontend
npm run dev
```

## Backend Details

- **Framework**: FastAPI
- **Server**: Uvicorn
- **Database**: SQLAlchemy (SQLite by default)
- **Port**: 8000
- **Hot Reload**: Enabled

### Backend Scripts

```bash
# Install dependencies
cd backend && source venv/bin/activate && pip install -r requirements.txt

# Run with auto-reload
python main.py

# Run with specific port
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

## Frontend Details

- **Framework**: React 19
- **Build Tool**: Vite
- **Port**: 5173
- **Hot Module Reload**: Enabled

### Frontend Scripts

```bash
# Install dependencies
cd frontend && npm install

# Development server
npm run dev

# Build for production
npm build

# Preview production build
npm preview

# Linting
npm run lint
```

## Environment Variables

Create a `.env` file in the `backend` directory for configuration:

```bash
# backend/.env
OPENAI_API_KEY=your_key_here
```

## Troubleshooting

### Port already in use
If ports 5173 or 8000 are already in use:

```bash
# Kill processes on port 8000
lsof -i :8000 | grep LISTEN | awk '{print $2}' | xargs kill -9

# Kill processes on port 5173
lsof -i :5173 | grep LISTEN | awk '{print $2}' | xargs kill -9
```

### Virtual environment not activating
```bash
cd backend
python3 -m venv venv
source venv/bin/activate  # macOS/Linux
# or
venv\Scripts\activate  # Windows
```

### Node modules issues
```bash
cd frontend
rm -rf node_modules
npm install
```

## Development

The application watches for changes automatically:
- **Backend**: Uvicorn will reload when Python files change
- **Frontend**: Vite will hot-reload when component files change

## Production Build

```bash
# Build frontend
cd frontend
npm run build

# The built files will be in frontend/dist/
```

## Architecture

```
investments/
├── backend/
│   ├── main.py              # FastAPI app entry point
│   ├── database.py          # SQLAlchemy setup
│   ├── models.py            # Data models
│   ├── schemas.py           # Pydantic schemas
│   ├── requirements.txt      # Python dependencies
│   ├── routers/             # API endpoint handlers
│   ├── services/            # Business logic
│   └── venv/                # Python virtual environment
├── frontend/
│   ├── src/
│   │   ├── components/      # React components
│   │   ├── pages/           # Page components
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── package.json         # Node dependencies
│   ├── vite.config.js       # Vite configuration
│   └── node_modules/        # Installed packages
├── startup.sh               # Setup script
└── start-dev.sh            # Development server starter
```
