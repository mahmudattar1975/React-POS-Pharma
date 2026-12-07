import fs from 'node:fs';
const dict = fs.readFileSync('F:/SOURCE/React/Pharmacy-App/src/i18n/translations.ts', 'utf8');
const keys = new Set([...dict.matchAll(/^\s+"((?:[^"\\]|\\.)*)":/gm)].map((m) => m[1].replace(/\\"/g, '"')));
const candidates = [
'Items','Masters','Categories','Units','Brands','Locations','Category','Unit','Brand','Location',
'Add Category','Add Unit','Add Brand','Add Location','Edit Category','Edit Unit','Edit Brand','Edit Location',
'All','Active only','Discontinued only','Activate','Disable','Code','English name','Arabic name','Parent category',
'Status','Actions','Edit','Add','Cancel','Save Changes','Top level (no parent)',
'Search categories code / English / Arabic','Search units code / English / Arabic','Search brands code / English / Arabic','Search locations code / English / Arabic',
'No master rows match this search.','Codes are assigned once by the SQL master and stay read-only on edit. Deactivate a row instead of deleting it, so existing items keep resolving.',
'Code is stable — it cannot be changed after the row is created.','Leave blank to assign the next code automatically.',
'English name and Arabic name are both required.','Main → subcategory → item; leave empty for a main category.',
'Active — available in the Item Master dropdowns','not in Brands master','Linked to dbo.BrandMaster',
'Regulatory & handling flags','Requires prescription','Prescription details are required at the till','Controlled drug',
'Schedule or psychotropic medicine','Taxable','Standard-rated line — the VAT rate below decides the amount',
'Temperature sensitive','Needs cold-chain storage and handling','Requires serial number','Each pack is reported to SFDA / RSD',
'Narcotic','Narcotic schedule — keep in the controlled register',
];
for (const k of candidates) console.log(`${keys.has(k) ? 'HAS' : 'OUT'}\t${k}`);
