# Architecture

```mermaid
flowchart TD
  B[Browser] -->|HTTPS, cookie| P
  C[Claude Desktop, Cursor, MCP Inspector, automated tests] -->|"/mcp, bearer token"| P
  subgraph one[One container]
    P["deploy/start.mjs: one public port"]
    P -->|everything else| G["Genie and web app (genie/, Next.js)"]
    P -->|"/mcp, /api/eval/token"| M["MCP server (mcp-server/, TypeScript): translates, no rules"]
    G -->|"/mcp, the user's token"| M
    G -->|login, profile, history, pages| A
    M -->|the same token| A["Commerce API (app/, FastAPI): every rule and decision"]
  end
  G -->|chat| L[Gemini API]
  A -->|SQL| D[(PostgreSQL)]
```

On a developer's computer the three parts run in three terminals, without `start.mjs`. In the container it passes each part
only the secrets it needs: the database address and `JWT_SECRET` go to the API, the Gemini key to Genie, and none to the
MCP server. If one part stops, the container stops, and the host starts it again.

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
| `app/cities.py`, `data/cities.json` | All cities a user can live in, and the six where restaurants deliver |
| `app/services/pricing.py`, `eta.py`, `hours.py` | Bill, delivery time, opening hours |
| `app/routers/personal.py` | Search and menu with the user's profile applied |
| `app/routers/evaluation.py` | `POST /api/eval/token` |
| `mcp-server/src/app.ts` | HTTP: host check, token check, routing to a session or a single call |
| `mcp-server/src/sessions.ts` | Open sessions, each tied to one user |
| `mcp-server/src/tools/` | The eight tools. `define.ts` adds identity, errors and logging to all of them |
| `mcp-server/src/schemas.ts` | Output schemas. They also decide what an agent never sees |
| `mcp-server/src/commerceClient.ts` | The only code that talks to the API |

## Data model

```mermaid
erDiagram
  users ||--o| diet_preferences : has
  users ||--o| carts : "one cart"
  users ||--o{ orders : places
  users ||--o{ order_confirmations : "previews"
  users ||--o{ conversations : "chats"
  users ||--o{ group_orders : hosts
  restaurants ||--o{ group_orders : "one per group"
  group_orders ||--o{ group_picks : holds
  users ||--o{ group_picks : picks
  dishes ||--o{ group_picks : in
  restaurants ||--o{ opening_hours : opens
  restaurants ||--o{ dishes : offers
  restaurants |o--o{ carts : "one per cart"
  restaurants ||--o{ orders : cooks
  carts ||--o{ cart_items : holds
  dishes ||--o{ cart_items : in
  orders ||--|{ order_items : "copied name and price"
  dishes ||--o{ order_items : was
  orders ||--|{ order_status_history : "every change"
  orders |o--o| order_confirmations : "used once"
  users { uuid id PK
    string email UK
    string password_hash "Argon2id"
    string city
    string address }
  diet_preferences { uuid user_id PK
    string diet "veg jain eggetarian nonveg"
    array allergens
    decimal default_budget }
  dishes { string id PK
    string food_type "veg egg nonveg"
    bool jain_friendly
    array allergens "NULL means unknown"
    int spice_level
    decimal price
    int prep_minutes }
  orders { uuid id PK
    string status
    decimal total "checked: adds up"
    int eta_minutes }
  order_confirmations { uuid id PK
    string token_hash UK
    string cart_fingerprint
    timestamp expires_at
    timestamp consumed_at
    uuid order_id UK }
```

The database enforces what must never go wrong, even if the code has a bug: one cart per user, one restaurant per cart (a single
column), one order per confirmation, known allergens only, and a total that adds up. An order copies names and prices, so a
later menu change does not rewrite it. All tables are in `app/models.py`, their changes in `alembic/versions/`.

## Trade-offs

| Decision | What it gives | What it costs |
| --- | --- | --- |
| Rules in the API, not in the MCP server or the prompt | No client can go around them | Each tool call is one more network step |
| Separate MCP server in TypeScript | The official SDK, and Genie uses the same tools as everyone else | Two languages in one project |
| Token checked with the API on every MCP request | A deleted user is out at once | One extra request per call |
| Confirmation id kept from the model | A model cannot confirm by itself | Genie needs its own code to understand a yes |
| Unknown allergens are refused | Safe for people with allergies | Some harmless dishes would be hidden |
| Gemini Flash-Lite | Free tier, fast | Sometimes repeats searches or answers vaguely, so code limits and checks it |
| Previews and MCP sessions in memory | Simple, no Redis | One process only, and a restart needs a new preview |
| All parts in one container | One address, free hosting is enough, nothing else is public | The parts cannot be scaled separately |
| Order updates by looking at the database every 2 seconds | No message broker | Does not suit thousands of open pages |
| Drawn pictures and CSS 3D | No licences, small download | No real photos |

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
person really said yes. Genie checks that in its own code, see below. Other agents have to do it.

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

