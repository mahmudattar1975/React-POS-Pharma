import { PrismaClient } from '../../node_modules/.prisma/dotnet-pos-client/index.js';

// Separate connection for the dotnet-pos tables. The main `prisma` client in ./prisma.ts points at
// this app's own database (`dotnet_pos` on this machine, separate tables); Incentive/Profit rules
// and their ledger live in dotnet_pos (commission_item and pos/pos_item), so they need their own
// client and datasource.
export const dotnetPos = new PrismaClient();
