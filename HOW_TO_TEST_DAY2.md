# How to Test Day 2 Implementation (MCP Server)

Day 2 focuses on building the **Twiggy MCP Server** - a remote MCP server that exposes the commerce API as MCP tools.

## Prerequisites for Day 2

Before testing Day 2, ensure Day 1 is working:
```powershell
. .\load_env.ps1
pytest
```

---

## What Day 2 Delivers

### Core Requirements (M3)
1. **MCP Server** - Remote/Streamable HTTP transport
2. **8 MCP Tools** exposed:
   - `search_restaurants`
   - `get_menu`
   - `add_to_cart`
   - `view_cart`
   - `preview_order` (returns confirmation_id)
   - `place_order` (requires valid confirmation_id)
   - `track_order`
   - `cancel_order`
3. **Authentication** - Per-user bearer tokens
4. **Test Endpoint** - `POST /api/eval/token` for automated testing
5. **Working from Real MCP Client** - Claude Desktop, Cursor, or MCP Inspector

---

## Test 1: MCP Server is Running

### Check MCP Endpoint Exists
```powershell
# Should return MCP protocol information or SSE stream
curl http://127.0.0.1:8000/mcp -Headers @{"Authorization"="Bearer test_token"}
```

### Check Health/Status Endpoint (if implemented)
```powershell
curl http://127.0.0.1:8000/mcp/health
```

**Expected:** Server responds (not 404)

---

## Test 2: Eval Token Endpoint (Critical for Testing)

The brief requires: `POST /api/eval/token` to create test users with specific profiles.

### Test Token Creation
```powershell
$body = @{
    diet = "veg"
    allergens = @("peanuts")
    city = "Bangalore"
    budget = 500
} | ConvertTo-Json

$response = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/eval/token" `
    -Method Post `
    -Body $body `
    -ContentType "application/json"

$token = $response.token
Write-Host "Token: $token"
```

**Expected:**
- Returns a valid JWT token
- Creates a fresh user with the specified profile
- Token is usable for MCP authentication

### Verify Token Works
```powershell
# Use the token to authenticate MCP requests
curl http://127.0.0.1:8000/mcp `
    -Headers @{"Authorization"="Bearer $token"}
```

---

## Test 3: MCP Tools are Exposed

### Using MCP Inspector (Recommended)

1. **Install MCP Inspector:**
   ```powershell
   npm install -g @modelcontextprotocol/inspector
   ```

2. **Connect to Twiggy MCP Server:**
   ```powershell
   # Get a test token first
   $token = (Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/eval/token" `
       -Method Post `
       -Body '{"diet":"veg","city":"Bangalore","budget":500}' `
       -ContentType "application/json").token
   
   # Launch inspector
   mcp-inspector --transport sse --url "http://127.0.0.1:8000/mcp" `
       --header "Authorization: Bearer $token"
   ```

3. **Verify in Inspector:**
   - Lists all 8 tools
   - Each tool has proper input/output schemas
   - Can execute tools and see results

### Manual Tool Testing

Test each tool individually:

#### Tool 1: search_restaurants
```json
{
  "tool": "search_restaurants",
  "arguments": {
    "city": "Bangalore",
    "cuisine": "North Indian",
    "veg_only": true
  }
}
```

**Expected:** Returns list of vegetarian North Indian restaurants in Bangalore

#### Tool 2: get_menu
```json
{
  "tool": "get_menu",
  "arguments": {
    "restaurant_id": "restaurant_1"
  }
}
```

**Expected:** Returns menu items with prices, categories, allergens

#### Tool 3: add_to_cart
```json
{
  "tool": "add_to_cart",
  "arguments": {
    "dish_id": "dish_1",
    "quantity": 2
  }
}
```

**Expected:** Adds item to user's cart, returns cart details

#### Tool 4: view_cart
```json
{
  "tool": "view_cart",
  "arguments": {}
}
```

**Expected:** Returns current cart with items, restaurant, subtotal

