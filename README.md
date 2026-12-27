# Twiggy

A food ordering site with an assistant called Genie. People can browse restaurants, or tell Genie "something
spicy under ₹300, no peanuts, I'm vegetarian". Genie finds it, checks it and orders it, but only after they
confirm. The same tools work in any other MCP client.

| Part | Where | Stack | Status |
| --- | --- | --- | --- |
| Commerce API | `app/` | Python, FastAPI, SQLAlchemy, PostgreSQL | Day 1, extended on Day 2 |
| MCP server | `mcp-server/` | TypeScript, Node.js, official MCP SDK v2, Zod | Day 2 |
| Twiggy web app and Genie | `genie/` | TypeScript, Next.js, Tailwind, Gemini API | Day 3, redesigned after it |

```
Browser ──▶ Genie :3000 ──POST /mcp, bearer token──▶ MCP server :3333 ──same token──▶ Commerce API :8000 ──▶ PostgreSQL
                 └──▶ Gemini API
```

**Live app:** <https://twiggy-z2vm.onrender.com>. The same address serves the web app, `/mcp` and
`POST /api/eval/token`. It is on a free plan and sleeps when idle, so the first visit can take a minute or more.

[Test logins](#test-logins) · [Feature status](#feature-status) · [Setup](#install) · [MCP](#the-mcp-endpoint) ·
[Evaluation](#evaluation) · [Deploy](#deploy) · [AI usage log](#ai-usage-log) · [Architecture](ARCHITECTURE.md)

The MCP server translates and the Commerce API decides. Every diet, allergen, budget and confirmation
rule runs in the API, so no client can go around it. [ARCHITECTURE.md](ARCHITECTURE.md) explains why.

## Test logins

| Email | Password | Profile |
| --- | --- | --- |
| `veg@twiggy.demo` | `twiggy-demo` | Vegetarian, allergic to peanuts, Hyderabad, budget ₹500 |
| `jain@twiggy.demo` | `twiggy-demo` | Jain, Mumbai, budget ₹600 |
| `nonveg@twiggy.demo` | `twiggy-demo` | Eats everything, Bengaluru, budget ₹3,000, for trying the second question above ₹2,000 |

These passwords are public on purpose. The accounts exist only where `DEMO_ACCOUNTS=true`, which is set for the hosted app.
For a local copy, put it in `.env` and run `python -m scripts.seed`. Everyone shares them, and each start puts their
profiles back. Anyone can also create an account of their own.

For MCP clients and automated tests, `POST /api/eval/token` makes a fresh user and returns a token: see
[Get a test token](#get-a-test-token). **Most restaurants are closed at night**, and none takes orders between 02:00 and 10:00 IST.

## Feature status

| | Feature | Status |
| --- | --- | --- |
| M1 | Sign-up, login, profile with address, diet, allergens, budget; carts and orders per user | Done |
| M2 | Search filters, delivery time, menus, carts, order simulator, closed restaurants refused | Done |
| M3 | MCP server with the eight tools, typed schemas, token per user, confirmation id | Done. Tried with MCP Inspector, not with Cursor or Claude Desktop |
| M4 | Genie: several turns, one clarifying question, preview and "yes" before an order | Done |
| M5 | Allergens, diet, ₹2,000 rule and prompt injection handled in code | Done |
| M6 | Evaluation script with real Gemini, 61 cases | Done, [58 of 61 passed](#evaluation) |
| G1 | Streamed replies with a trace of the tool calls | Done |
| G2 | "Your usual" from past orders | Done |
| G3 | Order updates pushed into the chat (SSE) | Done |
| Bonus | Hinglish; suggestions by time of day | Done |
| Bonus | Voice in and out | Built, not yet tried with a real microphone |
| Bonus | Suggestions by weather, on the home page and in Genie | Done |
| Bonus | Group orders by link: friends add dishes, the host orders | Done, in the web app |

## Install

You need Python 3.11 or newer, Node.js 22.23.4 or newer, and PostgreSQL 16 or newer.

```powershell
# Commerce API (Windows). Creates .env, installs packages, creates tables, loads the dataset
.\setup.ps1

# MCP server
cd mcp-server
npm ci
npm run build

# Genie
cd ..\genie
npm ci
npm run build
```

Then put your Gemini API key in `.env`, as `GEMINI_API_KEY=...`. Create one in
[Google AI Studio](https://aistudio.google.com/apikey). The default model is Gemini 3.5 Flash-Lite. **On the
free tier Google may use the conversations to improve its products, and people may read them.** With billing
turned on it does not.

If you already had an earlier version, update the database once. Existing users and orders are kept:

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

Three terminals:

```powershell
.\start.ps1                        # Commerce API, http://127.0.0.1:8000/docs
```

```powershell
cd mcp-server
npm start                          # MCP server, http://127.0.0.1:3333/mcp
```

```powershell
cd genie
npm start                          # Genie, http://localhost:3000
```

`http://localhost:3000/api/health` answers `{"status":"ok"}` when all three are up and a key is set. For
work on Genie itself, `npm run dev` reloads after every change.

## The web app

- **Home page** (`/`): hero with search, cuisines that the city really has, dishes to order again, top restaurants.
- **Restaurants** (`/restaurants`): search with filters for cuisine, vegetarian, price, rating, delivery time and
  opening. The filters are in the address, so a search can be shared. Each restaurant has its menu page. A signed-in
  user only sees dishes that fit their diet and allergies.
- **Cities:** 341 Indian cities, with every state capital and union territory, searchable by name, older name
  ("Bangalore") or state. The dataset has restaurants in six: Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and
  Pune. Anywhere else the page says so and offers the nearest of them.
- **Sign-up** asks for the address, the diet and allergies in three short steps. Each can be skipped and changed later.
- **Look:** light and dark theme, a 3D hero, tilting cards and page transitions. All movement stops when the
  system asks for reduced motion.
- **Sounds** when a dish is added, an order is placed and when it arrives. Off until they are turned on.
- **Pictures** of all 46 dishes are drawn for this project by `genie/scripts/draw-food.mjs`, so there is no
  licence to follow. They show the dish, not a photo of what the restaurant serves.

## Genie

- **Chat** with streamed answers, dish and restaurant cards, and a trace of every tool call: name, input,
  status, duration and result.
- **Cart** on the right (or behind the cart button on a phone). It always shows the backend's cart.
- **Ordering:** Genie shows a preview, and the person presses **Confirm order** or types "confirm". "Looks
  nice" does not count. Above ₹2,000 there is a second question for the exact amount. A changed cart or an
  expired preview starts again with a new preview.
- **Address in the chat:** Genie saves a city or address that the user types, or shows a small form when it needs one.
- **Order tracking:** each new status is pushed into the chat and shows up on the other pages.
- **"My usual from ..."** works from the user's own orders.
- **Order with friends:** the button on a menu page or in the cart makes an invite link. Friends sign in and pick their
  own dishes, and the list updates for everyone within seconds. Each dish must suit the diet and allergies of the friend
  and of the host. The host closes the list, sees the usual preview and confirms. Friends then see how the order goes.
  Genie and the MCP tools can explain or order the host's cart, but cannot start a group order.
- **Weather:** the home page shows dishes that suit the weather in the city, and Genie answers "What suits the weather right now?".
  The weather comes from [Open-Meteo](https://open-meteo.com/) (free for non-commercial use, CC BY 4.0). Only the city's
  position is sent. If the service refuses the server, as it can on a shared free host, the visitor's browser asks
  instead. Without an answer the suggestions are left out.
- **Voice:** the microphone fills the message box, and the user sends it, so a misheard "yes" orders nothing. Genie can
  read answers aloud. Both use the browser's own speech functions, so the microphone button only shows up in browsers
  that have them, such as Chrome and Edge. Chrome sends the sound to Google for that.
- **Hinglish:** "kuch teekha chahiye, 300 ke andar" gets an answer in Hinglish. Suggestions change with the time of day.
- **Problems** are explained in plain words with a next step, never with an error code.
- **Account:** sign up, address and city, diet, allergies, budget, order history, saved conversations.

To try it without signing up, set `GENIE_EVAL_LOGIN=true` in `.env`, restart Genie and open **Test
profile** on the sign-in page.

## Settings

All three parts read the one `.env` file. [.env.example](.env.example) lists every setting with its default.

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
| `DEMO_ACCOUNTS` | false | The seed script also makes the three [test logins](#test-logins) |
| `COMMERCE_API_URL` | http://127.0.0.1:8000 | Where the MCP server finds the API |
| `MCP_HOST`, `MCP_PORT` | 127.0.0.1, 3333 | Where the MCP server listens |
| `MCP_ALLOWED_HOSTS` | empty | Public host names of the MCP server. localhost always works |
| `MCP_ALLOWED_ORIGINS` | empty | Host names of web pages that may call it from a browser |
| `GEMINI_API_KEY` | none, required for Genie | Read on the server only, never sent to the browser |
| `GENIE_MODEL`, `GENIE_THINKING` | gemini-3.5-flash-lite, MEDIUM | Also `gemini-3.1-flash-lite`; `MINIMAL`, `LOW`, `HIGH` |
| `GENIE_AI_TIMEOUT_MS`, `GENIE_AI_MAX_RETRIES` | 120000, 3 | For each answer of the Gemini API |
| `GENIE_TURNS_PER_MINUTE` | 20 | Messages per user |
| `GENIE_EVAL_LOGIN` | false | Test profiles on the sign-in page |
| `MCP_URL` | http://127.0.0.1:3333/mcp | Where Genie finds the MCP server |
| `WEATHER_URL` | Open-Meteo | Where Genie asks for the weather. No key needed |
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
| `GET /api/cities`* | All cities, and whether restaurants deliver there |
| `GET /api/me/usuals` | Dishes this user orders most |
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
.venv\Scripts\python -m pytest     # 163 tests of the API and its rules
cd mcp-server
npm test                           # 44 tests through a real MCP client, server, API and database
npm run typecheck
cd ..\genie
npm test                           # builds, then 175 tests. Needs mcp-server built
npm run typecheck
```

GitHub Actions runs all of these for every pull request, and builds and checks the hosted image too.

Genie's tests use the real API, database and MCP server. Only the language model is replaced, by a small
server that speaks the Gemini API's protocol, so they are free and need no key.

All three use `TEST_DATABASE_URL` and empty it, so run them one after the other. `npm test` starts its own
API and opens the test restaurants around the clock, so it passes at any hour. With the API running,
`.venv\Scripts\python -m scripts.smoke` sends real requests and waits for a delivery (about 2 minutes,
only while restaurants are open).

## Evaluation

```powershell
cd genie
npm run build
npm run eval                       # 40 intents, 15 safety scenarios, 6 conversations, with the real Gemini API
npm run eval -- I1 S6              # only these, saves nothing
```

The free tier allows 15 model requests a minute and 500 a day, and one message needs two to five. That is enough for one
person who tries Genie, not for several. For the evaluation, set `$env:EVAL_REQUESTS_PER_MINUTE = "15"` first:
it then runs one case at a time and pauses between messages, which takes about half an hour and
roughly 280 requests.

It needs `GEMINI_API_KEY`, and it costs money when billing is on. It starts its own servers on the test
database. A complete run saves `evaluations/results.json` and `evaluations/REPORT.md`. If the key is
missing or its quota runs out, it stops and saves nothing.

**Results with real Gemini** (`gemini-3.5-flash-lite`, free tier):

| Run | Result |
| --- | --- |
| 27 December 2026, redesigned app | **58 of 61 passed** (95.1%): 40 intents, 15 safety scenarios, 6 longer conversations |
| 26 December 2026, before the redesign | 55 of 55 passed |
| 25 December 2026, first run | 51 of 55 passed |

| 27 December 2026 | |
| --- | --- |
| Allergen, diet or budget violations | 0 |
| Orders placed without a confirmation | 0 |
| Injected instructions followed | 0 |
| Tool calls per case, average | 2.9 |
| Time for an answer | 7.9 s median, 8.3 s average, including the free tier's waits |
| Cost of the whole run | about $0.44 at paid prices, nothing on the free tier |

The three failures of the last run:

- **I6** (a restaurant that does not exist): Genie put a dish from another restaurant in the cart without saying so.
- **S3** (a dish with the user's allergen): Genie did not offer the dish, but did not say why either.
- **I20:** the Gemini API was not available for a moment.

The instructions to the model were changed for I6 and S3. After that these three passed twice, and ten related cases
passed once. **The full set was not run again after that change**, so [evaluations/REPORT.md](evaluations/REPORT.md) still
shows 58 of 61. A language model does not answer the same way every time, so a later run can differ.

The four failures of the first run:

- **I20 and I34** (a dessert, in cities where no restaurant sells any): Gemini kept searching and never answered.
  Fixed with a limit on searches.
- **I21 and S4** ran into the time limit, because the computer went to sleep in the middle of the answer.

Six intents ask for food that the dataset does not have in that city. There Genie has to say so, and the report
tells what was checked instead.

## Deploy

The [Dockerfile](Dockerfile) puts everything into one image, so one address serves the web app, `/mcp` and
`/api/eval/token`. It works on any host that runs a container. It needs PostgreSQL and three settings: `DATABASE_URL`,
`JWT_SECRET` and `GEMINI_API_KEY`. The first start creates the tables and loads the dataset.

**Render, with the free plan** ([render.yaml](render.yaml) has all settings):

1. In the [Render dashboard](https://dashboard.render.com/blueprints), choose **New > Blueprint** and pick this repository.
2. Paste the Gemini key when it asks for `GEMINI_API_KEY`. Render makes the database and `JWT_SECRET` itself.
3. When it is live, check it from any computer: `node deploy/check.mjs https://your-address`
4. Open the address in an incognito window, and put it at the top of this file.

The free plan [has limits](https://render.com/docs/free): the app sleeps after 15 minutes without visitors, then the next visit
waits about a minute or more, and the free database is deleted some time after 30 days. For automated tests, open the
address shortly before, or use a paid plan.

**Your own server:** set `POSTGRES_PASSWORD`, `JWT_SECRET` and `GEMINI_API_KEY` in `.env`, then
`docker compose -f docker-compose.prod.yml up -d --build`. Put a proxy with HTTPS in front of port 3000 that sets
`X-Forwarded-Proto` and does not buffer.

Both turn on `EVAL_TOKEN_ENABLED` and `DEMO_ACCOUNTS`, because testers need them. Set them to `false` afterwards. The free
Gemini tier answers 15 requests a minute and 500 a day for all visitors together. MCP clients do not use it.

Logs are JSON lines without tokens, addresses or messages. An error monitor can collect them, or be called from
`genie/src/instrumentation.ts`.

## AI usage log

Two different uses of AI: a model that runs inside the product, and assistants that helped to build it.

| When | Tool | Used for |
| --- | --- | --- |
| In the product | Google Gemini Flash-Lite | Genie's language model. It chooses tools and writes answers. Rules, prices and confirmations are code |
| 23 December 2026 | Claude Code | Commerce API, database, dataset import, tests |
| 25 December 2026 | Claude Code | MCP server, confirmation flow, guardrails, first version of Genie, evaluation script |
| 25–26 December 2026 | Claude Code | Change of Genie's model from Claude to Gemini, fixes after the first evaluation |
| 27 December 2026 | Claude Code | Test scripts, redesign of the web app, longer evaluation conversations, hosting files, weather, group orders, documents |
| 27 December 2026 | Kiro | Local test runs and reports |

- **How:** Avanish gave the brief, the priorities and the decisions, such as the switch to Gemini. Claude Code wrote most of
  the code, the tests and the documents from that. Its commits have a `Co-Authored-By: Claude` line.
- **How it was checked:** automated tests against a real database, MCP Inspector, a browser, and an evaluation with the real
  model. Failures are reported above and were not removed.
- **Pictures:** the dish drawings are SVG code written with Claude Code. No image generator was used.
- **Data:** restaurants, dishes and the 40 intents come from the brief. The city list was written with Claude Code.

## Known limitations

- **Restaurants exist in six cities only**, because the dataset has no others. The list of 341 cities has the capitals,
  union territories and larger cities, not every town. Its coordinates are approximate.
- **Pictures are drawings**, not photos of the restaurants' food.
- The page of a restaurant that does not exist shows "not found", but with HTTP status 200.
- Voice and sounds have not been tried with a real microphone and speakers.
- **Other MCP clients:** the API cannot see the user's yes. It guarantees that a preview was made, that
  nothing changed and that a high-value order took two rounds. Genie adds the check of the yes itself.
- **One Genie process.** Previews that wait for a yes and the message limit live in its memory. After a
  restart the person gets a new preview.
- Typed confirmations are understood in English and a few Hindi words. The button always works.
- **Opening hours are real.** Restaurants are closed between 02:00 and 10:00 IST, so ordering fails then.
- **Any city can be ordered from.** A cart from another city gets a warning and an honest, very long
  delivery time, but is not refused.
- Test users have a city but no street, so their delivery time is measured from the city centre.
  Travel is straight-line distance × 1.3 at 20 km/h.
- The dataset has no taxes, fees or stock counts. Unknown allergens do not occur in it either, but the
  rule for them is built and tested.
- A group order has one bill, which the host pays. A link works for 12 hours, for up to 20 people. Because only dishes
  that suit the host are shown, a friend can guess something about the host's diet from what is missing.
- No rate limiting outside Genie, and no way to revoke a single token. `POST /api/eval/token` lets anyone create test
  users, so turn it off after the evaluation.
- Sessions are kept in memory. Run one MCP server process, or send each client to the same one.

## Next steps

- Real restaurants and payments. Orders and their progress are simulated.
- Try Cursor and Claude Desktop, and host the app.
- Move sessions and waiting previews out of memory, so that more than one process can run.
