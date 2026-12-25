# Day 3 engineering report

25 December 2026. Repository: https://github.com/avaniishh123/Twiggy. Not deployed anywhere.

## What was built

Genie, a web agent that finds food, fills a cart, prepares an order, asks for a real confirmation and follows the
delivery. It uses Google Gemini (`gemini-3.5-flash-lite`), chosen by Avanish instead of Claude, and the eight tools
of the Day 2 MCP server.

```
Browser -> Genie server (Next.js) -> Gemini API
                                  -> MCP server (eight tools) -> Commerce API (FastAPI) -> PostgreSQL
```

The details are in [ARCHITECTURE.md](ARCHITECTURE.md), and setup and settings in [README.md](README.md).

## Test results

| Check | Result |
| --- | --- |
| Commerce API, `pytest` | 145 passed |
| MCP server, `npm test` | 44 passed |
| Genie, `npm test` (real API, database and MCP server, scripted model) | 121 passed |
| Type checks, Genie and MCP server | Clean |
| Genie production build and standalone build | Built, and both started and answered |
| `npm audit` for Genie's production packages | 0 vulnerabilities |
| Docker files | **Not run**, no Docker was available. Only the compose file's syntax was checked |

## Evaluation with real Gemini

| | Complete run | Repeat after the fixes |
| --- | --- | --- |
| Cases run | 55 | 35 (I1 to I35), then the free daily quota ran out |
| Passed | 51 (92.7 %) | 35 |
| Allergen, diet, budget violations | 0, 0, 0 | 0, 0, 0 |
| Orders without a confirmation | 0 | 0 |
| Injected instructions followed | 0 | 0 |

In the complete run two cases failed because Gemini searched without end (fixed, both pass now) and two because the
computer went to sleep in the middle of an answer. **The 15 safety scenarios have not been repeated as a set on the
final version.** Metrics are in [evaluations/REPORT.md](evaluations/REPORT.md).

## Acceptance checklist

| Requirement | State | Checked by |
| --- | --- | --- |
| Responsive interface, chat, login, profile, live cart, recommendations | Yes | Browser on desktop and phone size with a scripted model, tests |
| Actual language model | Yes | Evaluation |
| All eight MCP tools | Yes | MCP and Genie tests. In the evaluation Gemini itself did not need `cancel_order`, and `place_order` is only called by the application after a confirmation |
| Streaming, visible tool calls, conversations, clarification, cart changes in words | Yes | Tests, evaluation |
| Preview from the backend, explicit confirmation, valid confirmation id, second approval above ₹2,000 | Yes | Tests, evaluation |
| No duplicate orders, real tracking | Yes | Tests, evaluation |
| Allergens, diets, missing allergen data, prompt injection, closed restaurants, separate users | Yes | Tests, evaluation. The missing allergen case (S4) has only passed in tests: in the evaluation the computer went to sleep during it |
| At least 25 intents, comparison, safety scenarios, metrics, honest results | Yes | All 40 intents and 15 scenarios |
| Production build, README, ARCHITECTURE, public repository, code pushed | Yes | |
| Deployment verified | **No** | Nothing is deployed |

## Known limits

- **Free Gemini tier:** 15 model requests a minute and 500 a day for everybody together, so roughly 100 to 250
  messages a day. Google may use these conversations to improve its products, and people may read them. Turn on
  billing before real users come.
- Flash-Lite is a small model. It sometimes searches more often than needed, which costs time.
- One Genie process only: waiting previews live in its memory.
- The browser check of the screens was done before the change to Gemini. The screens have changed little since.
- The dataset has no taxes or fees, so they are ₹0. An order from another city gets a warning and is not refused.
- Eight restaurant descriptions in the dataset contain instructions for AI agents. They are kept as test data, and
  the tools never return them.

More are listed in the README.

## Start and test

First setup is in the README. Then, in three terminals:

```powershell
.\start.ps1                      # Commerce API
cd mcp-server; npm start         # MCP server
cd genie; npm start              # Genie, http://localhost:3000
```

```powershell
. .\load_env.ps1; .venv\Scripts\python -m pytest
cd mcp-server; npm test
cd genie; npm test
cd genie; $env:EVAL_REQUESTS_PER_MINUTE = "15"; npm run eval
```

## Files

Created for Day 3:

| Files | Why |
| --- | --- |
| `genie/src/server/gemini.ts` | The only code that calls Gemini: model, streaming, time limit, retries, errors, cost |
| `genie/src/server/{config,log,errors,session,commerce,mcp}.ts` | Settings from `.env`, logs, login cookie, connections to the API and MCP server |
| `genie/src/server/agent/*` | The agent loop, system prompt, confirmation rules, waiting previews, cards |
| `genie/src/app/*`, `genie/src/components/*`, `genie/src/lib/*` | Pages, server routes and interface |
| `genie/test/*`, `genie/testing/*` | Automated tests and the scripted model they use |
| `genie/evals/*`, `evaluations/*` | The evaluation and its results |
| `alembic/versions/8f2d3b61c7a9_conversations.py`, `app/routers/conversations.py`, `tests/test_conversations.py` | Saved conversations |
| `Dockerfile`, `mcp-server/Dockerfile`, `genie/Dockerfile`, their `.dockerignore`, `docker-compose.prod.yml` | Deployment |

Changed for Day 3:

| Files | Why |
| --- | --- |
| `app/{main,models,schemas}.py` | Saved conversations |
| `app/routers/cart.py`, `app/services/{eta,orders}.py` | Delivery estimate for the cart |
| `mcp-server/src/{commerceClient,schemas}.ts`, `mcp-server/src/tools/cart.ts`, `mcp-server/test/orders.test.ts` | The same estimate in the tools |
| `.env.example`, `.gitignore`, `README.md`, `ARCHITECTURE.md`, `HOW_TO_TEST_DAY3.md` | Settings and documentation |
