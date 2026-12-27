#!/usr/bin/env pwsh
# Interactive Testing Script for Twiggy Application

Write-Host "===============================================================" -ForegroundColor Cyan
Write-Host "    TWIGGY - INTERACTIVE APPLICATION TEST                   " -ForegroundColor Cyan
Write-Host "===============================================================`n" -ForegroundColor Cyan

$ErrorActionPreference = "Continue"

$api = "http://127.0.0.1:8000/api"

# Every API call goes through here. The body is sent as UTF-8, because Windows PowerShell
# would otherwise break non-English letters in an address.
function Invoke-Api([string]$Method, [string]$Path, $Body) {
    $request = @{
        Uri = "$api$Path"; Method = $Method; ErrorAction = "Stop"
        Headers = @{"Authorization" = "Bearer $token"}
    }
    if ($null -ne $Body) {
        $request.Body = [System.Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json))
        $request.ContentType = "application/json; charset=utf-8"
    }
    Invoke-RestMethod @request
}

# The API explains every refusal as {"error": {"code", "message", "details"}}.
function Get-ApiError($ErrorRecord) {
    $text = $null
    try {
        # Windows PowerShell: read the response again, as UTF-8
        $stream = $ErrorRecord.Exception.Response.GetResponseStream()
        $stream.Position = 0
        $text = (New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)).ReadToEnd()
    } catch { }
    if (-not $text -and $ErrorRecord.ErrorDetails) { $text = $ErrorRecord.ErrorDetails.Message }
    try { ($text | ConvertFrom-Json).error } catch { $null }
}

function Write-Failure($ErrorRecord) {
    $apiError = Get-ApiError $ErrorRecord
    if (-not $apiError) {
        Write-Host "`n  FAILED: $($ErrorRecord.Exception.Message)" -ForegroundColor Red
        return
    }
    Write-Host "`n  FAILED: $($apiError.message) [$($apiError.code)]" -ForegroundColor Red
    if ($apiError.code -eq "VALIDATION_ERROR") {
        foreach ($d in $apiError.details) {
            Write-Host "    $($d.field): $($d.message)" -ForegroundColor Red
        }
    }
}

# Check if services are running
Write-Host "Checking services..." -ForegroundColor Yellow

$servicesOk = $true

try {
    $apiHealth = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health" -TimeoutSec 2
    Write-Host "  Commerce API (Port 8000): " -NoNewline
    Write-Host "RUNNING" -ForegroundColor Green
} catch {
    Write-Host "  Commerce API (Port 8000): " -NoNewline
    Write-Host "NOT RUNNING" -ForegroundColor Red
    $servicesOk = $false
}

try {
    $mcpHealth = Invoke-RestMethod -Uri "http://127.0.0.1:3333/health" -TimeoutSec 2
    Write-Host "  MCP Server (Port 3333):   " -NoNewline
    Write-Host "RUNNING" -ForegroundColor Green
} catch {
    Write-Host "  MCP Server (Port 3333):   " -NoNewline
    Write-Host "NOT RUNNING" -ForegroundColor Red
    $servicesOk = $false
}

if (-not $servicesOk) {
    Write-Host "`nServices not running! Start them first:" -ForegroundColor Red
    Write-Host "  Terminal 1: .\start.ps1" -ForegroundColor Yellow
    Write-Host "  Terminal 2: cd mcp-server; npm start" -ForegroundColor Yellow
    exit 1
}

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "STEP 1: Authentication - Get Token" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

Write-Host "`nChoose user profile:" -ForegroundColor Yellow
Write-Host "  1. Vegetarian user in Mumbai"
Write-Host "  2. Non-vegetarian user in Delhi"
Write-Host "  3. Jain user in Pune"
Write-Host "  4. User with peanut allergy in Hyderabad"

$choice = Read-Host "`nEnter choice (1-4)"

$diet = "veg"
$city = "Mumbai"
$allergens = @()

