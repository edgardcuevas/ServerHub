# Fase 3: servidores, claves de registro y sesion administrativa.
param([string]$RunId = (Get-Date -Format "yyyyMMddHHmmss"))
. "$PSScriptRoot\..\api-helpers.ps1"

$envLines = Get-Content 'C:\Users\Usuario\Desktop\ServerHub\backend\.env'
$env:PGPASSWORD = (($envLines | Where-Object { $_ -match '^DB_PASSWORD=' } | Select-Object -First 1) -split '=',2)[1]
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
function Exec-Sql([string]$sql) { & $psql -h localhost -p 5432 -U postgres -d serverhub -t -A -c $sql 2>&1 }

$results = @()
function Add-Result([string]$id, [string]$desc, [int]$status, [bool]$ok, [string]$detail) {
    $script:results += [pscustomobject]@{ ID=$id; Caso=$desc; HTTP=$status; OK=$ok; Detalle=$detail }
    $marca = if ($ok) { "PASS" } else { "FAIL" }
    "[$marca] $id  $desc  -> HTTP $status  $detail"
}

$null = Connect-ServerHub -Email "vm.ubuntu.20261113231104@serverhub.test" -Password "VmUbuntu2026!"

# F3-01 crear servidor desechable
$nombre = "E2E Desechable $RunId"
$r = Invoke-Api -Method Post -Path "/api/server" -Body @{
    name = $nombre; description = "Servidor temporal de pruebas"; adminPassword = "Disposable2026!"
    cpuThreshold = 85; ramThreshold = 80; diskThreshold = 75
}
$srvId = $r.Json.server.id
Add-Result "F3-01" "Crear servidor con umbrales" $r.Status ($r.Status -eq 201 -and $srvId) "id=$srvId"
$hashDb = Exec-Sql "SELECT left(admin_password_hash,4) FROM servers WHERE id=$srvId"
Add-Result "F3-01b" "Hash bcrypt almacenado" 0 ($hashDb -like '$2*') "prefijo=$hashDb"
$audit = Exec-Sql "SELECT event_type FROM audit_logs WHERE entity_id=$srvId AND event_type LIKE 'SERVER%' ORDER BY id DESC LIMIT 1"
Add-Result "F3-01c" "Auditoria SERVER_CREATED" 0 ($audit -eq "SERVER_CREATED") "evento=$audit"

# F3-02 listar con paginacion y busqueda
$r = Invoke-Api -Path "/api/server?limit=1&page=1&search=E2E"
$total = $r.Json.total
$count = @($r.Json.servers).Count
Add-Result "F3-02" "Listado paginado y busqueda" $r.Status ($r.Status -eq 200 -and $total -ge 1 -and $count -le 1) "total=$total devueltos=$count"

# F3-03 obtener por id; ajeno -> 404
$r = Invoke-Api -Path "/api/server/$srvId"
Add-Result "F3-03a" "GET servidor propio" $r.Status ($r.Status -eq 200) "id=$srvId"
$r = Invoke-Api -Path "/api/server/16"
Add-Result "F3-03b" "GET servidor ajeno" $r.Status ($r.Status -eq 404) "sin fuga"

# F3-04 actualizar
$r = Invoke-Api -Method Put -Path "/api/server/$srvId" -Body @{
    name = "$nombre editado"; description = "Editado en F3"; cpuThreshold = 70; ramThreshold = 71; diskThreshold = 72
}
$ok = $r.Status -eq 200 -and $r.Json.server.cpu_threshold -eq 70 -and $r.Json.server.ram_threshold -eq 71
Add-Result "F3-04" "Actualizar nombre/desc/umbrales" $r.Status $ok "cpu=$($r.Json.server.cpu_threshold) ram=$($r.Json.server.ram_threshold)"

# F3-05 umbral invalido
$r = Invoke-Api -Method Put -Path "/api/server/$srvId" -Body @{ cpuThreshold = 150 }
Add-Result "F3-05" "Umbral invalido 150" $r.Status ($r.Status -eq 400) $r.Json.message

# F3-06 verify-password
$r = Invoke-Api -Method Post -Path "/api/server/$srvId/verify-password" -Body @{ password = "Disposable2026!" }
Add-Result "F3-06a" "verify-password correcta" $r.Status ($r.Status -eq 200 -and $r.Json.success -eq $true) "true"
$r = Invoke-Api -Method Post -Path "/api/server/$srvId/verify-password" -Body @{ password = "Mala2026!" }
Add-Result "F3-06b" "verify-password incorrecta" $r.Status ($r.Status -eq 200 -and $r.Json.success -eq $false) "false"

# F3-07 crear clave de registro
$r = Invoke-Api -Method Post -Path "/api/registration-keys" -Body @{ serverId = $srvId }
$regKey = $r.Json.key.registration_key
$exp = if ($r.Json.key.expires_at) { [datetime]$r.Json.key.expires_at } else { $null }
$horas = if ($exp) { [math]::Round(($exp.ToUniversalTime() - (Get-Date).ToUniversalTime()).TotalHours,1) } else { 0 }
Add-Result "F3-07" "Crear clave de registro" $r.Status ($r.Status -eq 201 -and $regKey) "expira_en=${horas}h"
$r = Invoke-Api -Method Post -Path "/api/registration-keys" -Body @{ serverId = 25 }
Add-Result "F3-07b" "Clave para servidor con agente" $r.Status ($r.Status -eq 500) $r.Json.message

