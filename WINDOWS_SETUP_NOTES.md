# Windows Setup Notes

## DATABASE_URL Conflict Issue

Your Windows system has a `DATABASE_URL` environment variable from another project (`wati_clone` on port 5432) that conflicts with Twiggy (port 5433).

### Problem
When you open a new PowerShell terminal, Python applications read the system `DATABASE_URL` instead of Twiggy's `.env` file, causing connection failures.

### Solutions

#### Option 1: Use Helper Scripts (Recommended)
```powershell
.\start.ps1        # Automatically clears conflicting env vars and starts server
```

#### Option 2: Load Twiggy's Environment
For manual commands, dot-source the environment loader first:
```powershell
. .\load_env.ps1    # Note the dot and space at the start
alembic upgrade head
pytest
python -m scripts.smoke
```

#### Option 3: Manual Clear (Quick Fix)
```powershell
Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
Remove-Item Env:\TEST_DATABASE_URL -ErrorAction SilentlyContinue
# Then run your command
pytest
```

### Why This Happens
Pydantic's `BaseSettings` reads configuration in this order:
1. Environment variables (highest priority)
2. `.env` file (lower priority)

Your system environment variable overrides the `.env` file.

### Verification
Check which DATABASE_URL is active:
```powershell
# System environment variable (the conflicting one)
$env:DATABASE_URL

# After loading Twiggy's .env
. .\load_env.ps1
$env:DATABASE_URL  # Should now show port 5433
```

### Long-term Fix (Optional)
If you want to permanently fix this, you can:

1. **Remove the system environment variable** (affects wati_clone project):
   - Open System Properties → Environment Variables
   - Delete `DATABASE_URL` from User or System variables
   - Both projects will then use their respective `.env` files

2. **Use project-specific scripts** (current approach):
   - Keep the system variable for wati_clone
   - Use `start.ps1` or `load_env.ps1` for Twiggy
   - This keeps both projects independent

## Helper Scripts

### `start.ps1`
Starts the Twiggy API server with correct environment.
- Clears conflicting env vars automatically
- Activates virtual environment
- Starts uvicorn with hot reload
- Safe to run anytime

### `load_env.ps1`
Loads all variables from `.env` into the current PowerShell session.
- Use before running manual commands
- Must be dot-sourced: `. .\load_env.ps1`
- Shows each variable it sets

### `setup.ps1`
One-time setup script (or when resetting).
- Creates `.env` with generated JWT secret
- Creates virtual environment
- Installs dependencies
- Offers to create databases
- Runs migrations
- Seeds data

**⚠️ Warning**: Offers to drop and recreate databases. Answer "n" if you have data to keep.

## Quick Reference

| Task | Command |
|------|---------|
| First-time setup | `.\setup.ps1` |
| Start server | `.\start.ps1` |
| Run tests | `. .\load_env.ps1; pytest` |
| Run migrations | `. .\load_env.ps1; alembic upgrade head` |
| Seed database | `. .\load_env.ps1; python -m scripts.seed` |
| Smoke tests | `. .\load_env.ps1; python -m scripts.smoke` |
| Check environment | `. .\load_env.ps1` |

## Git Status
Local helper scripts not yet committed:
- `setup.ps1`
- `start.ps1`
- `load_env.ps1`
- `scripts/setup_local_pg.sql`
- `SETUP_COMPLETE.md`
- `DAY1_COMPLETE.md`
- `WINDOWS_SETUP_NOTES.md` (this file)

These are safe to commit and will help others with Windows setups.

## PostgreSQL Configuration
- **Port**: 5433
- **Username**: postgres
- **Password**: your own, only in `.env`
- **Databases**: twiggy (main), twiggy_test (tests)
- **Connection String**: `postgresql+psycopg://postgres:YOUR_PASSWORD@localhost:5433/twiggy`