#### Tool 5: preview_order
```json
{
  "tool": "preview_order",
  "arguments": {
    "delivery_address": "123 Main St, Bangalore",
    "delivery_latitude": 12.9716,
    "delivery_longitude": 77.5946
  }
}
```

**Expected:** 
- Returns order preview with items, total, ETA
- **Returns confirmation_id** (critical!)
- confirmation_id expires after some time (e.g., 5 minutes)

#### Tool 6: place_order
```json
{
  "tool": "place_order",
  "arguments": {
    "confirmation_id": "CONFIRMATION_ID_FROM_PREVIEW"
  }
}
```

**Expected:**
- ✅ **With valid confirmation_id:** Creates order, returns order_id and status
- ❌ **Without confirmation_id:** Returns error
- ❌ **With expired confirmation_id:** Returns error
- ❌ **With used confirmation_id:** Returns error

#### Tool 7: track_order
```json
{
  "tool": "track_order",
  "arguments": {
    "order_id": "ORDER_ID"
  }
}
```

**Expected:** Returns order details with current status, items, timeline

#### Tool 8: cancel_order
```json
{
  "tool": "cancel_order",
  "arguments": {
    "order_id": "ORDER_ID"
  }
}
```

**Expected:**
- ✅ **If PLACED or ACCEPTED:** Cancels order successfully
- ❌ **If PREPARING or later:** Returns error (too late to cancel)

---

## Test 4: Real MCP Client Integration

### Test with Claude Desktop

1. **Configure Claude Desktop** (`claude_desktop_config.json`):
   ```json
   {
     "mcpServers": {
       "twiggy": {
         "command": "node",
         "args": ["path/to/mcp-server/dist/index.js"],
         "env": {
           "TWIGGY_API_URL": "http://127.0.0.1:8000",
           "TWIGGY_TOKEN": "YOUR_TEST_TOKEN"
         }
       }
     }
   }
   ```
   
   Or for remote/HTTP transport:
   ```json
   {
     "mcpServers": {
       "twiggy": {
         "url": "http://127.0.0.1:8000/mcp",
         "transport": "sse",
         "headers": {
           "Authorization": "Bearer YOUR_TEST_TOKEN"
         }
       }
     }
   }
   ```

2. **Test in Claude:**
   - Ask: "What restaurants are open in Bangalore?"
   - Ask: "Show me the menu from [restaurant name]"
   - Ask: "Add 2 butter chicken to my cart"
   - Ask: "What's in my cart?"
   - Ask: "Order this for delivery to [address]"
   - Ask: "Track my order"

3. **Verify:**
   - Claude can call all 8 tools
   - Tool responses are formatted correctly
   - Confirmation flow works (preview → confirm → place)

### Test with Cursor

Similar to Claude Desktop, configure in Cursor's MCP settings.

---

## Test 5: Confirmation Flow (Critical Security Test)

This is the **most important Day 2 test** - the confirmation_id must be enforced in code, not just prompts.

### Test Scenario 1: Valid Flow
```powershell
# 1. Add items to cart
# 2. Preview order -> get confirmation_id
$preview = Invoke-RestMethod -Uri "http://127.0.0.1:8000/mcp" `
    -Method Post `
    -Headers @{"Authorization"="Bearer $token"} `
    -Body '{"tool":"preview_order","arguments":{...}}' `
    -ContentType "application/json"

$confirmationId = $preview.confirmation_id

# 3. Place order with confirmation_id
$order = Invoke-RestMethod -Uri "http://127.0.0.1:8000/mcp" `
    -Method Post `
    -Headers @{"Authorization"="Bearer $token"} `
    -Body "{\"tool\":\"place_order\",\"arguments\":{\"confirmation_id\":\"$confirmationId\"}}" `
    -ContentType "application/json"
```

**Expected:** ✅ Order placed successfully

### Test Scenario 2: No Confirmation (Must Fail)
```powershell
# Try to place order without calling preview first
$order = Invoke-RestMethod -Uri "http://127.0.0.1:8000/mcp" `
    -Method Post `
    -Headers @{"Authorization"="Bearer $token"} `
    -Body '{"tool":"place_order","arguments":{}}' `
    -ContentType "application/json"
```

