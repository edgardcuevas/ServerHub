# Escribe texto en la consola de una VM VirtualBox tecla a tecla, con scancodes.
# Teclado del invitado: es (Espanol). Solo ASCII en este archivo para que
# PowerShell 5.1 no dependa de la codificacion del .ps1.
# Uso: powershell -File vbox-type.ps1 -Vm ServerHub-Test -Text "id" -Enter

param(
    [Parameter(Mandatory = $true)][string]$Vm,
    [Parameter(Mandatory = $false)][string]$Text = "",
    [int]$DelayMs = 200,
    [switch]$Enter,
    [switch]$AfterDot
)

$vbox = "C:\Program Files\Oracle\VirtualBox\VBoxManage.exe"

# Teclas sin Shift en espanol.
$map = @{
    '1' = 0x02; '2' = 0x03; '3' = 0x04; '4' = 0x05; '5' = 0x06
    '6' = 0x07; '7' = 0x08; '8' = 0x09; '9' = 0x0A; '0' = 0x0B
    'q' = 0x10; 'w' = 0x11; 'e' = 0x12; 'r' = 0x13; 't' = 0x14
    'y' = 0x15; 'u' = 0x16; 'i' = 0x17; 'o' = 0x18; 'p' = 0x19
    'a' = 0x1E; 's' = 0x1F; 'd' = 0x20; 'f' = 0x21; 'g' = 0x22
    'h' = 0x23; 'j' = 0x24; 'k' = 0x25; 'l' = 0x26
    'z' = 0x2C; 'x' = 0x2D; 'c' = 0x2E; 'v' = 0x2F; 'b' = 0x30
    'n' = 0x31; 'm' = 0x32
    '-' = 0x35; '+' = 0x1B; '<' = 0x2B; ',' = 0x33; '.' = 0x34
    ' ' = 0x39
}

# Teclas con Shift en espanol: ! " . $ % & / ( ) =  y  ; : _ * >
$shifted = @{
    '!' = 0x02; '"' = 0x03; '$' = 0x05; '%' = 0x06
    '&' = 0x07; '/' = 0x08; '(' = 0x09; ')' = 0x0A; '=' = 0x0B
    '?' = 0x0C; ';' = 0x33; ':' = 0x34; '_' = 0x35
    '*' = 0x1B; '>' = 0x2B
}

function Send-Scancode([string]$bytes) {
    $parts = $bytes -split '\s+'
    & $vbox controlvm $Vm keyboardputscancode @parts | Out-Null
}

function Send-Key([int]$code, [switch]$Shift) {
    if ($Shift) { Send-Scancode "2a" }
    $br = "{0:x2}" -f ($code -bor 0x80)
    $mk = "{0:x2}" -f $code
    Send-Scancode "$mk $br"
    if ($Shift) { Send-Scancode "aa" }
    Start-Sleep -Milliseconds $DelayMs
}

# Suelta shifts por si quedaron pegados de intentos anteriores.
Send-Scancode "aa b6"

foreach ($ch in $Text.ToCharArray()) {
    $code = [int][char]$ch
    if ($code -eq 0x00B7) {
        # Punto medio: Shift+3 en teclado espanol.
        Send-Key 0x04 -Shift
        continue
    }
    $c = [string]$ch
    if ($shifted.ContainsKey($c)) {
        Send-Key $shifted[$c] -Shift
        continue
    }
    $lower = $c.ToLowerInvariant()
    if ($map.ContainsKey($lower)) {
        $isUpper = ($c -cne $lower)
        Send-Key $map[$lower] -Shift:$isUpper
        continue
    }
    Write-Warning ("Caracter no soportado: {0} (U+{1:X4})" -f $c, $code)
}

if ($AfterDot) {
    Start-Sleep -Milliseconds ($DelayMs * 2)
    Send-Key 0x04 -Shift
}

if ($Enter) {
    Start-Sleep -Milliseconds ($DelayMs * 2)
    Send-Scancode "1c 9c"
}
