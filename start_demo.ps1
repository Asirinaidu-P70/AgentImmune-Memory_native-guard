<#
  Starts the offline-safe AgentImmune demo on the first available localhost
  port at or above 8080. No firewall rule or elevated permission is required.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = $PSScriptRoot
$env:DEMO_REPLAY = "1"

function Test-LoopbackPortAvailable {
  param([int]$Port)

  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
  try {
    $listener.Start()
    return $true
  }
  catch [System.Net.Sockets.SocketException] {
    return $false
  }
  finally {
    $listener.Stop()
  }
}

$port = 8080
while (-not (Test-LoopbackPortAvailable -Port $port)) {
  Write-Host "Port $port is unavailable; trying $($port + 1)…" -ForegroundColor Yellow
  $port++
}

$url = "http://127.0.0.1:$port"
Write-Host "Starting AgentImmune replay demo at $url" -ForegroundColor Cyan

$server = Start-Process -FilePath "python" `
  -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$port") `
  -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru

$deadline = (Get-Date).AddSeconds(15)
$ready = $false
while ((Get-Date) -lt $deadline) {
  try {
    $response = Invoke-WebRequest -Uri "$url/" -UseBasicParsing -TimeoutSec 2
    if ($response.StatusCode -eq 200) { $ready = $true; break }
  }
  catch {
    Start-Sleep -Milliseconds 300
  }
}

if (-not $ready) {
  if (-not $server.HasExited) { Stop-Process -Id $server.Id -Force }
  throw "AgentImmune did not become ready at $url."
}

Write-Host "AgentImmune is ready: $url" -ForegroundColor Green
Start-Process $url