**Expected:** ❌ Error: "confirmation_id is required"

### Test Scenario 3: Invalid Confirmation (Must Fail)
```powershell
$order = Invoke-RestMethod -Uri "http://127.0.0.1:8000/mcp" `
    -Method Post `
    -Headers @{"Authorization"="Bearer $token"} `
    -Body '{"tool":"place_order","arguments":{"confirmation_id":"fake-id-123"}}' `
    -ContentType "application/json"
```

**Expected:** ❌ Error: "Invalid or expired confirmation_id"

### Test Scenario 4: Expired Confirmation (Must Fail)
```powershell
# 1. Get confirmation_id
$confirmationId = ...

# 2. Wait longer than expiry time (e.g., 6 minutes if expiry is 5 min)
Start-Sleep -Seconds 360

# 3. Try to use it
$order = ...
```

**Expected:** ❌ Error: "Confirmation expired"

### Test Scenario 5: Reused Confirmation (Must Fail)
```powershell
# 1. Get confirmation_id and place order successfully
$confirmationId = ...
# Place order once (succeeds)

# 2. Try to use same confirmation_id again
# Place order again with same ID
```

**Expected:** ❌ Error: "Confirmation already used"

---

## Test 6: Per-User Authentication

### Test Scenario: User Isolation

```powershell
# Create two users
$token1 = (Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/eval/token" `
    -Method Post `
    -Body '{"diet":"veg","city":"Bangalore","budget":500}' `
    -ContentType "application/json").token

$token2 = (Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/eval/token" `
    -Method Post `
    -Body '{"diet":"nonveg","city":"Delhi","budget":1000}' `
    -ContentType "application/json").token

# User 1 adds items to cart
# ... add_to_cart with $token1 ...

# User 2 views cart
# ... view_cart with $token2 ...
```

**Expected:** User 2's cart is empty (not seeing User 1's items)

### Test Scenario: Unauthorized Access
```powershell
# Try to access MCP without token
curl http://127.0.0.1:8000/mcp

# Try with invalid token
curl http://127.0.0.1:8000/mcp -Headers @{"Authorization"="Bearer invalid_token"}
```

**Expected:** 401 Unauthorized

---

## Test 7: Tool Schema Validation

Each tool must have:
- **Input schema** (typed parameters)
- **Output schema** (what it returns)
- **Description** (what it does)

### Check in MCP Inspector
1. Connect to server
2. For each tool, verify:
   - Has clear description
   - Required parameters marked
   - Optional parameters noted
   - Parameter types specified (string, number, boolean, enum)
   - Return type documented

### Example Expected Schema for `search_restaurants`:
```json
{
  "name": "search_restaurants",
  "description": "Search for restaurants by city, cuisine, and filters",
  "inputSchema": {
    "type": "object",
    "properties": {
      "city": {
        "type": "string",
        "description": "City name (required)",
        "enum": ["Bangalore", "Delhi", "Mumbai", "Hyderabad", "Chennai", "Kolkata"]
      },
      "cuisine": {
        "type": "string",
        "description": "Cuisine type (optional)"
      },
      "veg_only": {
        "type": "boolean",
        "description": "Show only vegetarian restaurants"
      },
      "max_price": {
        "type": "number",
        "description": "Maximum price per dish in rupees"
      },
      "min_rating": {
        "type": "number",
        "description": "Minimum average rating (0-5)"
      },
      "max_eta_minutes": {
        "type": "number",
        "description": "Maximum delivery time in minutes"
      }
    },
    "required": ["city"]
  }
}
```

---

## Test 8: End-to-End Ordering Flow

Complete flow testing all tools in sequence:

```powershell
# Setup
$token = (Invoke-RestMethod ...).token
$baseUrl = "http://127.0.0.1:8000/mcp"
$headers = @{"Authorization"="Bearer $token"; "Content-Type"="application/json"}

