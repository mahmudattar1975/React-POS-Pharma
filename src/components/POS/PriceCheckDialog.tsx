import { formatMoney, formatQty } from '../../utils/format';
import type { PriceCheckResult } from '../../utils/priceCheck';
import { useT } from '../../i18n';

interface Props {
  open: boolean;
  result: PriceCheckResult | null;
  onClose: () => void;
  onSelectItem?: (itemId: string, query: string) => void;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0', flexWrap: 'wrap' }}>
      <span>{label}</span>
      <span style={{ textAlign: 'end', minWidth: 0, overflowWrap: 'anywhere' }}>{value}</span>
    </div>
  );
}

export default function PriceCheckDialog({ open, result, onClose, onSelectItem }: Props) {
  const tr = useT();
  if (!open || result === null) return null;

  const statusMessage =
    result.status === 'not-found' ? tr('No item found for this barcode.') :
    result.status === 'out-of-stock' ? tr('Item found, but no sellable stock is on hand.') :
    result.status === 'all-batches-expired' ? tr('Stock exists, but every batch is expired.') :
    result.status === 'expired-batch' ? tr('The scanned batch is expired.') :
    result.status === 'no-batch-matched' ? tr('The scanned batch was not found on this branch.') :
    result.status === 'choose-item' ? tr('More than one product uses this barcode. Choose one.') :
    tr('Price check');

  return (
    <div
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12,
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={tr('Price check')}
        style={{
          background: 'var(--mui-palette-background-paper, #fff)',
          color: 'var(--mui-palette-text-primary, inherit)',
          width: '100%', maxWidth: 520, maxHeight: '90vh', overflowY: 'auto',
          padding: 16, borderRadius: 8, boxShadow: '0 8px 32px rgba(0,0,0,0.3)',
        }}
      >
        <h2 style={{ marginTop: 0 }}>{tr('Price check')}</h2>
        <p style={{ overflowWrap: 'anywhere', opacity: 0.75 }}>{tr('Scanned')}: {result.query}</p>

        {(result.itemNameEn || result.itemNameAr) && (
          <header>
            <h3 style={{ marginBottom: 4 }}>{result.itemNameEn || result.itemNameAr}</h3>
            {result.itemNameAr && result.itemNameEn && result.itemNameAr !== result.itemNameEn && (
              <p dir="rtl" style={{ marginTop: 0, opacity: 0.75 }}>{result.itemNameAr}</p>
            )}
          </header>
        )}

        {result.status === 'ok' ? (
          <>
            <section style={{ border: '1px solid currentColor', borderRadius: 4, padding: 8, marginTop: 12 }}>
              <Field label={tr('Unit')} value={result.unit ? tr(result.unit) : '-'} />
              <Field label={tr('VAT-exclusive price')} value={formatMoney(result.unitPriceExclVat ?? 0)} />
              <Field label={tr('Sale price')} value={formatMoney(result.saleUnitPriceExclVat ?? result.unitPriceExclVat ?? 0)} />
              <Field label={tr('Discount')} value={formatMoney(result.discountAmount ?? 0)} />
              <Field label={tr('Net unit price (VAT excluded)')} value={formatMoney(result.netUnitPriceExclVat ?? result.saleUnitPriceExclVat ?? 0)} />
              <Field label={tr('VAT rate')} value={`${formatQty((result.vatRate ?? 0) * 100)}%`} />
              <Field label={tr('VAT amount')} value={formatMoney(result.vatAmount ?? 0)} />
              <hr />
              <Field label={tr('VAT inclusive total')} value={formatMoney(result.totalInclVat ?? 0)} />
            </section>

            <Field label={tr('Offer')} value={result.offerLabel ?? tr('No active offer')} />
            <section style={{ border: '1px solid currentColor', borderRadius: 4, padding: 8, marginTop: 12 }}>
              <Field label={tr('Batch')} value={result.batchNo ?? '-'} />
              <Field label={tr('Expiry')} value={result.expiryDate ?? tr('No expiry')} />
              <Field label={tr('Stock on hand')} value={`${formatQty(result.stockQtyOnHand ?? 0)} ${result.stockUnit ?? ''}`} />
              <Field label={tr('Stock unit')} value={result.stockUnit ? tr(result.stockUnit) : '-'} />
            </section>
            <section style={{ border: '1px solid currentColor', borderRadius: 4, padding: 8, marginTop: 12 }}>
              <Field label={tr('NUPCO')} value={result.nupcoCode ?? '-'} />
              <Field label={tr('Wasfaty')} value={tr(result.wasfatyEligible ? 'Eligible' : 'Not eligible')} />
              <Field label={tr('Wasfaty coverage')} value={tr(result.wasfatyCovered ? 'Covered in this sale' : 'Not covered in this sale')} />
              {result.wasfatyPrice !== undefined && <Field label={tr('Wasfaty price')} value={formatMoney(result.wasfatyPrice)} />}
            </section>
          </>
        ) : (
          <p role="status">{statusMessage}</p>
        )}

        {result.status === 'choose-item' && result.options?.length ? (
          <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            {result.options.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onSelectItem?.(option.id, result.query)}
                style={{ textAlign: 'start' }}
              >
                {option.nameEn || option.nameAr}
                {option.nameAr && option.nameEn && ` — ${option.nameAr}`}
              </button>
            ))}
          </div>
        ) : null}

        <p style={{ opacity: 0.75, fontSize: '0.85rem' }}>{tr('Price check only - nothing was added to this sale.')}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}>{tr('Close')}</button>
        </div>
      </section>
    </div>
  );
}
