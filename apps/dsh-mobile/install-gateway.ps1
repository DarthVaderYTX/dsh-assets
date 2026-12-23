[CmdletBinding()]
param(
    [Alias("Profile")]
    [string]$TargetProfile = "",
    [string]$DshPath = "",
    [string]$DshHome = "",
    [switch]$Uninstall,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$GatewayDir = Join-Path $AppDir "gateway"
$PluginName = "dsh-mobile-gateway"

function Stop-Installer([string]$Message) {
    Write-Error $Message
    exit 1
}

if (-not (Test-Path (Join-Path $GatewayDir "package.json"))) {
    Stop-Installer "Gateway package not found: $GatewayDir"
}

if ([string]::IsNullOrWhiteSpace($DshHome)) {
    if (-not [string]::IsNullOrWhiteSpace($env:DSH_HOME)) {
        $DshHome = $env:DSH_HOME
    } else {
        $DshHome = Join-Path $HOME ".dsh"
    }
}

if ([string]::IsNullOrWhiteSpace($TargetProfile)) {
    if (Test-Path (Join-Path $DshHome "profiles\desktop\package.json")) {
        $TargetProfile = "desktop"
    } else {
        $TargetProfile = "web"
    }
}
if ($TargetProfile -notmatch '^[A-Za-z0-9._-]+$') {
    Stop-Installer "Invalid profile name: $TargetProfile"
}

function Find-DshCli {
    if (-not [string]::IsNullOrWhiteSpace($DshPath)) {
        if (Test-Path $DshPath) { return $DshPath }
        Stop-Installer "Specified -DshPath was not found: $DshPath"
    }
    if (-not [string]::IsNullOrWhiteSpace($env:DSH_BIN)) {
        if (Test-Path $env:DSH_BIN) { return $env:DSH_BIN }
        Stop-Installer "DSH_BIN is not a file: $env:DSH_BIN"
    }

    $candidates = New-Object System.Collections.Generic.List[string]
    $running = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.Name -like "DeepSeek Harness*" -and $_.Path
    }
    foreach ($process in $running) {
        $root = Split-Path -Parent $process.Path
        $candidates.Add((Join-Path $root "resources\runtime\cli\bin\dsh.cmd"))
    }
    if ($env:LOCALAPPDATA) {
        $candidates.Add((Join-Path $env:LOCALAPPDATA "Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"))
        $candidates.Add((Join-Path $env:LOCALAPPDATA "DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"))
    }
    if ($env:ProgramFiles) {
        $candidates.Add((Join-Path $env:ProgramFiles "DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"))
    }
    $command = Get-Command dsh -ErrorAction SilentlyContinue
    if ($command) { $candidates.Add($command.Source) }

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path $candidate)) { return $candidate }
    }
    return $null
}

$dsh = Find-DshCli
if (-not $dsh) {
    Stop-Installer "Could not find the DSH runtime CLI. Start DeepSeek Harness, or pass -DshPath <runtime-cli>\bin\dsh.cmd."
}

if ($TargetProfile -eq "desktop") {
    $running = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.Name -like "DeepSeek Harness*"
    }
    if ($running) {
        Stop-Installer "DeepSeek Harness is running. Fully quit the desktop app, then run this installer again for the desktop profile."
    }
    $desktopManifest = Join-Path $DshHome "profiles\desktop\package.json"
    if (-not (Test-Path $desktopManifest)) {
        Stop-Installer "The desktop profile is not initialized in $DshHome. Open DeepSeek Harness once, fully quit it, then rerun."
    }
}

$action = if ($Uninstall) { "remove" } else { "add" }
$target = if ($Uninstall) { $PluginName } else { $GatewayDir }
$cliArguments = @("plugin", "--profile", $TargetProfile, $action, $target)

if ($DryRun) {
    $displayArguments = ($cliArguments | ForEach-Object {
        if ($_ -match '[\s"]') { '"' + $_ + '"' } else { $_ }
    }) -join " "
    Write-Host "Would run: `"$dsh`" $displayArguments"
    exit 0
}

$env:DSH_HOME = $DshHome
$argumentText = ($cliArguments | ForEach-Object {
    if ($_ -match '[\s"]') { '"' + $_ + '"' } else { $_ }
}) -join " "
$commandLine = '""' + $dsh + '" ' + $argumentText + '""'
$process = Start-Process -FilePath "cmd.exe" -ArgumentList @("/c", $commandLine) -PassThru -Wait -NoNewWindow
if ($null -ne $process.ExitCode -and $process.ExitCode -ne 0) {
    Stop-Installer "The DSH plugin command failed with exit code $($process.ExitCode)."
}

$manifest = Join-Path $DshHome "profiles\$TargetProfile\package.json"
if (-not (Test-Path $manifest)) {
    Stop-Installer "Profile manifest not found after install: $manifest"
}
$document = Get-Content $manifest -Raw | ConvertFrom-Json
$hasDependency = $false
if ($document.dependencies) {
    $hasDependency = @($document.dependencies.PSObject.Properties.Name) -contains $PluginName
}
$bundles = @()
if ($document.dsh -and $document.dsh.profile -and $document.dsh.profile.bundles) {
    $bundles = @($document.dsh.profile.bundles)
}
$hasBundle = $bundles -contains $PluginName

if ($Uninstall) {
    if ($hasDependency -or $hasBundle) {
        Write-Warning "The plugin still appears in $manifest; the uninstall may be incomplete."
    } else {
        Write-Host "Removed $PluginName from profile $TargetProfile."
    }
    exit 0
}

if (-not $hasDependency) {
    Stop-Installer "The plugin command ran but $PluginName was not added to $manifest."
}
if (-not $hasBundle) {
    Write-Warning "$PluginName is a dependency but is not listed in dsh.profile.bundles."
}

Write-Host "Installed $PluginName into profile $TargetProfile."
if ($TargetProfile -eq "desktop") {
    Write-Host "Start DeepSeek Harness again to load the gateway."
} else {
    Write-Host "Restart the DSH instance for profile $TargetProfile to load the gateway."
}
Write-Host "Then run: node `"$GatewayDir\tools\pair-info.mjs`""
Write-Host "and enter the printed address and six-digit code in the DSH mobile app."
