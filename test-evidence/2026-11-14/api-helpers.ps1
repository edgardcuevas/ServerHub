# Helpers de pruebas E2E ServerHub. No forma parte del codigo de la app.
$script:BaseUrl = "http://localhost:3000"
$script:WebSession = $null
$script:CsrfToken = $null

function Update-CsrfFromCookie {
    if (-not $script:WebSession) { return }
    $cookies = $script:WebSession.Cookies.GetCookies($script:BaseUrl)
    $csrf = $cookies | Where-Object { $_.Name -eq "sh_csrf" } | Select-Object -First 1
    if ($csrf) { $script:CsrfToken = $csrf.Value }
}

function Start-GuestSession {
    $script:WebSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $csrf = Invoke-RestMethod -UseBasicParsing -Uri "$script:BaseUrl/api/auth/csrf" -WebSession $script:WebSession -Method Get
    $script:CsrfToken = $csrf.csrfToken
    return $csrf
}

function Connect-ServerHub {
    param(
        [string]$Email,
        [string]$Password
    )
    $script:WebSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $csrf = Invoke-RestMethod -UseBasicParsing -Uri "$script:BaseUrl/api/auth/csrf" -WebSession $script:WebSession -Method Get
    $script:CsrfToken = $csrf.csrfToken
    $loginBody = @{ email = $Email; password = $Password } | ConvertTo-Json
    $login = Invoke-RestMethod -UseBasicParsing -Uri "$script:BaseUrl/api/auth/login" -WebSession $script:WebSession -Method Post -ContentType "application/json" -Headers @{ "X-CSRF-Token" = $script:CsrfToken } -Body $loginBody
    Update-CsrfFromCookie
    return $login
}

function Invoke-Api {
    param(
        [string]$Method = "GET",
        [string]$Path,
        [object]$Body = $null,
        [hashtable]$ExtraHeaders = @{}
    )
    $headers = @{}
    Update-CsrfFromCookie
    if ($script:CsrfToken) { $headers["X-CSRF-Token"] = $script:CsrfToken }
    foreach ($k in $ExtraHeaders.Keys) { $headers[$k] = $ExtraHeaders[$k] }

    $splat = @{
        Uri             = "$script:BaseUrl$Path"
        Method          = $Method
        WebSession      = $script:WebSession
        Headers         = $headers
        ErrorAction     = "Stop"
        UseBasicParsing = $true
    }
    if ($null -ne $Body) {
        $splat.ContentType = "application/json"
        $splat.Body = ($Body | ConvertTo-Json -Depth 8)
    }
    try {
        $resp = Invoke-WebRequest @splat
        return [pscustomobject]@{
            Status = [int]$resp.StatusCode
            Body   = $resp.Content
            Json   = $(try { $resp.Content | ConvertFrom-Json } catch { $null })
        }
    } catch {
        $status = 0
        $content = ""
        if ($_.Exception.Response) {
            $status = [int]$_.Exception.Response.StatusCode
            $stream = $_.Exception.Response.GetResponseStream()
            if ($stream) {
                $reader = New-Object System.IO.StreamReader($stream)
                $content = $reader.ReadToEnd()
            }
        } else {
            $content = "ERROR: " + $_.Exception.Message
        }
        return [pscustomobject]@{
            Status = $status
            Body   = $content
            Json   = $(try { $content | ConvertFrom-Json } catch { $null })
        }
    }
}

function Format-Result {
    param($Label, $Result)
    $json = $Result.Body
    if ($null -eq $json) { $json = "" }
    if ($json.Length -gt 700) { $json = $json.Substring(0, 700) + "..." }
    "[$Label] HTTP $($Result.Status) :: $json"
}
