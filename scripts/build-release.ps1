[CmdletBinding()]
param(
  [ValidateSet('all', 'ui', 'mcp-ui', 'mcp-server', 'desktop')]
  [string]$Target = 'all',
  [switch]$Force,
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$cachePath = Join-Path $repoRoot 'target\.incremental-build-cache.json'
$cacheVersion = 2

function Collect-FilesRecursive([string]$BaseDir, [string[]]$ExcludeDirNames) {
  $result = New-Object System.Collections.Generic.List[string]
  if (-not (Test-Path -LiteralPath $BaseDir)) { return $result }
  $stack = New-Object System.Collections.Generic.Stack[string]
  $stack.Push($BaseDir)
  while ($stack.Count -gt 0) {
    $dir = $stack.Pop()
    foreach ($sub in [System.IO.Directory]::GetDirectories($dir)) {
      $name = [System.IO.Path]::GetFileName($sub)
      if ($ExcludeDirNames -contains $name) { continue }
      $stack.Push($sub)
    }
    foreach ($file in [System.IO.Directory]::GetFiles($dir)) {
      $result.Add($file)
    }
  }
  return $result
}

function Compute-TreeFingerprint([string]$RootDir, [string[]]$RelFiles, [string[]]$RelDirs, [string[]]$ExcludeDirs) {
  $allFiles = New-Object System.Collections.Generic.List[string]
  foreach ($rf in $RelFiles) {
    $full = Join-Path $RootDir $rf
    if (Test-Path -LiteralPath $full -PathType Leaf) { $allFiles.Add($full) }
  }
  foreach ($rd in $RelDirs) {
    $found = Collect-FilesRecursive -BaseDir (Join-Path $RootDir $rd) -ExcludeDirNames $ExcludeDirs
    foreach ($f in $found) { $allFiles.Add($f) }
  }

  $rootPrefix = $RootDir.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
  $sorted = $allFiles | ForEach-Object {
    $rel = $_
    if ($rel.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
      $rel = $rel.Substring($rootPrefix.Length)
    }
    [pscustomobject]@{ Rel = $rel.Replace('\', '/'); Full = $_ }
  } | Sort-Object -Property Rel -Unique

  $sha = [System.Security.Cryptography.SHA256]::Create()
  $utf8 = [System.Text.UTF8Encoding]::new($false)
  try {
    $hdr = $utf8.GetBytes("gp-inc-v$cacheVersion`n")
    [void]$sha.TransformBlock($hdr, 0, $hdr.Length, $null, 0)
    foreach ($pair in $sorted) {
      $pb = $utf8.GetBytes("FILE:$($pair.Rel)`0")
      [void]$sha.TransformBlock($pb, 0, $pb.Length, $null, 0)
      $cb = [System.IO.File]::ReadAllBytes($pair.Full)
      if ($cb.Length -gt 0) {
        [void]$sha.TransformBlock($cb, 0, $cb.Length, $null, 0)
      }
      $sep = [byte[]]@(0x0A)
      [void]$sha.TransformBlock($sep, 0, 1, $null, 0)
    }
    [void]$sha.TransformFinalBlock([byte[]]@(), 0, 0)
    return ([System.BitConverter]::ToString($sha.Hash) -replace '-', '').ToLowerInvariant()
  } finally {
    $sha.Dispose()
  }
}

function Load-BuildCache([string]$Path) {
  $map = @{}
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $map }
  try {
    $obj = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($null -ne $obj -and $obj.version -eq $cacheVersion -and $null -ne $obj.targets) {
      foreach ($prop in $obj.targets.PSObject.Properties) {
        $map[$prop.Name] = [string]$prop.Value.hash
      }
    }
  } catch {
    Write-Warning "[增量构建] 缓存损坏，将自动重建：$Path"
  }
  return $map
}

function Save-BuildCache([string]$Path, [hashtable]$Map) {
  $dir = Split-Path -Parent $Path
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $targetsObj = [ordered]@{}
  foreach ($k in ($Map.Keys | Sort-Object)) {
    $targetsObj[$k] = [ordered]@{
      hash    = $Map[$k]
      builtAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK')
    }
  }
  $json = ConvertTo-Json -InputObject ([ordered]@{ version = $cacheVersion; targets = $targetsObj }) -Depth 5
  [System.IO.File]::WriteAllText($Path, $json + "`r`n", [System.Text.UTF8Encoding]::new($false))
}

function Test-FileLocked([string]$FilePath) {
  if (-not (Test-Path -LiteralPath $FilePath -PathType Leaf)) { return $false }
  try {
    $fs = [System.IO.File]::Open($FilePath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    $fs.Close(); $fs.Dispose()
    return $false
  } catch {
    return $true
  }
}

function Evacuate-LockedBinary([string]$ReleaseDir, [string]$ExeName) {
  if (-not (Test-Path -LiteralPath $ReleaseDir)) { return }
  Get-ChildItem -LiteralPath $ReleaseDir -Filter "$ExeName.old*" -File -ErrorAction SilentlyContinue | ForEach-Object {
    try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop } catch {}
  }
  $exePath = Join-Path $ReleaseDir $ExeName
  if (Test-FileLocked $exePath) {
    $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss')
    $backup = "$exePath.old.$stamp"
    Write-Host "[增量构建] 检测到 $ExeName 正在运行被锁，安全同盘更名避让至 $(Split-Path -Leaf $backup)"
    Move-Item -LiteralPath $exePath -Destination $backup -Force
  }
}

$excludeCommon = @('node_modules', 'target', 'dist', 'dist-mcp', '.git', '.vite', 'gen')
$uiHash = Compute-TreeFingerprint -RootDir $repoRoot `
  -RelFiles @('package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts') `
  -RelDirs @('ui') `
  -ExcludeDirs $excludeCommon

$mcpUiHash = Compute-TreeFingerprint -RootDir $repoRoot `
  -RelFiles @('package.json', 'package-lock.json', 'tsconfig.json', 'vite.mcp.config.ts') `
  -RelDirs @('ui') `
  -ExcludeDirs $excludeCommon

$coreRustHash = Compute-TreeFingerprint -RootDir $repoRoot `
  -RelFiles @(
    'Cargo.toml', 'Cargo.lock', 'build.rs',
    'node_modules/three/build/three.module.min.js',
    'node_modules/three/build/three.core.min.js'
  ) `
  -RelDirs @('src', 'games', 'shared') `
  -ExcludeDirs $excludeCommon

$tauriShellHash = Compute-TreeFingerprint -RootDir $repoRoot `
  -RelFiles @('src-tauri/Cargo.toml', 'src-tauri/tauri.conf.json', 'src-tauri/build.rs') `
  -RelDirs @('src-tauri/src', 'src-tauri/capabilities', 'src-tauri/icons') `
  -ExcludeDirs $excludeCommon

$mcpServerCombinedHash = "$coreRustHash|$mcpUiHash"
$desktopCombinedHash = "$coreRustHash|$tauriShellHash|$uiHash"

$cache = Load-BuildCache $cachePath
$distIndex = Join-Path $repoRoot 'dist\index.html'
$distMcpIndex = Join-Path $repoRoot 'dist-mcp\index.html'
$releaseDir = Join-Path $repoRoot 'target\release'
$releaseExe = Join-Path $releaseDir 'game-platform.exe'
$releaseMcpExe = Join-Path $releaseDir 'game-platform-mcp.exe'

$needUi = $Force -or ($cache['ui'] -ne $uiHash) -or (-not (Test-Path -LiteralPath $distIndex -PathType Leaf))
$needMcpUi = $Force -or ($cache['mcp_ui'] -ne $mcpUiHash) -or (-not (Test-Path -LiteralPath $distMcpIndex -PathType Leaf))
$needMcpServer = $Force -or ($cache['mcp_server'] -ne $mcpServerCombinedHash) -or (-not (Test-Path -LiteralPath $releaseMcpExe -PathType Leaf))
$needDesktop = $Force -or ($cache['desktop'] -ne $desktopCombinedHash) -or (-not (Test-Path -LiteralPath $releaseExe -PathType Leaf))

$runUi = ($Target -eq 'all' -or $Target -eq 'ui')
$runMcpUi = ($Target -eq 'all' -or $Target -eq 'mcp-ui' -or $Target -eq 'mcp-server')
$runMcpServer = ($Target -eq 'all' -or $Target -eq 'mcp-server')
$runDesktop = ($Target -eq 'all' -or $Target -eq 'desktop')

if ($CheckOnly) {
  Write-Host "[增量构建自检] ui=$(if($needUi){'待构建'}else{'命中缓存'}) | mcp_ui=$(if($needMcpUi){'待构建'}else{'命中缓存'}) | mcp_server=$(if($needMcpServer){'待构建'}else{'命中缓存'}) | desktop=$(if($needDesktop){'待构建'}else{'命中缓存'})"
  exit 0
}

Push-Location $repoRoot
try {
  if ($runUi) {
    if ($needUi) {
      Write-Host '[增量构建] 1/4 正在构建桌面前端生产包 (npm run build)...'
      & npm run build
      if ($LASTEXITCODE -ne 0) { throw "桌面前端构建失败 (exit=$LASTEXITCODE)" }
      $cache['ui'] = $uiHash
      Save-BuildCache $cachePath $cache
    } else {
      Write-Host '[增量构建] 1/4 桌面前端未变化，命中 SHA-256 指纹缓存跳过。'
    }
  }

  if ($runMcpUi) {
    if ($needMcpUi) {
      Write-Host '[增量构建] 2/4 正在构建 SEP-1865 MCP 单文件前端 (npm run build:mcp)...'
      & npm run build:mcp
      if ($LASTEXITCODE -ne 0) { throw "MCP 单文件前端构建失败 (exit=$LASTEXITCODE)" }
      $cache['mcp_ui'] = $mcpUiHash
      Save-BuildCache $cachePath $cache
    } else {
      Write-Host '[增量构建] 2/4 MCP 单文件前端未变化，命中 SHA-256 指纹缓存跳过。'
    }
  }

  if ($runMcpServer) {
    if ($needMcpServer) {
      Evacuate-LockedBinary -ReleaseDir $releaseDir -ExeName 'game-platform-mcp.exe'
      Write-Host '[增量构建] 3/4 正在构建纯 Rust MCP 服务端 (cargo build --release --bin game-platform-mcp)...'
      & cargo build --release --bin game-platform-mcp
      if ($LASTEXITCODE -ne 0) { throw "MCP 服务端 Release 构建失败 (exit=$LASTEXITCODE)" }
      $cache['mcp_server'] = $mcpServerCombinedHash
      Save-BuildCache $cachePath $cache
    } else {
      Write-Host '[增量构建] 3/4 MCP 服务端核心与单文件前端均未变化，命中缓存跳过。'
    }
  }

  if ($runDesktop) {
    if ($needDesktop) {
      Evacuate-LockedBinary -ReleaseDir $releaseDir -ExeName 'game-platform.exe'
      Write-Host '[增量构建] 4/4 正在构建桌面 Release 产物 (cargo build --release --features custom-protocol)...'
      & cargo build --manifest-path src-tauri/Cargo.toml --release --features custom-protocol
      if ($LASTEXITCODE -ne 0) { throw "桌面端 Release 构建失败 (exit=$LASTEXITCODE)" }
      $cache['desktop'] = $desktopCombinedHash
      Save-BuildCache $cachePath $cache
    } else {
      Write-Host '[增量构建] 4/4 桌面端核心与前端指纹均未变化，命中缓存秒级跳过！'
    }
  }

  if (Test-Path -LiteralPath $distMcpIndex -PathType Leaf) {
    $kb = [Math]::Round((Get-Item -LiteralPath $distMcpIndex).Length / 1KB, 1)
    Write-Host "[增量构建完成] MCP 单文件界面：$distMcpIndex ($kb KB)"
  }
  if (Test-Path -LiteralPath $releaseMcpExe -PathType Leaf) {
    $mb = [Math]::Round((Get-Item -LiteralPath $releaseMcpExe).Length / 1MB, 2)
    Write-Host "[增量构建完成] MCP 服务端就绪：$releaseMcpExe ($mb MB)"
  }
  if (Test-Path -LiteralPath $releaseExe -PathType Leaf) {
    $mb = [Math]::Round((Get-Item -LiteralPath $releaseExe).Length / 1MB, 2)
    Write-Host "[增量构建完成] 桌面端产物就绪：$releaseExe ($mb MB)"
  }
} finally {
  Pop-Location
}
