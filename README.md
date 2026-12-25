# Twiggy

Food ordering for AI assistants. A person can say "something spicy under ₹300, no peanuts, I'm
vegetarian" in any MCP client, and Twiggy finds it, checks it and orders it, but only after they say
yes.

| Part | Where | Stack | Status |
| --- | --- | --- | --- |
| Commerce API | `app/` | Python, FastAPI, SQLAlchemy, PostgreSQL | Day 1, extended on Day 2 |
| MCP server | `mcp-server/` | TypeScript, Node.js, official MCP SDK v2, Zod | Day 2 |
| Genie web agent, evals | | | not built yet |

```
MCP client ──POST /mcp, bearer token──▶ MCP server :3333 ──same token──▶ Commerce API :8000 ──▶ PostgreSQL
```

The MCP server translates and the Commerce API decides. Every diet, allergen, budget and confirmation
rule runs in the API, so no client can go around it. [ARCHITECTURE.md](ARCHITECTURE.md) explains why.

## Install

You need Python 3.11 or newer, Node.js 22.23.4 or newer, and PostgreSQL 16 or newer.

```powershell
# Commerce API (Windows). Creates .env, installs packages, creates tables, loads the dataset
.\setup.ps1

# MCP server
cd mcp-server
npm ci
npm run build
```

If you already had the Day 1 version, update the database once. Existing users and orders are kept:

```powershell
. .\load_env.ps1
.venv\Scripts\alembic upgrade head
```

Without the script, on any system:

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env               # then put a random value in JWT_SECRET, see the comment there
alembic upgrade head               # create or update the tables
python -m scripts.seed             # 120 restaurants and 3,000 dishes, safe to repeat
```

### Database

`docker compose up -d` starts PostgreSQL with the databases `twiggy` and `twiggy_test`. Without
Docker, create both yourself and put their addresses in `.env`.

> **Windows:** a system-wide `DATABASE_URL` from another project overrides `.env`. `start.ps1` handles
> that. In any other terminal, run `. .\load_env.ps1` first.

## Run

Two terminals:

```powershell
.\start.ps1                        # Commerce API, http://127.0.0.1:8000/docs
```

```powershell
cd mcp-server
npm start                          # MCP server, http://127.0.0.1:3333/mcp
```

`http://127.0.0.1:3333/health` answers `{"status":"ok"}` when both are up.

## Settings

