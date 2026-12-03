// CLI: load the RATEEL corporation master file (D:\RATEEL\Corp.txt) into dbo.Manufacturers.
//
//   npm run corp:import
//   CORP_FILE_PATH=D:\RATEEL\Corp.txt npm run corp:import
//
// The file is read as UTF-16 LE (BOM) tab-separated CORP_NO / CORP_NAME_A / CORP_NAME_E; unknown
// companies are created with a fresh MN### CompanyNo plus the numeric CORP_NO as legacy alias, known
// ones are reused. No stock, batches or items are touched.
import 'dotenv/config';
import { prisma } from '../db/prisma.js';
import {
  CORP_MASTER_FILE_DEFAULT,
  CORP_MASTER_FILE_ENV,
  applyCorpMasterRows,
  readCorpMasterFile,
} from './corpMaster.js';

async function main(): Promise<void> {
  const filePath = process.env[CORP_MASTER_FILE_ENV]?.trim() || CORP_MASTER_FILE_DEFAULT;
  const rows = await readCorpMasterFile(filePath);
  const result = await applyCorpMasterRows(prisma, rows);
  console.log(JSON.stringify({ file: filePath, ...result }));
}

main().catch((err) => {
  console.error(`Corp master import failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