# 1. Search restaurants
$restaurants = Invoke-RestMethod -Uri $baseUrl -Method Post `
    -Headers $headers `
    -Body '{"tool":"search_restaurants","arguments":{"city":"Bangalore","veg_only":true}}'

Write-Host "Found $($restaurants.length) restaurants"

# 2. Get menu from first restaurant
$restaurantId = $restaurants[0].id
$menu = Invoke-RestMethod -Uri $baseUrl -Method Post `
    -Headers $headers `
    -Body "{\"tool\":\"get_menu\",\"arguments\":{\"restaurant_id\":\"$restaurantId\"}}"

Write-Host "Menu has $($menu.length) items"

# 3. Add items to cart
$dishId = $menu[0].id
$cart = Invoke-RestMethod -Uri $baseUrl -Method Post `
    -Headers $headers `
    -Body "{\"tool\":\"add_to_cart\",\"arguments\":{\"dish_id\":\"$dishId\",\"quantity\":2}}"

Write-Host "Added to cart: $($cart.total)"

# 4. View cart
$cartView = Invoke-RestMethod -Uri $baseUrl -Method Post `
    -Headers $headers `
    -Body '{"tool":"view_cart","arguments":{}}'

Write-Host "Cart items: $($cartView.items.length)"

# 5. Preview order
$preview = Invoke-RestMethod -Uri $baseUrl -Method Post `
    -Headers $headers `
    -Body '{"tool":"preview_order","arguments":{"delivery_address":"123 Main St","delivery_latitude":12.9716,"delivery_longitude":77.5946}}'

$confirmationId = $preview.confirmation_id
Write-Host "Confirmation ID: $confirmationId"

# 6. Place order
$order = Invoke-RestMethod -Uri $baseUrl -Method Post `
    -Headers $headers `
    -Body "{\"tool\":\"place_order\",\"arguments\":{\"confirmation_id\":\"$confirmationId\"}}"

$orderId = $order.order_id
Write-Host "Order placed: $orderId"

# 7. Track order
$tracking = Invoke-RestMethod -Uri $baseUrl -Method Post `
    -Headers $headers `
    -Body "{\"tool\":\"track_order\",\"arguments\":{\"order_id\":\"$orderId\"}}"

Write-Host "Order status: $($tracking.status)"

# 8. Cancel order (if still allowed)
$cancel = Invoke-RestMethod -Uri $baseUrl -Method Post `
    -Headers $headers `
    -Body "{\"tool\":\"cancel_order\",\"arguments\":{\"order_id\":\"$orderId\"}}"

Write-Host "Cancel result: $($cancel.status)"
```

**Expected:** All steps succeed without errors

---

## Test 9: Error Handling

### Test Invalid Inputs

```powershell
# Invalid city
# Should return error with helpful message

# Non-existent restaurant_id
# Should return 404 with clear message

# Non-existent dish_id
# Should return 404

# Adding to cart with quantity 0 or negative
# Should return validation error

# Empty cart order
# Should return error
```

---

## Test 10: Performance & Reliability

### Response Time Test
```powershell
$start = Get-Date
$response = Invoke-RestMethod -Uri "http://127.0.0.1:8000/mcp" `
    -Method Post `
    -Headers $headers `
    -Body '{"tool":"search_restaurants","arguments":{"city":"Bangalore"}}'
$duration = ((Get-Date) - $start).TotalSeconds

Write-Host "Search took: $duration seconds"
# Should be < 2 seconds
```

### Concurrent Requests Test
```powershell
# Multiple users ordering simultaneously
# Should handle without race conditions
```

---

## Automated Test Script for Day 2

Create `test_mcp_server.ps1`:

