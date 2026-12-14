$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function New-QezekSecret {
    $bytes = New-Object byte[] 32
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($bytes) } finally { $random.Dispose() }
    return [Convert]::ToBase64String($bytes)
}
if (!(Test-Path -LiteralPath .env)) {
    $values = Get-Content -LiteralPath .env.example
    $values = $values -replace '^ADMIN_LOGIN=$','ADMIN_LOGIN=admin@example.test'
    foreach ($key in 'DB_PASSWORD','JWT_SECRET','ADMIN_PASSWORD') {
        $values = $values -replace "^$key=$", ("$key=" + (New-QezekSecret))
    }
    Set-Content -LiteralPath .env -Value $values -Encoding ascii
}
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed. Check Docker Desktop." }
Write-Host "Open http://localhost:8080/super.html and use ADMIN_LOGIN and ADMIN_PASSWORD from .env."
