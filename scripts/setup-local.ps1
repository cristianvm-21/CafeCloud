param([switch]$Catalog)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')

$status = @{}
pnpm --allow-build=supabase dlx supabase@3.4.0 status -o env | ForEach-Object {
    if ($_ -match '^([A-Z_]+)=(.*)$') {
        $status[$Matches[1]] = $Matches[2].Trim('"')
    }
}

$api = $status['API_URL']
if ($api -notmatch '^http://(127\.0\.0\.1|localhost):55321/?$') {
    throw 'Inicia primero el Supabase local de CaféCloud en el puerto 55321.'
}
$publishable = $status['PUBLISHABLE_KEY'] ?? $status['ANON_KEY']
$secret = $status['SECRET_KEY'] ?? $status['SERVICE_ROLE_KEY']
$db = [uri]$status['DB_URL']
if (!$publishable -or !$secret -or $db.Host -notin @('127.0.0.1', 'localhost') -or $db.Port -ne 55322) {
    throw 'Supabase CLI no devolvió las claves y la conexión PostgreSQL locales.'
}

foreach ($file in @('apps/api/.env', 'apps/web/.env.local')) {
    if ((Test-Path -LiteralPath $file) -and
        !(Select-String -LiteralPath $file -Pattern '^(CAFE_PUBLIC_)?SUPABASE_URL=http://(127\.0\.0\.1|localhost):55321/?$' -Quiet)) {
        throw "La configuración en $file ya existe y no apunta a esta instancia local."
    }
}

New-Item -ItemType Directory -Force -Path .local | Out-Null
$passwordFile = '.local/demo-password'
if (!(Test-Path -LiteralPath $passwordFile)) {
    $generated = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
    Set-Content -LiteralPath $passwordFile -Value $generated -NoNewline
}
$password = Get-Content -LiteralPath $passwordFile -Raw

@(
    'PORT=4000'
    'WEB_ORIGIN=http://localhost:3000'
    "SUPABASE_URL=$api"
    "SUPABASE_PUBLISHABLE_KEY=$publishable"
    "SUPABASE_SECRET_KEY=$secret"
    "DEMO_USER_PASSWORD=$password"
    'API_URL=http://127.0.0.1:4000'
) | Set-Content -LiteralPath apps/api/.env

@(
    'CAFE_PUBLIC_API_URL=http://127.0.0.1:4000'
    "CAFE_PUBLIC_SUPABASE_URL=$api"
    "CAFE_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$publishable"
) | Set-Content -LiteralPath apps/web/.env.local

$dbUser, $dbPassword = $db.UserInfo.Split(':', 2)
$env:PGPASSWORD = [uri]::UnescapeDataString($dbPassword)
$env:PGCLIENTENCODING = 'UTF8'
$psqlArgs = @('-X', '-v', 'ON_ERROR_STOP=1', '-h', $db.Host, '-p', $db.Port,
    '-U', [uri]::UnescapeDataString($dbUser), '-d', $db.AbsolutePath.TrimStart('/'))

function Invoke-LocalSql([string]$Path) {
    psql @psqlArgs -f $Path
}

try {
    pnpm --allow-build=supabase dlx supabase@3.4.0 migration up
    Invoke-LocalSql 'supabase/demo/01-catalog-and-stores.sql'
    pnpm demo:users
    Invoke-LocalSql 'supabase/demo/02-history.sql'
    Invoke-LocalSql 'supabase/verify/01-data.sql'
    if ($Catalog) {
        pnpm demo:images
        Invoke-LocalSql 'supabase/demo/03-catalog.sql'
    }
} finally {
    Remove-Item Env:PGPASSWORD
}