# Genie

| Where | What |
| --- | --- |
| `genie/src/server/gemini.ts` | The only code that calls the Gemini API: streaming, timeout, retries, errors, usage |
| `genie/src/server/mcp.ts`, `commerce.ts` | MCP client for the eight tools; REST client for login, profile, history |
| `genie/src/server/agent/run.ts` | One turn: from a message or button press to the saved conversation |
| `genie/src/server/agent/tools.ts` | Every tool call goes through here: Genie's own rules, the trace, the state |
| `genie/src/server/agent/confirm.ts`, `pending.ts` | What counts as a yes; the preview that waits for it |
| `genie/src/server/agent/prompt.ts`, `cards.ts` | The system prompt; dish and restaurant cards |
| `genie/src/server/agent/address.ts` | Decides whether the user really typed an address before it is saved |
| `genie/src/server/agent/friendly.ts` | Turns every error code into words for the user |
| `genie/src/server/weather.ts` | Weather of a city, kept for 20 minutes, and the dishes that suit it |
| `genie/src/server/viewer.ts` | Who looks at a page, which city they browse, which food fits them |
| `genie/src/app/(shop)/`, `genie/`, `welcome/`, `login/` | The pages |
| `genie/src/app/api/` | The routes the browser uses |
| `genie/src/components/` | `shop.tsx` holds what all pages share (cart, profile, live orders), `use-genie.ts` the chat |
| `genie/scripts/draw-food.mjs` | Draws the 46 dish pictures in `genie/public/food/` |

## Pages

| Address | Sign-in | What |
| --- | --- | --- |
| `/` | no | Hero with search, cuisines, "order it again", top restaurants |
| `/restaurants`, `/restaurants/[id]` | no | Search with filters in the address; menu |
| `/genie` | yes | The chat |
| `/welcome` | yes | Three steps after signing up. Each can be skipped |

The restaurant pages are drawn on the server from the public catalogue, with the signed-in user's diet and
allergens as filters. Restaurant descriptions are dropped there, because some contain instructions for AI. A
request from another page to the chat goes through `sessionStorage`, not the address, so that no link can make
Genie act for whoever opens it.

The 3D hero and the tilting cards are CSS transforms. The pointer only sets two CSS variables, so nothing is
drawn again by React, and there is no 3D library. `prefers-reduced-motion` switches all movement off. Sounds are
made with WebAudio, so there are no audio files.

## Frontend

The browser has no logic of its own about food, prices or orders. It sends a message, a confirmation or a
cart change to Genie's server and draws what comes back. Model text is drawn as plain text with bold and
lists, so an answer can never add HTML or links.

## Authentication

Login returns the Commerce API's token. Genie's server puts it in an `httpOnly`, `SameSite=Strict` cookie
that page scripts cannot read, and sends it on to the MCP server and the API. The user id comes only from
that token. The model has no tool input for a user id, and never sees the token or email. It
sees a street address only when the user types it into the chat.
Requests that change something are refused when they come from another web site.

## One message

1. Checks: token, message size, messages per minute, and one turn at a time per user, because all of a
   user's conversations share one cart.
2. If a preview is waiting, plain code decides whether the message confirms it. If so, no model is called.
3. Otherwise the message goes to Gemini with the eight tools, `save_delivery_details` and a fresh `<app_state>`:
   profile, real cart, recent orders, usual dishes, and whether restaurants deliver in the user's city. So a cart changed with buttons is never out of date for the model.
4. Gemini answers with text or tool calls. Genie runs the calls through MCP and sends back the results, up to
   12 rounds.
5. The conversation is saved.

## Gemini

Google's official SDK, `@google/genai`, streams each answer. Gemini 3 signs parts of its answers, and it refuses
a conversation in which a signature is missing or moved, so `gemini.ts` keeps those parts exactly as they came.
The history is stored as `json` and not `jsonb`, because `jsonb` reorders keys. The system prompt and tools never
change and the history only grows at the end, so Google can cache the start of each request.

Tool calls use the `VALIDATED` mode: the model may answer or call a tool, and Google checks a call against the
tool's schema. The MCP server checks it again. Rate limits, overload and network errors are retried with backoff,
or after the time Google asks for. Genie restarts an answer that breaks off in the middle and tells the page to
drop the half that was shown. A time limit covers each answer with its retries. Tool calls that were cut off
never run.

