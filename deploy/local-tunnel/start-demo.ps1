# Starts Bizly on this PC and publishes it through a Cloudflare quick tunnel (free, no account).
# Usage, from the repo root:
#   powershell -ExecutionPolicy Bypass -File deploy\local-tunnel\start-demo.ps1
# Stop: Ctrl+C here ends the tunnel; close the "Bizly API" and "Bizly web" windows to stop the rest.
param(
    [int]$WebPort = 3100,   # not 3000, so it never clashes with "next dev"
    [switch]$NoTunnel       # start API + web only (to test locally)
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$apiDir = Join-Path $root "bizly-api"
$webDir = Join-Path $root "bizly-frontend"

function Test-Port([int]$port) {
    [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
}

function Wait-Port([int]$port, [int]$seconds, [string]$what) {
    for ($i = 0; $i -lt $seconds; $i++) {
        if (Test-Port $port) { return }
        Start-Sleep -Seconds 1
    }
    throw "$what did not start on port $port after $seconds s. Look at its window."
}

function Find-Cloudflared {
    $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($p in @("$env:ProgramFiles\cloudflared\cloudflared.exe", "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
                     "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe")) {
        if (Test-Path $p) { return $p }
    }
    return $null
}

# 1. cloudflared
$cloudflared = $null
if (-not $NoTunnel) {
    $cloudflared = Find-Cloudflared
    if (-not $cloudflared) {
        Write-Host "==> Instalando o cloudflared (winget)..." -ForegroundColor Cyan
        winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
        $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
        $cloudflared = Find-Cloudflared
        if (-not $cloudflared) { throw "cloudflared nao encontrado depois da instalacao. Feche e abra o PowerShell e rode de novo." }
    }
}

# 2. API (Go + embedded Postgres, using bizly-api\.env)
if (-not (Test-Path (Join-Path $apiDir ".env"))) {
    throw "Falta bizly-api\.env. Copie bizly-api\.env.example para .env e preencha as senhas."
}
if (Test-Port 8080) {
    Write-Host "==> API ja esta rodando na porta 8080, vou usar ela." -ForegroundColor Yellow
} else {
    Write-Host "==> Subindo a API (janela 'Bizly API')..." -ForegroundColor Cyan
    Start-Process powershell -WorkingDirectory $apiDir -ArgumentList @(
        "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle = 'Bizly API'; go run ./cmd/api")
    # first run downloads Go modules and the Postgres binaries
    Wait-Port 8080 300 "A API"
}

# 3. Frontend: production build (next dev blocks access from other addresses)
if (Test-Port $WebPort) { throw "A porta $WebPort ja esta em uso. Rode com -WebPort 3200, por exemplo." }
Write-Host "==> Compilando o frontend (1 a 2 minutos)..." -ForegroundColor Cyan
Push-Location $webDir
try {
    if (-not (Test-Path "node_modules")) { npm ci --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw "npm ci falhou" } }
    $env:NEXT_TELEMETRY_DISABLED = "1"
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "next build falhou (veja o erro acima)" }
} finally {
    Pop-Location
}
Write-Host "==> Subindo o site na porta $WebPort (janela 'Bizly web')..." -ForegroundColor Cyan
Start-Process powershell -WorkingDirectory $webDir -ArgumentList @(
    "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle = 'Bizly web'; npx next start -p $WebPort -H 127.0.0.1")
Wait-Port $WebPort 60 "O site"
Write-Host "    Local: http://localhost:$WebPort" -ForegroundColor Green

if ($NoTunnel) { return }

# 4. Public HTTPS address. The URL shows up in the lines below (https://....trycloudflare.com).
Write-Host ""
Write-Host "==> Abrindo o tunel. Procure a linha com https://...trycloudflare.com logo abaixo." -ForegroundColor Cyan
Write-Host "    Esse e o link para mandar. Ctrl+C aqui fecha o tunel." -ForegroundColor Cyan
Write-Host ""
& $cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$WebPort"
