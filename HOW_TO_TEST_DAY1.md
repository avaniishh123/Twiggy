# How to Test Day 1 Implementation

## Quick Test (Recommended)

### 1. Run the Full Test Suite
```powershell
. .\load_env.ps1
pytest
```

**Expected Output:**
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

✅ **If all 80 tests pass, Day 1 is working correctly!**

---

## Manual Testing via API Documentation

### Step 1: Start the Server
```powershell
.\start.ps1
```

### Step 2: Open API Docs
Navigate to: **http://127.0.0.1:8000/docs**

### Step 3: Test the Complete Flow

#### A. Create Account
1. Find `POST /auth/signup`
2. Click "Try it out"
3. Enter:
```json
{
  "email": "test@example.com",
  "password": "password123",
  "full_name": "Test User"
}
```
4. Click "Execute"
5. **Copy the `access_token`** from the response

#### B. Authorize
1. Click the green **"Authorize"** button (top right)
2. Enter: `Bearer YOUR_ACCESS_TOKEN_HERE`
3. Click "Authorize"

#### C. Create Profile
1. Find `POST /profile/`
2. Try it out with:
```json
{
  "diet": "veg",
  "allergens": ["peanuts"],
  "address": "123 Main St, Bangalore",
  "city": "Bangalore",
  "latitude": 12.9716,
  "longitude": 77.5946,
  "default_budget": 500
}
```

#### D. Search Restaurants
1. Find `GET /restaurants/search`
2. Enter: `city = Bangalore`
3. Click "Execute"
4. **Verify**: You get a list of restaurants with names, cuisines, ratings

#### E. Get Menu
1. Pick a `restaurant_id` from search results (e.g., `restaurant_1`)
2. Find `GET /restaurants/{restaurant_id}/menu`
3. Enter the restaurant_id
4. **Verify**: You get a list of dishes with prices, categories

#### F. Add to Cart
1. Pick a `dish_id` from the menu
2. Find `POST /cart/items`
3. Enter:
```json
{
  "dish_id": "YOUR_DISH_ID",
  "quantity": 2
}
```
4. **Verify**: Item added to cart

#### G. View Cart
1. Find `GET /cart/`
2. Click "Execute"
3. **Verify**: Shows your cart with items, restaurant name, total price

#### H. Place Order
1. Find `POST /orders/`
2. Enter:
```json
{
  "delivery_address": "123 Main St, Bangalore",
  "delivery_latitude": 12.9716,
  "delivery_longitude": 77.5946
}
```
3. Click "Execute"
4. **Verify**: Order created with status "PLACED"
5. **Copy the `order_id`**

#### I. Track Order
1. Find `GET /orders/{order_id}`
2. Enter your order_id
3. Click "Execute" multiple times over 2 minutes
4. **Verify**: Status changes:
   - PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED

---

## Check Database Data

### Quick Check
```powershell
$env:PGPASSWORD = "twiggy"
psql -U postgres -p 5433 -d twiggy -c "SELECT COUNT(*) as restaurants FROM restaurants; SELECT COUNT(*) as dishes FROM dishes; SELECT COUNT(*) as opening_hours FROM opening_hours;"
```

**Expected:**
- Restaurants: 120
- Dishes: 3000
- Opening Hours: 840

---

## Test Specific Features

### Test 1: Restaurant Filters Work
```powershell
# In PowerShell or use API docs

# Vegetarian only
curl "http://127.0.0.1:8000/restaurants/search?city=Bangalore&veg_only=true"

# Budget filter
curl "http://127.0.0.1:8000/restaurants/search?city=Bangalore&max_price=300"

# High rated
curl "http://127.0.0.1:8000/restaurants/search?city=Bangalore&min_rating=4.0"
```

### Test 2: Closed Restaurants Block Orders
1. In API docs, search for restaurants
2. Find one with `is_open: false`
3. Try to add its dish to cart and place order
4. **Verify**: You get an error about restaurant being closed

### Test 3: Order Simulator Works
1. Place an order
2. Watch the order status change automatically every 30 seconds
3. **Verify**: Status progresses through the workflow

### Test 4: ETA Calculation
1. Create profile with specific coordinates
2. Search for restaurants
3. **Verify**: Each restaurant shows `estimated_delivery_minutes`
4. **Verify**: Closer restaurants have shorter ETAs

---

## Success Criteria

✅ **Day 1 is working if:**

1. All 80 tests pass
2. You can sign up and log in
3. You can create a profile
4. Restaurant search returns 120 restaurants (across all cities)
5. You can filter by cuisine, veg, price, rating
6. You can view menus and add items to cart
7. You can place orders
8. Order status automatically progresses
9. Closed restaurants cannot take orders
10. Database has 120 restaurants, 3000 dishes, 840 opening hours

---

## Troubleshooting

### Tests Fail with DATABASE_URL Error
**Solution:**
```powershell
. .\load_env.ps1
pytest
```

### Server Not Responding
**Solution:**
```powershell
# Check if running
curl http://127.0.0.1:8000/docs

# If not, start it
.\start.ps1
```

### 401 Unauthorized in API
**Solution:** Click "Authorize" button and enter `Bearer YOUR_TOKEN`

### No Restaurants Found
**Solution:** Make sure database is seeded:
```powershell
. .\load_env.ps1
python -m scripts.seed
```

---

## Test Evidence for Evaluation

### Screenshot Checklist
When documenting Day 1 completion, capture:

1. ✅ Pytest output showing 80/80 tests passed
2. ✅ API docs homepage at http://127.0.0.1:8000/docs
3. ✅ Successful restaurant search with filters
4. ✅ Menu listing for a restaurant
5. ✅ Cart with items and total
6. ✅ Order placed with status
7. ✅ Order status progression (multiple screenshots)
8. ✅ Database query showing 120/3000/840 counts

---

## Full Manual Walkthrough Script

Copy and paste this into PowerShell for a complete test:

```powershell
# Load environment
. .\load_env.ps1

# 1. Run tests
Write-Host "Running tests..." -ForegroundColor Yellow
pytest -q
Write-Host ""

# 2. Check database
Write-Host "Checking database..." -ForegroundColor Yellow
$env:PGPASSWORD = "twiggy"
psql -U postgres -p 5433 -d twiggy -c "SELECT 'Restaurants:' || COUNT(*) FROM restaurants; SELECT 'Dishes:' || COUNT(*) FROM dishes;"
Write-Host ""

# 3. Check server
Write-Host "Checking server..." -ForegroundColor Yellow
$response = Invoke-WebRequest -Uri "http://127.0.0.1:8000/docs" -UseBasicParsing
if ($response.StatusCode -eq 200) {
    Write-Host "[OK] Server is running" -ForegroundColor Green
} else {
    Write-Host "[FAIL] Server not responding" -ForegroundColor Red
}

Write-Host ""
Write-Host "If all checks passed, Day 1 is working!" -ForegroundColor Green
Write-Host "Open http://127.0.0.1:8000/docs to test manually" -ForegroundColor Cyan
```

---

**Day 1 Implementation is Complete and Working if the pytest suite passes! ✅**

For detailed testing scenarios, see TEST_DAY1.md
