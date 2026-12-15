# Recreates the lab from scratch: removes containers and volumes of the aurora-lab project and starts it again.
Set-Location (Join-Path $PSScriptRoot '..')
docker compose -p aurora-lab down -v --remove-orphans
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
docker compose -p aurora-lab up -d --build --wait
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host 'Laboratorio Aurora pronto em http://127.0.0.1:8088'
