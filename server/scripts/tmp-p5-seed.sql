SET NOCOUNT ON;
INSERT INTO dbo.MasterDataChangeLog (companyId, entityType, entityId, operation, payloadJson, changedBy)
VALUES ('cc-co-001', 'Item', 'tmp-p5-1', 'upsert',
'{"id":"tmp-p5-1","barcode":"TMP5PULL1","nameAr":"TMP5","nameEn":"TMP PULL ITEM","unit":"BOX","category":"Test","basePrice":9,"vatRate":15,"barcodes":["TMP5PULL1","TMP5ALIAS1"]}',
'verify-p5');
SELECT CAST(SCOPE_IDENTITY() AS INT) AS seq;
