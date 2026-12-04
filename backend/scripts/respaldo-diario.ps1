# Respaldo diario de Mazcontrol: corre el respaldo y borra copias de más de 30 días.
# Lo ejecuta la tarea programada "Mazcontrol Respaldo Diario". Registro en backups\respaldo-diario.log
$ErrorActionPreference = 'Stop'
$dias = 30
$backend = Split-Path -Parent $PSScriptRoot
$raiz = Split-Path -Parent $backend
$carpeta = Join-Path $raiz 'backups'
New-Item -ItemType Directory -Force $carpeta | Out-Null
$log = Join-Path $carpeta 'respaldo-diario.log'

function Escribir($msg) { Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $msg) }

try {
  Set-Location $backend
  Escribir 'Inicio de respaldo'
  $ErrorActionPreference = 'Continue' # node escribe avisos en stderr; se juzga por el código de salida
  $salida = & node scripts/respaldo.js 2>&1 | Out-String
  $ErrorActionPreference = 'Stop'
  if ($LASTEXITCODE -ne 0) { throw "respaldo.js terminó con código $LASTEXITCODE`n$salida" }
  Escribir 'Respaldo OK'

  # Borra solo carpetas con formato AAAA-MM-DD_HHMMSS de más de $dias días
  $limite = (Get-Date).AddDays(-$dias)
  Get-ChildItem $carpeta -Directory | Where-Object {
    $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{6}$' -and $_.LastWriteTime -lt $limite
  } | ForEach-Object {
    Remove-Item $_.FullName -Recurse -Force
    Escribir "Borrado respaldo antiguo: $($_.Name)"
  }
} catch {
  Escribir "ERROR: $($_.Exception.Message)"
  exit 1
}
