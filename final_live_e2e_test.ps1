#!/usr/bin/env pwsh
# Final Live End-to-End Test for Twiggy Project
# Tests complete flow with authentication. Exits with 1 when any test fails.

Write-Host "===============================================================" -ForegroundColor Cyan
Write-Host "     TWIGGY PROJECT - AUTHENTICATED E2E TEST SUITE          " -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

$ErrorActionPreference = "Stop"
$api = "http://127.0.0.1:8000/api"
$mcpUri = "http://127.0.0.1:3333/mcp"
$testsPassed = 0
$testsFailed = 0
$authToken = $null

function Write-Phase([string]$Title) {
    Write-Host "`n===============================================================" -ForegroundColor Cyan
    Write-Host $Title -ForegroundColor Cyan
    Write-Host "===============================================================" -ForegroundColor Cyan
}

# Runs one test. It fails when the block throws, otherwise the block's result is returned.
function Test-Step([string]$Name, [scriptblock]$Test) {
    Write-Host "`nTesting: $Name" -ForegroundColor Yellow
    try {
        $result = & $Test
        Write-Host "  PASSED" -ForegroundColor Green
        $script:testsPassed++
        return $result
    } catch {
        $apiError = Get-ApiError $_
        $reason = if ($apiError) { "$($apiError.message) [$($apiError.code)]" } else { $_.Exception.Message }
        Write-Host "  FAILED: $reason" -ForegroundColor Red
        $script:testsFailed++
    }
}

function Assert-True($Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Invoke-Api([string]$Method, [string]$Path, $Body) {
    $request = @{
        Uri = "$api$Path"; Method = $Method; TimeoutSec = 10
        Headers = @{"Authorization" = "Bearer $authToken"}
    }
    if ($null -ne $Body) {
        $request.Body = $Body | ConvertTo-Json
        $request.ContentType = "application/json"
    }
    Invoke-RestMethod @request
}

# The API explains every refusal as {"error": {"code", "message", "details"}}.
function Get-ApiError($ErrorRecord) {
    $text = $null
    try {
        # Windows PowerShell: read the response again
        $stream = $ErrorRecord.Exception.Response.GetResponseStream()
        $stream.Position = 0
        $text = (New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)).ReadToEnd()
    } catch { }
    if (-not $text -and $ErrorRecord.ErrorDetails) { $text = $ErrorRecord.ErrorDetails.Message }
    try { ($text | ConvertFrom-Json).error } catch { $null }
}

# Passes only when the API refuses for the expected reason, not for just any error.
function Assert-Refused([string]$Code, [scriptblock]$Request) {
    $refusal = $null
    try { $null = & $Request } catch {
        $refusal = Get-ApiError $_
        if (-not $refusal) { throw }
    }
    Assert-True $refusal "The API accepted a request it should refuse"
    Assert-True ($refusal.code -eq $Code) "Expected $Code but got $($refusal.code)"
}

# The MCP server answers as an event stream, with the JSON on a "data:" line.
function Invoke-McpTool([string]$Name, $Arguments = @{}) {
    $body = @{
        jsonrpc = "2.0"; id = 1; method = "tools/call"
        params = @{ name = $Name; arguments = $Arguments }
    } | ConvertTo-Json -Depth 10
    $response = Invoke-WebRequest -Uri $mcpUri -Method POST -Body $body -ContentType "application/json" `
        -Headers @{"Authorization" = "Bearer $authToken"; "Accept" = "application/json, text/event-stream"} `
        -TimeoutSec 10 -UseBasicParsing
    $data = $response.Content -split "`r?`n" | Where-Object { $_ -like "data:*" } | Select-Object -Last 1
    Assert-True $data "The MCP server sent no result"
    $reply = $data.Substring(5) | ConvertFrom-Json
    if ($reply.error) { throw "MCP error: $($reply.error.message)" }
    if ($reply.result.isError) { throw "MCP tool error: $($reply.result.content[0].text)" }
    $reply.result.structuredContent
}

Write-Phase "PHASE 0: Authentication Setup"

$authToken = Test-Step "Get evaluation token (veg user in Mumbai)" {
    (Invoke-Api POST "/eval/token" @{ diet = "veg"; city = "Mumbai" }).token
}
if (-not $authToken) {
    Write-Host "`nCannot continue without authentication. Exiting." -ForegroundColor Red
    exit 1
}

