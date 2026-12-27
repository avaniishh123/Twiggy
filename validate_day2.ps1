# Day 2 MCP Server Validation Script
# Comprehensive test of all MCP server requirements

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  DAY 2 MCP SERVER VALIDATION" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

$allPassed = $true
$baseUrl = "http://127.0.0.1:3333"

# The MCP server answers as an event stream, with the JSON on a "data:" line.
function Invoke-Mcp([string]$Method, $Params = @{}) {
    $body = @{ jsonrpc = "2.0"; id = 1; method = $Method; params = $Params } | ConvertTo-Json -Depth 10
    $response = Invoke-WebRequest -Uri "$baseUrl/mcp" -Method Post -Body $body -ContentType "application/json" `
        -Headers @{"Authorization" = "Bearer $testToken"; "Accept" = "application/json, text/event-stream"} `
        -UseBasicParsing -ErrorAction Stop
    $data = $response.Content -split "`r?`n" | Where-Object { $_ -like "data:*" } | Select-Object -Last 1
    if (-not $data) { throw "The MCP server sent no result" }
    $data.Substring(5) | ConvertFrom-Json
}

# 1. Check MCP server is running
Write-Host "1. Checking MCP server health..." -ForegroundColor Yellow
try {
    $health = Invoke-RestMethod -Uri "$baseUrl/health" -UseBasicParsing
    if ($health.status -eq "ok") {
        Write-Host "   [PASS] MCP server running and healthy" -ForegroundColor Green
    } elseif ($health.status -eq "commerce_api_unreachable") {
        Write-Host "   [WARN] MCP server running but Commerce API not reachable" -ForegroundColor Yellow
        Write-Host "   Action: Start Commerce API with .\start.ps1" -ForegroundColor Yellow
        $allPassed = $false
    } else {
        Write-Host "   [FAIL] Unexpected health status: $($health.status)" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Write-Host "   [FAIL] MCP server not responding" -ForegroundColor Red
    Write-Host "   Action: Run 'cd mcp-server; npm start' in another terminal" -ForegroundColor Yellow
    $allPassed = $false
    exit 1
}

Write-Host ""

# 2. Test eval token endpoint
Write-Host "2. Testing /api/eval/token endpoint..." -ForegroundColor Yellow
try {
    $body = @{
        diet = "veg"
        allergens = @("peanuts")
        city = "Bangalore"
        budget = 500
    } | ConvertTo-Json

    $tokenResponse = Invoke-RestMethod -Uri "$baseUrl/api/eval/token" `
        -Method Post `
        -Body $body `
        -ContentType "application/json"
    
    if ($tokenResponse.token) {
        Write-Host "   [PASS] Token generated successfully" -ForegroundColor Green
        $testToken = $tokenResponse.token
    } else {
        Write-Host "   [FAIL] No token in response" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Write-Host "   [FAIL] Token endpoint failed: $_" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""

# 3. Test MCP endpoint authentication
Write-Host "3. Testing MCP authentication..." -ForegroundColor Yellow
try {
    # Test without token (should fail)
    try {
        $response = Invoke-RestMethod -Uri "$baseUrl/mcp" `
            -Method Post `
            -Body '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' `
            -ContentType "application/json" `
            -ErrorAction Stop
        Write-Host "   [FAIL] MCP accepted request without token" -ForegroundColor Red
        $allPassed = $false
    } catch {
        if ($_.Exception.Response.StatusCode -eq 401) {
            Write-Host "   [PASS] Correctly rejects requests without token" -ForegroundColor Green
        } else {
            Write-Host "   [WARN] Unexpected error code: $($_.Exception.Response.StatusCode)" -ForegroundColor Yellow
        }
    }

    # Test with valid token
    $listTools = Invoke-Mcp "tools/list"
    
    if ($listTools.result.tools) {
        $toolCount = $listTools.result.tools.Count
        Write-Host "   [PASS] Authenticated request succeeded, $toolCount tools available" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] No tools in response" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Write-Host "   [FAIL] MCP authentication test failed: $_" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""

# 4. Verify all 8 required tools exist
Write-Host "4. Verifying 8 required MCP tools..." -ForegroundColor Yellow
$requiredTools = @(
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order"
)

try {
    $tools = $listTools.result.tools
    $toolNames = $tools | ForEach-Object { $_.name }
    
    $allToolsPresent = $true
    foreach ($tool in $requiredTools) {
        if ($toolNames -contains $tool) {
            Write-Host "   [OK] $tool" -ForegroundColor Gray
        } else {
            Write-Host "   [MISSING] $tool" -ForegroundColor Red
            $allToolsPresent = $false
        }
    }
    
    if ($allToolsPresent) {
        Write-Host "   [PASS] All 8 required tools present" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] Some tools missing" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Write-Host "   [FAIL] Could not verify tools: $_" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""

# 5. Run automated test suite
Write-Host "5. Running automated test suite..." -ForegroundColor Yellow
Write-Host "   (This takes about 30 seconds)" -ForegroundColor Gray

try {
    Push-Location mcp-server
    $testOutput = npm test 2>&1 | Out-String
    Pop-Location
    
    if ($LASTEXITCODE -eq 0 -and $testOutput -match "Tests\s+(\d+) passed") {
        $passCount = $Matches[1]
        Write-Host "   [PASS] All tests passed: $passCount tests" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] Tests did not complete successfully" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Pop-Location
    Write-Host "   [FAIL] Test suite failed: $_" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""

# 6. Test confirmation flow (critical security requirement)
Write-Host "6. Testing confirmation flow security..." -ForegroundColor Yellow
try {
    # An invented confirmation id must be refused, and for exactly that reason
    $placeResult = Invoke-Mcp "tools/call" @{
        name = "place_order"; arguments = @{ confirmation_id = "invalid-id-12345" }
    }
    if ($placeResult.result.isError -and $placeResult.result.content[0].text -match "INVALID_CONFIRMATION_ID") {
        Write-Host "   [PASS] Correctly rejects invalid confirmation_id" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] Expected INVALID_CONFIRMATION_ID, got: $($placeResult | ConvertTo-Json -Depth 5 -Compress)" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Write-Host "   [FAIL] Could not test the confirmation flow: $_" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""

# 7. Check documentation
Write-Host "7. Checking documentation..." -ForegroundColor Yellow
$docFiles = @("README.md", "ARCHITECTURE.md")
$docsPresent = $true

foreach ($doc in $docFiles) {
    if (Test-Path $doc) {
        $content = Get-Content $doc -Raw
        if ($content.Length -gt 1000) {
            Write-Host "   [OK] $doc exists and is comprehensive" -ForegroundColor Gray
        } else {
            Write-Host "   [WARN] $doc exists but seems short" -ForegroundColor Yellow
        }
    } else {
        Write-Host "   [MISSING] $doc" -ForegroundColor Red
        $docsPresent = $false
    }
}

if ($docsPresent) {
    Write-Host "   [PASS] Documentation present" -ForegroundColor Green
} else {
    Write-Host "   [FAIL] Some documentation missing" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""

# 8. Check TypeScript compilation
Write-Host "8. Checking TypeScript compilation..." -ForegroundColor Yellow
try {
    Push-Location mcp-server
    $typecheck = npm run typecheck 2>&1 | Out-String
    Pop-Location
    
    if ($LASTEXITCODE -eq 0) {
        Write-Host "   [PASS] TypeScript compiles without errors" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] TypeScript compilation errors" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Pop-Location
    Write-Host "   [WARN] Could not run typecheck" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan

if ($allPassed) {
    Write-Host "  [PASS] DAY 2 FULLY OPERATIONAL" -ForegroundColor Green
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "MCP Server Status:" -ForegroundColor Green
    Write-Host "  - $passCount tests passing" -ForegroundColor White
    Write-Host "  - 8 MCP tools exposed" -ForegroundColor White
    Write-Host "  - Authentication working" -ForegroundColor White
    Write-Host "  - Confirmation flow secured" -ForegroundColor White
    Write-Host "  - Documentation complete" -ForegroundColor White
    Write-Host ""
    Write-Host "MCP Server: http://127.0.0.1:3333/mcp" -ForegroundColor Cyan
    Write-Host "Get test token: http://127.0.0.1:3333/api/eval/token" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Ready to proceed with Day 3 (Genie Web App)!" -ForegroundColor Green
} else {
    Write-Host "  [FAIL] SOME CHECKS FAILED" -ForegroundColor Red
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Please resolve the issues above before continuing." -ForegroundColor Yellow
    Write-Host "See HOW_TO_TEST_DAY2.md for detailed troubleshooting." -ForegroundColor Yellow
}

Write-Host ""
if (-not $allPassed) { exit 1 }
