# How to test Day 2 (MCP server)

Start the API and the MCP server, each in its own terminal:

```powershell
.\start.ps1
```

```powershell
cd mcp-server
npm start
```

The MCP endpoint is `http://127.0.0.1:3333/mcp` (Streamable HTTP).

## Quick check

```powershell
.\validate_day2.ps1
```

It checks the token endpoint, that calls without a token are refused, the eight tools, all 44 tests and that an
invented confirmation id is refused. It takes about a minute and ends with `DAY 2 FULLY OPERATIONAL`.

```powershell
.\final_live_e2e_test.ps1
```

It places a real order on the running servers and checks the diet and confirmation rules (18 tests, a few
seconds, while restaurants are open: 10:00 to 02:00 IST).

## By hand with MCP Inspector

Get a token and open the Inspector:

```powershell
$body = '{"diet": "veg", "allergens": ["peanuts"], "city": "Bengaluru", "budget": 1000}'
$token = (Invoke-RestMethod http://localhost:3333/api/eval/token -Method Post -ContentType application/json -Body $body).token
npx @modelcontextprotocol/inspector@2.20.0 --web --transport http --server-url http://localhost:3333/mcp --header "Authorization: Bearer $token"
```

Open the address that it prints, turn on the switch next to "Disconnected" and open **Tools**. Then:

| Tool | Input | Expect |
| --- | --- | --- |
| `search_restaurants` | `limit`: 3 | Open restaurants in Bengaluru. Only vegetarian dishes without peanut |
| `get_menu` | a `restaurant_id` from the search | Safe dishes, and how many were left out |
| `add_to_cart` | a `dish_id` from the menu, `quantity`: 2 | The whole cart with its total |
| `view_cart` | none | The same cart |
| `preview_order` | none | The bill and a `confirmation_id`. Nothing is ordered |
| `place_order` | that `confirmation_id` | An order with status PLACED, and an empty cart |
| `place_order` | the same id again | `CONFIRMATION_ALREADY_USED` |
| `track_order` | the `order_id` | The status, which moves on about every 30 seconds |
| `cancel_order` | the `order_id` | Cancelled until cooking starts, then `ORDER_CANNOT_BE_CANCELLED` |

The delivery address comes from the user's profile. Orders above ₹2,000 need a second confirmation: the first
`place_order` answers `ADDITIONAL_CONFIRMATION_REQUIRED` with the second id.

[README.md](README.md#cursor-and-claude-desktop) has the settings for Cursor and Claude Desktop.

## Problems

- **406 Not Acceptable:** the request needs the header `Accept: application/json, text/event-stream`.
- **401:** the token is missing or older than 24 hours. Get a new one.
- **`commerce_api_unreachable` on http://127.0.0.1:3333/health:** start the Commerce API.
