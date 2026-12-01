param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-z][a-z0-9-]{4,28}[a-z0-9]$')]
    [string]$ProjectId,
    [ValidatePattern('^[a-z]+-[a-z]+[1-9][0-9]*$')]
    [string]$Region = 'southamerica-west1',
    [ValidateRange(1, 2147483647)]
    [int]$SecretVersion = 1
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
$portableCli = Join-Path (Get-Location).Path '.local/google-cloud-sdk/bin'
if (!(Get-Command gcloud -ErrorAction SilentlyContinue) -and
    (Test-Path -LiteralPath (Join-Path $portableCli 'gcloud.cmd'))) {
    $env:Path = $portableCli + [IO.Path]::PathSeparator + $env:Path
}
$repo = 'cafecloud'
$secret = 'cafecloud-supabase-secret'
$api = 'cafecloud-api'
$web = 'cafecloud-web'
$settings = ConvertFrom-StringData (Get-Content -LiteralPath '.local/hosted-test.env' -Raw)
$supabase = $settings.SUPABASE_URL
$publishable = $settings.SUPABASE_PUBLISHABLE_KEY
if ($supabase -notmatch '^https://[a-z0-9]{20}\.supabase\.co$' -or $publishable -notmatch '^sb_publishable_[a-zA-Z0-9_-]+$') {
    throw 'Ejecuta primero scripts/setup-hosted-demo.ps1 para el proyecto Supabase de CaféCloud.'
}

function Test-GcloudResource([string[]]$Arguments) {
    $PSNativeCommandUseErrorActionPreference = $false
    & gcloud @Arguments 2>$null | Out-Null
    return $LASTEXITCODE -eq 0
}

function Get-ServiceField([string]$Service, [string]$Field) {
    $value = gcloud run services describe $Service --project $ProjectId --region $Region "--format=value($Field)"
    if (!$value) { throw "Cloud Run no devolvió $Field para $Service." }
    $value.Trim()
}

$active = gcloud auth list '--filter=status:ACTIVE' '--format=value(account)'
if (!$active) { throw 'Inicia sesión con gcloud auth login y selecciona la cuenta con acceso al proyecto.' }
gcloud projects describe $ProjectId '--format=value(projectId)'
gcloud services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com iam.googleapis.com logging.googleapis.com monitoring.googleapis.com --project $ProjectId --quiet
$state = gcloud secrets versions describe $SecretVersion --secret $secret --project $ProjectId '--format=value(state)'
if ($state -ne 'ENABLED') { throw "La versión $SecretVersion de $secret no está habilitada." }

if (!(Test-GcloudResource @('artifacts', 'repositories', 'describe', $repo, '--location', $Region, '--project', $ProjectId))) {
    gcloud artifacts repositories create $repo --repository-format docker --location $Region --project $ProjectId --quiet
}
foreach ($service in @($api, $web)) {
    $account = "$service@$ProjectId.iam.gserviceaccount.com"
    if (!(Test-GcloudResource @('iam', 'service-accounts', 'describe', $account, '--project', $ProjectId))) {
        gcloud iam service-accounts create $service --display-name $service --project $ProjectId --quiet
    }
}
$apiAccount = "$api@$ProjectId.iam.gserviceaccount.com"
$webAccount = "$web@$ProjectId.iam.gserviceaccount.com"
gcloud secrets add-iam-policy-binding $secret --project $ProjectId "--member=serviceAccount:$apiAccount" '--role=roles/secretmanager.secretAccessor' --quiet | Out-Null

$registry = "$Region-docker.pkg.dev"
gcloud auth configure-docker $registry --quiet
$tag = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
$apiImage = "$registry/$ProjectId/$repo/${api}:$tag"
$webImage = "$registry/$ProjectId/$repo/${web}:$tag"
docker buildx build --platform linux/amd64 --load -f apps/api/Dockerfile -t $apiImage .
docker buildx build --platform linux/amd64 --load -f apps/web/Dockerfile -t $webImage .
docker push $apiImage
docker push $webImage

$origin = 'https://example.invalid'
if (Test-GcloudResource @('run', 'services', 'describe', $web, '--region', $Region, '--project', $ProjectId)) {
    $origin = Get-ServiceField $web 'status.url'
}
gcloud run deploy $api --image $apiImage --project $ProjectId --region $Region --service-account $apiAccount --port 4000 --allow-unauthenticated --max-instances 3 --quiet "--set-env-vars=SUPABASE_URL=$supabase,SUPABASE_PUBLISHABLE_KEY=$publishable,WEB_ORIGIN=$origin,GOOGLE_CLOUD_PROJECT=$ProjectId" "--set-secrets=SUPABASE_SECRET_KEY=${secret}:$SecretVersion"
$apiUrl = Get-ServiceField $api 'status.url'
gcloud run deploy $web --image $webImage --project $ProjectId --region $Region --service-account $webAccount --port 3000 --allow-unauthenticated --max-instances 3 --quiet "--set-env-vars=CAFE_PUBLIC_API_URL=$apiUrl,CAFE_PUBLIC_SUPABASE_URL=$supabase,CAFE_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$publishable"
$webUrl = Get-ServiceField $web 'status.url'
if ($origin -ne $webUrl) {
    gcloud run services update $api --project $ProjectId --region $Region "--update-env-vars=WEB_ORIGIN=$webUrl" --quiet
}
foreach ($service in @($api, $web)) {
    gcloud run services update-traffic $service --project $ProjectId --region $Region --to-latest --quiet
}

$deployment = [ordered]@{
    projectId = $ProjectId
    region = $Region
    apiUrl = $apiUrl
    webUrl = $webUrl
    apiRevision = Get-ServiceField $api 'status.latestReadyRevisionName'
    webRevision = Get-ServiceField $web 'status.latestReadyRevisionName'
    apiImage = $apiImage
    webImage = $webImage
}
$deployment | ConvertTo-Json | Set-Content -LiteralPath '.local/cloud-endpoints.json'
$deployment | ConvertTo-Json