Write-Phase "PHASE 1: Service Health Checks"

$null = Test-Step "Commerce API Health" { Invoke-RestMethod "http://127.0.0.1:8000/health" -TimeoutSec 10 }
$null = Test-Step "MCP Server Health" { Invoke-RestMethod "http://127.0.0.1:3333/health" -TimeoutSec 10 }

Write-Phase "PHASE 2: Commerce API - Restaurant Data"

$restaurant = Test-Step "Search open restaurants" {
    $found = Invoke-Api GET "/restaurants?city=Mumbai&diet=veg&open_now=true&page_size=5"
    Assert-True ($found.items.Count -gt 0) "No restaurant in Mumbai is open right now, try again later"
    Write-Host "  Found $($found.total) restaurants, using $($found.items[0].name)" -ForegroundColor Gray
    $found.items[0]
}
if (-not $restaurant) {
    Write-Host "`nCannot continue without a restaurant. Exiting." -ForegroundColor Red
    exit 1
}

$null = Test-Step "Get Restaurant Details" {
    $details = Invoke-Api GET "/restaurants/$($restaurant.id)"
    Assert-True ($details.id -eq $restaurant.id) "Got a different restaurant"
}

$dish = Test-Step "Get Restaurant Menu (veg only)" {
    $menu = Invoke-Api GET "/restaurants/$($restaurant.id)/dishes?diet=veg&page_size=100"
    Assert-True ($menu.items.Count -gt 0) "The menu is empty"
    Assert-True (-not ($menu.items | Where-Object { $_.food_type -ne "veg" })) "The veg menu has a dish that is not veg"
    Write-Host "  $($menu.total) veg dishes, using $($menu.items[0].name) - Rs.$($menu.items[0].price)" -ForegroundColor Gray
    $menu.items[0]
}
if (-not $dish) {
    Write-Host "`nCannot continue without a dish. Exiting." -ForegroundColor Red
    exit 1
}

Write-Phase "PHASE 3: Cart Management via Commerce API"

$null = Test-Step "New user starts with an empty cart" {
    Assert-True ((Invoke-Api GET "/cart").items.Count -eq 0) "The cart is not empty"
}

$null = Test-Step "Add Item to Cart" {
    Invoke-Api POST "/cart/items" @{ dish_id = $dish.id; quantity = 2 }
}

$null = Test-Step "Get Updated Cart" {
    $cart = Invoke-Api GET "/cart"
    Assert-True ($cart.items.Count -eq 1 -and $cart.items[0].quantity -eq 2) "The cart does not have 2 x the dish"
    Assert-True ($cart.subtotal -eq 2 * $dish.price) "The subtotal is Rs.$($cart.subtotal), expected Rs.$(2 * $dish.price)"
    Write-Host "  2 x $($cart.items[0].name), total Rs.$($cart.total)" -ForegroundColor Gray
}

Write-Phase "PHASE 4: MCP Server - Tool Execution"

$null = Test-Step "MCP Tool: search_restaurants" {
    $found = Invoke-McpTool "search_restaurants" @{ limit = 3 }
    Assert-True ($found.restaurants.Count -gt 0) "No restaurants found"
    Assert-True ($found.applied_filters.diet -eq "veg") "The user's veg diet was not applied"
}

$null = Test-Step "MCP Tool: get_menu" {
    $menu = Invoke-McpTool "get_menu" @{ restaurant_id = $restaurant.id }
    Assert-True ($menu.dishes.Count -gt 0) "The menu is empty"
    Assert-True (-not ($menu.dishes | Where-Object { $_.dietary_classification -ne "veg" })) "The menu has a dish that is not veg"
}

$null = Test-Step "MCP Tool: view_cart (same cart as the API)" {
    $cart = Invoke-McpTool "view_cart"
    Assert-True ($cart.items.Count -eq 1 -and $cart.items[0].dish_id -eq $dish.id) "The cart differs from the API's cart"
}

Write-Phase "PHASE 5: Order Preview and Confirmation Flow"

$preview = Test-Step "Order Preview" {
    $result = Invoke-Api POST "/orders/preview"
    Assert-True $result.confirmation_id "No confirmation id"
    Write-Host "  Total: Rs.$($result.total), confirmation id received" -ForegroundColor Gray
    $result
}