# F3-08 clave invalida
$body = @{ registrationKey = "SHUB-INVALIDA0000000000000000000000"; version = "1.0.1"; hostname = "e2e"; operatingSystem = "Linux"; architecture = "x64" }
$r = Invoke-Api -Method Post -Path "/api/agent/register" -Body $body
Add-Result "F3-08" "Registro con clave invalida" $r.Status ($r.Status -eq 400) $r.Json.message

# F3-09 clave ya usada
$body.registrationKey = "SHUB-5584AA481E5917DBC2C146F116150D64"
$r = Invoke-Api -Method Post -Path "/api/agent/register" -Body $body
Add-Result "F3-09" "Registro con clave ya usada" $r.Status ($r.Status -eq 400) $r.Json.message

# F3-10 clave expirada
Exec-Sql "UPDATE registration_keys SET expires_at = now() - interval '2 hours' WHERE registration_key='$regKey'" | Out-Null
$body.registrationKey = $regKey
$r = Invoke-Api -Method Post -Path "/api/agent/register" -Body $body
Add-Result "F3-10" "Registro con clave expirada" $r.Status ($r.Status -eq 400) $r.Json.message

# F3-11 sesion admin con clave mala
$r = Invoke-Api -Method Post -Path "/api/server/25/admin-session" -Body @{ password = "Mala2026!" }
Add-Result "F3-11" "Admin session clave mala" $r.Status ($r.Status -eq 401) $r.Json.message

# F3-12 sesion admin correcta
$r = Invoke-Api -Method Post -Path "/api/server/25/admin-session" -Body @{ password = "ServerHubAdmin2026!" }
$token1 = $r.Json.token
Add-Result "F3-12" "Admin session clave buena" $r.Status ($r.Status -eq 200 -and $token1) "token=$($token1.Substring(0,8))... expires=$($r.Json.expiresAt)"

# F3-13 segundo desbloqueo invalida el anterior
$r = Invoke-Api -Method Post -Path "/api/server/25/admin-session" -Body @{ password = "ServerHubAdmin2026!" }
$token2 = $r.Json.token
$r1 = Invoke-Api -Path "/api/server/25/agent/update" -ExtraHeaders @{ "X-Admin-Session" = $token1 }
$r2 = Invoke-Api -Path "/api/server/25/agent/update" -ExtraHeaders @{ "X-Admin-Session" = $token2 }
Add-Result "F3-13" "Segundo desbloqueo invalida el primero" $r1.Status ($r1.Status -eq 401 -and $r2.Status -eq 200) "viejo=$($r1.Status) nuevo=$($r2.Status)"

# F3-14 endpoint admin sin cabecera
$r = Invoke-Api -Path "/api/server/25/agent/update"
Add-Result "F3-14" "Endpoint admin sin X-Admin-Session" $r.Status ($r.Status -eq 401) $r.Json.message

# F3-15 sesion expirada
Exec-Sql "UPDATE admin_sessions SET expires_at = now() - interval '1 hour' WHERE user_id=11 AND server_id=25" | Out-Null
$r = Invoke-Api -Path "/api/server/25/agent/update" -ExtraHeaders @{ "X-Admin-Session" = $token2 }
Add-Result "F3-15" "Sesion admin expirada" $r.Status ($r.Status -eq 401) $r.Json.message

# F3-16 logout admin
$r = Invoke-Api -Method Post -Path "/api/server/25/admin-session" -Body @{ password = "ServerHubAdmin2026!" }
$token3 = $r.Json.token
$r = Invoke-Api -Method Post -Path "/api/server/25/admin-session/logout" -Body @{ token = $token3 }
$r2 = Invoke-Api -Path "/api/server/25/agent/update" -ExtraHeaders @{ "X-Admin-Session" = $token3 }
Add-Result "F3-16" "Logout de sesion admin" $r.Status ($r.Status -eq 200 -and $r2.Status -eq 401) "reuso=$($r2.Status)"

# F3-17 borrar servidor desechable
$r = Invoke-Api -Method Delete -Path "/api/server/$srvId"
Add-Result "F3-17a" "Borrar servidor desechable" $r.Status ($r.Status -eq 200) "id=$srvId"
$r = Invoke-Api -Path "/api/server/$srvId"
Add-Result "F3-17b" "Servidor borrado no existe" $r.Status ($r.Status -eq 404) "404"
$audit = Exec-Sql "SELECT event_type FROM audit_logs WHERE entity_id=$srvId AND event_type='SERVER_DELETED' ORDER BY id DESC LIMIT 1"
Add-Result "F3-17c" "Auditoria SERVER_DELETED" 0 ($audit -eq "SERVER_DELETED") "evento=$audit"
$cascade = Exec-Sql "SELECT COUNT(*) FROM registration_keys WHERE server_id=$srvId"
Add-Result "F3-17d" "Cascada de claves de registro" 0 ($cascade -eq "0") "restantes=$cascade"

"`n===== RESUMEN FASE 3 ====="
$results | Format-Table -AutoSize | Out-String -Width 220
$fail = ($results | Where-Object { -not $_.OK }).Count
"TOTAL=$($results.Count) FAIL=$fail"
$results | ConvertTo-Json -Depth 4 | Set-Content "$PSScriptRoot\fase3-resultados.json" -Encoding UTF8
