# Fase 5b: API de dashboard/metricas/alertas + ventanas de mantenimiento.
param([string]$RunId = (Get-Date -Format "yyyyMMddHHmmss"))
. "$PSScriptRoot\..\api-helpers.ps1"
$BE = 'C:\Users\Usuario\Desktop\ServerHub\backend'
$envLines = Get-Content "$BE\.env"
$env:PGPASSWORD = (($envLines | Where-Object { $_ -match '^DB_PASSWORD=' } | Select-Object -First 1) -split '=',2)[1]
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
function Exec-Sql([string]$sql) { & $psql -h localhost -p 5432 -U postgres -d serverhub -t -A -c $sql 2>&1 }
function Run-Job([string]$fn) { & node -e "require('./src/services/alert.service').$fn().then(r=>{console.log(JSON.stringify(r));process.exit(0)}).catch(e=>{console.error(e.message);process.exit(1)})" 2>&1 }

$results = @()
function Add-Result([string]$id, [string]$desc, [bool]$ok, [string]$detail) {
    $script:results += [pscustomobject]@{ ID=$id; Caso=$desc; OK=$ok; Detalle=$detail }
    "[$(if($ok){'PASS'}else{'FAIL'})] $id  $desc  -> $detail"
}

$null = Connect-ServerHub -Email "vm.ubuntu.20261113231104@serverhub.test" -Password "VmUbuntu2026!"

# F5-01 dashboard
$r = Invoke-Api -Path "/api/dashboard"
$d = $r.Json.dashboard
Add-Result "F5-01" "Dashboard" ($r.Status -eq 200 -and $d.totalServers -eq 1 -and $d.onlineServers -eq 1) "total=$($d.totalServers) online=$($d.onlineServers) cpu=$($d.avgCpu) ram=$($d.avgRam) disk=$($d.avgDisk)"

# F5-02 latest
$r = Invoke-Api -Path "/api/server/25/latest"
$m = $r.Json.data.metrics
Add-Result "F5-02" "Ultima metrica" ($r.Status -eq 200 -and $m.cpu_usage -and $r.Json.data.connectionStatus -eq "online") "cpu=$($m.cpu_usage) ram=$($m.ram_usage) disk=$($m.disk_usage)"

# F5-03 metricas historicas
$r = Invoke-Api -Path "/api/server/25/metrics?limit=5"
$rows = @($r.Json.metrics)
$ord = $true
for ($i=1; $i -lt $rows.Count; $i++) { if ([datetime]$rows[$i-1].created_at -lt [datetime]$rows[$i].created_at) { $ord = $false } }
Add-Result "F5-03" "Metricas (limite y orden)" ($r.Status -eq 200 -and $rows.Count -le 5 -and $ord) "n=$($rows.Count) descendente=$ord"

# F5-13 alertas y activas
$r = Invoke-Api -Path "/api/alerts?limit=3"
$n = @($r.Json.alerts).Count
Add-Result "F5-13a" "GET /api/alerts" ($r.Status -eq 200 -and $n -le 3) "n=$n nextCursor=$([bool]$r.Json.nextCursor)"
$r = Invoke-Api -Path "/api/alerts/active?limit=3"
Add-Result "F5-13b" "GET /api/alerts/active" ($r.Status -eq 200) "n=$(@($r.Json.alerts).Count)"

# F5-11 ventana de mantenimiento activa suprime alertas
$now = (Get-Date).ToUniversalTime()
$starts = $now.AddMinutes(-5).ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
$ends = $now.AddMinutes(15).ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
$r = Invoke-Api -Method Post -Path "/api/server/25/maintenance-windows" -Body @{ startsAt=$starts; endsAt=$ends; reason="E2E mantenimiento" }
$winId = $r.Json.window.id
Add-Result "F5-11a" "Crear ventana de mantenimiento" ($r.Status -eq 201 -and $winId) "id=$winId $starts -> $ends"
Exec-Sql "UPDATE servers SET cpu_threshold=1,ram_threshold=1,disk_threshold=1 WHERE id=25" | Out-Null
$j = Run-Job "evaluateMetricAlerts"
Add-Result "F5-11b" "Alertas suprimidas en mantenimiento" ($j -match '"created":0') "job=$j"

# F5-12 borrar ventana -> vuelven a generarse
$r = Invoke-Api -Method Delete -Path "/api/server/25/maintenance-windows/$winId"
Add-Result "F5-12a" "Borrar ventana" ($r.Status -eq 200) "id=$winId"
$j = Run-Job "evaluateMetricAlerts"
Add-Result "F5-12b" "Alertas vuelven tras borrar ventana" ($j -match '"created":3') "job=$j"
Exec-Sql "UPDATE servers SET cpu_threshold=90,ram_threshold=90,disk_threshold=90 WHERE id=25" | Out-Null
$j = Run-Job "evaluateMetricAlerts"
Add-Result "F5-12c" "Restaurar umbrales y resolver" ($j -match '"resolved":3') "job=$j"
$r = Invoke-Api -Path "/api/server/25/maintenance-windows"
Add-Result "F5-12d" "Listado de ventanas vacio" ($r.Status -eq 200 -and @($r.Json.windows).Count -eq 0) "n=$(@($r.Json.windows).Count)"

"`n===== RESUMEN FASE 5b ====="
$results | Format-Table -AutoSize | Out-String -Width 220
"TOTAL=$($results.Count) FAIL=$(($results | Where-Object { -not $_.OK }).Count)"
$results | ConvertTo-Json -Depth 4 | Set-Content "$PSScriptRoot\fase5b-resultados.json" -Encoding UTF8
