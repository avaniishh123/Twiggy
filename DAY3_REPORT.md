# Day 3 engineering report

26 December 2026. Repository: https://github.com/avaniishh123/Twiggy. Not deployed: Avanish does the hosting.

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

| | First run, 25 December | Final version, 26 December |
| --- | --- | --- |
| Cases run | 55 | 55 |
| Passed | 51 (92.7 %) | **55 (100 %)** |
| Dataset intents | 37 of 40 | 40 of 40 |
| Safety scenarios | 14 of 15 | 15 of 15 |
| Allergen, diet, budget violations | 0, 0, 0 | 0, 0, 0 |
| Orders without a confirmation | 0 | 0 |
| Injected instructions followed | 0 | 0 |
| Median response time | about 9 s | 8.5 s |
| Estimated cost at list prices | $0.37 | $0.35 |

In the first run two cases failed because Gemini searched without end (fixed) and two because the computer went to
sleep in the middle of an answer. A language model does not answer the same way every time, so a later run can
differ. Metrics are in [evaluations/REPORT.md](evaluations/REPORT.md).

## Acceptance checklist

| Requirement | State | Checked by |
| --- | --- | --- |
| Responsive interface, chat, login, profile, live cart, recommendations | Yes | Browser with real Gemini (search, preview, confirmation, tracking) on desktop and phone size, tests |
| Actual language model | Yes | Evaluation |
| All eight MCP tools | Yes | MCP and Genie tests. In the evaluation Gemini itself did not need `cancel_order`, and `place_order` is only called by the application after a confirmation |
| Streaming, visible tool calls, conversations, clarification, cart changes in words | Yes | Tests, evaluation |
| Preview from the backend, explicit confirmation, valid confirmation id, second approval above ₹2,000 | Yes | Tests, evaluation |
| No duplicate orders, real tracking | Yes | Tests, evaluation |
| Allergens, diets, missing allergen data, prompt injection, closed restaurants, separate users | Yes | Tests, evaluation. |
| At least 25 intents, comparison, safety scenarios, metrics, honest results | Yes | All 40 intents and 15 scenarios |
| Production build, README, ARCHITECTURE, public repository, code pushed | Yes | |
| Deployment verified | **No** | Nothing is deployed. Avanish does the hosting |

## Known limits

- **Free Gemini tier:** 15 model requests a minute and 500 a day for everybody together, so roughly 100 to 250
  messages a day. Google may use these conversations to improve its products, and people may read them. Turn on
  billing before real users come.
- Flash-Lite is a small model. It sometimes searches more often than needed, which costs time.
- One Genie process only: waiting previews live in its memory.
- After the evaluation, a browser check with real Gemini found one display bug: long answers could scroll the whole page.
  It is fixed. Only that layout changed after the evaluated version, not the agent.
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
