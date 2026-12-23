# Installs mechdraw quietly, starts it with a file, as a double-click would, and waits until its
# window is named after that file: the page loaded, the file was read and the drawing was made.
# Usage: smoke-windows.ps1 -Installer <setup.exe> -File <file> -Shot <screenshot.png>
param([string]$Installer, [string]$File, [string]$Shot)
$ErrorActionPreference = "Stop"

$setup = Start-Process $Installer -ArgumentList "/S" -Wait -PassThru
if ($setup.ExitCode -ne 0) { throw "The installer stopped with code $($setup.ExitCode)" }
$exe = "$env:LOCALAPPDATA\mechdraw\mechdraw.exe"
foreach ($ext in ".mechdraw", ".cdxml", ".cdx") {
  if (-not (Test-Path "HKCU:\Software\Classes\$ext")) { throw "$ext files are not linked to mechdraw" }
}

$name = [IO.Path]::GetFileNameWithoutExtension($File)
$app = Start-Process $exe -ArgumentList "`"$((Resolve-Path $File).Path)`"" -PassThru
$opened = $false
foreach ($i in 1..60) {
  Start-Sleep 1
  $app.Refresh()
  if ($app.HasExited) { throw "mechdraw stopped with code $($app.ExitCode)" }
  $title = $app.MainWindowTitle
  if ($title -like "$name*mechdraw") { $opened = $true; break }
}
Start-Sleep 3
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
[Drawing.Graphics]::FromImage($bmp).CopyFromScreen(0, 0, 0, 0, $bmp.Size)
$bmp.Save($Shot)
Stop-Process $app
if (-not $opened) { throw "mechdraw did not open $File within 60 s (title: '$title')" }
Write-Output "Opened: $title"
