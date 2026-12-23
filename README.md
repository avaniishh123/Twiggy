# Twiggy Commerce API

The food ordering backend for Twiggy: accounts, diet profiles, restaurant search, menus, carts,
orders and an order-status simulator. This is Day 1. The MCP server, the web agent and the evals are
not part of it yet.

Stack: Python 3.12+ (built on 3.13), FastAPI, SQLAlchemy 2, Alembic, PostgreSQL 16.

## Run it

You need Python and a PostgreSQL 16 server. `docker compose up -d` starts one with both databases.
Without Docker, create the databases `twiggy` and `twiggy_test`, owned by a user `twiggy`.

### Quick Start (Windows)
```powershell
.\setup.ps1                        # one-time setup: creates .env, installs deps, runs migrations, seeds data
.\start.ps1                        # starts the server at http://127.0.0.1:8000/docs
```

### Manual Setup
```bash
python -m venv .venv
source .venv/bin/activate          # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
cp .env.example .env               # then put a random value in JWT_SECRET, see the comment there

# Windows only: if you have a system DATABASE_URL that conflicts, load Twiggy's .env first:
. .\load_env.ps1                   # PowerShell: dot-sources the script to set environment variables

alembic upgrade head               # create the tables
python -m scripts.seed             # load 120 restaurants and 3,000 dishes, safe to repeat
                                   # reads JSON; add --format csv for the CSV files
uvicorn app.main:app --reload      # http://127.0.0.1:8000/docs
```

## Check it

```bash
# Windows: load Twiggy's environment first if needed
. .\load_env.ps1

pytest                             # uses TEST_DATABASE_URL and empties that database
python -m scripts.smoke            # real requests against the running server
```

The smoke test waits for the simulator, about 2 minutes with the default 30-second step. It needs an
open restaurant, so between 02:00 and 10:00 IST it stops and says so.

## Layout

```
app/main.py        app, routers, simulator start and stop
app/models.py      tables, keys, indexes and database checks
app/schemas.py     request and response shapes
app/routers/       one file per area: auth, profile, restaurants, cart, orders
app/services/      rules shared by routes: opening hours, ETA, orders, simulator
alembic/           migrations
scripts/           inspect_dataset, seed, smoke
data/              the dataset, unchanged
tests/             run on a real Postgres database
```

## Rules worth knowing

- **Windows users with conflicting DATABASE_URL**: If you have another project's DATABASE_URL in your system environment, use `. .\load_env.ps1` before running commands, or use `.\start.ps1` which handles this automatically.
- A restaurant is open when the dataset's `is_open` flag is true **and** the local time is inside
  its opening hours. `app/services/hours.py` is the only place that decides this.
- Statuses: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. A user can cancel until
  cooking starts.
- ETA is prep time plus straight-line distance × 1.3 at 20 km/h. Both numbers are our assumptions
  and are set in `.env`.
- Restaurant and dish descriptions are untrusted text. Eight restaurant descriptions contain
  prompt injections. The API returns them as plain data and never searches or acts on them.
- `category` is not in the dataset. `scripts/seed.py` assigns it from the dish name.
- The API does not yet block a dish that breaks the user's own diet or allergens. Search filters do
  that only when the caller sends them.
- `tests/test_intents.py` runs the 40 requests in `data/intents.json` as hand-written searches. Five
  of them (5, 15, 20, 29, 34) ask for food that no restaurant in that city sells.
- There is no rate limiting or token revocation yet. Add both before real users.