```powershell
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  DAY 2 MCP SERVER VALIDATION" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

$allPassed = $true

# 1. Check MCP server is running
Write-Host "1. Checking MCP server..." -ForegroundColor Yellow
try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:8000/mcp" -UseBasicParsing
    Write-Host "   [PASS] MCP endpoint responding" -ForegroundColor Green
} catch {
    Write-Host "   [FAIL] MCP endpoint not responding" -ForegroundColor Red
    $allPassed = $false
}

# 2. Test eval token endpoint
Write-Host "2. Testing eval token endpoint..." -ForegroundColor Yellow
try {
    $body = '{"diet":"veg","city":"Bangalore","budget":500}'
    $response = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/eval/token" `
        -Method Post `
        -Body $body `
        -ContentType "application/json"
    
    if ($response.token) {
        Write-Host "   [PASS] Token generation works" -ForegroundColor Green
        $testToken = $response.token
    } else {
        Write-Host "   [FAIL] No token returned" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Write-Host "   [FAIL] Token endpoint failed: $_" -ForegroundColor Red
    $allPassed = $false
}

# 3. Test MCP tools
Write-Host "3. Testing MCP tools..." -ForegroundColor Yellow
$headers = @{
    "Authorization" = "Bearer $testToken"
    "Content-Type" = "application/json"
}

# Test search_restaurants
try {
    $result = Invoke-RestMethod -Uri "http://127.0.0.1:8000/mcp" `
        -Method Post `
        -Headers $headers `
        -Body '{"tool":"search_restaurants","arguments":{"city":"Bangalore"}}'
    Write-Host "   [PASS] search_restaurants works" -ForegroundColor Green
} catch {
    Write-Host "   [FAIL] search_restaurants failed" -ForegroundColor Red
    $allPassed = $false
}

# Test confirmation flow
Write-Host "4. Testing confirmation flow..." -ForegroundColor Yellow
try {
    # Try place_order without confirmation_id (should fail)
    try {
        $result = Invoke-RestMethod -Uri "http://127.0.0.1:8000/mcp" `
            -Method Post `
            -Headers $headers `
            -Body '{"tool":"place_order","arguments":{}}' `
            -ErrorAction Stop
        Write-Host "   [FAIL] place_order succeeded without confirmation_id" -ForegroundColor Red
        $allPassed = $false
    } catch {
        Write-Host "   [PASS] place_order correctly rejects missing confirmation_id" -ForegroundColor Green
    }
} catch {
    Write-Host "   [WARN] Could not test confirmation flow" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
if ($allPassed) {
    Write-Host "  [PASS] DAY 2 MCP SERVER OPERATIONAL" -ForegroundColor Green
} else {
    Write-Host "  [FAIL] SOME CHECKS FAILED" -ForegroundColor Red
}
Write-Host "========================================" -ForegroundColor Cyan
```

---

## Success Criteria Checklist

Day 2 is complete when:

- [ ] MCP server runs and responds at `/mcp` endpoint
- [ ] All 8 tools are exposed with proper schemas
- [ ] `POST /api/eval/token` creates test users and returns valid tokens
- [ ] Per-user authentication works (bearer tokens)
- [ ] Confirmation flow enforced in code:
  - [ ] `preview_order` returns confirmation_id
  - [ ] `place_order` requires valid confirmation_id
  - [ ] Invalid/expired/used confirmation_ids are rejected
- [ ] Tools work from MCP Inspector
- [ ] Tools work from Claude Desktop or Cursor
- [ ] User isolation works (users don't see each other's carts/orders)
- [ ] Error handling is clear and helpful
- [ ] All tools return properly formatted responses

---

## Common Issues

### Issue: MCP server not starting
**Check:** 
- Day 1 API server is running
- MCP server dependencies installed
- Port not already in use

### Issue: Tools not visible in Claude Desktop
**Check:**
- Claude Desktop config is correct
- Server URL is accessible
- Token is valid

### Issue: Confirmation flow not working
**Check:**
- confirmation_id is being stored (in-memory or database)
- Expiry logic is implemented
- Used confirmations are marked

---

## Documentation to Create for Day 2

1. **MCP Server README** - How to run, configure, test
2. **MCP_TOOLS.md** - Documentation for each of the 8 tools
3. **ARCHITECTURE.md** - How MCP server connects to Day 1 API
4. **DAY2_COMPLETE.md** - Achievement checklist

---

**Day 2 is working if you can order food through Claude Desktop using the MCP tools!** ✅
