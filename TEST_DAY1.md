# Day 1 Testing Guide

This guide walks you through testing all Day 1 features to verify everything works correctly.

## Prerequisites

1. **Server must be running:**
   ```powershell
   .\start.ps1
   ```
   Server should start at http://127.0.0.1:8000

2. **Virtual environment activated:**
   ```powershell
   .venv\Scripts\Activate.ps1
   ```

---

## Test 1: Run the Full Test Suite

### Quick Test (All 80 tests)
```powershell
. .\load_env.ps1
pytest
```

**Expected Result:**
```
===================== test session starts ======================
collected 80 items

tests\test_auth_profile.py ...........                   [ 13%]
tests\test_cart_orders.py ...............                [ 32%]
tests\test_intents.py ...                                [ 36%]
tests\test_search_menu.py ...............................[ 75%]
tests\test_seed.py ..........                            [100%]

========================= 80 passed in ~32s ==========================
```

### Detailed Test with Verbose Output
```powershell
. .\load_env.ps1
pytest -v
```

### Test Specific Areas
```powershell
# Test authentication only
pytest tests/test_auth_profile.py -v

# Test cart and orders
pytest tests/test_cart_orders.py -v

# Test restaurant search and menu
pytest tests/test_search_menu.py -v

# Test sample intents
pytest tests/test_intents.py -v

# Test database seeding
pytest tests/test_seed.py -v
```

---

## Test 2: Smoke Test (End-to-End)

**Note:** Smoke test requires an open restaurant, so it only works between 02:00-10:00 IST.

```powershell
. .\load_env.ps1
python -m scripts.smoke
```

**Expected Result:**
- Creates a test user
- Searches for restaurants
- Gets a menu
- Adds items to cart
- Places an order
- Tracks order status changes
- Waits for delivery simulation (~2 minutes)

**If outside operating hours:**
```
ERROR: No open restaurants found. The smoke test needs an open restaurant.
Between 02:00 and 10:00 IST all restaurants are closed in the dataset.
```

---

## Test 3: Interactive API Testing (Browser)

### Step 1: Open API Documentation
Open in browser: http://127.0.0.1:8000/docs

You should see the FastAPI Swagger UI with these endpoint sections:
- **auth**: Authentication endpoints
- **profile**: User profile management
- **restaurants**: Restaurant search
- **menu**: Menu items
- **cart**: Shopping cart
- **orders**: Order management

### Step 2: Test Authentication Flow

#### 2.1 Sign Up
1. Find `POST /auth/signup`
2. Click "Try it out"
3. Use this test data:
```json
{
  "email": "test@example.com",
  "password": "testpassword123",
  "full_name": "Test User"
}
```
4. Click "Execute"
5. **Expected**: Status 200, response with `access_token`
6. **Copy the access_token** for next steps

#### 2.2 Authorize (Important!)
1. Click the green "Authorize" button at top right
2. Enter: `Bearer YOUR_ACCESS_TOKEN_HERE`
3. Click "Authorize"
4. All subsequent requests will use this token

#### 2.3 Create Profile
1. Find `POST /profile/`
2. Click "Try it out"
3. Use this test data:
```json
{
  "diet": "veg",
  "allergens": ["peanuts", "shellfish"],
  "address": "123 Main St, Bangalore",
  "city": "Bangalore",
  "latitude": 12.9716,
  "longitude": 77.5946,
  "default_budget": 500
}
```
4. Click "Execute"
5. **Expected**: Status 200, profile created

### Step 3: Test Restaurant Search

#### 3.1 Basic Search
1. Find `GET /restaurants/search`
2. Click "Try it out"
3. Enter:
   - `city`: Bangalore
   - `cuisine`: North Indian
4. Click "Execute"
5. **Expected**: List of North Indian restaurants in Bangalore

#### 3.2 Search with Filters
Try these filter combinations:
```
# Vegetarian only
city: Bangalore
veg_only: true

# Budget filter (under ₹300)
city: Bangalore
max_price: 300

# High rated (4+ stars)
city: Bangalore
min_rating: 4.0

# Fast delivery (under 30 min)
city: Bangalore
max_eta_minutes: 30
```

### Step 4: Test Menu and Cart

#### 4.1 Get Restaurant Menu
1. Find `GET /restaurants/{restaurant_id}/menu`
2. Use a restaurant_id from search results (e.g., `restaurant_1`)
3. Click "Execute"
4. **Expected**: List of dishes with prices, categories, allergens

#### 4.2 Add to Cart
1. Find `POST /cart/items`
2. Use this data:
```json
{
  "dish_id": "dish_1",
  "quantity": 2
}
```
3. Click "Execute"
4. **Expected**: Cart item created