switch ($choice) {
    "1" { $diet = "veg"; $city = "Mumbai" }
    "2" { $diet = "nonveg"; $city = "Delhi" }
    "3" { $diet = "jain"; $city = "Pune" }
    "4" { $diet = "veg"; $city = "Hyderabad"; $allergens = @("peanut") }
    default { $diet = "veg"; $city = "Mumbai" }
}

Write-Host "`nGetting authentication token..." -ForegroundColor Yellow
Write-Host "  Diet: $diet" -ForegroundColor Gray
Write-Host "  City: $city" -ForegroundColor Gray
if ($allergens.Count -gt 0) {
    Write-Host "  Allergens: $($allergens -join ', ')" -ForegroundColor Gray
}

$tokenBody = @{
    diet = $diet
    city = $city
}

if ($allergens.Count -gt 0) {
    $tokenBody.allergens = $allergens
}

try {
    $tokenResponse = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/eval/token" `
        -Method POST -Body ($tokenBody | ConvertTo-Json) -ContentType "application/json"
    
    $token = $tokenResponse.token
    Write-Host "`n  SUCCESS - Token obtained!" -ForegroundColor Green
    Write-Host "  Token: $($token.Substring(0, 50))..." -ForegroundColor Gray
} catch {
    Write-Failure $_
    exit 1
}

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "STEP 2: Search Restaurants" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

Write-Host "`nSearching for open restaurants in $city with $diet dishes..." -ForegroundColor Yellow

# The API filters by diet and allergens itself, so every dish it returns is one this user can order.
$dishFilter = "diet=$diet"
foreach ($allergen in $allergens) { $dishFilter += "&exclude_allergens=$allergen" }

try {
    $response = Invoke-Api GET "/restaurants?city=$city&open_now=true&page_size=5&$dishFilter"
    $restaurants = @($response.items)
} catch {
    Write-Failure $_
    exit 1
}

if ($restaurants.Count -eq 0) {
    Write-Host "`n  No matching restaurant in $city is open right now. Try again later or pick another profile." -ForegroundColor Yellow
    exit 1
}

Write-Host "`n  Showing $($restaurants.Count) of $($response.total) restaurants:" -ForegroundColor Green

for ($i = 0; $i -lt $restaurants.Count; $i++) {
    $r = $restaurants[$i]
    Write-Host "`n  [$($i+1)] $($r.name)" -ForegroundColor Cyan
    Write-Host "      Cuisine: $($r.cuisine) | Rating: $($r.rating)/5" -ForegroundColor Gray
    Write-Host "      City: $($r.city) | Open: $($r.is_open)" -ForegroundColor Gray
}

$selectedRestaurant = $restaurants[0]

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "STEP 3: Browse Menu" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

Write-Host "`nFetching menu for: $($selectedRestaurant.name)..." -ForegroundColor Yellow

try {
    $menuResponse = Invoke-Api GET "/restaurants/$($selectedRestaurant.id)/dishes?page_size=5&$dishFilter"
    $menu = @($menuResponse.items)
} catch {
    Write-Failure $_
    exit 1
}

if ($menu.Count -eq 0) {
    Write-Host "`n  FAILED: No compatible dishes on this menu" -ForegroundColor Red
    exit 1
}

Write-Host "`n  Showing $($menu.Count) of $($menuResponse.total) dishes that fit this profile:" -ForegroundColor Green

for ($i = 0; $i -lt $menu.Count; $i++) {
    $d = $menu[$i]
    Write-Host "`n  [$($i+1)] $($d.name) - Rs.$($d.price)" -ForegroundColor Cyan
    Write-Host "      Type: $($d.food_type) | Spice: $($d.spice_level)/5" -ForegroundColor Gray
    if ($null -eq $d.allergens) {
        Write-Host "      Allergens: Not known" -ForegroundColor Yellow
    } elseif ($d.allergens.Count -gt 0) {
        Write-Host "      Allergens: $($d.allergens -join ', ')" -ForegroundColor Yellow
    } else {
        Write-Host "      Allergens: None recorded" -ForegroundColor Gray
    }
    Write-Host "      Prep time: $($d.prep_minutes) min" -ForegroundColor Gray
}

