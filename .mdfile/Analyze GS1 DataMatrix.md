# TASK: Analyze and Implement Saudi SFDA GS1 DataMatrix Barcode Reader

Act as a Senior Software Architect, .NET 10 Developer, React Developer, SQL Server DBA, and GS1 Healthcare Barcode Specialist.

## 1. Project Context

We are developing a Pharmacy POS / ERP system using:

- Frontend: React (Create React App)
- Backend: ASP.NET Core Web API (.NET 10)
- Database: Microsoft SQL Server
- Environment: Windows
- Business: Pharmacy operations in Saudi Arabia

The system must support Saudi SFDA pharmaceutical barcode standards and GS1 DataMatrix decoding.

## 2. First Task: Analyze Existing Implementation

Before modifying any code:

1. Locate and read the complete file:
   `read_qr_barcode_string`
   or its corresponding Markdown/source file in the project.

2. Analyze its existing barcode-reading and parsing logic.

3. Identify:
   - Supported barcode formats.
   - How the raw scanner string is received.
   - How GS1 Application Identifiers are detected.
   - How FNC1 and ASCII 29 separators are handled.
   - How GTIN, SN, EXP and BN are extracted.
   - Existing bugs and missing functionality.

4. Inspect the existing React barcode scanner component and its API integration.

5. Inspect the existing ItemMaster database structure.

6. Produce an analysis report before changing any files.

Do not assume the existing implementation is correct.

## 3. Saudi SFDA Barcode Standard

Implement GS1 DataMatrix parsing using these Application Identifiers:

| AI | Field | Format |
|---|---|---|
| 01 | GTIN | 14 numeric digits |
| 21 | Serial Number | Up to 20 alphanumeric characters |
| 17 | Expiry Date | YYMMDD |
| 10 | Batch/Lot Number | Up to 20 alphanumeric characters |

The parser must support:

- GS1 DataMatrix.
- Scanner keyboard-wedge input.
- AIM identifier `]d2`.
- FNC1 and ASCII Group Separator (29).
- Variable-length Application Identifiers.
- Different valid AI sequences.
- GS1 strings with and without the scanner's AIM identifier.
- GS1 strings containing ASCII 29.
- Leading zeros in GTIN.

Important: Never assume that a variable-length field ends at a fixed position. Parse according to GS1 rules and separators.

## 4. Required Parsing Examples

Implement automated tests using the following example:

Raw barcode:

`]d2010628000000000021X123456789SFDA\u001D1715100810123SFDA`

Expected result:

```json
{
  "gtin": "06280000000000",
  "serialNumber": "X123456789SFDA",
  "expiryDate": "2015-10-08",
  "batchNumber": "123SFDA"
}
```

Also test:

- GTIN + SN + EXP + BN.
- GTIN + EXP + BN + SN.
- Different AI sequences.
- Variable-length serial numbers.
- Variable-length batch numbers.
- ASCII 29 separators.
- Missing separators.
- Invalid GTIN.
- Invalid date.
- Missing GTIN.
- Missing mandatory fields.
- Ordinary EAN-13 / EAN-8 barcodes.
- UPC-A barcodes.
- Unknown or unsupported barcode formats.

Do not accept ambiguous or malformed data as a valid pharmaceutical barcode.

## 5. Backend Architecture (.NET 10)

Create a reusable service:

`IGs1BarcodeParser`

Implementation:

`Gs1BarcodeParser`

Suggested method:

```csharp
Gs1BarcodeResult Parse(string rawBarcode);
```

Create a result DTO:

```csharp
public class Gs1BarcodeResult
{
    public string? Gtin { get; set; }
    public string? SerialNumber { get; set; }
    public string? BatchNumber { get; set; }
    public DateOnly? ExpiryDate { get; set; }

    public bool IsValid { get; set; }
    public string? BarcodeType { get; set; }
    public string? ErrorMessage { get; set; }
    public string? RawBarcode { get; set; }
}
```

Requirements:

- Follow SOLID principles.
- Use Dependency Injection.
- Separate parsing from database operations.
- Do not put parsing logic inside controllers.
- Preserve leading zeros.
- Use invariant date parsing.
- Return clear validation errors.
- Add unit tests.

## 6. React POS Integration

Integrate barcode reading into the existing Item Master and POS screens.

Expected workflow:

1. Cashier scans the medicine DataMatrix.
2. React captures the complete scanner string.
3. Send the raw string to the backend.
4. Backend parses the GS1 barcode.
5. Search ItemMaster using GTIN.
6. Retrieve the matching medicine.
7. Identify the scanned batch.
8. Retrieve its expiration date.
9. Retrieve its serial number.
10. Add the medicine to the invoice.

The scanner must support rapid successive scans without losing characters.

Do not interrupt the cashier's normal barcode scanning workflow.

## 7. SQL Server Database

Inspect existing tables before proposing schema changes.

Check whether the system already has:

- ItemMaster
- ItemBarcode
- ItemBatch
- ItemSerialNumber
- ItemUnit

If appropriate, recommend a normalized structure supporting:

- GTIN.
- Internal item number.
- Batch number.
- Expiration date.
- Unique serial number.
- Packaging unit.
- Barcode type.

Do not create duplicate tables or modify production data without approval.

GTIN must be stored as VARCHAR, not numeric, to preserve leading zeros.

## 8. Important Pharmacy Business Rules

- One medicine can have multiple GTINs.
- One medicine can have multiple batches.
- Each batch can have a different expiration date.
- Each serialized package has a unique serial number.
- The same GTIN can appear with different batches and serial numbers.
- Expired products must be identified.
- Duplicate serial numbers must be detected.
- Invalid or incomplete pharmaceutical barcodes must not silently enter inventory.
- Do not treat serial number as item number.
- Do not confuse GTIN with the internal pharmacy ItemNo.

## 9. Performance Requirements

The system may contain 100,000+ medicine items and multiple barcodes per medicine.

Implement:

- Indexed GTIN lookup.
- Efficient barcode parsing.
- No unnecessary full-table scans.
- Asynchronous API calls.
- Scanner input debouncing only where appropriate.
- No unnecessary API calls for every individual scanner character.

## 10. Deliverables

Complete the work in this order:

Phase 1: Existing source code analysis.

Phase 2: GS1 parser implementation.

Phase 3: Unit tests with valid and invalid samples.

Phase 4: .NET API integration.

Phase 5: React POS scanner integration.

Phase 6: SQL Server integration and indexing recommendations.

Phase 7: End-to-end testing.

For every modified file, explain the changes.

Provide:

- Architecture report.
- Identified bugs.
- Complete source code.
- SQL scripts if required.
- Unit test results.
- API examples.
- React integration details.
- Deployment considerations.

## 11. Strict Development Rules

IMPORTANT:

- Do not rewrite the entire application.
- Do not replace existing business logic unnecessarily.
- Do not change existing database structures without first explaining why.
- Do not invent GTIN values.
- Do not truncate leading zeros.
- Do not ignore ASCII 29.
- Do not assume every barcode is a QR code.
- Do not assume every barcode is GS1 DataMatrix.
- Do not claim SFDA verification merely because a barcode parses successfully.

Start by analyzing the existing `.mdfile\read_qr_barcode_string` file and related scanner code. Report findings and implementation recommendations before modifying the project.