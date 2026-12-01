$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')

$deployment = Get-Content -LiteralPath '.local/cloud-endpoints.json' -Raw | ConvertFrom-Json
foreach ($service in @('api', 'web')) {
    $url = $deployment."${service}Url"
    $revision = $deployment."${service}Revision"
    if (!$url -or !$revision) { throw "Faltan la URL y la revisión de $service." }
    $result = Invoke-RestMethod "$url/health" -TimeoutSec 15
    if ($result.status -ne 'ok' -or $result.revision -ne $revision) {
        throw "La revisión activa de $service no coincide con $revision."
    }
    "$service $url ${revision}: HTTP 200"
}
$previous = $env:TEST_WEB_URL
$env:TEST_WEB_URL = $deployment.webUrl
try {
    node --env-file=.local/hosted-test.env scripts/verify-browser.mjs --full
} finally {
    [Environment]::SetEnvironmentVariable('TEST_WEB_URL', $previous)
}