$selectedDish = $menu[0]
Write-Host "`n  Selected dish: $($selectedDish.name) ($($selectedDish.food_type))" -ForegroundColor Green

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "STEP 4: Add to Cart" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

Write-Host "`nAdding to cart: $($selectedDish.name)" -ForegroundColor Yellow
$answer = Read-Host "Enter quantity (1-10, or press Enter for 2)"
$quantity = 2
if ($answer -and (-not [int]::TryParse($answer, [ref]$quantity) -or $quantity -lt 1 -or $quantity -gt 10)) {
    Write-Host "  '$answer' is not a number from 1 to 10. Using 2." -ForegroundColor Yellow
    $quantity = 2
}

try {
    $null = Invoke-Api POST "/cart/items" @{ dish_id = $selectedDish.id; quantity = $quantity }
    Write-Host "`n  SUCCESS - Added $quantity x $($selectedDish.name)" -ForegroundColor Green
} catch {
    Write-Failure $_
    exit 1
}

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "STEP 5: View Cart" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

Write-Host "`nFetching current cart..." -ForegroundColor Yellow

try {
    $cart = Invoke-Api GET "/cart"
} catch {
    Write-Failure $_
    exit 1
}

Write-Host "`n  Cart Summary:" -ForegroundColor Green
Write-Host "  Restaurant: $($cart.restaurant_name)" -ForegroundColor Cyan
Write-Host "`n  Items:" -ForegroundColor Yellow
foreach ($item in $cart.items) {
    Write-Host "    $($item.quantity) x $($item.name) - Rs.$($item.line_total)" -ForegroundColor Gray
}
Write-Host "`n  Subtotal:  Rs.$($cart.subtotal)" -ForegroundColor Cyan
Write-Host "  Delivery:  Rs.$($cart.delivery_fee)" -ForegroundColor Cyan
Write-Host "  Tax:       Rs.$($cart.taxes)" -ForegroundColor Cyan
Write-Host "  --------------------------------" -ForegroundColor Gray
Write-Host "  TOTAL:     Rs.$($cart.total)" -ForegroundColor Green

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "STEP 6: Preview Order" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

$continueOrder = Read-Host "`nDo you want to proceed with order? (y/n)"

if ($continueOrder -notin @("y", "yes")) {
    Write-Host "`nStopped before the preview. Nothing was ordered." -ForegroundColor Yellow
    exit 0
}

$address = Read-Host "`nDelivery address (or press Enter for default)"
if (-not $address) { $address = "123 Test Street, $city, India" }

Write-Host "`nCreating order preview..." -ForegroundColor Yellow

try {
    # The preview takes the delivery address from the user's profile, so save it there first.
    $null = Invoke-Api PATCH "/me" @{ address = $address }
    $preview = Invoke-Api POST "/orders/preview"
} catch {
    Write-Failure $_
    exit 1
}

$expires = ([datetime]$preview.expires_at).ToLocalTime().ToString("HH:mm:ss")
Write-Host "`n  Order Preview:" -ForegroundColor Green
Write-Host "  Restaurant: $($preview.restaurant_name)" -ForegroundColor Cyan
Write-Host "  Delivery to: $address" -ForegroundColor Gray
Write-Host "  Total: Rs.$($preview.total)" -ForegroundColor Cyan
Write-Host "  Estimated delivery: $($preview.eta_minutes) minutes" -ForegroundColor Gray
foreach ($warning in $preview.warnings) { Write-Host "  Note: $warning" -ForegroundColor Yellow }
Write-Host "`n  Confirmation ID: $($preview.confirmation_id)" -ForegroundColor Yellow
Write-Host "  Valid until: $expires" -ForegroundColor Gray

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "STEP 7: Place Order" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

$confirmOrder = Read-Host "`nConfirm order placement? (y/n)"

if ($confirmOrder -notin @("y", "yes")) {
    Write-Host "`nOrder not placed." -ForegroundColor Yellow
    exit 0
}

Write-Host "`nPlacing order..." -ForegroundColor Yellow