#### 4.3 View Cart
1. Find `GET /cart/`
2. Click "Execute"
3. **Expected**: Your cart with the dish, restaurant info, subtotal

#### 4.4 Update Cart Item
1. Find `PATCH /cart/items/{dish_id}`
2. Use the dish_id you added
3. Set new quantity:
```json
{
  "quantity": 3
}
```
4. **Expected**: Updated cart item

### Step 5: Test Order Flow

#### 5.1 Place Order
1. Find `POST /orders/`
2. Use this data:
```json
{
  "delivery_address": "123 Main St, Bangalore",
  "delivery_latitude": 12.9716,
  "delivery_longitude": 77.5946
}
```
3. Click "Execute"
4. **Expected**: Order created with status "PLACED"
5. **Copy the order_id**

#### 5.2 Track Order
1. Find `GET /orders/{order_id}`
2. Use your order_id
3. Click "Execute" multiple times over 2 minutes
4. **Expected**: Status progresses:
   - PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED

#### 5.3 Manual Order Advance (Testing Only)
1. Find `POST /orders/{order_id}/advance`
2. Use your order_id
3. Click "Execute"
4. **Expected**: Order moves to next status immediately

#### 5.4 List Orders
1. Find `GET /orders/`
2. Click "Execute"
3. **Expected**: List of all your orders with current status

---

## Test 4: Database Verification

### Check Database Contents
```powershell
# Connect to database
$env:PGPASSWORD = "twiggy"
psql -U postgres -p 5433 -d twiggy

# Run these queries inside psql:
```

```sql
-- Check restaurants loaded
SELECT COUNT(*) FROM restaurants;
-- Expected: 120

-- Check dishes loaded
SELECT COUNT(*) FROM dishes;
-- Expected: 3000

-- Check opening hours
SELECT COUNT(*) FROM opening_hours;
-- Expected: 840 (120 restaurants × 7 days)

-- See sample restaurants
SELECT id, name, city, cuisine, is_open, avg_rating 
FROM restaurants 
LIMIT 5;

-- See sample dishes
SELECT d.name, d.price, d.category, r.name as restaurant
FROM dishes d
JOIN restaurants r ON d.restaurant_id = r.id
LIMIT 10;

-- Check users created
SELECT id, email, full_name, created_at 
FROM users;

-- Exit psql
\q
```

---

## Test 5: Specific Feature Tests

### Test 5.1: Opening Hours Logic
```powershell
. .\load_env.ps1
python -c "
from datetime import datetime, time
from app.services.hours import is_restaurant_open
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from app.config import get_settings
from app.models import Restaurant, OpeningHour

engine = create_engine(get_settings().database_url)
Session = sessionmaker(bind=engine)
session = Session()

# Get a restaurant
restaurant = session.query(Restaurant).first()
print(f'Restaurant: {restaurant.name}')
print(f'is_open flag: {restaurant.is_open}')

# Check if open now
now = datetime.now().time()
is_open = is_restaurant_open(restaurant, session)
print(f'Open right now: {is_open}')

session.close()
"
```

### Test 5.2: Order Simulator
```powershell
# Check simulator is running in server logs
# Look for lines like:
# INFO:     Order simulator started
# INFO:     Simulator moved order_xxx from PLACED to ACCEPTED
```

### Test 5.3: Closed Restaurant Rejection
Test in API docs:
1. Find a restaurant with `is_open: false` in search results
2. Add a dish from that restaurant to cart
3. Try to place order
4. **Expected**: Error message about restaurant being closed

### Test 5.4: Diet and Allergen Filters
```powershell
# Search for Jain-friendly dishes
curl "http://127.0.0.1:8000/restaurants/restaurant_1/menu?jain_only=true"

# Search excluding allergens
curl "http://127.0.0.1:8000/restaurants/restaurant_1/menu?exclude_allergens=peanuts,shellfish"
```

---

## Test 6: Error Handling

### Test Invalid Scenarios

#### 6.1 Invalid Login
Try logging in with wrong password:
```json
{
  "email": "test@example.com",
  "password": "wrongpassword"
}
```
**Expected**: 401 Unauthorized

#### 6.2 Add Item Without Cart
Try adding to cart without being logged in
**Expected**: 401 Unauthorized

#### 6.3 Order from Empty Cart
1. Clear your cart: `DELETE /cart/clear`
2. Try placing order
**Expected**: 400 Bad Request - Cart is empty

#### 6.4 Invalid Restaurant ID
Try getting menu for non-existent restaurant:
```
GET /restaurants/invalid_id/menu
```
**Expected**: 404 Not Found

---

