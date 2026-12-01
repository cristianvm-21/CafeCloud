$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Push-Location -LiteralPath (Join-Path $PSScriptRoot '..')
$api = $null
$previous = @{}

try {
    $settings = ConvertFrom-StringData (Get-Content -LiteralPath '.local/hosted-test.env' -Raw)
    $url = $settings.SUPABASE_URL
    $publishable = $settings.SUPABASE_PUBLISHABLE_KEY
    if ($url -notmatch '^https://[a-z0-9]{20}\.supabase\.co$' -or
        $publishable -notmatch '^sb_publishable_[a-zA-Z0-9_-]+$') {
        throw 'Ejecuta primero setup-hosted-demo.ps1 para el proyecto web de CaféCloud.'
    }
    $webUrl = 'http://127.0.0.1:3002'
    $apiUrl = 'http://127.0.0.1:4002'
    foreach ($port in @(3002, 4002)) {
        $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
        try { $listener.Start() }
        catch { throw "El puerto $port no está disponible. Cierra la aplicación que lo usa." }
        finally { $listener.Stop() }
    }
    $secret = Read-Host 'Secret key de ese mismo proyecto Supabase' -AsSecureString
    $api = Start-Job -ArgumentList (Get-Location).Path, $url, $publishable, $secret, $webUrl -ScriptBlock {
        param($root, $url, $publishable, $secret, $webUrl)
        $ErrorActionPreference = 'Stop'
        Set-Location -LiteralPath $root
        $env:SUPABASE_URL = $url
        $env:SUPABASE_PUBLIC_URL = $url
        $env:SUPABASE_PUBLISHABLE_KEY = $publishable
        $env:SUPABASE_SECRET_KEY = (ConvertFrom-SecureString $secret -AsPlainText).Trim()
        if ($env:SUPABASE_SECRET_KEY -notmatch '^sb_secret_[a-zA-Z0-9_-]+$') {
            throw 'Introduce una Secret key válida de Supabase.'
        }
        $env:WEB_ORIGIN = $webUrl
        $env:API_HOST = '127.0.0.1'
        $env:PORT = '4002'
        node --watch apps/api/src/server.ts
    }

    $healthy = $false
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        if ($api.State -in @('Failed', 'Completed', 'Stopped')) { break }
        try {
            $healthy = (Invoke-RestMethod "$apiUrl/health" -TimeoutSec 1).status -eq 'ok'
        } catch {
            Start-Sleep -Milliseconds 500
        }
        if ($healthy) { break }
    }
    if (!$healthy -or $api.State -ne 'Running') {
        Receive-Job $api
        throw 'La API no pudo arrancar en el puerto 4002.'
    }

    $loginBody = @{ email = 'admin@cafecloud.com'; password = $settings.DEMO_USER_PASSWORD } | ConvertTo-Json -Compress
    $login = Invoke-WebRequest "$url/auth/v1/token?grant_type=password" -Method Post -TimeoutSec 15 -SkipHttpErrorCheck `
        -Headers @{ apikey = $publishable } -ContentType 'application/json' -Body $loginBody
    if ($login.StatusCode -ne 200) { throw "Supabase Auth no aceptó la cuenta de demostración (HTTP $($login.StatusCode))." }
    $accessToken = ($login.Content | ConvertFrom-Json).access_token
    $headers = @{ Authorization = "Bearer $accessToken" }
    $profile = Invoke-WebRequest "$apiUrl/v1/me" -Headers $headers -TimeoutSec 15 -SkipHttpErrorCheck
    if ($profile.StatusCode -ne 200 -or ($profile.Content | ConvertFrom-Json).profile.role -ne 'admin') {
        throw "La API no pudo leer el perfil de administrador (HTTP $($profile.StatusCode)). Comprueba la Secret key del proyecto."
    }

    $webSettings = @{
        CAFE_PUBLIC_API_URL = $apiUrl
        CAFE_PUBLIC_SUPABASE_URL = $url
        CAFE_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $publishable
    }
    foreach ($name in $webSettings.Keys) {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name)
        [Environment]::SetEnvironmentVariable($name, $webSettings[$name])
    }
    Write-Host "Inicio de sesión y perfil de administrador verificados. Abre $webUrl cuando Next.js esté listo."
    pnpm --filter @cafecloud/web dev --port 3002
} finally {
    foreach ($name in $previous.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previous[$name])
    }
    if ($api) { Remove-Job -Job $api -Force }
    Pop-Location
}
