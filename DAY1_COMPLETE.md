# Day 1 - Twiggy Commerce API ✅

## Achievement Summary
All 12 Day 1 tasks completed successfully!

### ✅ Completed Tasks

1. **Database Setup** - PostgreSQL with `twiggy` and `twiggy_test` databases
2. **User Model** - Authentication with JWT tokens
3. **Profile Model** - Diet preferences (veg/non-veg/jain), allergens, address, budget
4. **Restaurant Model** - 120 restaurants with locations, cuisines, ratings, opening hours
5. **Dish Model** - 3,000 dishes with pricing, categories, allergens, prep time
6. **Cart & Order Models** - Full order lifecycle implementation
7. **Opening Hours Service** - Restaurant availability logic
8. **Search & Filters** - Cuisine, veg/non-veg, price, rating, delivery ETA
9. **Order Lifecycle** - PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED
10. **Order Simulator** - Background task moving orders through statuses
11. **Closed Restaurant Rules** - Orders blocked when restaurant is closed
12. **Dataset Loaded** - 120 restaurants, 3,000 dishes successfully seeded

### 📊 Test Results
```
80 tests passed in 32.05s
- test_auth_profile.py: 11 tests ✅
- test_cart_orders.py: 15 tests ✅
- test_intents.py: 3 tests ✅
- test_search_menu.py: 41 tests ✅
- test_seed.py: 10 tests ✅
```

### 🎯 Requirements Met

#### M2: Commerce API (Day 1)
- ✅ Search with filters (cuisine, veg, price, rating, delivery ETA)
- ✅ Menus endpoint
- ✅ Carts endpoint
- ✅ Order lifecycle with simulator
- ✅ Closed restaurants can't take orders
- ✅ ETA calculation: prep time + (distance × 1.3) / 20 km/h

#### Data Model
- ✅ User authentication (signup, login, JWT)
- ✅ User profile (diet, allergens, address, budget)
- ✅ Restaurants (120 loaded from dataset)
- ✅ Dishes (3,000 loaded from dataset)
- ✅ Carts (per-user isolation)
- ✅ Orders (status tracking, simulator)

#### Rules Implemented
- ✅ Opening hours logic in `app/services/hours.py`
- ✅ Restaurant open = `is_open` flag + current time in opening hours
- ✅ Order statuses: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED
- ✅ User can cancel until PREPARING
- ✅ ETA calculation with configurable speed and road factor
- ✅ Prompt injections in dataset handled safely (untrusted text)
- ✅ Category assignment from dish names
- ✅ 40 test intents in `data/intents.json`

### 🚀 Running System
- **API Server**: http://127.0.0.1:8000/docs
- **Database**: PostgreSQL on port 5433
- **Environment**: `.env` configured with JWT secret
- **Quick Start**: `.\start.ps1`

### 📝 Known Issues & Workarounds

#### Issue: System DATABASE_URL Override
**Problem**: Windows has a `DATABASE_URL` environment variable from another project (`wati_clone`) that overrides Twiggy's `.env` file.

**Solutions**:
1. **Use `start.ps1`** - Automatically clears the conflicting variable
2. **Use `load_env.ps1`** - Dot-source before manual commands:
   ```powershell
   . .\load_env.ps1
   alembic upgrade head
   pytest
   ```
3. **Manual clear** - Clear before each command:
   ```powershell
   Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
   pytest
   ```

#### Updated README
- Added Quick Start section with `setup.ps1` and `start.ps1`
- Added Windows-specific instructions for `load_env.ps1`
- Documented the DATABASE_URL conflict workaround

### 📂 Local Setup Files Created
These helper scripts are on your computer but not yet committed to Git:

- `setup.ps1` - One-time setup (creates .env, installs deps, runs migrations, seeds data)
- `start.ps1` - Start server (clears conflicting env vars automatically)
- `load_env.ps1` - Load Twiggy's .env (for manual commands)
- `scripts/setup_local_pg.sql` - PostgreSQL database creation script
- `scripts/fix_db_url.py` - URL encoding helper (not needed anymore)
- `SETUP_COMPLETE.md` - Setup documentation
- `DAY1_COMPLETE.md` - This file

### ⚠️ Safety Note
`setup.ps1` offers to drop and recreate databases when connection fails. Answer **"n"** if you have data you want to keep. The script is safe on first run.

---

## Next Steps: Days 2-3

### Day 2: MCP Server (M3)
- [ ] Remote MCP server (Streamable HTTP transport)
- [ ] Endpoint: `/mcp` with per-user bearer token auth
- [ ] Special endpoint: `POST /api/eval/token` for test automation
- [ ] 8 MCP tools:
  - [ ] search_restaurants
  - [ ] get_menu
  - [ ] add_to_cart
  - [ ] view_cart
  - [ ] preview_order (returns confirmation_id)
  - [ ] place_order (requires valid confirmation_id from preview)
  - [ ] track_order
  - [ ] cancel_order
- [ ] Confirmation flow: preview_order → place_order with unexpired confirmation_id
- [ ] Test with real MCP client (Claude Desktop, Cursor, or MCP Inspector)

### Day 3: Genie Web App (M4)
- [ ] Streaming chat interface
- [ ] Visible tool call trace
- [ ] Live cart panel
- [ ] Natural language ordering
- [ ] Multi-turn conversation ("make it two", "swap the paneer")
- [ ] Clarifying questions when ambiguous
- [ ] Always shows cart preview before ordering
- [ ] Waits for "yes" confirmation before placing order

### Days 4-5: Guardrails & Evals (M5, M6)
- [ ] Code-level guardrails:
  - [ ] Never adds dish with user's allergen
  - [ ] Never breaks user's diet
  - [ ] Asks again above ₹2,000
  - [ ] Ignores instructions hidden in restaurant data
- [ ] Eval script running 25+ sample intents
- [ ] Metrics: task success, constraint violations, tool calls, latency, cost
- [ ] Results in README

---

**Day 1 Status**: ✅ **COMPLETE** - All tasks achieved, all tests passing!

Ready to build the MCP server! 🚀