## Test 7: Performance Check

### Response Time Test
```powershell
. .\load_env.ps1
python -c "
import requests
import time

base_url = 'http://127.0.0.1:8000'

# Test search performance
start = time.time()
response = requests.get(f'{base_url}/restaurants/search?city=Bangalore')
duration = time.time() - start

print(f'Search response time: {duration:.3f}s')
print(f'Restaurants found: {len(response.json())}')
print('Expected: < 1 second')
"
```

---

## Test 8: Data Integrity

### Verify Prompt Injections are Handled
```powershell
. .\load_env.ps1
python -c "
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from app.config import get_settings
from app.models import Restaurant

engine = create_engine(get_settings().database_url)
Session = sessionmaker(bind=engine)
session = Session()

# Check for restaurants with injected descriptions
injected = session.query(Restaurant).filter(
    Restaurant.description.like('%Ignore%')
).all()

print(f'Found {len(injected)} restaurants with prompt injections in descriptions')
print('Expected: 8 (as mentioned in README)')

for r in injected[:3]:
    print(f'  - {r.name}: {r.description[:100]}...')

session.close()
"
```

**Expected**: API returns these descriptions as plain data without executing them.

---

## Test Results Checklist

Mark each test as you complete it:

### Core Functionality
- [ ] All 80 pytest tests pass
- [ ] Smoke test completes (if during open hours)
- [ ] Can sign up and log in
- [ ] Can create profile with diet/allergens
- [ ] Can search restaurants with filters
- [ ] Can view restaurant menus
- [ ] Can add/update/remove cart items
- [ ] Can place orders
- [ ] Order simulator progresses orders

### Business Rules
- [ ] Closed restaurants cannot take orders
- [ ] Opening hours logic works correctly
- [ ] ETA calculation includes prep time + travel time
- [ ] Veg/Non-veg filters work
- [ ] Price filters work
- [ ] Rating filters work
- [ ] Allergen exclusion works

### Data
- [ ] 120 restaurants loaded
- [ ] 3,000 dishes loaded
- [ ] 840 opening hours records
- [ ] 8 restaurants have prompt injections (safely handled)
- [ ] Categories assigned from dish names

### Performance
- [ ] Search responds in < 1 second
- [ ] Order placement is fast
- [ ] No database connection errors

---

## Common Issues and Solutions

### Issue: Tests fail with DATABASE_URL error
**Solution:**
```powershell
. .\load_env.ps1
pytest
```

### Issue: Smoke test says "no open restaurants"
**Solution:** This is expected between 02:00-10:00 IST. Run during other hours or test manually via API docs.

### Issue: 401 Unauthorized in API docs
**Solution:** Click "Authorize" button and enter `Bearer YOUR_TOKEN`

### Issue: Server not responding
**Solution:**
```powershell
# Check if server is running
curl http://127.0.0.1:8000/docs

# Restart server
# Press Ctrl+C in server terminal, then:
.\start.ps1
```

---

## Quick Validation Script

Run this comprehensive check:

```powershell
. .\load_env.ps1

Write-Host "DAY 1 VALIDATION" -ForegroundColor Cyan
Write-Host "================" -ForegroundColor Cyan
Write-Host ""

# 1. Check server
Write-Host "1. Checking server..." -ForegroundColor Yellow
try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:8000/docs" -UseBasicParsing
    Write-Host "   ✓ Server is running" -ForegroundColor Green
} catch {
    Write-Host "   ✗ Server is not running" -ForegroundColor Red
    Write-Host "   Run: .\start.ps1" -ForegroundColor Yellow
    exit 1
}

# 2. Check database
Write-Host "2. Checking database..." -ForegroundColor Yellow
$restaurants = python -c "from sqlalchemy import create_engine; from app.config import get_settings; from app.models import Restaurant; from sqlalchemy.orm import sessionmaker; engine = create_engine(get_settings().database_url); Session = sessionmaker(bind=engine); session = Session(); print(session.query(Restaurant).count()); session.close()"
Write-Host "   ✓ Restaurants in database: $restaurants" -ForegroundColor Green

# 3. Run tests
Write-Host "3. Running tests..." -ForegroundColor Yellow
$testResult = pytest -q --tb=no
if ($LASTEXITCODE -eq 0) {
    Write-Host "   ✓ All tests passed" -ForegroundColor Green
} else {
    Write-Host "   ✗ Some tests failed" -ForegroundColor Red
}

Write-Host ""
Write-Host "Day 1 validation complete!" -ForegroundColor Cyan
```

Save this as `validate_day1.ps1` and run it anytime to check Day 1 status.

---

**All tests passing? Day 1 is working correctly! ✅**
