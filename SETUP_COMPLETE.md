# Twiggy Commerce API - Setup Complete! ✓

## Current Status
- ✅ PostgreSQL database connected (port 5433)
- ✅ Databases created: `twiggy` and `twiggy_test`
- ✅ Migrations applied successfully
- ✅ Database seeded: 120 restaurants, 3,000 dishes
- ✅ API server running at http://127.0.0.1:8000

## Important Note: Environment Variables
Your system has a `DATABASE_URL` environment variable set that conflicts with this project. 

**Always use the provided scripts to ensure proper configuration:**

### Start the API Server
```powershell
.\start.ps1
```
This will:
- Clear conflicting environment variables
- Activate the virtual environment
- Start the server with hot reload

### Manual Commands (if needed)
If you need to run commands manually, always clear the env vars first:

```powershell
# Activate virtual environment
.venv\Scripts\Activate.ps1

# Clear conflicting variables
Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
Remove-Item Env:\TEST_DATABASE_URL -ErrorAction SilentlyContinue

# Then run your command
alembic upgrade head
# or
python -m scripts.seed
# or
pytest
```

## API Endpoints
- **Interactive Docs**: http://127.0.0.1:8000/docs
- **Alternative Docs**: http://127.0.0.1:8000/redoc
- **OpenAPI Schema**: http://127.0.0.1:8000/openapi.json

## Testing
```powershell
# Run all tests
Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
Remove-Item Env:\TEST_DATABASE_URL -ErrorAction SilentlyContinue
pytest

# Run smoke tests (server must be running)
python -m scripts.smoke
```

## Configuration
- **Database**: PostgreSQL on port 5433
- **Credentials**: postgres / twiggy
- **Environment**: `.env` file in project root
- **JWT Secret**: Auto-generated and saved in `.env`

## Next Steps: Building the Full Project

According to the brief, you need to build 3 components:

### 1. ✅ Twiggy Commerce API (DONE)
- Backend with restaurants, menus, carts, orders
- Order simulator
- Dataset seeded

### 2. ⏳ Twiggy MCP Server (TODO)
- Remote MCP server (Streamable HTTP)
- Per-user authentication (bearer tokens)
- Expose tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order
- Endpoint: `/mcp`
- Must implement `/api/eval/token` endpoint for testing

### 3. ⏳ Genie Web App (TODO)
- Streaming chat interface
- Visible tool calls
- Live cart panel
- Uses the same MCP tools as the MCP server
- Natural language ordering with confirmation flow

## Project Structure
```
Twiggy/
├── app/              # FastAPI application
├── alembic/          # Database migrations
├── data/             # Dataset (restaurants, dishes)
├── scripts/          # Utility scripts (seed, smoke tests)
├── tests/            # Test suite
├── .env              # Environment configuration
├── start.ps1         # Server startup script
└── setup.ps1         # Initial setup script
```

## Useful Commands
```powershell
# View running containers (if using Docker)
docker ps

# Check database connection
psql -U postgres -p 5433 -d twiggy

# Restart server
# Press Ctrl+C in the terminal running uvicorn, then:
.\start.ps1
```

## Support
If you encounter issues:
1. Ensure PostgreSQL is running on port 5433
2. Always clear environment variables before running commands
3. Check `.env` file has correct DATABASE_URL with port 5433
4. Verify virtual environment is activated

---

Ready to build the MCP server and Genie web app! 🚀
