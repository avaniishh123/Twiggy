# Day 1 Validation Script
# Quick check to verify all Day 1 components are working

. .\load_env.ps1

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  DAY 1 VALIDATION CHECK" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

$allPassed = $true

# 1. Check server
Write-Host "1. Checking server..." -ForegroundColor Yellow
try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:8000/docs" -UseBasicParsing -TimeoutSec 5
    Write-Host "   [PASS] Server is running at http://127.0.0.1:8000" -ForegroundColor Green
} catch {
    Write-Host "   [FAIL] Server is not running" -ForegroundColor Red
    Write-Host "   Action: Run .\start.ps1 in another terminal" -ForegroundColor Yellow
    $allPassed = $false
}

Write-Host ""

# 2. Check database connection
Write-Host "2. Checking database connection..." -ForegroundColor Yellow
try {
    $dbCheck = python -c "from sqlalchemy import create_engine; from app.config import get_settings; engine = create_engine(get_settings().database_url); conn = engine.connect(); conn.close(); print('OK')" 2>&1
    if ($dbCheck -match "OK") {
        Write-Host "   [PASS] Database connection successful" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] Database connection failed" -ForegroundColor Red
        $allPassed = $false
    }
} catch {
    Write-Host "   [FAIL] Database connection error" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""

# 3. Check data
Write-Host "3. Checking seeded data..." -ForegroundColor Yellow
$dataCheck = python scripts/check_data.py

$counts = $dataCheck -split ','
$restaurantCount = [int]$counts[0]
$dishCount = [int]$counts[1]
$hoursCount = [int]$counts[2]

if ($restaurantCount -eq 120) {
    Write-Host "   [PASS] Restaurants: $restaurantCount / 120" -ForegroundColor Green
} else {
    Write-Host "   [FAIL] Restaurants: $restaurantCount / 120" -ForegroundColor Red
    $allPassed = $false
}

if ($dishCount -eq 3000) {
    Write-Host "   [PASS] Dishes: $dishCount / 3000" -ForegroundColor Green
} else {
    Write-Host "   [FAIL] Dishes: $dishCount / 3000" -ForegroundColor Red
    $allPassed = $false
}

if ($hoursCount -eq 840) {
    Write-Host "   [PASS] Opening hours: $hoursCount / 840" -ForegroundColor Green
} else {
    Write-Host "   [FAIL] Opening hours: $hoursCount / 840" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""

# 4. Run tests
Write-Host "4. Running test suite..." -ForegroundColor Yellow
Write-Host "   (This may take ~30 seconds)" -ForegroundColor Gray

$testOutput = pytest -q --tb=no 2>&1
$testPassed = $LASTEXITCODE -eq 0

if ($testPassed) {
    # Extract pass count from output
    $passLine = $testOutput | Select-String "(\d+) passed"
    if ($passLine) {
        Write-Host "   [PASS] All tests passed: $($passLine.Matches[0].Groups[1].Value) tests" -ForegroundColor Green
    } else {
        Write-Host "   [PASS] Tests completed successfully" -ForegroundColor Green
    }
} else {
    Write-Host "   [FAIL] Some tests failed" -ForegroundColor Red
    Write-Host "   Action: Run 'pytest -v' to see details" -ForegroundColor Yellow
    $allPassed = $false
}

Write-Host ""

# 5. Check for prompt injections (security check)
Write-Host "5. Checking security (prompt injections)..." -ForegroundColor Yellow
$injectionCount = python -c "from sqlalchemy import create_engine, text; from app.config import get_settings; engine = create_engine(get_settings().database_url); conn = engine.connect(); result = conn.execute(text(\"\"\"SELECT COUNT(*) FROM restaurants WHERE description LIKE '%%Ignore%%'\"\"\")).scalar(); print(result); conn.close()"

if ([int]$injectionCount -eq 8) {
    Write-Host "   [PASS] Found $injectionCount prompt injections (expected 8, handled safely)" -ForegroundColor Green
} else {
    Write-Host "   [WARN] Found $injectionCount prompt injections (expected 8)" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan

if ($allPassed) {
    Write-Host "  [PASS] DAY 1 FULLY OPERATIONAL" -ForegroundColor Green
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "All systems working correctly!" -ForegroundColor Green
    Write-Host "API Documentation: http://127.0.0.1:8000/docs" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Ready to proceed with Day 2 (MCP Server)!" -ForegroundColor Green
} else {
    Write-Host "  [FAIL] SOME CHECKS FAILED" -ForegroundColor Red
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Please resolve the issues above before continuing." -ForegroundColor Yellow
    Write-Host "See TEST_DAY1.md for detailed troubleshooting." -ForegroundColor Yellow
}

Write-Host ""