$orderBody = @{ confirmation_id = $preview.confirmation_id }
$order = $null
try {
    $order = Invoke-Api POST "/orders" $orderBody
} catch {
    # Above a set amount the API always refuses the first try and asks for a second yes.
    $apiError = Get-ApiError $_
    if ($apiError.code -ne "ADDITIONAL_CONFIRMATION_REQUIRED") {
        Write-Failure $_
        exit 1
    }
    Write-Host "`n  This is a large order: Rs.$($apiError.details.total) is above Rs.$($apiError.details.threshold)." -ForegroundColor Yellow
    if ((Read-Host "  Confirm this amount once more? (y/n)") -notin @("y", "yes")) {
        Write-Host "`nOrder not placed." -ForegroundColor Yellow
        exit 0
    }
    $orderBody.additional_confirmation_id = $apiError.details.additional_confirmation_id
    try {
        $order = Invoke-Api POST "/orders" $orderBody
    } catch {
        Write-Failure $_
        exit 1
    }
}

Write-Host "`n  SUCCESS - Order Placed!" -ForegroundColor Green
Write-Host "`n  Order ID: $($order.id)" -ForegroundColor Cyan
Write-Host "  Status: $($order.status)" -ForegroundColor Yellow
Write-Host "  Total: Rs.$($order.total)" -ForegroundColor Cyan
Write-Host "  Estimated delivery: $($order.eta_minutes) minutes" -ForegroundColor Gray

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "STEP 8: Track Order (Optional)" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

$trackOrder = Read-Host "`nDo you want to track order status? (y/n)"
$finalStatus = $null

if ($trackOrder -in @("y", "yes")) {
    Write-Host "`nTracking order, about 2 to 3 minutes... (Press Ctrl+C to stop)" -ForegroundColor Yellow
    Write-Host "Order progresses: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED" -ForegroundColor Gray

    # The simulator moves an order one step about every 30 seconds, so 4 minutes is enough.
    for ($i = 0; $i -lt 24; $i++) {
        try {
            $status = (Invoke-Api GET "/orders/$($order.id)").status
        } catch {
            Write-Failure $_
            exit 1
        }

        $statusColor = switch ($status) {
            "PLACED" { "Yellow" }
            "ACCEPTED" { "Cyan" }
            "PREPARING" { "Blue" }
            "OUT_FOR_DELIVERY" { "Magenta" }
            "DELIVERED" { "Green" }
            "CANCELLED" { "Red" }
            default { "White" }
        }
        Write-Host "  [$([DateTime]::Now.ToString('HH:mm:ss'))] Status: " -NoNewline
        Write-Host $status -ForegroundColor $statusColor

        $finalStatus = $status
        if ($status -in @("DELIVERED", "CANCELLED")) { break }
        Start-Sleep -Seconds 10
    }
}

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "                 TEST COMPLETE!                              " -ForegroundColor Cyan
Write-Host "===============================================================`n" -ForegroundColor Cyan

# Every step above stops the script when it fails, so reaching this point means they all passed.
Write-Host "What was tested:" -ForegroundColor Yellow
foreach ($step in "Authentication", "Restaurant search", "Menu browsing", "Add to cart", "View cart", "Order preview", "Place order") {
    Write-Host "  $($step.PadRight(24))" -NoNewline; Write-Host "PASSED" -ForegroundColor Green
}
Write-Host "  $('Track order'.PadRight(24))" -NoNewline
if ($finalStatus -eq "DELIVERED") {
    Write-Host "PASSED" -ForegroundColor Green
} elseif ($finalStatus) {
    Write-Host "NOT DELIVERED (last status $finalStatus)" -ForegroundColor Yellow
} else {
    Write-Host "SKIPPED" -ForegroundColor Yellow
}

Write-Host "`nNext steps:" -ForegroundColor Yellow
Write-Host "  - Test via web browser: http://localhost:3000" -ForegroundColor Cyan
Write-Host "  - View API docs: http://127.0.0.1:8000/docs" -ForegroundColor Cyan
Write-Host "  - Run full evaluation: cd genie; npm run eval" -ForegroundColor Cyan
Write-Host "  - Check order history via API" -ForegroundColor Cyan

Write-Host "`n===============================================================`n" -ForegroundColor Cyan
