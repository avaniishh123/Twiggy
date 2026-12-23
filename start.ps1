# Twiggy API Startup Script
# Clears conflicting environment variables and starts the server

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Starting Twiggy Commerce API" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Clear any conflicting DATABASE_URL environment variables
Write-Host "Clearing environment variables..." -ForegroundColor Yellow
Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
Remove-Item Env:\TEST_DATABASE_URL -ErrorAction SilentlyContinue

# Activate virtual environment
Write-Host "Activating virtual environment..." -ForegroundColor Yellow
& .venv\Scripts\Activate.ps1

Write-Host ""
Write-Host "Starting server..." -ForegroundColor Green
Write-Host "API Documentation: http://127.0.0.1:8000/docs" -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop the server" -ForegroundColor Gray
Write-Host ""

# Start the server
uvicorn app.main:app --reload
