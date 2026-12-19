param([ValidateSet("codex", "antigravity", "claude-code", "gemini")][string]$Client, [string]$Archives)
$ErrorActionPreference = 'Stop'
$archive = Join-Path $PSScriptRoot 'universal-video-mcp-0.1.0.tgz'
if (-not (Test-Path -LiteralPath $archive -PathType Leaf)) {
    throw 'Run this script from the extracted Windows preview archive.'
}
$version = & node --version
if ($LASTEXITCODE -ne 0 -or $version -notmatch '^v(22|24)\.') {
    throw 'Install Node.js 22 or 24 LTS before installing this preview.'
}
& npm.cmd install --global --ignore-scripts --no-audit --no-fund --registry https://registry.npmjs.org/ $archive *> $null
if ($LASTEXITCODE -ne 0) { throw 'npm installation failed.' }
if ($Archives) {
    & universal-video-mcp.cmd setup --archives $Archives
} else {
    & universal-video-mcp.cmd setup
}
if ($LASTEXITCODE -ne 0) { throw 'Managed backend setup failed.' }
if ($Client) {
    & universal-video-mcp.cmd setup --client $Client
} else {
    & universal-video-mcp.cmd doctor
}
if ($LASTEXITCODE -ne 0) { throw 'Gateway configuration or diagnostics failed.' }
