# Requires Docker Desktop in Linux-container mode, or Docker Engine on Linux.
# Only the two report files under tests/reports are updated in the checkout.
[CmdletBinding()]
param(
    [string] $BuildDependencies = 'deps',
    [string] $PostgresImage = 'public.ecr.aws/docker/library/postgres:18-alpine'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$frontend = Join-Path $root 'code/frontend'
$reports = Join-Path $root 'tests/reports'
$example = Join-Path $root 'examples/01-formative-feedback.pdf'
$unit = Join-Path $root 'tests/unit/frontend'
$integration = Join-Path $root 'tests/integration/frontend'
if (-not (Test-Path -LiteralPath $example -PathType Leaf)) {
    throw 'Missing examples/01-formative-feedback.pdf'
}
New-Item -ItemType Directory -Force -Path $reports | Out-Null

# Use a fresh name per invocation. Never attach to a pre-existing database.
$id = [guid]::NewGuid().ToString('N')
$image = "openhai-web-check:$id"
$network = "openhai-web-net-$id"
$database = "openhai-web-db-$id"
$password = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$mounts = @(
    '--mount', "type=bind,source=$unit,target=/tests/unit/frontend,readonly",
    '--mount', "type=bind,source=$integration,target=/tests/integration/frontend,readonly",
    '--mount', "type=bind,source=$example,target=/examples/paper.pdf,readonly",
    '--mount', "type=bind,source=$reports,target=/reports"
)

function Invoke-WebCheckDocker {
    & docker @args
    if ($LASTEXITCODE -ne 0) {
        throw "Docker step $($args[0]) failed with exit code $LASTEXITCODE."
    }
}

Invoke-WebCheckDocker build --target build --build-arg "RESEARCH_BUILD_DEPS_IMAGE=$BuildDependencies" --tag $image $frontend
try {
    Invoke-WebCheckDocker run --rm --network none --memory 2600m $image npm run typecheck
    Invoke-WebCheckDocker run --rm --network none --memory 2400m $image ./node_modules/.bin/eslint --max-warnings 0 src/lib/research src/lib/paperflow src/components/research src/proxy.ts next.config.ts vitest.config.mts
    Invoke-WebCheckDocker run --rm --network none --memory 2400m @mounts -e RESEARCH_COVER_TEST_PDF=/examples/paper.pdf $image ./node_modules/.bin/vitest run --reporter=json --outputFile=/reports/web-vitest.json
    Invoke-WebCheckDocker network create --internal $network
    try {
        Invoke-WebCheckDocker run --rm -d --name $database --network $network --memory 512m --tmpfs '/var/lib/postgresql:rw,size=256m' -e POSTGRES_USER=webqa -e POSTGRES_DB=webqa -e "POSTGRES_PASSWORD=$password" $PostgresImage
        try {
            for ($attempt = 0; $attempt -lt 45; $attempt++) {
                docker exec $database pg_isready -h 127.0.0.1 -U webqa -d webqa | Out-Null
                if ($LASTEXITCODE -eq 0) { break }
                Start-Sleep -Seconds 1
            }
            if ($LASTEXITCODE -ne 0) { throw 'Test database startup timed out.' }
            $pg = @(
                '-e', "RESEARCH_DATABASE_HOST=$database",
                '-e', 'RESEARCH_DATABASE_PORT=5432',
                '-e', 'RESEARCH_DATABASE_NAME=webqa',
                '-e', 'RESEARCH_DATABASE_USER=webqa',
                '-e', "RESEARCH_DATABASE_PASSWORD=$password",
                '-e', 'RESEARCH_DATABASE_SCHEMA=qa_pg_web',
                '-e', 'RESEARCH_POSTGRES_TEST=1'
            )
            Invoke-WebCheckDocker run --rm --network $network --memory 2000m @mounts @pg $image ./node_modules/.bin/vitest run --reporter=json --outputFile=/reports/web-postgres.json
        } finally {
            docker stop $database | Out-Null
        }
    } finally {
        docker network rm $network | Out-Null
    }
} finally {
    docker image rm $image | Out-Null
}
foreach ($report in @('web-vitest.json', 'web-postgres.json')) {
    $result = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $reports $report) | ConvertFrom-Json
    Write-Output ('{0}  {1}/{2} passed' -f $report, $result.numPassedTests, $result.numTotalTests)
    if ($result.numTotalTests -eq 0 -or $result.numPassedTests -ne $result.numTotalTests) {
        throw 'One or more tests were skipped or did not pass.'
    }
}

