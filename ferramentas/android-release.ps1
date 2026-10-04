[CmdletBinding()]
param(
    [switch]$Signed,
    [ValidateRange(1, 2100000000)][int]$VersionCode = 1,
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$')][string]$VersionName = '0.1.0',
    [string]$ApiBase = 'https://api.bopra.example',
    [string]$PortalBase = 'https://app.bopra.example',
    [string]$Python = 'python'
)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
if (-not $env:JAVA_HOME -or -not (Test-Path -LiteralPath (Join-Path $env:JAVA_HOME 'bin/java.exe'))) {
    throw 'Configure JAVA_HOME com o JDK 17 instalado antes de construir.'
}
if (-not $env:ANDROID_HOME -and -not $env:ANDROID_SDK_ROOT -and
    -not (Test-Path -LiteralPath (Join-Path $taskRoot 'android/local.properties'))) {
    throw 'Configure ANDROID_HOME/ANDROID_SDK_ROOT ou android/local.properties.'
}
$gradleArgs = @('bundleRelease', 'assembleRelease', '--console=plain', '--no-configuration-cache',
    "-Psaniflow.versionCode=$VersionCode", "-Psaniflow.versionName=$VersionName",
    "-Psaniflow.releaseApiBase=$ApiBase", "-Psaniflow.releasePortalBase=$PortalBase")
if ($Signed) { $gradleArgs += '-Psaniflow.requireReleaseSigning=true' }
Push-Location (Join-Path $taskRoot 'android')
try {
    & './gradlew.bat' @gradleArgs
    if ($LASTEXITCODE -ne 0) { throw 'Build Android falhou; nenhum pacote foi enviado.' }
} finally { Pop-Location }
$bundle = Join-Path $taskRoot 'android/app/build/outputs/bundle/release/app-release.aab'
$report = Join-Path $taskRoot 'tmp/android-release/inspection.json'
$inspectArgs = @((Join-Path $PSScriptRoot 'android-release-inspecionar.py'), $bundle,
    '--package', 'br.com.bopra', '--version-code', "$VersionCode", '--output', $report)
if ($Signed) { $inspectArgs += '--require-signed' }
& $Python @inspectArgs
if ($LASTEXITCODE -ne 0) { throw 'Inspeção do AAB falhou; nenhum pacote foi enviado.' }
Write-Host "AAB local: $bundle"
Write-Host "Inspeção: $report"
Write-Host 'Cadastro próprio da Bopra no Play, chave de upload e endpoints reais ainda precisam ser configurados.'
