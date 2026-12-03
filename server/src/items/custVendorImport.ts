// CLI: load the RATEEL vendor / customer files (D:\RATEEL\vendor.txt, D:\RATEEL\CosmatcVendor.txt) into
// the CustVendor master.
//
//   npm run custvendor:import
//   npm run custvendor:import -- --file D:\RATEEL\vendor.txt
//
// The structured sheet resolves known parties by code or bilingual name and creates unknown ones with
// the next sequential VEN-##### number; the plain name list resolves or creates from the names alone.
// No stock, batches or items are touched here, only the CustVendor master.
import 'dotenv/config';
import { prisma } from '../db/prisma.js';
import { applyCustVendorRows, readCustVendorFile, CUST_VENDOR_FILE_DEFAULT } from './custVendor.js';

interface Options {
  files: string[];
}

function parseArgs(argv: string[]): Options {
  const files: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file') {
      const value = argv[i + 1];
      if (!value) throw new Error('--file requires a path.');
      files.push(value);
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: npm run custvendor:import -- [--file <path>]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (files.length > 0) return { files };
  return { files: [process.env.CUST_VENDOR_FILE?.trim() || CUST_VENDOR_FILE_DEFAULT, 'D:\\RATEEL\\CosmatcVendor.txt'] };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const summary = { files: options.files, total: 0, created: 0, updated: 0 };
  for (const file of options.files) {
    const rows = await readCustVendorFile(file);
    const result = await applyCustVendorRows(prisma, rows);
    summary.total += result.total;
    summary.created += result.created;
    summary.updated += result.updated;
  }
  console.log(JSON.stringify(summary));
}

main().catch((err) => {
  console.error(`Cust vendor import failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
