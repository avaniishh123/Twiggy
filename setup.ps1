# Twiggy Project Setup Script
# Run this script to set up the entire project

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Twiggy Commerce API Setup" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check if .env exists
if (Test-Path ".env") {
    Write-Host "[OK] .env file already exists" -ForegroundColor Green
} else {
    Write-Host "Creating .env file..." -ForegroundColor Yellow
    Copy-Item ".env.example" ".env"
    
    # Generate JWT secret
    Write-Host "Generating JWT secret..." -ForegroundColor Yellow
    $jwtSecret = python -c "import secrets; print(secrets.token_urlsafe(48))"
    
    # Update .env with the JWT secret
    $envContent = Get-Content ".env" -Raw
    $envContent = $envContent -replace "JWT_SECRET=", "JWT_SECRET=$jwtSecret"
    Set-Content ".env" $envContent
    
    Write-Host "[OK] .env file created with JWT secret" -ForegroundColor Green
}

Write-Host ""

# Check if virtual environment exists
if (Test-Path ".venv") {
    Write-Host "[OK] Virtual environment already exists" -ForegroundColor Green
} else {
    Write-Host "Creating virtual environment..." -ForegroundColor Yellow
    python -m venv .venv
    Write-Host "[OK] Virtual environment created" -ForegroundColor Green
}

Write-Host ""

# Activate virtual environment and install dependencies
Write-Host "Activating virtual environment..." -ForegroundColor Yellow
& .venv\Scripts\Activate.ps1

Write-Host "Installing dependencies..." -ForegroundColor Yellow
pip install --quiet --upgrade pip
pip install --quiet -r requirements-dev.txt

if ($LASTEXITCODE -eq 0) {
    Write-Host "[OK] Dependencies installed" -ForegroundColor Green
} else {
    Write-Host "[FAIL] Failed to install dependencies" -ForegroundColor Red
    exit 1
}

Write-Host ""

# Check database connection
Write-Host "Checking database connection..." -ForegroundColor Yellow

# Create a temporary Python script for database check
$dbCheckScript = @"
import sys
try:
    from sqlalchemy import create_engine
    from dotenv import load_dotenv
    import os
    load_dotenv()
    engine = create_engine(os.getenv('DATABASE_URL'))
    with engine.connect() as conn:
        print('OK')
except Exception as e:
    print(f'ERROR: {e}')
    sys.exit(1)
"@

Set-Content -Path "temp_db_check.py" -Value $dbCheckScript
$dbCheck = python temp_db_check.py 2>&1
Remove-Item "temp_db_check.py" -ErrorAction SilentlyContinue

if ($dbCheck -match "OK") {
    Write-Host "Database connection successful" -ForegroundColor Green
} else {
    Write-Host "Database connection failed" -ForegroundColor Red
    Write-Host "Error: $dbCheck" -ForegroundColor Red
    Write-Host ""
    Write-Host "Please ensure PostgreSQL is running and databases are created:" -ForegroundColor Yellow
    Write-Host "  1. Run: psql -U postgres -f scripts/setup_local_pg.sql" -ForegroundColor Yellow
    Write-Host "  2. Enter your PostgreSQL password when prompted" -ForegroundColor Yellow
    Write-Host ""
    
    $response = Read-Host "Would you like to try creating the databases now? (y/n)"
    if ($response -eq "y" -or $response -eq "Y") {
        Write-Host ""
        Write-Host "Attempting to create databases..." -ForegroundColor Yellow
        psql -U postgres -f scripts/setup_local_pg.sql
        
        if ($LASTEXITCODE -eq 0) {
            Write-Host "Databases created successfully" -ForegroundColor Green
        } else {
            Write-Host "Failed to create databases. Please run manually:" -ForegroundColor Red
            Write-Host "  psql -U postgres -f scripts/setup_local_pg.sql" -ForegroundColor Yellow
            exit 1
        }
    } else {
        exit 1
    }
}

Write-Host ""

# Run migrations
Write-Host "Running database migrations..." -ForegroundColor Yellow
alembic upgrade head

if ($LASTEXITCODE -eq 0) {
    Write-Host "[OK] Migrations completed" -ForegroundColor Green
} else {
    Write-Host "[FAIL] Migrations failed" -ForegroundColor Red
    exit 1
}

Write-Host ""

# Seed database
Write-Host "Seeding database with restaurants and dishes..." -ForegroundColor Yellow
Write-Host "(This loads 120 restaurants and 3,000 dishes)" -ForegroundColor Gray
python -m scripts.seed

if ($LASTEXITCODE -eq 0) {
    Write-Host "[OK] Database seeded successfully" -ForegroundColor Green
} else {
    Write-Host "[FAIL] Seeding failed" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Setup Complete!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "To start the API server, run:" -ForegroundColor Yellow
Write-Host "  uvicorn app.main:app --reload" -ForegroundColor White
Write-Host ""
Write-Host "The API will be available at:" -ForegroundColor Yellow
Write-Host "  http://127.0.0.1:8000/docs" -ForegroundColor White
Write-Host ""
Write-Host "To run tests:" -ForegroundColor Yellow
Write-Host "  pytest" -ForegroundColor White
Write-Host ""
Write-Host "To run smoke tests (needs server running):" -ForegroundColor Yellow
Write-Host "  python -m scripts.smoke" -ForegroundColor White
Write-Host ""
