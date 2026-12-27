# Load Twiggy environment variables from .env file
# This ensures Twiggy's settings override any system-wide DATABASE_URL
# Usage: . .\load_env.ps1  (note the dot space at the start)

$envFile = Join-Path $PSScriptRoot ".env"

if (-not (Test-Path $envFile)) {
    Write-Host "ERROR: .env file not found at $envFile" -ForegroundColor Red
    exit 1
}

Write-Host "Loading Twiggy environment from .env..." -ForegroundColor Yellow

Get-Content $envFile | ForEach-Object {
    if ($_ -match '^\s*([^#][^=]*)\s*=\s*(.*)$') {
        $name = $matches[1].Trim()
        $value = $matches[2].Trim()
        
        # Remove quotes if present
        $value = $value -replace '^[''"]|[''"]$'
        
        Set-Item -Path "Env:$name" -Value $value
        Write-Host "  Set $name" -ForegroundColor Gray
    }
}

Write-Host "Twiggy environment loaded." -ForegroundColor Green
# The password stays out of the terminal, so that a screenshot or a pasted log is safe to share.
Write-Host "DATABASE_URL is now: $($env:DATABASE_URL -replace '(://[^:/]+:).*@', '$1***@')" -ForegroundColor Cyan
