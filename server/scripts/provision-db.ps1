<#
.SYNOPSIS
  Provision the shared SQL database for one pharmacy (or a whole new company) from a clean
  machine, handling BOTH database shapes this repo supports:

    * empty      - a brand-new database: creates it and applies every migration.
    * coexist    - an existing .NET POS database (`dotnet_pos`) that already holds tables this
                   app did not create: backs up, applies each pending migration, registers it
                   with `migrate resolve --applied`, then generates the client.

  Migrations are applied with `sqlcmd` (not `migrate deploy`) on purpose: two historical migration
  files use sqlcmd's `GO` batch separator, which Prisma's deploy engine cannot parse. `sqlcmd -I`
  is also mandatory because filtered indexes require QUOTED_IDENTIFIER ON.

  The coexist path is exactly the manual workflow documented in `.mdfile/Governance.md` §4, made
  repeatable: it backs up first, only runs migrations that are not already recorded in
  `_prisma_migrations`, and never runs `migrate dev` against production data.

.PARAMETER Server
  SQL Server instance name (default: the machine's own instance).

.PARAMETER Database
  Target database name (default: dotnet_pos, the shared database).

.PARAMETER Mode
  auto (default) detects the shape, or force empty/coexist.

.PARAMETER DatabaseUrl
  Optional Prisma connection string. When omitted one is built for integrated security:
  sqlserver://<Server>;database=<Database>;integratedSecurity=true;trustServerCertificate=true

.PARAMETER BackupFile
  Optional .bak path for the coexist backup. Defaults to <instance backup dir>\<db>-before-provision-<timestamp>.bak

.PARAMETER SkipBackup
  Skip the pre-migration backup (never use on a real shared database).

.PARAMETER SkipGenerate
  Skip `prisma generate` (useful when a dev server is holding the Windows engine DLL).

.EXAMPLE
  ./provision-db.ps1 -Server Mahmoud-PC -Database dotnet_pos
  # existing shared .NET database: backup, apply only pending migrations, resolve, generate.

.EXAMPLE
  ./provision-db.ps1 -Server localhost -Database PharmaDB -Mode empty
  # net-new empty database: creates it, applies all migrations, generates clients.
#>
[CmdletBinding()]
param(
  [string]$Server = 'Mahmoud-PC',
  [string]$Database = 'dotnet_pos',
  [ValidateSet('auto', 'empty', 'coexist')]
  [string]$Mode = 'auto',
  [string]$DatabaseUrl,
  [string]$BackupFile,
  [switch]$SkipBackup,
  [switch]$SkipGenerate
)

$ErrorActionPreference = 'Stop'

$serverDir = Split-Path -Parent $PSScriptRoot
$migrationsDir = Join-Path $serverDir 'prisma\migrations'

function Write-Step([string]$Message) {
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Invoke-Sql([string]$Db, [string]$Query) {
  $output = & sqlcmd -S $Server -d $Db -E -b -I -h -1 -W -Q "SET NOCOUNT ON; $Query" 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "sqlcmd failed on [$Db]: $($output -join ' ')"
  }
  return ($output | Out-String).Trim()
}

# -I is mandatory: several migrations build filtered indexes, which SQL Server rejects when
# QUOTED_IDENTIFIER is OFF (sqlcmd's default). -f 65001 keeps non-ASCII names intact.
function Invoke-SqlFile([string]$Db, [string]$File) {
  $output = & sqlcmd -S $Server -d $Db -E -b -I -f 65001 -i $File 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "sqlcmd failed applying $File : $($output -join ' ')"
  }
}

function Test-DatabaseExists {
  $count = Invoke-Sql 'master' "SELECT COUNT(*) FROM sys.databases WHERE name = N'$Database';"
  return [int]$count -gt 0
}

function Get-UserTableCount {
  # `_prisma_migrations` and `sysdiagrams` are not application tables; anything else means this
  # database already exists for a reason (the .NET POS tables), so the coexist path applies.
  $count = Invoke-Sql $Database @"
SELECT COUNT(*) FROM sys.tables
WHERE name <> N'_prisma_migrations' AND name <> N'sysdiagrams' AND is_ms_shipped = 0;
"@
  return [int]$count
}