Flash-Lite can repeat a search that finds nothing, even when a request offers it no tools. So after five searches
in one message Genie adds an `<app_note>` next to the results that tells it to stop searching, and near the limit
of 12 rounds one that tells it to answer.

## Streaming

`POST /api/chat` answers with Server-Sent Events: `text` pieces, `part` (a tool call, card,
preview, order or address form; the same id again means an update), `cart`, `pending`, `profile`, `done`. A tool call is sent as
`running` when it starts and again with the true status, duration and result. **Stop** ends the model's
answer, but a tool call that has started is finished and saved.

`GET /api/orders/live` is a second stream. It looks at the user's orders every two seconds and sends each change
of status, so the page never asks. It ends when no order is moving, and the browser connects again after a break.

## Addresses from the chat

`save_delivery_details` is Genie's own tool. It is not on the MCP server, whose eight tools stay as the brief
describes them. Code checks the model's input against what the user typed in this conversation: each number has
to match exactly, and a word may differ by one or two letters, so "Hyderanad" can become "Hyderabad". So neither
a menu nor the model can redirect food. A city alone never replaces a saved address, and a preview with the old
address is dropped.

## Errors

Codes are for programs and logs. `friendly.ts` holds the words that the user sees, with a next step: try again,
browse the restaurants, or start a new conversation. An unknown code gets a general sentence.

## Group orders

`group_orders` holds a random invite code, the host and one restaurant. `group_picks` holds who wants which dish. This is
a list and not a shared cart, so the cart, the preview, the confirmation and the eight MCP tools did not change.

- A pick is checked against the rules of the friend and of the host. A refusal because of the host does not say why.
- Closing sends the exact total the host saw. If the list changed in the meantime, nothing happens and the host looks again.
- Closing puts all dishes in the host's cart in one transaction, through the same checks as any dish. If one fails, the old
  cart stays and the list stays open. The agreed total becomes the budget of that cart only.
- Every change locks the group's row, so friends who pick at the same moment wait for each other.
- Pages ask for changes every four seconds. That is simple, and survives a restart of the server.

## Conversation state

`conversations` holds two lists: what the person saw, and what the model gets. The browser only ever receives
the first. A version number stops two savers from overwriting each other.

```
IDLE ─▶ SEARCHING ─▶ SELECTING ─▶ CART_UPDATED ─▶ PREVIEW_GENERATED ─▶ AWAITING_USER_CONFIRMATION ─▶ ORDER_PLACED
                                       ▲                                        │
                                       └──────── cart changed or expired ───────┘
```

A preview starts to wait for the confirmation at once, so a turn reports `AWAITING_USER_CONFIRMATION`.

## Cart

The cart lives in PostgreSQL. Buttons and the model use the same `add_to_cart` tool, and the page shows the
cart that came back. Any change drops the waiting preview.

## Confirmation in Genie

```
preview_order ─▶ Genie keeps the confirmation id, the page gets a random "ref"
   "Confirm order" button with that ref, or a message that is only a yes
      ─▶ Genie calls place_order with the id ─▶ the API checks everything again
            above ₹2,000 ─▶ new ref, second question for the exact amount ─▶ second yes ─▶ order
```

**Why code makes and checks the confirmation id, and not the model.** A model can misread "looks nice", can
be talked into things by text in a menu, and can make up an id. So:

- The API makes the id, and only the API can check it: random, stored as a hash, bound to user, dishes,
  prices and address, works once, expires.
- The model never sees the id. If it calls `place_order` by itself, Genie refuses and shows that in the trace.
- Whether the person said yes is decided by fixed rules in `confirm.ts`. The **whole** message must be a yes:
  "yes but make it two", "confirm?" and "confirm ₹500" for another total do not count. A bare "yes" counts only
  right after the preview.
- The second question has a new ref, so a double click on the first button is not a second approval.

## Guardrails

Diet, allergens, budget, opening hours and confirmation are enforced by the API. Genie adds what only the
agent can know: a budget can only be raised to an amount the user named, and an order can only be cancelled
when the user asked. Restaurant descriptions never reach the model.

## Evaluation

`genie/evals/` talks to the production build over HTTP, as a new user for each case, with the real model,
MCP server, API and database. Code grades the outcome from the dataset files, the cart and the orders. Six
intents ask for things that the dataset does not have, such as biryani in Pune. For those, Genie has to say so,
and the report names them.