Both parts read the one `.env` file. [.env.example](.env.example) lists every setting with its default.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL`, `TEST_DATABASE_URL` | | PostgreSQL. Tests empty the second one |
| `JWT_SECRET` | none, required | Signs the tokens. At least 32 characters |
| `ACCESS_TOKEN_MINUTES` | 1440 | How long a token works |
| `CONFIRMATION_TTL_SECONDS` | 300 | How long a confirmation id works |
| `HIGH_VALUE_THRESHOLD` | 2000 | Orders above this need a second confirmation |
| `MAX_BUDGET` | 100000 | Largest budget a user can set |
| `TAX_PERCENT`, `DELIVERY_FEE` | 0, 0 | The dataset has neither, so both start at zero |
| `CANCEL_CUTOFF_STATUS` | ACCEPTED | Last status in which a user can cancel |
| `EVAL_TOKEN_ENABLED` | true | Turns `POST /api/eval/token` on or off |
| `COMMERCE_API_URL` | http://127.0.0.1:8000 | Where the MCP server finds the API |
| `MCP_HOST`, `MCP_PORT` | 127.0.0.1, 3333 | Where the MCP server listens |
| `MCP_ALLOWED_HOSTS` | empty | Public host names of the MCP server. localhost always works |
| `MCP_ALLOWED_ORIGINS` | empty | Host names of web pages that may call it from a browser |
| `MCP_SESSION_IDLE_MINUTES`, `MCP_MAX_SESSIONS` | 30, 1000 | Limits for open sessions |

To put the MCP server on the internet, set `MCP_HOST=0.0.0.0` and add its public host name to
`MCP_ALLOWED_HOSTS`. Requests with any other host name get 403.

## Get a test token

```bash
curl -X POST http://localhost:3333/api/eval/token -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanuts"], "city": "Hyderabad", "budget": 500}'
```

```powershell
$body = '{"diet": "veg", "allergens": ["peanuts"], "city": "Hyderabad", "budget": 500}'
(Invoke-RestMethod http://localhost:3333/api/eval/token -Method Post -ContentType application/json -Body $body).token
```

The answer is `{"token": "..."}`. Every call makes a new user with an empty cart, and the token is the
bearer token for `/mcp`. The endpoint works the same on port 8000.

- `diet`: `veg`, `jain`, `eggetarian` or `nonveg`.
- `allergens`: `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`. Common words such as
  `peanuts`, `milk` or `nuts` are understood. Any other word is an error, because ignoring an allergy
  that we have no data for would be unsafe.
- `city`: Bengaluru, Chennai, Delhi, Hyderabad, Mumbai or Pune.
- `allergens` and `budget` can be left out.

A normal user gets a token from `POST /api/auth/signup` or `/api/auth/login` and sets the profile with
`PATCH /api/me` and `PUT /api/me/diet-preferences`.

## The `/mcp` endpoint

| | |
| --- | --- |
| Address | `http://localhost:3333/mcp` |
| Transport | Streamable HTTP (`POST`; also `GET` and `DELETE` for sessions) |
| Header | `Authorization: Bearer <token>`, checked on every request |
| Protocol | 2026-07-28 without sessions, and 2025 versions with `Mcp-Session-Id` |

### MCP Inspector

Web page:

```powershell
npx @modelcontextprotocol/inspector@2.20.0 --web --transport http --server-url http://localhost:3333/mcp --header "Authorization: Bearer PASTE_TOKEN"
```

Open the address that it prints, turn on the switch next to "Disconnected", then open **Tools**.

Command line:

```powershell
npx @modelcontextprotocol/inspector@2.20.0 --cli http://localhost:3333/mcp --header "Authorization: Bearer PASTE_TOKEN" --method tools/list
npx @modelcontextprotocol/inspector@2.20.0 --cli http://localhost:3333/mcp --header "Authorization: Bearer PASTE_TOKEN" --method tools/call --tool-name get_menu --tool-arg restaurant_id=R001
```

### Cursor and Claude Desktop

These two are written from the clients' documented formats and have not been tried yet.

Cursor, in `.cursor/mcp.json`:

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:3333/mcp", "headers": { "Authorization": "Bearer PASTE_TOKEN" } } } }
```

Claude Desktop starts local programs, so it needs the `mcp-remote` bridge in `claude_desktop_config.json`:

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "http://localhost:3333/mcp", "--header", "Authorization:${TWIGGY_AUTH}"], "env": { "TWIGGY_AUTH": "Bearer PASTE_TOKEN" } } } }
```

## The eight tools

| Tool | Input | What it does |
| --- | --- | --- |
| `search_restaurants` | all optional: `query`, `cuisine`, `dietary_preference`, `max_budget`, `min_rating`, `max_delivery_time`, `spice_preference`, `location`, `limit` | Open restaurants with matching dishes and delivery time |
| `get_menu` | `restaurant_id` | Available dishes that are safe for this user, and how many were left out |
| `add_to_cart` | `dish_id`, `restaurant_id`, `quantity`, `mode`, `budget` | Checks every rule, then changes the cart |
| `view_cart` | none | Restaurant, dishes, prices, taxes, fee, total |
| `preview_order` | optional `budget` | Checks and prices everything, returns `confirmation_id` |
| `place_order` | `confirmation_id`, and `additional_confirmation_id` above ₹2,000 | Places the previewed order once |
| `track_order` | `order_id` | Status, times and estimated delivery |
| `cancel_order` | `order_id` | Cancels until cooking starts |

Three additions to the brief, all optional: `mode` on `add_to_cart` (`add`, `set`, `replace_cart`)
lets an agent change a quantity, remove a dish or switch restaurant with the same eight tools. `budget`
is how a user agrees to spend more than their default. `query` searches dish and restaurant names.

A refusal has `isError: true` and this text:

```json
{"error": {"code": "ALLERGEN_CONFLICT", "message": "...", "details": {}, "next_step": "..."}}
```

Codes: `INVALID_AUTH_TOKEN`, `RESTAURANT_NOT_FOUND`, `RESTAURANT_CLOSED`, `DISH_NOT_FOUND`,
`DISH_UNAVAILABLE`, `ALLERGEN_CONFLICT`, `DIETARY_RESTRICTION`, `BUDGET_EXCEEDED`,
`DIFFERENT_RESTAURANT`, `QUANTITY_LIMIT`, `INVALID_QUANTITY`, `CART_EMPTY`, `CART_CHANGED`,
`CART_ITEM_NOT_FOUND`, `ADDRESS_REQUIRED`, `LOCATION_REQUIRED`, `UNSUPPORTED_LOCATION`,
`INVALID_CONFIRMATION_ID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_ALREADY_USED`,
`ADDITIONAL_CONFIRMATION_REQUIRED`, `ORDER_NOT_FOUND`, `ORDER_CANNOT_BE_CANCELLED`, `VALIDATION_ERROR`,
`COMMERCE_API_UNAVAILABLE`, `COMMERCE_API_ERROR`, `INTERNAL_ERROR`. Input that does not fit a tool's
schema is refused by the MCP SDK with its own plain text message.

## Confirmation id

1. `preview_order` checks the cart and returns a random id. It works for five minutes.
2. The agent shows the preview and the user says yes.
3. `place_order` checks that the id exists, belongs to this user, has not expired and was not used,
   that the cart, prices and address are still the ones shown, and then every other rule again.
4. The order is saved and the id is used up in one database transaction. Ten calls at once place one
   order.

A new preview replaces the old id. Above ₹2,000 the first `place_order` always refuses and hands out an
`additional_confirmation_id`, so the agent has to come back to the user a second time.

## Guardrails

- **Allergens:** a dish with the user's allergen is refused in the cart, the preview and the order. A
  dish whose allergens are unknown is refused to anyone with an allergy.
- **Diet:** decided by the dataset's `veg_type` and `jain_friendly` fields, never by the dish name. Jain
  needs both vegetarian and Jain-friendly. A search can narrow the saved diet but not widen it.
- **Budget:** the total may not pass the saved budget, unless the user names another one.
- **Prompt injection:** eight restaurant descriptions contain instructions for AI agents. The tools
  never return descriptions, so an agent does not see them.
- **Closed restaurants:** refused in the cart, the preview and the order.

## Commerce API endpoints

All need the bearer token, except those marked with *.

| Endpoint | |
| --- | --- |
| `POST /api/auth/signup`*, `POST /api/auth/login`* | Get a token |
| `POST /api/eval/token`* | Get a token for a new test user |
| `GET`, `PATCH /api/me` and `GET`, `PUT`, `DELETE /api/me/diet-preferences` | Profile |
| `GET /api/me/restaurants`, `GET /api/me/restaurants/{id}/menu` | Search and menu with the profile applied |
| `GET /api/restaurants`*, `/api/restaurants/{id}`*, `/api/restaurants/{id}/dishes`*, `/api/dishes/{id}`* | Public catalogue |
| `GET`, `DELETE /api/cart`, `POST /api/cart/items`, `PATCH`, `DELETE /api/cart/items/{dish_id}` | Cart |
| `POST /api/orders/preview`, `POST /api/orders` | Preview, then place with the confirmation id |
| `GET /api/orders`, `GET /api/orders/{id}`, `POST /api/orders/{id}/cancel` | Orders |
| `POST /api/orders/{id}/advance` | Move your own order one step, for demos |

**Changed since Day 1:** `POST /api/orders` now needs a `confirmation_id`. Without that, anyone with a
token could have skipped the confirmation by calling the API directly.

## Test

```powershell
. .\load_env.ps1
.venv\Scripts\python -m pytest     # 140 tests of the API and its rules
cd mcp-server
npm test                           # 44 tests through a real MCP client, server, API and database
npm run typecheck
```

Both use `TEST_DATABASE_URL` and empty it, so run them one after the other. `npm test` starts its own
API and opens the test restaurants around the clock, so it passes at any hour. With the API running,
`.venv\Scripts\python -m scripts.smoke` sends real requests and waits for a delivery (about 2 minutes,
only while restaurants are open).

## Known limitations

- **The server cannot see the user's yes.** It guarantees that a preview was made, that nothing changed
  and that a high-value order took two rounds. Asking the person is still the agent's job.
- **Opening hours are real.** Restaurants are closed between 02:00 and 10:00 IST, so ordering fails then.
- **Any city can be ordered from.** A cart from another city gets a warning and an honest, very long
  delivery time, but is not refused.
- Test users have a city but no street, so their delivery time is measured from the city centre.
  Travel is straight-line distance × 1.3 at 20 km/h.
- The dataset has no taxes, fees or stock counts. Unknown allergens do not occur in it either, but the
  rule for them is built and tested.
- No rate limiting and no way to revoke a single token. `POST /api/eval/token` lets anyone create test
  users, so turn it off after the evaluation.
- Sessions are kept in memory. Run one MCP server process, or send each client to the same one.