function Get-AppliedMigrations {
  $hasTable = Invoke-Sql $Database "SELECT COUNT(*) FROM sys.tables WHERE name = N'_prisma_migrations';"
  if ([int]$hasTable -eq 0) { return @() }
  $rows = Invoke-Sql $Database "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL;"
  if ([string]::IsNullOrWhiteSpace($rows)) { return @() }
  return @($rows -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}

# `prisma migrate deploy` cannot parse the two historical migrations that use sqlcmd's `GO` batch
# separator (they need it to make CREATE TRIGGER the first statement of its batch). The repo's
# documented live workflow is therefore sqlcmd + `migrate resolve --applied`; this function makes
# that workflow repeatable and applies it identically to fresh and coexisting databases.
function Apply-PendingMigrations {
  $applied = Get-AppliedMigrations
  $pending = @(
    Get-ChildItem -Path $migrationsDir -Directory |
      Where-Object { $applied -notcontains $_.Name } |
      Sort-Object Name
  )

  if ($pending.Count -eq 0) {
    Write-Step 'No pending migrations; database already records every folder.'
    return
  }

  Write-Step "Applying $($pending.Count) pending migration(s) with sqlcmd + migrate resolve"
  foreach ($migration in $pending) {
    $sqlFile = Join-Path $migration.FullName 'migration.sql'
    if (-not (Test-Path $sqlFile)) {
      throw "Migration folder $($migration.Name) has no migration.sql"
    }
    Write-Host "    - $($migration.Name)"
    Invoke-SqlFile $Database $sqlFile
    & npx prisma migrate resolve --applied $migration.Name
    if ($LASTEXITCODE -ne 0) {
      throw "prisma migrate resolve failed for $($migration.Name)."
    }
  }
}

function Backup-Database {
  if ($SkipBackup) {
    Write-Warning 'Skipping the pre-migration backup (-SkipBackup).'
    return
  }

  $target = $BackupFile
  if (-not $target) {
    $backupDir = Invoke-Sql 'master' "SELECT CAST(SERVERPROPERTY('InstanceDefaultBackupPath') AS NVARCHAR(400));"
    if ([string]::IsNullOrWhiteSpace($backupDir) -or $backupDir -eq 'NULL') {
      $dataDir = Invoke-Sql 'master' "SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS NVARCHAR(400));"
      if ([string]::IsNullOrWhiteSpace($dataDir) -or $dataDir -eq 'NULL') {
        throw 'Could not resolve a backup directory. Pass -BackupFile explicitly.'
      }
      $backupDir = Join-Path (Split-Path -Parent $dataDir.TrimEnd('\')) 'Backup'
    }
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $target = Join-Path $backupDir.Trim() "$Database-before-provision-$stamp.bak"
  }

  Write-Step "Backing up [$Database] to $target"
  $escaped = $target.Replace("'", "''")
  Invoke-Sql 'master' "BACKUP DATABASE [$Database] TO DISK = N'$escaped' WITH INIT, COPY_ONLY;" | Out-Null
}

$resolvedUrl = if ($DatabaseUrl) {
  $DatabaseUrl
} else {
  "sqlserver://$Server;database=$Database;integratedSecurity=true;trustServerCertificate=true;encrypt=true"
}
$env:DATABASE_URL = $resolvedUrl

Write-Step "Target: $Server / $Database (mode: $Mode)"

if (-not (Test-DatabaseExists)) {
  if ($Mode -eq 'coexist') {
    throw "Database [$Database] does not exist, so it cannot be in coexist mode. Use -Mode empty."
  }
  Write-Step "Creating empty database [$Database]"
  Invoke-Sql 'master' "IF DB_ID(N'$Database') IS NULL CREATE DATABASE [$Database];" | Out-Null
  $Mode = 'empty'
} elseif ($Mode -eq 'auto') {
  $userTables = Get-UserTableCount
  $Mode = if ($userTables -gt 0) { 'coexist' } else { 'empty' }
  Write-Step "Detected $userTables application table(s) -> $Mode mode"
}

Push-Location $serverDir
try {
  if ($Mode -eq 'empty') {
    Write-Step 'Empty database: applying every migration with sqlcmd + migrate resolve'
    Apply-PendingMigrations
  } else {
    Backup-Database
    Apply-PendingMigrations
  }

  Write-Step 'Migration status'
  & npx prisma migrate status
  if ($LASTEXITCODE -ne 0) { throw 'prisma migrate status reported an issue.' }

  if (-not $SkipGenerate) {
    Write-Step 'Generating Prisma clients'
    & npm run db:generate
    if ($LASTEXITCODE -ne 0) { throw 'npm run db:generate failed.' }
  } else {
    Write-Warning 'Skipping prisma generate (-SkipGenerate). Run `npm run db:generate` when no dev server holds the engine DLL.'
  }

  Write-Host ''
  Write-Host "Provisioning complete for [$Database] ($Mode mode)." -ForegroundColor Green
  if ($Mode -eq 'coexist') {
    Write-Host 'Next: copy server/config/branch.example.json to branch.json on each PC and set its branchId.'
  }
} finally {
  Pop-Location
}

# A skipped/declined native command earlier can leave $LASTEXITCODE set; every real failure above
# throws, so reaching here means provisioning succeeded.
exit 0
