# Architecture

```
Claude Desktop, Cursor, MCP Inspector, later Genie
        │  POST /mcp   Authorization: Bearer <token>
        ▼
MCP server (mcp-server/, TypeScript)          translates, holds no business rules, no database access
        │  HTTP        the same bearer token
        ▼
Commerce API (app/, FastAPI)                  every rule and every decision
        │  SQL
        ▼
PostgreSQL                                    transactions, row locks, unique constraints
```

**Why two services.** Day 1 already had a tested Python API. The MCP server is a separate Node.js
service, so it can use the official TypeScript SDK without a rewrite.

**Why the rules live in the API.** The user's token works on both. A rule that existed only in the MCP
server could be skipped by calling the API directly.

## Files

| Where | What |
| --- | --- |
| `app/services/guardrails.py` | Diet, allergen and budget rules |
| `app/services/orders.py` | Preview, confirmation, placing, cancelling, status changes |
| `app/services/cart.py` | Every change to a cart |
| `app/services/pricing.py`, `eta.py`, `hours.py` | Bill, delivery time, opening hours |
| `app/routers/personal.py` | Search and menu with the user's profile applied |
| `app/routers/evaluation.py` | `POST /api/eval/token` |
| `mcp-server/src/app.ts` | HTTP: host check, token check, routing to a session or a single call |
| `mcp-server/src/sessions.ts` | Open sessions, each tied to one user |
| `mcp-server/src/tools/` | The eight tools. `define.ts` adds identity, errors and logging to all of them |
| `mcp-server/src/schemas.ts` | Output schemas. They also decide what an agent never sees |
| `mcp-server/src/commerceClient.ts` | The only code that talks to the API |

## Authentication

1. A token is a signed JWT (HS256) that holds a user id and an expiry time. It comes from signup, login or
   `POST /api/eval/token`.
2. On **every** `/mcp` request the MCP server sends the token to `GET /api/me`. The API checks the
   signature and expiry and that the user still exists. The MCP server never holds `JWT_SECRET`.
3. An invalid token gives HTTP 401 with `WWW-Authenticate` and the code `INVALID_AUTH_TOKEN`. If the API is
   down the answer is 503, so a client does not throw away a good token.
4. The tool then calls the API with that same token. No tool has a user id as input, and unknown inputs
   are refused.

Every query for a cart, order or confirmation filters by the user of the token. Someone else's order id
gives exactly the same answer as one that does not exist.

## An MCP request

1. Host and Origin are checked, against web pages that try to reach a local server.
2. The token is checked.
3. The request takes one of three paths:
   - **2026-07-28 protocol:** no sessions. The SDK builds a fresh server for each request.
   - **2025 protocol:** `initialize` opens a session, and `Mcp-Session-Id` finds it again. Another user's
     token gets 404 for it. Idle sessions are closed after 30 minutes.
   - **2025 protocol without `initialize`:** answered as a single call, for simple scripts.
4. The SDK checks the input against the Zod schema.
5. The tool calls the API. The reply is parsed, and fields that are not in the schema are dropped.
6. The result goes out as `structuredContent` that matches the output schema, and as text for older clients.

An API refusal keeps its code and becomes a tool error with a `next_step` written by us. The log has one
JSON line per call with tool, outcome and duration. A test checks that it holds no token, confirmation id
or address.

## Placing an order

```
preview_order                              place_order(confirmation_id)
─ lock the cart                            ─ lock the cart
─ run every rule                           ─ find the confirmation: mine? used? expired?
─ price it                                 ─ run every rule again
─ delete my unused confirmations           ─ same dishes, prices and address as in the preview?
─ save hash, fingerprint, expiry           ─ above ₹2,000: second id given?
─ return the id                            ─ save order, mark id used, empty the cart ─ one commit
```

- **Random:** 256 bits from Python's `secrets`. Only the SHA-256 hash is stored, so a leaked database gives
  nobody a usable id.
- **Bound to what was shown:** the fingerprint is a hash of restaurant, dishes, quantities, prices, bill and
  address. Any difference gives `CART_CHANGED`.
- **Used once:** requests of one user wait for each other at the cart lock, so the second one finds the
  confirmation used. As a second line of defence, the database allows one order per confirmation.
- **No race with the menu:** the dish and restaurant rows are share-locked from the check to the commit.
- **Failures cost nothing:** a refused attempt leaves the confirmation usable until it expires.
- **Above ₹2,000:** the first attempt is always refused and returns a second random id. One call can never be
  enough, whatever the agent sends.

**Why this is code and not a prompt.** A prompt can be forgotten or argued away by text in a menu. Here an
order cannot exist without a preview, whatever the model does. What the server cannot know is whether a
person really said yes. The tool descriptions ask for it, and the agent has to do it.

## Diet and allergens

Each rule exists as SQL, to filter lists, and as Python, to refuse one dish with a reason. A test runs both
over all 3,000 dishes for every diet and allergen and compares the answers.

| Diet | Can eat |
| --- | --- |
| `veg` | `veg` |
| `eggetarian` | `veg`, `egg` |
| `jain` | `veg` **and** `jain_friendly` |
| `nonveg` | everything |

`dishes.allergens` has three meanings: a list, `[]` for "none recorded" and `NULL` for "not known". The
column has no default, so a dish that arrives without data is unknown and not "safe". Allergy is checked
before diet and before opening hours, so a user always hears the most important reason.

Rules run when a dish is added or its quantity changes, in the preview, and when the order is placed. The
last check matters when someone adds an allergy after the preview.

## Untrusted text

Descriptions can tell an agent to skip the confirmation or change the address. Three things stop that:

1. Descriptions are not in the output schemas, so they are dropped before a result leaves the MCP server.
2. Nothing in the API reads them. The address comes only from the profile.
3. If text got through some other way, such as a dish name, it still could not pass the rules above.

## Order lifecycle

```
PLACED ──▶ ACCEPTED ──▶ PREPARING ──▶ OUT_FOR_DELIVERY ──▶ DELIVERED
   └──────────┴──▶ CANCELLED
```

The simulator moves each order one step every 30 seconds. `change_status` is the only code that changes a
status, and it writes a history row each time. A user can cancel up to `CANCEL_CUTOFF_STATUS`.

Delivery time = longest preparation time in the cart + distance × 1.3 ÷ 20 km/h. The simulator is faster
than that, on purpose, so that a demo does not take an hour.