if ($preview) {
    $order = Test-Step "Complete Order" {
        $body = @{ confirmation_id = $preview.confirmation_id }
        try {
            $result = Invoke-Api POST "/orders" $body
        } catch {
            # Above a set amount the API always refuses the first try and asks for a second yes.
            $apiError = Get-ApiError $_
            if ($apiError.code -ne "ADDITIONAL_CONFIRMATION_REQUIRED") { throw }
            $body.additional_confirmation_id = $apiError.details.additional_confirmation_id
            $result = Invoke-Api POST "/orders" $body
        }
        Assert-True ($result.status -eq "PLACED") "The order status is $($result.status)"
        Write-Host "  Order ID: $($result.id)" -ForegroundColor Gray
        $result
    }
}

if ($order) {
    $null = Test-Step "Get Order History" {
        $history = Invoke-Api GET "/orders"
        Assert-True ($history.items.id -contains $order.id) "The new order is not in the history"
    }

    $null = Test-Step "Security - A confirmation id works only once" {
        Assert-Refused "CONFIRMATION_ALREADY_USED" {
            Invoke-Api POST "/orders" @{ confirmation_id = $preview.confirmation_id }
        }
    }
}

Write-Phase "PHASE 6: Safety and Guardrails"

$null = Test-Step "Security - Invalid confirmation id is refused" {
    Assert-Refused "INVALID_CONFIRMATION_ID" {
        Invoke-Api POST "/orders" @{ confirmation_id = "invalid-id-12345" }
    }
}

$null = Test-Step "Dietary Restrictions - veg user cannot add a non-veg dish" {
    $others = Invoke-Api GET "/restaurants?city=Mumbai&open_now=true&page_size=100"
    $nonVeg = $null
    foreach ($r in $others.items) {
        $menu = Invoke-Api GET "/restaurants/$($r.id)/dishes?page_size=100"
        $nonVeg = $menu.items | Where-Object { $_.food_type -eq "nonveg" } | Select-Object -First 1
        if ($nonVeg) { break }
    }
    Assert-True $nonVeg "Found no non-veg dish to test with"
    Write-Host "  Trying to add $($nonVeg.name)" -ForegroundColor Gray
    Assert-Refused "DIETARY_RESTRICTION" {
        Invoke-Api POST "/cart/items" @{ dish_id = $nonVeg.id; quantity = 1 }
    }
}

Write-Host "`n===============================================================" -ForegroundColor Cyan
Write-Host "                     TEST RESULTS                          " -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

Write-Host "`nTests Passed: " -NoNewline
Write-Host "$testsPassed" -ForegroundColor Green

Write-Host "Tests Failed: " -NoNewline
if ($testsFailed -eq 0) {
    Write-Host "$testsFailed" -ForegroundColor Green
} else {
    Write-Host "$testsFailed" -ForegroundColor Red
}

$total = $testsPassed + $testsFailed
if ($total -gt 0) {
    $successRate = [math]::Round(($testsPassed / $total) * 100, 2)
} else {
    $successRate = 0
}

Write-Host "`nSuccess Rate: " -NoNewline
if ($successRate -ge 95) {
    Write-Host "$successRate%" -ForegroundColor Green
} elseif ($successRate -ge 80) {
    Write-Host "$successRate%" -ForegroundColor Yellow
} else {
    Write-Host "$successRate%" -ForegroundColor Red
}

Write-Host "`nTotal Tests: $total" -ForegroundColor Cyan

if ($testsFailed -eq 0) {
    Write-Host "`n SUCCESS - All systems operational!" -ForegroundColor Green
    Write-Host "  - Commerce API working correctly" -ForegroundColor Green
    Write-Host "  - MCP Server working correctly" -ForegroundColor Green
    Write-Host "  - Full order lifecycle functional" -ForegroundColor Green
    Write-Host "  - Security guardrails active" -ForegroundColor Green
} else {
    Write-Host "`n PARTIAL SUCCESS - Some tests failed" -ForegroundColor Yellow
    Write-Host "  Review output above for details" -ForegroundColor Yellow
}

Write-Host "`n===============================================================`n" -ForegroundColor Cyan

if ($testsFailed -gt 0) { exit 1 }
