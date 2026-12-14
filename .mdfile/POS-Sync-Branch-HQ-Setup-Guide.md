# POS Sync — دليل إعداد المزامنة بين صيدلية فرعية وفرع رئيسي (HQ)

خطوات تنفيذية بالترتيب على جهازين: **HQ** (الفرع الرئيسي/المركزي) و**الصيدلية الفرعية**.
نفّذ HQ أولاً ثم الفرع. الخلفية التقنية والتحقق الحي موثّقان في `pos-sync-phase1-analysis.md` (أقسام 10–16).

> مبدأ أساسي: المبيعات عند الفرع لا تتوقف أبداً لعدم الاتصال — الـ Sync يعمل في الخلفية بـ Outbox/ACK/Retry.

---

## أولاً: على جهاز HQ (المركزي)

### 1) تجهيز الكود
```powershell
git pull
npm run build:all
```

### 2) قاعدة البيانات
- **قاعدة جديدة**: أنشئ قاعدة `dotnet_pos_hq` ثم طبّق كل الـ migrations بـ sqlcmd بالترتيب
  (القديمة تحتوي `GO` فلا تنجح بـ `prisma migrate deploy`):
```powershell
# من مجلد server
Get-ChildItem prisma\migrations -Directory | Sort-Object Name | ForEach-Object {
  sqlcmd -S <SERVER> -d dotnet_pos_hq -U <USER> -P <PASS> -C -f 65001 -i (Join-Path $_.FullName 'migration.sql')
  npx prisma migrate resolve --applied $_.Name
}
```
- **قاعدة موجودة أصلاً**: طبّق آخر migrationين فقط بنفس الطريقة:
  `20261209310000_sale_lines_incentive_columns` و`20261209320000_audit_columns_backfill`.

### 3) زرع بيانات الأساس في HQ
- سطر في جدول `branches` لكل فرع سيزامن (نفس `id` و`companyId` المستخدمين محلياً، مثال: `cc-br-001` / `cc-co-001`).
- **استورد الأصناف في HQ من شاشة الاستيراد** — خطوة حاسمة: البيع المُدفوع من الفرع يُرفض مركزياً
  إذا الصنف غير موجود في HQ (وسيعيد المحاولة تلقائياً حتى يوجد الصنف).

### 4) إعدادات HQ وتشغيله
في `server/.env` على HQ:
```ini
DATABASE_URL=...;database=dotnet_pos_hq;...
PORT=4300
```
```powershell
npm --prefix server start   # ثم تحقق: http://<HQ>/health
```
> لا تفعّل SYNC على HQ — المركزي يستقبل فقط (`SYNC_ENABLED` يبقى غير مضبوط).

### 5) إصدار اعتماد الفرع (من مجلد `server` وعلى قاعدة HQ)
```powershell
npx tsx src/sync/provisionClientCli.ts --branch=cc-br-001
```
سيظهر `SYNC_CLIENT_SECRET=...` **مرة واحدة فقط** — انسخه الآن واحفظه بأمان
(يُخزَّن في قاعدة HQ كـ SHA-256 hash فقط، ولا يمكن استرجاعه).

### 6) الشبكة
الفرع يجب أن يصل إلى HQ على منفذ الخادم. عبر الإنترنت استخدم رابط **HTTPS** بشهادة صالحة
(Reverse Proxy) أو VPN — لا ترسل سر الماكينة فوق HTTP صافٍ.

---

## ثانياً: على جهاز الصيدلية (الفرع)

### 7) الكود وهوية الفرع
```powershell
git pull
npm run build:all
```
تأكد أن `server/config/branch.json` يحتوي `branchId` الفرع الصحيح (مثال `cc-br-001`) —
يجب أن يطابق `branchId` الذي جُهّز في الخطوة 5.

### 8) إعدادات Sync في `server/.env` الفرع
```ini
SYNC_ENABLED=true
SYNC_CENTRAL_URL=https://<HQ>
SYNC_CLIENT_ID=sync-cc-br-001
SYNC_CLIENT_SECRET=<السر من الخطوة 5>
SYNC_INTERVAL_SECONDS=30
```

### 9) إعادة تشغيل خادم الفرع
```powershell
npm --prefix server start
```
> عند انقطاع الإنترنت تستمر المبيعات محلياً؛ الرسائل تتراكم في `SyncOutbox` وتُدفع عند عودة الاتصال.

---

## ثالثاً: التحقق (بعد أول بيع من الفرع)
```sql
-- على قاعدة الفرع: يجب أن تظهر الرسالة acked
SELECT entityId, status, attempts, lastError FROM dbo.SyncOutbox ORDER BY sequenceNo DESC;
```
```sql
-- على قاعدة HQ: نسخة البيع بأعمدة المصدر + إيصال applied
SELECT id, originBranchId, sourceMessageId, syncedAt FROM dbo.sales WHERE originBranchId='cc-br-001';
SELECT * FROM dbo.SyncInbox;
SELECT * FROM dbo.SyncReceipts;
```
وفي الواجهة:
- عند الفرع: شريط حالة المزامنة أسفل القائمة الجانبية (متصل/معلّق/فاشل + عداد المعلّق وآخر مزامنة).
- عند HQ: قسم **Branch Sync Monitoring** في تبويب تقارير التوريد، وتحته **Stock reconciliation**.

اتجاه الماستر (HQ-wins): تعديلات الأصناف تتم في HQ، وتسحبها الفروع تلقائياً في دورة الـ Worker التالية.

---

## استكشاف الأخطاء
| العَرَض | السبب والحل |
|---|---|
| `401` في `SyncLog` عند الفرع | خطأ في `SYNC_CLIENT_ID/SECRET` — أعد التجهيز من HQ بـ `--rotate` وحدّث `.env` الفرع |
| رسائل `pending/failed` تكبر | HQ غير متاح من الفرع (شبكة/رابط)، أو صنف ناقص في HQ — راجع `lastError` في `SyncOutbox` |
| رسالة `dead` بعد 10 محاولات | عالج السبب أولاً ثم أعد الرسالة للانتظار: تحديث `status='pending', attempts=0, nextRetryAt=NULL` حيث `status='dead'` |
| الماستر لا يصل الفرع | تأكد أن كتابة الأصناف تتم من HQ (سجل التغيّرات يُكتب عند الاستيراد في HQ)، ثم انتظر دورة الـ Worker (حسب `SYNC_INTERVAL_SECONDS`) |
| `Invalid-CSR`/مشكلات ZATCA | لا علاقة لها بالـ Sync — مسار ZATCA مستقل تماماً |

## ملاحظات تشغيلية
- أبقِ **نفس إصدار الكود** على الجهازين دائماً (نفس رضمة Git).
- سر كل فرع مستقل؛ تدويره بأمر `--rotate` لا يؤثر على الفروع الأخرى.
- هوية الفرع تُؤخذ دائماً من اعتماد الماكينة — لا تُقبل JWT مستخدمين على نقاط `/api/sync/push|pull`.
- احتفاظ الـ Outbox المُقرّ 30 يوماً: صفوف `acked` تُنظّف دورياً ولا تؤثر على التشغيل.
- البيانات التي لا يجب أن تصل الفرع أبداً: التكلفة والموردون (محجوبة على السلك في أي DTO).
