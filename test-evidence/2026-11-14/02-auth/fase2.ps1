# Fase 2: autenticacion y seguridad. Resultados por stdout.
param(
    [string]$RunId = (Get-Date -Format "yyyyMMddHHmmss")
)
. "$PSScriptRoot\..\api-helpers.ps1"

$results = @()
function Add-Result([string]$id, [string]$desc, [int]$status, [bool]$ok, [string]$detail) {
    $script:results += [pscustomobject]@{ ID=$id; Caso=$desc; HTTP=$status; OK=$ok; Detalle=$detail }
    $marca = if ($ok) { "PASS" } else { "FAIL" }
    "[$marca] $id  $desc  -> HTTP $status  $detail"
}

$newEmail = "e2e.user.$RunId@serverhub.test"
$newPass = "E2eUser2026!"

# F2-01 registro valido
$null = Start-GuestSession
$r = Invoke-Api -Method Post -Path "/api/auth/register" -Body @{ name = "E2E User $RunId"; email = $newEmail; password = $newPass }
Add-Result "F2-01" "Registro valido" $r.Status ($r.Status -eq 201) "email=$newEmail"

# F2-02 email duplicado
$r = Invoke-Api -Method Post -Path "/api/auth/register" -Body @{ name = "E2E Dup"; email = $newEmail; password = $newPass }
Add-Result "F2-02" "Email duplicado" $r.Status ($r.Status -eq 400 -or $r.Status -eq 409) (($r.Json.message))

# F2-03 contrasena debil
$r = Invoke-Api -Method Post -Path "/api/auth/register" -Body @{ name = "E2E Weak"; email = "weak.$RunId@serverhub.test"; password = "abc" }
Add-Result "F2-03" "Contrasena debil" $r.Status ($r.Status -eq 400) (($r.Json.message))

# F2-05 login incorrecto (sesion aparte)
$badSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$badCsrf = (Invoke-RestMethod -UseBasicParsing -Uri "$BaseUrl/api/auth/csrf" -WebSession $badSession).csrfToken
try {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/api/auth/login" -Method Post -WebSession $badSession -ContentType "application/json" -Headers @{ "X-CSRF-Token" = $badCsrf } -Body (@{ email = "vm.ubuntu.20261113231104@serverhub.test"; password = "Incorrecta2026!" } | ConvertTo-Json) -ErrorAction Stop
    Add-Result "F2-05" "Login incorrecto" ([int]$resp.StatusCode) $false "no rechazo"
} catch {
    $st = [int]$_.Exception.Response.StatusCode
    Add-Result "F2-05" "Login incorrecto" $st ($st -eq 401) "rechazado"
}

# F2-04 login correcto (sesion principal reutilizable)
$login = Connect-ServerHub -Email "vm.ubuntu.20261113231104@serverhub.test" -Password "VmUbuntu2026!"
Add-Result "F2-04" "Login correcto" 200 ([bool]$login.success) "csrf=$($login.csrfToken.Length) chars"

# F2-07 profile
$r = Invoke-Api -Path "/api/auth/profile"
Add-Result "F2-07" "GET /api/auth/profile" $r.Status ($r.Status -eq 200 -and $r.Json.user.id -eq 11) "user=$($r.Json.user.id)"

# F2-08 POST sin CSRF
try {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/api/server/25/verify-password" -Method Post -WebSession $script:WebSession -ContentType "application/json" -Body (@{ password = "ServerHubAdmin2026!" } | ConvertTo-Json) -ErrorAction Stop
    Add-Result "F2-08a" "POST sin X-CSRF-Token" ([int]$resp.StatusCode) $false "no bloqueo"
} catch {
    $st = [int]$_.Exception.Response.StatusCode
    Add-Result "F2-08a" "POST sin X-CSRF-Token" $st ($st -eq 403) "bloqueado"
}
$r = Invoke-Api -Method Post -Path "/api/server/25/verify-password" -Body @{ password = "ServerHubAdmin2026!" }
Add-Result "F2-08b" "POST con X-CSRF-Token" $r.Status ($r.Status -eq 200) "ok"

# F2-09 refresh + reutilizacion
$oldRt = ($script:WebSession.Cookies.GetCookies($BaseUrl) | Where-Object { $_.Name -eq "sh_rt" }).Value
$r = Invoke-Api -Method Post -Path "/api/auth/refresh" -Body @{ }
$newRt = ($script:WebSession.Cookies.GetCookies($BaseUrl) | Where-Object { $_.Name -eq "sh_rt" }).Value
Add-Result "F2-09a" "Refresh valido" $r.Status ($r.Status -eq 200) "rotado=$($oldRt -ne $newRt)"

$ws2 = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$csrf2 = (Invoke-RestMethod -UseBasicParsing -Uri "$BaseUrl/api/auth/csrf" -WebSession $ws2).csrfToken
$ws2.Cookies.Add((New-Object System.Net.Cookie("sh_rt", $oldRt, "/", "localhost")))
$ws2.Cookies.Add((New-Object System.Net.Cookie("sh_csrf", $csrf2, "/", "localhost")))
try {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/api/auth/refresh" -Method Post -WebSession $ws2 -Headers @{ "X-CSRF-Token" = $csrf2 } -ErrorAction Stop
    Add-Result "F2-09b" "Reutilizar refresh viejo" ([int]$resp.StatusCode) $false "acepto token viejo"
} catch {
    $st = [int]$_.Exception.Response.StatusCode
    Add-Result "F2-09b" "Reutilizar refresh viejo" $st ($st -eq 401) "rechazado"
}

# F2-10 logout y refresh posterior
$r = Invoke-Api -Method Post -Path "/api/auth/logout" -Body @{ }
$cookiesAfter = $script:WebSession.Cookies.GetCookies($BaseUrl) | Where-Object { $_.Name -in @("sh_at","sh_rt") }
Add-Result "F2-10a" "Logout" $r.Status ($r.Status -eq 200 -and $cookiesAfter.Count -eq 0) "cookies auth restantes=$($cookiesAfter.Count)"
$r = Invoke-Api -Method Post -Path "/api/auth/refresh" -Body @{ }
Add-Result "F2-10b" "Refresh tras logout" $r.Status ($r.Status -eq 401) "rechazado"

# F2-11 aislamiento: usuario B no ve servidor 25
$null = Connect-ServerHub -Email $newEmail -Password $newPass
$r = Invoke-Api -Path "/api/server/25"
Add-Result "F2-11" "Usuario B accede al servidor 25" $r.Status ($r.Status -eq 404) "sin fuga"

# F2-12 cabeceras de seguridad
$h = Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/api/health" -Method Get
$hdrs = $h.Headers
$okHeaders = ($hdrs["X-Content-Type-Options"] -contains "nosniff") -and ($hdrs["X-Frame-Options"] -contains "SAMEORIGIN") -and ($hdrs["Referrer-Policy"]) -and ($hdrs["Content-Security-Policy"])
Add-Result "F2-12" "Cabeceras helmet" ([int]$h.StatusCode) ([bool]$okHeaders) "nosniff/frame/referrer/csp"

"`n===== RESUMEN FASE 2 ====="
$results | Format-Table -AutoSize | Out-String -Width 200
$fail = ($results | Where-Object { -not $_.OK }).Count
"TOTAL=$($results.Count) FAIL=$fail"
$results | ConvertTo-Json -Depth 4 | Set-Content "$PSScriptRoot\fase2-resultados.json" -Encoding UTF8
