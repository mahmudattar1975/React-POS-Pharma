# SEC-07 staging preflight — paste-back template

Run the read-only scripts in `.mdfile/` against **staging only**, then paste back only counts and
status values. Never paste connection strings, passwords, JWT keys, `SECURE_STORE_KEY`, file contents
or full rows containing PHI.

Do **not** apply DDL or deploy code until this preflight is reviewed.

---

## 1. Commands used

```text
PharmaDB:    sqlcmd -E -S <staging-server> -d <staging-pharmadb-name> -b -i .mdfile\SEC07-Staging-Preflight-PharmaDB.sql
dotnet_pos:  sqlcmd -E -S <staging-server> -d dotnet_pos -b -i .mdfile\SEC07-Staging-Preflight-DotnetPos.sql
```

If SQL authentication is required, use your secret store mechanism; do not include credentials here.
Replace only the placeholders with non-secret server/database names.

---

## 2. PharmaDB results

Paste the output table values:

```text
table_name | companyId_column
branches | 
sales |
return_records |
batches |
receiving_backup_events |

table_name | index_name | index_status
...
```

Expected before migration: `companyId_column = absent`, `index_status = absent`.

---

## 3. dotnet_pos results

Paste the output table values:

```text
table_name | CompanyId | BranchId
cashier |
commission_item |
pos |
pos_item |

item_table = 

candidate_branch_or_store_table:
- 

table_name | row_count
cashier |
item |
commission_item |
pos |
pos_item |

duplicate_check | duplicate_group_count
cashier.Username |
commission_item.Barcode |
pos.InvoiceNo |
pos_item(PosId,Barcode) |
```

Expected before DDL: `CompanyId = absent`, `BranchId = absent`. `item_table` is expected `absent` once the `20261207120000_remove_legacy_item_master` script is applied; it must be backfilled and verified first.
If a branch/store master already exists, do not create `dbo.company_branch`; map to it instead.

---

## 4. JSON/file tags only

Run from the repository root. This prints only file names, tags, schema versions and row counts:

```powershell
$dataDir = 'server\data'
if (Test-Path $dataDir) {
  Get-ChildItem -Path $dataDir -Recurse -File -Include *.json,*.jsonl | ForEach-Object {
    $file = $_
    $rows = @()
    if ($file.Extension -eq '.jsonl') {
      $rows = @(Get-Content $file.FullName | Where-Object { $_.Trim() } | ForEach-Object {
        $_ | ConvertFrom-Json -ErrorAction SilentlyContinue
      })
    } else {
      $parsed = Get-Content $file.FullName -Raw | ConvertFrom-Json -ErrorAction SilentlyContinue
      if ($null -ne $parsed) {
        if ($parsed -is [Array]) { $rows = @($parsed) } else { $rows = @($parsed) }
      }
    }
    [PSCustomObject]@{
      File           = $file.FullName
      CompanyTags    = (($rows | ForEach-Object { $_.companyId } | Sort-Object -Unique) -join ',')
      BranchTags     = (($rows | ForEach-Object { $_.branchId } | Sort-Object -Unique) -join ',')
      SchemaVersions = (($rows | ForEach-Object { $_.schemaVersion } | Sort-Object -Unique) -join ',')
      RowCount       = $rows.Count
    }
  } | Format-Table -AutoSize
}
```

Paste only the summary table. Mixed/unknown company tags must be reported, not guessed or edited.

---

## 5. Non-secret validation details

```text
company claim:
branch claim:
algorithm:
issuer:
audience:
tenant company id:
terminal branch id:
admin username:
cashier username:
deploy command/pipeline:
rollback owner/window:
second synthetic tenant/branch for the two-tenant matrix:
confirmation that no production identities or real PHI will be used:
```

---

## 6. Go/no-go from preflight

```text
PharmaDB columns absent as expected: yes/no
dotnet_pos tenant columns absent as expected: yes/no
Duplicate groups requiring review: yes/no
Authoritative branch/store master found: yes/no (name only)
JSON mixed/unknown tags found: yes/no
Owner approves applying staged DDL to staging: yes/no
```
