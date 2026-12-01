param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-z0-9]{20}$')]
    [string]$SupabaseProjectRef
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')

$url = "https://$SupabaseProjectRef.supabase.co"
$publicKey = (Read-Host 'Publishable key de Supabase').Trim()
$secretKey = (Read-Host 'Secret key de Supabase' -MaskInput).Trim()
if ($publicKey -notmatch '^sb_publishable_[a-zA-Z0-9_-]+$' -or $secretKey -notmatch '^sb_secret_[a-zA-Z0-9_-]+$') {
    throw 'Selecciona las claves Publishable y Secret del proyecto de CaféCloud.'
}

New-Item -ItemType Directory -Force -Path .local | Out-Null
$envFile = '.local/hosted-test.env'
$password = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
if (Test-Path -LiteralPath $envFile) {
    $existing = ConvertFrom-StringData (Get-Content -LiteralPath $envFile -Raw)
    if ($existing.SUPABASE_URL -ne $url -or !$existing.DEMO_USER_PASSWORD) {
        throw 'El archivo .local/hosted-test.env corresponde a otra configuración.'
    }
    $password = $existing.DEMO_USER_PASSWORD
}
$settings = [ordered]@{
    SUPABASE_URL = $url
    SUPABASE_PUBLISHABLE_KEY = $publicKey
    DEMO_USER_PASSWORD = $password
}
$settings.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" } | Set-Content -LiteralPath $envFile
$settings['SUPABASE_SECRET_KEY'] = $secretKey
$previous = @{}
foreach ($name in $settings.Keys) {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name)
    [Environment]::SetEnvironmentVariable($name, $settings[$name])
}
try {
    pnpm demo:users
    pnpm demo:images
} finally {
    foreach ($name in $settings.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previous[$name])
    }
}
