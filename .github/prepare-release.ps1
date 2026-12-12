$ErrorActionPreference = 'Stop'
if (!$IsWindows) {
    throw 'Build the shared release on Windows to include the Windows launcher.'
}

function Invoke-Git {
    $output = & git @args
    if ($LASTEXITCODE -ne 0) {
        throw "git $($args -join ' ') failed ($LASTEXITCODE)."
    }
    $output
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (Invoke-Git status --porcelain) {
        throw 'Commit the source changes before preparing a release.'
    }
    $source = Invoke-Git rev-parse HEAD
    $gitDir = Invoke-Git rev-parse --absolute-git-dir
    $version = (Get-Content -Raw orca-plugin.json | ConvertFrom-Json).version
    if ($version -notmatch '^\d+\.\d+\.\d+$' -or $version -ne (Get-Content -Raw package.json | ConvertFrom-Json).version) {
        throw 'The manifest and package must agree on the stable release version.'
    }

    vp run build
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath 'dist/src/warmup-launcher.exe' -PathType Leaf)) {
        throw 'Warmup build failed to produce the Windows launcher.'
    }

    $release = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) "warmup-release-$([guid]::NewGuid())")
    $package = New-Item -ItemType Directory -Path (Join-Path $release.FullName 'package')
    Copy-Item -LiteralPath dist/orca-plugin.json, dist/LICENSE, dist/src, dist/assets, dist/licenses, README.md -Destination $package.FullName -Recurse
    Remove-Item -LiteralPath (Join-Path $package.FullName 'src/worker.test.ts')

    node src/platform/orca/run-cli.mjs plugin validate $package.FullName --json | Out-Host
    if ($LASTEXITCODE -ne 0) {
        throw 'Orca rejected the release package.'
    }

    $previousIndex = $env:GIT_INDEX_FILE
    try {
        $env:GIT_INDEX_FILE = Join-Path $release.FullName 'index'
        Invoke-Git -C $package.FullName "--git-dir=$gitDir" "--work-tree=$($package.FullName)" -c core.autocrlf=false add --force --all
        $tree = Invoke-Git write-tree
        $commit = Invoke-Git commit-tree $tree -p $source -m "build: package Warmup v$version"
    } finally {
        $env:GIT_INDEX_FILE = $previousIndex
    }

    [pscustomobject]@{ tag = "v$version"; commit = $commit; package = $package.FullName }
} finally {
    Pop-Location
}
