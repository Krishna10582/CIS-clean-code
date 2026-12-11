param(
    [string]$OutputDir = "D:\AI Modules\AstraNova-Portable",
    [switch]$CreateZip
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

Write-Host "Packaging AstraNova Offline Portable Build -> $OutputDir" -ForegroundColor Cyan

if (-not (Test-Path (Join-Path $RepoRoot "out\main.js"))) {
    throw "out\main.js not found. Run 'pnpm run compile-client' first."
}
if (-not (Test-Path (Join-Path $RepoRoot ".build\electron\AstraNova.exe"))) {
    throw ".build\electron\AstraNova.exe not found."
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

$copyDirs = @(
    @{ Src = ".build\electron"; Dst = ".build\electron" },
    @{ Src = "out"; Dst = "out" },
    @{ Src = "resources"; Dst = "resources" },
    @{ Src = "extensions"; Dst = "extensions" },
    @{ Src = "node_modules"; Dst = "node_modules" }
)

foreach ($entry in $copyDirs) {
    $srcPath = Join-Path $RepoRoot $entry.Src
    $dstPath = Join-Path $OutputDir $entry.Dst
    Write-Host "Copying $($entry.Src)..."
    $null = robocopy $srcPath $dstPath /E /MT:8 /NFL /NDL /NJH /NJS /NP /XD ".cache" "__tests__"
    if ($LASTEXITCODE -ge 8) {
        throw "robocopy failed for $($entry.Src) with exit code $LASTEXITCODE"
    }
}

foreach ($file in @("package.json", "product.json", "LICENSE.txt", "ThirdPartyNotices.txt")) {
    $srcFile = Join-Path $RepoRoot $file
    if (Test-Path $srcFile) {
        Copy-Item $srcFile (Join-Path $OutputDir $file) -Force
    }
}

# Include offline MCP server & NSE workflows
$mcpSrc = "D:\AI Modules\nse_local_mcp.py"
if (Test-Path $mcpSrc) {
    $mcpDir = Join-Path $OutputDir "mcp"
    New-Item -ItemType Directory -Force -Path $mcpDir | Out-Null
    Copy-Item $mcpSrc (Join-Path $mcpDir "nse_local_mcp.py") -Force
}

$wfSrc = Join-Path $env:USERPROFILE "Documents\AstraNova\Workflows"
if (Test-Path $wfSrc) {
    $wfDst = Join-Path $OutputDir "workflows"
    New-Item -ItemType Directory -Force -Path $wfDst | Out-Null
    Copy-Item (Join-Path $wfSrc "*.md") $wfDst -Force -ErrorAction SilentlyContinue
}

# Create offline zero-external-network launcher
$launcher = @"
@echo off
setlocal
pushd %~dp0
set NODE_ENV=development
set VSCODE_DEV=1
set VSCODE_SKIP_PRELAUNCH=1
if not exist "%USERPROFILE%\Documents\AstraNova\Workflows" mkdir "%USERPROFILE%\Documents\AstraNova\Workflows"
copy /Y "%~dp0workflows\*.md" "%USERPROFILE%\Documents\AstraNova\Workflows\" >nul 2>&1
start "" "%~dp0.build\electron\AstraNova.exe" "%~dp0." --disable-extension=vscode.vscode-api-tests %*
popd
endlocal
"@
Set-Content -Path (Join-Path $OutputDir "Launch-AstraNova.bat") -Value $launcher -Encoding ASCII

if ($CreateZip) {
    $zipPath = "$OutputDir.zip"
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    Write-Host "Creating archive $zipPath..."
    Compress-Archive -Path (Join-Path $OutputDir "*") -DestinationPath $zipPath -CompressionLevel Optimal
    Write-Host "Created portable zip: $zipPath" -ForegroundColor Green
}

Write-Host "PORTABLE_PACKAGE_READY: $OutputDir" -ForegroundColor Green
