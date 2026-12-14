# AOS26: Link root, back, and front node_modules from the main repo into a git worktree.
# Usage (from inside a worktree): npm run setup:worktree
$ErrorActionPreference = "Stop"

$worktreeRoot = [IO.Path]::GetFullPath((git rev-parse --show-toplevel).Trim())
$commonGitDir = [IO.Path]::GetFullPath((git rev-parse --path-format=absolute --git-common-dir).Trim())
$mainRoot = Split-Path -Parent $commonGitDir

if ($worktreeRoot -eq $mainRoot) {
  Write-Host "Already in the main repository ($mainRoot); nothing to link."
  exit 0
}

foreach ($rel in @("node_modules", "back\node_modules", "front\node_modules")) {
  $src = Join-Path $mainRoot $rel
  $dst = Join-Path $worktreeRoot $rel

  if (-not (Test-Path $src)) {
    Write-Warning "Skipping $rel (missing in main repo at $src; run 'npm run setup' in main repo first)."
    continue
  }

  if (Test-Path $dst) {
    Write-Host "OK (already present): $rel"
    continue
  }

  $parent = Split-Path -Parent $dst
  if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }

  cmd /c mklink /J "`"$dst`"" "`"$src`"" | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to create junction $dst -> $src"
  }
  Write-Host "Linked $rel -> $src"
}
