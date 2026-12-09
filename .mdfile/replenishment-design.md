# تصميم نظام «النواقص والتوريد» (Replenishment)
### من طلب الفرع → الفرع الرئيسي → أمر الشراء → التوزيع على الفروع

| | |
|---|---|
| **الإصدار** | 1.0 — مسودة للاعتماد |
| **التاريخ** | 2026-12-09 |
| **النطاق** | تحليل + تصميم واجهات + نموذج بيانات + قواعد حساب + خطة تنفيذ |
| **المرجع البصري** | `docs/mockups/replenishment.html` (نموذج تفاعلي RTL) |
| **يلتزم بـ** | `.mdfile/Maindeign.md` (Data Integrity أولاً، ثم صحة منطق العمل، ثم الأداء) |

---

## 0. الملخص التنفيذي

المشكلة ليست «شاشة طلب»، بل **فصل مسؤولية القرار**:

- **الفرع** يعرف ماذا يُباع فعلاً، لكنه لا يعرف أسعار الموردين ولا يملك رأس المال.
- **الفرع الرئيسي** يملك المخزون والموردين، لكنه لا يرى النقص اليومي في كل فرع.
- **المورد** يحتاج كمية مجمّعة ومؤكدة، لا طلبات متفرقة.

لذلك يُقسم الحل إلى ثلاث وثائق منفصلة، وهذا أهم قرار في التصميم:

| الوثيقة | من ينشئها | ماذا تعني | لا تعني |
|---|---|---|---|
| **طلب توريد فرع** (Branch Replenishment Request) | الفرع | «أحتاج هذه الأصناف بهذه الكميات» | ليست أمر شراء، ولا حركة مخزون |
| **خطة توريد / أمر شراء** (Supply Plan / PO) | الفرع الرئيسي | «سأشتري من المورد كذا» | ليست تحويلاً للفرع |
| **تحويل مخزون** (Stock Transfer) | الفرع الرئيسي (اعتماد) | «نقلت فعلاً من رصيد الفرع الرئيسي» | لا تُنشأ إلا بعد توفّر دفعات (Batches) |

**المعادلة الأساسية:**

> كمية الطلب = (معدل البيع اليومي × 30 يوماً) + مخزون الأمان − المخزون القابل للبيع − الكميات القادمة
> ثم تُقرَّب لأعلى حسب وحدة الشراء (كرتون/عبوة) وحد أدنى للمورد.

**قرار جوهري:** الـ30 يوماً هي **تغطية بعد الاستلام**، وليست «30 يوماً بما فيها مهلة التوريد». المهلة تُغطّى بمخزون الأمان + الكميات القادمة، ويُنبَّه الفرع عندما تصبح التغطية أقل من المهلة.

**ما يميز التصميم:**
1. كل كمية مقترحة لها زر **«لماذا؟»** يعرض المعادلة وأرقامها — الثقة في الاقتراح هي نصف نجاح النظام.
2. **منع الطلب المزدوج**: الطلبات المفتوحة والكميات القادمة تُخصم تلقائياً من الاقتراح.
3. **الوحدة الأساسية واحدة**: كل الحسابات في أصغر وحدة (قرص/قطعة)، والعرض والطلب بوحدة الشراء (علبة/كرتون) مع معامل تحويل محفوظ.
4. **الفرع لا يرى التكلفة**؛ يرى الكمية والحالة فقط. التكلفة والتوريد لصلاحية HQ.
5. **تجميع الطلب في HQ يقلّل مخزون الأمان** (Risk Pooling) بدلاً من جمع احتياطيات كل فرع.
6. **قابل للعمل بدون إنترنت للعرض**، والإرسال فقط عند الاتصال (بنفس نمط تحويلات المخزون الحالية).

---

## 1. المشكلة والنطاق

### 1.1 داخل النطاق
- تحديد الأصناف المباعة التي ستُوشك على النفاد في كل فرع.
- اقتراح كمية الطلب لكل صنف/فرع، مع تعديل يدوي مُسبَّب.
- دورة حياة طلب الفرع (مسودة → إرسال → اعتماد/رفض جزئي → توريد → استلام → إغلاق).
- شاشة الفرع الرئيسي: تجميع طلبات الفروع + مخزون HQ + مخزون الأمان + الكميات القادمة → كمية الشراء من المورد.
- تقسيم أمر الشراء حسب المورد، مع MOQ/وحدة الشراء/العروض.
- توزيع المتاح على الفروع (أولوية + عدالة) وإنشاء تحويلات مخزون بدفعات FEFO.
- تقارير: نسبة التلبية، زمن الدورة، أيام النفاد، التغطية، الفائض/قرب الانتهاء.
- سياسات قابلة للضبط لكل شركة/فرع/فئة/صنف.

### 1.2 خارج النطاق (المرحلة الحالية)
- محرك تنبؤ متقدم (ARIMA/ML) — يُترك كتحسين لاحق.
- التكامل الآلي مع بوابات الموزعين (NUPCO/النهدي/الدواء) — البداية بتصدير Excel/PDF/واتساب.
- إدارة عروض الموردين التنافسية آلياً — تُعرض كبيانات مساندة فقط.
- التسعير بين الفروع (Transfer Pricing) — حركة كمية فقط.

---

## 2. تحليل الوضع الحالي في Pharmacy-App

### 2.1 ما يمكن إعادة استخدامه فوراً

| المكوّن الحالي | ما يقدمه | كيف يُستخدم |
|---|---|---|
| `Item.reorderLevel` / `maxLevel` | حد أدنى/أقصى للصنف | نقطة إعادة الطلب وسقف الكمية |
| `Item.pack` + `utils/packUnits.ts` | سلّم العبوة (كرتون/علبة/شريط/قرص) | تحويل الحساب إلى وحدة الشراء |
| `Item.cartonQty` | عدد العبوات في الكرتون | تقريب الكمية لأعلى |
| `Item.vendorNo` | المورد المفضل | تجميع أمر الشراء |
| `Item.costPrice` | تكلفة تقديرية | عرض القيمة (HQ فقط) |
| `Batch` (per branch) | `qtyOnHand`, `expiryDate`, `costPrice` | المخزون القابل للبيع + FEFO |
| `Sale` / `SaleLine` | `qty`, `returnedQty`, التاريخ، الفرع | معدل البيع الفعلي |
| `ReturnRecord` / `ReturnLine` | المرتجعات | صافي البيع |
| `PurchaseInvoice` | فاتورة المورد + الدفعات + البونص + خصومات متتالية | الاستلام وربطه بأمر الشراء |
| `StockTransfer` + `server/routes/stockTransfers.ts` | اعتماد أدمن + خصم مشروط `qtyOnHand >= qty` | التوزيع الفعلي |
| `server/reports/branchSummary.ts` | نمط التقارير المركزية + عزل الفرع | نمط بناء تقارير التوريد |
| `src/i18n` | ترجمة ar/en | نصوص الشاشة |
| `pendingSyncStore` | إعادة المحاولة الآمنة (Idempotent) | إرسال الطلب من الشبكات الضعيفة |

### 2.2 الفجوات الحقيقية

| الفجوة | الأثر | الحل في التصميم |
|---|---|---|
| لا يوجد مفهوم «فرع رئيسي» | لا يمكن توجيه الطلب | `Branch.isHq` أو إعداد `HQ_BRANCH_ID` في `server/config` |
| لا توجد وثيقة «طلب فرع» | الطلبات تُدار بالواتساب/الورق | جدولا `replenishment_requests` + lines |
| لا توجد طبقة «أمر شراء» | الشراء يبدأ من الفاتورة مباشرة | `purchase_orders` قبل `PurchaseInvoice` |
| لا يوجد تجميع يومي للمبيعات | استعلام كل صنف من ملايين السطور | `item_daily_sales` (Snapshot) |
| `SaleLine` بلا فهرس على `itemId` | بطء تقارير الأصناف | فهارس مستهدفة + جدول التجميع |
| لا توجد مهلة مورد/MOQ | كمية شراء غير واقعية | `Vendor.leadTimeDays`, `minOrderValue`, وسياسة MOQ |
| لا توجد سياسة لكل فرع | نفس الحد لكل الفروع | `replenishment_policies` بأولوية item > category > branch > company |
| لا توجد مراقبة «طلب مفتوح» | طلب مزدوج لنفس الصنف | خصم `inbound` + منع تكرار الطلب المفتوح |
| لا توجد صلاحية إخفاء التكلفة | الفرع يرى أسعار الشراء | DTO منفصل للفرع (بلا cost) |

> **ملاحظة تنفيذية:** لا تُغيَّر حركة المخزون الحالية. طلب الفرع **لا يحرك مخزوناً**؛ أول حركة فعلية تحدث عند اعتماد التحويل في `stockTransfers` أو عند استلام فاتورة المورد.

---

## 3. ما تعلمناه من أنظمة إعادة التوريد الحديثة

### 3.1 المبادئ الثمانية المعتمدة

1. **نقطة إعادة الطلب = استهلاك المهلة + مخزون الأمان**، وليست رقماً ثابتاً. ([1])
2. **المراجعة الدورية (Periodic Review)** تناسب الصيدلية: مراجعة يومية/أسبوعية ورفع المخزون إلى هدف تغطية، بدلاً من مراقبة لحظية معقدة. ([3])
3. **مخزون الأمان يعتمد على مستوى الخدمة وتقلب الطلب والمهلة**، لا على «نسبة ثابتة» فقط؛ والافتراضي العملي 95% خدمة. ([2])
4. **Min–Max وحده لا يكفي**: دراسة 2026 جمعت ABC-VEN مع Min-Max في صيدلية مستشفى، فانخفضت حوادث النفاد الشهرية من 28 إلى 12، مع تحسّن في التوريد المركزي. ([4])
5. **التصنيف ABC/FSN ضروري**: في 6 صيدليات مجتمعية، ‎10% من الأصناف تمثل ‎70% من الإنفاق والربح، و‎3.2% فقط تُصرف بمعدل ≥ مرة/يوم. أي أن **تغطية 30 يوماً لكل الأصناف ستُفرط في تخزين بطيء الحركة**. ([5])
6. **تجميع الطلب (Risk Pooling)** يقلل الاحتياطي المطلوب في HQ مقارنة بجمع احتياطيات الفروع.
7. **الصلاحية جزء من قرار الكمية**: لا معنى لطلب 30 يوماً لصنف تنتهي صلاحيته بعد 45 يوماً ومهلة مورده 10 أيام.
8. **القابلية للتفسير**: كل رقم آلي يجب أن يُشرح ويُعدَّل ويُسجَّل؛ وإلا سيتجاوزه الموظفون ويعود العمل للواتساب.

### 3.2 ما لا نأخذه حرفياً
- **EOQ** ([6]) يفترض طلباً ثابتاً وتكلفة طلب/حيازة معروفة؛ صيدلية التجزئة لا تملك هذه المعطيات بدقة. نستخدمه كمبدأ فقط (تقليل عدد الطلبات الصغيرة)، لا كصيغة إلزامية.
- **التنبؤ الموسمي** يطبق فقط حيث توجد بيانات سنة كاملة، وبمعامل مقيّد (0.7–1.3) حتى لا يتحول خطأ التنبؤ إلى مخزون ميت.

---

## 4. المصطلحات

| المصطلح | التعريف |
|---|---|
| **الوحدة الأساسية (Base Unit)** | أصغر وحدة تُحسب بها الكمية: قرص/قطعة/مل. |
| **وحدة الطلب (Order Unit)** | الوحدة التي يطلبها الفرع أو يشتريها HQ: علبة/كرتون. |
| **معامل التحويل (Pack Factor)** | عدد الوحدات الأساسية في وحدة الطلب، يُجمَّد وقت الطلب. |
| **المخزون القابل للبيع (Sellable Stock)** | مجموع `qtyOnHand` للدفعات غير المنتهية والتي لا تنتهي خلال `nearExpiryDays`. |
| **القادم (Inbound)** | طلبات معتمدة لم تُستلم + تحويلات قادمة + أوامر شراء مفتوحة (حسب المستوى). |
| **ADD** | متوسط البيع اليومي الصافي (Average Daily Demand). |
| **التغطية (Cover Days)** | المخزون ÷ ADD. |
| **نقطة إعادة الطلب (ROP)** | ADD × مهلة التوريد + مخزون الأمان. |
| **هدف التغطية** | 30 يوماً افتراضياً بعد الاستلام. |
| **حالة حرجة** | التغطية ≤ مهلة الفرع (1–2 يوم) أو المخزون = 0 مع وجود مبيعات. |

---

## 5. قواعد الحساب (القاعدة المرجعية)

### 5.1 على مستوى الفرع

لكل صنف `i` وفرع `b` بتاريخ `d`:

```
صافي المباع(30) = Σ (SaleLine.qty − ReturnLine.qty) خلال 30 يوماً
ADD = صافي المباع(30) / 30

إذا صافي المباع(30) = 0 و صافي المباع(90) > 0:
      ADD = صافي المباع(90) / 90          // تراجع للبطيء الحركة
إذا صافي المباع(90) = 0:
      ADD = 0                              // لا اقتراح آلي

المخزون القابل للبيع = Σ Batch.qtyOnHand
                       حيث Expiry > (اليوم + nearExpiryDays)
                       و Batch.qtyOnHand > 0

القادم = Σ كميات الطلبات المفتوحة/المعتمدة غير المستلمة
        + Σ كميات التحويلات القادمة غير المستلمة

التغطية = المخزون القابل للبيع / ADD        (∞ إذا ADD = 0)

مخزون الأمان:
  الوضع البسيط (افتراضي):  safety = ADD × safetyDays             // 3 أيام
  الوضع الإحصائي (اختياري): safety = z(95%) × σ(الطلب اليومي) × √(مهلة الفرع + 1)
                           z = 1.65

الهدف = ADD × coverDays + safety
إذا maxLevel > 0: الهدف = min(الهدف, maxLevel)
إذا reorderLevel > 0: الهدف = max(الهدف, reorderLevel)

الكمية المقترحة = ceilToMultiple(الهدف − المخزون − القادم, orderMultiple)
إذا الكمية < minOrderQty: الكمية = minOrderQty (مع تحذير "أقل من حد المورد")
إذا الكمية < 0: الكمية = 0
```

**قواعد إضافية:**
- `orderMultiple = packFactor` (عدد الوحدات الأساسية في كرتون/علبة الشراء)، مع إمكانية تجاوزه بسياسة الصنف.
- إذا كان الصنف جديداً (أول بيع < 14 يوماً): لا نضاعف تقديراً غير موثوق؛ الهدف = `reorderLevel` أو متوسط فئته، ويُوسم **«صنف جديد — تقدير يدوي»**.
- إذا `ADD = 0` و`المخزون > 0`: **لا اقتراح** ويظهر في «راكد» لا في «نواقص».
- إذا `ADD = 0` و`المخزون = 0`: يظهر فقط عند البحث اليدوي (لأنه غير مباع).
- **الطلب المعلق**: إذا يوجد طلب مفتوح لنفس الصنف، لا يُقترح مرة أخرى؛ يظهر «قيد التوريد» مع رابط الطلب.

### 5.2 مثال محسوب (بانادول أدفانس)

| المدخل | القيمة |
|---|---|
| صافي المباع 30 يوم | 300 علبة |
| ADD | 10 علبة/يوم |
| المخزون القابل للبيع | 38 (45 − 7 تنتهي خلال 90 يوماً) |
| مهلة الفرع | 2 يوم |
| مخزون الأمان (3 أيام) | 30 |
| هدف التغطية | 330 |
| الكمية قبل التقريب | 330 − 38 − 0 = **292** |
| معامل الكرتون | 12 |
| **الكمية المقترحة** | **300** (25 كرتون) |
| التغطية بعد الاستلام | (38 + 300) ÷ 10 = **33.8 يوم** |

### 5.3 على مستوى الفرع الرئيسي

```
طلب الفروع = Σ الكميات المعتمدة (لا المعلقة) لكل فرع
             [يمكن تبديل العرض لإظهار المعلّق أيضاً]

حاجة HQ الذاتية = ADD_HQ × 30 + safety_HQ
                   (لو HQ مستودع فقط ولا يبيع تجزئة: = 0)

المتاح الفعلي = مخزون HQ القابل للبيع − المحجوز لتحويلات معتمدة لم تُنفَّذ
القادم = أوامر شراء مفتوحة لم تُستلم + تحويلات داخلية قادمة

صافي الحاجة = طلب الفروع + حاجة HQ − المتاح الفعلي − القادم

كمية الشراء = ceilToMultiple(max(0, صافي الحاجة), orderMultiple)
مع مراعاة MOQ وحد المورد الأدنى للفاتورة
```

**نقطة مهمة:** لا نجمع «مخزون الأمان» لكل فرع ثم نطلب به. عند HQ نحسب الأمان على **الطلب المجمّع** (σ الكلي)، وهو أقل من مجموع σ الفروع بسبب التجميع — هذا هو Risk Pooling.

### 5.4 سقف الصلاحية

```
إذا shelfLifeDays معروف:
   أقصى كمية تُطلب = ADD_المجمّع × (shelfLifeDays − مهلة المورد − 15)
   الكمية = min(الكمية, أقصى كمية)
   ويظهر تحذير: "الصلاحية لا تسمح بتغطية 30 يوماً — اطلب عبوة أصغر"
```

### 5.5 التوزيع (Allocation)

1. **حرج** (تغطية ≤ مهلة الفرع، أو نفد مع مبيعات): يأخذ أولاً.
2. **تحت الحد الأدنى**.
3. **الباقي**: توزيع نسبي على الطلب (`qty × demand / totalDemand`)، مع تقريب لأعلى لأصغر عبوة.
4. يُحتفظ بمخزون أمان HQ لا يُوزَّع.
5. **FEFO**: تُختار الدفعات الأقرب انتهاءً أولاً، بشرط وصولها للفرع قبل انتهائها بهامش.
6. **العجز**: يبقى في الطلب كـ **Backorder** مرتبط بأمر الشراء وETA.

### 5.6 معالجة الحالات الخاصة

| الحالة | القرار |
|---|---|
| مرتجعات > مبيعات | صافي = 0 (لا سالب) |
| صنف موقوف `isActive=false` | لا اقتراح مطلقاً |
| صنف متحكم به (مخدرات) | يمر بنفس الدورة لكن مع اعتماد HQ إلزامي وسجل تدقيق |
| سلسلة تبريد | وسم + منع التحويل بين فروع غير مجهزة (خارج النطاق الحالي، يُنبَّه) |
| صنف بدون باركود | يظهر بالبحث النصي/رقم الصنف |
| `maxLevel < reorderLevel` | خطأ بيانات: يظهر تحذير ولا يُطبَّق السقف حتى التصحيح |
| طلب مفتوح + نقص جديد | يُضاف للطلب المفتوح (Merge) أو طلب تكميلي بسبب، لا طلب موازٍ |
| انخفاض المخزون أثناء الطلب | الطلب يجمّد Snapshot؛ لا يتغير بعد الإرسال |
| تغيّر معامل العبوة | يُحفظ `packFactor` مع السطر؛ يظهر تنبيه إذا تغيّر لاحقاً |
| انقطاع الشبكة | حفظ مسودة محلياً + إرسال آمن Idempotent عند العودة |

---

## 6. تدفق العمل (To-Be)

```mermaid
flowchart LR
  subgraph B[الفرع]
    A1[اقتراح النواقص آلياً] --> A2[مراجعة وتعديل الكميات]
    A2 --> A3[إرسال طلب توريد]
    A6[استلام وتأكيد] --> A7[إغلاق الطلب]
  end
  subgraph H[الفرع الرئيسي]
    A3 --> H1[صندوق طلبات الفروع]
    H1 --> H2{اعتماد؟}
    H2 -- رفض --> H3[إشعار الفرع بالسبب]
    H2 -- اعتماد كلي/جزئي --> H4[خطة التوريد المجمّعة]
    H4 --> H5{متاح في HQ؟}
    H5 -- نعم --> H6[توزيع + تحويل مخزون]
    H5 -- لا --> H7[أمر شراء للمورد]
    H7 --> H8[استلام من المورد]
    H8 --> H6
    H6 --> A6
    H7 -. ETA .-> A3
  end
  subgraph S[المورد]
    H7 --> S1[تأكيد/شحن]
    S1 --> H8
  end
```

### 6.1 دورة حياة طلب الفرع

```
draft → submitted → approved | partially_approved | rejected
      → allocated → fulfilled → received → closed
                     ↘ backorder (بانتظار مورد)
أي حالة قبل الاستلام: cancelled (بسبب)
```

### 6.2 دورة أمر الشراء

```
draft → sent → confirmed → partially_received → received → closed
                 ↘ cancelled
```

### 6.3 اتفاقيات الخدمة (SLA) المقترحة
- طلب حرج: مراجعة HQ خلال **4 ساعات عمل**.
- طلب عادي: خلال **يوم عمل**.
- إشعار تلقائي عند تجاوز SLA (للمشتريات ومدير الفرع).
- تذكير يومي 8:00 بأصناف ستغطي أقل من 7 أيام.

---

## 7. الأدوار والصلاحيات

| الصلاحية | كاشير/صيدلي فرع | مدير فرع | مشتريات HQ | أمين مستودع HQ | مالك/أدمن |
|---|---|---|---|---|---|
| رؤية النواقص | ✅ فرعه فقط | ✅ فرعه | ✅ الكل | ✅ الكل | ✅ الكل |
| تعديل كمية مقترحة | ✅ بسبب | ✅ | — | — | ✅ |
| إرسال طلب | ✅ | ✅ | — | — | ✅ |
| اعتماد طلب فرع | — | ✅ (حسب الحد) | ✅ | — | ✅ |
| رؤية التكلفة/المورد | ❌ | ❌ (افتراضي) | ✅ | ✅ | ✅ |
| إنشاء أمر شراء | — | — | ✅ | — | ✅ |
| اعتماد تحويل مخزون | — | — | ✅ | ✅ | ✅ |
| تعديل السياسات | — | — | ✅ | — | ✅ |

> القاعدة الأمنية: `companyId` و`branchId` من **التوكن** لا من الـ payload — نفس نمط `tenantOf` و`resolveBranchScope` الموجود.

---

## 8. تصميم الواجهات

### 8.1 بنية التنقل (IA)

```
التوريد (Replenishment)
├── النواقص والطلب            ← الفرع (افتراضي للكاشير)
├── طلبات الفروع              ← HQ Inbox
├── خطة التوريد               ← HQ تجميع + أمر شراء
├── التوزيع                   ← HQ تحويلات
├── السياسات                  ← HQ/المالك
└── تقارير التوريد
```

توضع في الشريط الجانبي ضمن مجموعة «المشتريات والتوريد»، مع إظهار عناصر HQ فقط لمن يملك الصلاحية. المسار المقترح: `/replenishment/:view`، ويُحمَّل كـ `React.lazy` (ليس مسار الكاشير الساخن)، مع إبقاء النواقص قابلة للتحميل المسبق للفرع.

### 8.2 الشاشة A — «النواقص والطلب» (الفرع)

**الهدف:** قرار سريع: ماذا أطلب الآن، وكم؟

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ النواقص والطلب        [فرع الرياض — العليا]   آخر تحديث 09:42   [تحديث]     │
│ أصناف ستنفد خلال 30 يوماً بناءً على مبيعات آخر 30 يوماً                      │
├──────────────────────────────────────────────────────────────────────────────┤
│ [حرج 3] [≤ 7 أيام 5] [≤ 30 يوم 8] [نفد 2] [راكد 14]      🔍 بحث/باركود     │
├──────────────────────────────────────────────────────────────────────────────┤
│ ☐  الصنف                    المخزون  مبيعات30  يومي  التغطية  المقترح       │
│ ☑  بانادول أدفانس 500مجم     45       300     10.0   ▓▓░░░ 3.8    [− 300 +] │
│ ☑  أوجمنتين 1جم              8        84      2.8    ▓░░░░ 2.9    [− 90  +] │
│ ☐  فولتارين جل 50جم          0        45      1.5    ░░░░░ 0.0    [− 54  +] │
│ ☑  أنسولين لانتوس ❄          4        12      0.4    ▓▓░░░ 10.0   [− 10  +] │
├──────────────────────────────────────────────────────────────────────────────┤
│ محدَّد 3 أصناف · 400 وحدة           [حفظ مسودة]  [مراجعة الطلب 3]           │
└──────────────────────────────────────────────────────────────────────────────┘
```

**المكوّنات:**
- **KPI Strip** أعلى الجدول: حرج / سينفد ≤7 / ≤30 / نفد / راكد (قابلة للنقر كفلاتر).
- **فلاتر ذكية**: الكل، حرج، ≤7، ≤30، نفد، راكد، بدون حركة، قريب الانتهاء.
- **جدول قابل للفرز** افتراضياً حسب التغطية تصاعدياً.
- **عمود «لماذا؟»** داخل اسم الصنف أو زر ⓘ: يفتح Drawer بالتفصيل.
- **Stepper** للكمية بوحدة الشراء، مع إظهار الوحدة الأساسية أسفله (300 علبة = 25 كرتون).
- **شريط سفلي ثابت** (Sticky) لا يختفي أثناء التمرير.
- **حالة «قيد التوريد»**: صف باهت + شارة + رابط الطلب، والكمية غير قابلة للتعديل.
- **زر «طلب يدوي»** للصنف غير المباع أو الجديد.

**Drawer «لماذا هذه الكمية؟»:**
```
بانادول أدفانس 500 مجم
مبيعات 30 يوم: 300   مرتجعات: 0   صافي: 300
المتوسط اليومي: 10.0
المخزون القابل للبيع: 38 (من 45، استُبعد 7 تنتهي خلال 90 يوماً)
القادم: 0
مخزون الأمان: 3 أيام = 30
الهدف: 30 يوماً = 330
الكمية: 330 − 38 = 292 → تقريب 300 (25 كرتون × 12)
التغطية بعد الاستلام: 33.8 يوم
[تعديل هدف التغطية: 30 ▾]  [إعادة الحساب]
```
يعرض أيضاً شريط مبيعات أسبوعية (SVG بسيط) وآخر استلام فقط — دون سعر أو مورد (بيانات HQ).

**نموذج الإرسال:**
- ملخص الأصناف والكميات.
- `neededBy` (تاريخ الحاجة) + أولوية (عادي/عاجل/حرج).
- ملاحظة اختيارية.
- «إرسال» → رقم طلب + حالة + إشعار.

**قواعد UX:**
- لا يمكن الإرسال بدون صنف واحد.
- عند تعديل الكمية بأكثر من ±20% عن الاقتراح: حقل «سبب التعديل» إلزامي (قائمة + ملاحظة).
- تحذير فوري إذا تجاوزت الكمية `maxLevel`.
- زر «تجاهل هذه الدورة» مع سبب وتأجيل 7/14/30 يوماً.

### 8.3 الشاشة B — «طلبات الفروع» (HQ Inbox)

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ طلبات الفروع    [تحتاج مراجعة 4] [معتمدة 2] [متأخرة 1]        [تصدير]       │
├─────────────────────────────────────────────────────────────────────────────┤
│ ▸ BR-REQ-000142  الرياض — العليا   6 أصناف   منذ ساعتين   [اعتماد] [رفض]   │
│ ▸ BR-REQ-000143  جدة — الروضة      4 أصناف   منذ 5 ساعات  ⚠ SLA            │
│ ▸ BR-REQ-000144  الدمام — الشاطئ    3 أصناف   أمس           [عرض]           │
└─────────────────────────────────────────────────────────────────────────────┘
```

- صف قابل للتوسّع يعرض السطور: المطلوب / المعتمد / المتاح HQ / المقترح.
- **اعتماد جزئي لكل سطر** مع سبب (نقص، صلاحية، بديل).
- زر «دمج في خطة التوريد».
- Timeline لكل طلب (أرسل → روجع → اعتمد → شحن → استلم).
- فلاتر: الفرع، الحالة، العمر، الأولوية، الصنف.

### 8.4 الشاشة C — «خطة التوريد» (HQ)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ خطة التوريد        طلبات الفروع 408 · مخزون HQ 240 · صافي النقص 564   [إنشاء أوامر]│
├──────────────────────────────────────────────────────────────────────────────┤
│ ☑ الصنف          طلب الفروع  مخزونHQ  حاجةHQ  قادم  صافي  المقترح  المورد   │
│ ☑ بانادول        408          240      396     0     564   564     المتحدة  │
│ ☑ أوجمنتين       120          40       99      0     179   180     المتحدة  │
│ ☑ فولتارين        90          0        132     0     222   222     المتحدة  │
│ ☑ أنسولين❄       20           8        33      0     45    45      السعودية │
├──────────────────────────────────────────────────────────────────────────────┤
│ إجمالي تقديري: 18,980 ر.س · 3 موردين · 6 أصناف        [معاينة أوامر الشراء] │
└──────────────────────────────────────────────────────────────────────────────┘
```

- تجميع حسب المورد (Accordion) مع MOQ وحد الفاتورة.
- عمود «بعد الشراء»: التغطية المتوقعة.
- تحذير الصلاحية/الراكد/بطيء الحركة.
- مقارنة بديل عند تعدد الموردين (مرحلة 2).
- «إنشاء أوامر شراء» → مسودة قابلة للتعديل → تصدير PDF/Excel/واتساب.

### 8.5 الشاشة D — «التوزيع»

- عمودان: الطلبات المعتمدة (يسار/يمين RTL) × المتاح في HQ.
- اقتراح توزيع تلقائي (حرج → نسبي) قابل للسحب والتعديل.
- يعرض FEFO: الدفعة، الصلاحية، الكمية.
- «إنشاء تحويلات» → وثيقة لكل فرع (نفس `StockTransfer` الحالي) بحالة `pending` للاعتماد.
- عجز → «Backorder» مع ETA من أمر الشراء.

### 8.6 الشاشة E — «السياسات»

- جدول قابل للتعديل: النطاق (شركة/فرع/فئة/صنف)، أيام التغطية، أيام الأمان، مستوى الخدمة، مهلة الفرع، مضاعف الطلب، MOQ، سقف التغطية، استبعاد من الاقتراح.
- معاينة أثر التغيير قبل الحفظ (كم صنف/كم قيمة).
- سجل تغييرات (Audit).

### 8.7 الشاشة F — «تقارير التوريد»
- نسبة التلبية (Fill Rate) لكل فرع/مورد.
- زمن الدورة (Submit → Receive) متوسط/P95.
- أيام النفاد لكل صنف.
- قيمة الفائض وقرب الانتهاء.
- دقة الاقتراح (Accepted vs Edited).
- OTIF الموردين.

### 8.8 نظام التصميم (Design Tokens)

| العنصر | القيمة |
|---|---|
| الخط | IBM Plex Sans Arabic / Segoe UI |
| اللون الأساسي | `#0F766E` (Teal 700) |
| نجاح / تحذير / خطر | `#15803D` / `#B45309` / `#B91C1C` |
| خلفية / سطح | `#F5F7F6` / `#FFFFFF` |
| الحدود | `#E2E8E5` |
| نصف القطر | 12–16px |
| المسافات | 4/8/12/16/24/32 |
| الأرقام | أرقام لاتينية مع `tabular-nums` وفصل آلاف |

- لا يُستخدم اللون وحده للتعبير عن الحالة: شارة + نص + أيقونة.
- RTL كامل: خصائص CSS المنطقية (`margin-inline-start`)، قلب الأيقونات الاتجاهية، والأرقام داخل `dir="ltr"`.

### 8.9 حالات الواجهة
- **Loading**: Skeleton للصفوف وليس Spinner يغطي الشاشة.
- **Empty**: «لا توجد نواقص الآن» + زر «عرض الأصناف الراكدة» + آخر تحديث.
- **Error**: رسالة قابلة لإعادة المحاولة + حفظ المسودة.
- **Offline**: شريط «أنت غير متصل — يمكنك العرض والحفظ، والإرسال يتطلب اتصالاً».
- **Stale**: إذا مرّ أكثر من 15 دقيقة على الحساب، شارة «بيانات قد تكون قديمة» + تحديث.

### 8.10 الوصولية (Accessibility)
- WCAG 2.2 AA، تباين ≥ 4.5:1.
- `table` دلالي مع `caption` و`th scope`، و`aria-live` لعدّاد المحدد والرسائل.
- كل زر أيقوني له `aria-label` عربي.
- دعم لوحة المفاتيح: `/` للبحث، `Space` لتحديد الصف، `Enter` للتفاصيل، `Esc` للإغلاق.
- أهداف لمس ≥ 44px (الفرع قد يستخدم تابلت).
- عدم الاعتماد على Hover فقط.

### 8.11 الجوال/التابلت
- بطاقات بدل الجدول على < 900px: الصنف، التغطية، الكمية، زر تفاصيل.
- الشريط السفلي يبقى ثابتاً.
- لا يُخفى أي عمود حرج؛ تُختصر الأعمدة الثانوية في Drawer.

### 8.12 الطباعة/المشاركة
- «طلب فرع» PDF/Excel، و«أمر شراء» PDF لكل مورد.
- نص واتساب جاهز (شائع في السوق): رقم الطلب + الأصناف + الكميات + تاريخ الحاجة.
- لا تُطبع التكلفة في نسخة الفرع.

---

## 9. نموذج البيانات المقترح

> الأنواع تتبع SQL Server الحالي: `NVARCHAR`, `DECIMAL(12,3)`, `INT`, `DATETIME2`. المعرّفات النصية كما في الجداول الحالية.
> **قاعدة:** كل الكميات في السطور تُخزَّن بالوحدة الأساسية (`baseQty`) + تُحفظ وحدة الطلب ومعاملها للعرض والتدقيق.

### 9.1 تعديلات على الجداول القائمة

```sql
-- الفرع الرئيسي (أو جدول إعدادات إن كان HQ واحداً لكل شركة)
ALTER TABLE branches ADD isHq BIT NOT NULL CONSTRAINT DF_branches_isHq DEFAULT 0;
ALTER TABLE branches ADD hqPriority INT NULL;          -- ترتيب التوزيع عند تعدد المستودعات

-- المورد: شروط عملية للشراء
ALTER TABLE vendors ADD leadTimeDays INT NULL;         -- متوسط المهلة
ALTER TABLE vendors ADD minOrderValue DECIMAL(12,3) NULL;
ALTER TABLE vendors ADD orderCutoffDay NVARCHAR(20) NULL;

-- الصنف: صلاحية ومهلة اختيارية
ALTER TABLE items ADD shelfLifeDays INT NULL;
ALTER TABLE items ADD supplierLeadTimeDays INT NULL;
ALTER TABLE items ADD excludeFromAutoSuggest BIT NOT NULL DEFAULT 0;
```

### 9.2 جدول تجميع المبيعات اليومي (أساس الأداء)

```sql
CREATE TABLE item_daily_sales (
  companyId   NVARCHAR(100) NOT NULL,
  branchId    NVARCHAR(100) NOT NULL,
  itemId      DECIMAL(8,0)  NOT NULL,
  salesDate   DATE          NOT NULL,
  qtySold     INT           NOT NULL,
  qtyReturned INT           NOT NULL,
  netQty      INT           NOT NULL,
  revenue     DECIMAL(12,3) NOT NULL,
  invoiceCount INT          NOT NULL,
  CONSTRAINT PK_item_daily_sales PRIMARY KEY (companyId, branchId, itemId, salesDate)
);
CREATE INDEX IX_ids_branch_date ON item_daily_sales (companyId, branchId, salesDate) INCLUDE (itemId, netQty);
CREATE INDEX IX_ids_item_date   ON item_daily_sales (companyId, itemId, salesDate) INCLUDE (branchId, netQty);
```

**التحديث:** إعادة بناء آخر 3 أيام nightly من `sale_lines`/`return_lines` + تحديث اليوم الحالي كل 15 دقيقة. إعادة البناء Idempotent (حذف اليوم ثم إدراجه) — لا تعتمد على تراكم retries.

### 9.3 وثيقة طلب الفرع

```sql
CREATE TABLE replenishment_requests (
  id            NVARCHAR(100) NOT NULL PRIMARY KEY,
  requestNo     NVARCHAR(50)  NOT NULL,
  companyId     NVARCHAR(100) NOT NULL,
  branchId      NVARCHAR(100) NOT NULL,
  status        NVARCHAR(30)  NOT NULL,   -- draft|submitted|approved|partially_approved|rejected|allocated|fulfilled|received|closed|cancelled
  priority      NVARCHAR(20)  NOT NULL DEFAULT 'normal',
  neededBy      DATE          NULL,
  notes         NVARCHAR(1000) NULL,
  requestedBy   NVARCHAR(100) NOT NULL,
  submittedAt   DATETIME2     NULL,
  reviewedBy    NVARCHAR(100) NULL,
  reviewedAt    DATETIME2     NULL,
  reviewNote    NVARCHAR(1000) NULL,
  idempotencyKey NVARCHAR(100) NULL,
  rowVersion    INT           NOT NULL DEFAULT 1, -- Optimistic concurrency
  createdAt     DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
  updatedAt     DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_rr_no UNIQUE (companyId, requestNo),
  CONSTRAINT UQ_rr_idem UNIQUE (companyId, idempotencyKey)
);
CREATE INDEX IX_rr_branch_status ON replenishment_requests (companyId, branchId, status, submittedAt);
CREATE INDEX IX_rr_company_status ON replenishment_requests (companyId, status, submittedAt);
```

```sql
CREATE TABLE replenishment_request_lines (
  id            NVARCHAR(100) NOT NULL PRIMARY KEY,
  requestId     NVARCHAR(100) NOT NULL,
  lineNo        INT           NOT NULL,
  itemId        DECIMAL(8,0)  NOT NULL,
  itemNameEn    NVARCHAR(100) NOT NULL,
  itemNameAr    NVARCHAR(100) NOT NULL,
  baseUnit      NVARCHAR(20)  NOT NULL,     -- tablet/piece
  orderUnit     NVARCHAR(20)  NOT NULL,     -- box/carton
  packFactor    INT           NOT NULL,     -- base units per order unit (snapshot)
  requestedQty  INT           NOT NULL,     -- in order unit (ما يراه المستخدم)
  baseQty       INT           NOT NULL,     -- requestedQty * packFactor
  approvedQty   INT           NULL,         -- order unit
  allocatedQty  INT           NULL,         -- order unit
  fulfilledQty  INT           NULL,         -- order unit
  stockSnapshot INT           NOT NULL,
  physicalStockSnapshot INT   NOT NULL,
  avgDailySales DECIMAL(12,4) NOT NULL,
  coverDays     DECIMAL(8,2)  NOT NULL,
  reorderLevel  INT           NULL,
  maxLevel      INT           NULL,
  reasonCode    NVARCHAR(30)  NOT NULL,     -- out_of_stock|below_reorder|cover_lt_7|manual|new_item
  overrideReason NVARCHAR(300) NULL,
  unitCostSnapshot DECIMAL(12,3) NULL,      -- HQ only
  lineStatus    NVARCHAR(20)  NOT NULL DEFAULT 'pending',
  CONSTRAINT FK_rrl_request FOREIGN KEY (requestId) REFERENCES replenishment_requests(id),
  CONSTRAINT UQ_rrl_line UNIQUE (requestId, lineNo)
);
CREATE INDEX IX_rrl_request ON replenishment_request_lines (requestId);
CREATE INDEX IX_rrl_item_status ON replenishment_request_lines (itemId, lineStatus) INCLUDE (baseQty, approvedQty, allocatedQty);
```

### 9.4 السياسات

```sql
CREATE TABLE replenishment_policies (
  id            NVARCHAR(100) NOT NULL PRIMARY KEY,
  companyId     NVARCHAR(100) NOT NULL,
  scopeType     NVARCHAR(20)  NOT NULL,   -- company|branch|category|item
  scopeId       NVARCHAR(100) NULL,       -- branchId / categoryId / itemId (NULL للشركة)
  coverDays     INT           NOT NULL DEFAULT 30,
  safetyMode    NVARCHAR(20)  NOT NULL DEFAULT 'days', -- days|statistical
  safetyDays    INT           NOT NULL DEFAULT 3,
  serviceLevel  DECIMAL(6,4)  NOT NULL DEFAULT 0.95,
  branchLeadTimeDays INT      NOT NULL DEFAULT 2,
  salesWindowDays INT         NOT NULL DEFAULT 30,
  maxCoverDays  INT           NOT NULL DEFAULT 45,
  nearExpiryDays INT          NOT NULL DEFAULT 90,
  minOrderQty   INT           NOT NULL DEFAULT 0,
  orderMultipleOverride INT   NULL,
  autoSuggest   BIT           NOT NULL DEFAULT 1,
  updatedBy     NVARCHAR(100) NULL,
  updatedAt     DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_rp_scope ON replenishment_policies (companyId, scopeType, scopeId);
```

**أولوية التطبيق:** `item` > `category` > `branch` > `company` (الأكثر تخصيصاً يفوز، وكل حقل مستقل).

### 9.5 أوامر الشراء

```sql
CREATE TABLE purchase_orders (
  id            NVARCHAR(100) NOT NULL PRIMARY KEY,
  poNo          NVARCHAR(50)  NOT NULL,
  companyId     NVARCHAR(100) NOT NULL,
  branchId      NVARCHAR(100) NOT NULL,   -- HQ
  vendorId      NVARCHAR(100) NOT NULL,
  status        NVARCHAR(30)  NOT NULL,   -- draft|sent|confirmed|partially_received|received|closed|cancelled
  orderDate     DATE          NOT NULL,
  expectedDate  DATE          NULL,
  currency      NVARCHAR(3)   NOT NULL DEFAULT 'SAR',
  subtotal      DECIMAL(12,3) NOT NULL DEFAULT 0,
  vat           DECIMAL(12,3) NOT NULL DEFAULT 0,
  total         DECIMAL(12,3) NOT NULL DEFAULT 0,
  notes         NVARCHAR(1000) NULL,
  createdBy     NVARCHAR(100) NOT NULL,
  approvedBy    NVARCHAR(100) NULL,
  snapshotRunId NVARCHAR(100) NULL,
  CONSTRAINT UQ_po_no UNIQUE (companyId, poNo)
);
CREATE INDEX IX_po_vendor_status ON purchase_orders (companyId, vendorId, status, orderDate);
CREATE INDEX IX_po_status_eta ON purchase_orders (companyId, status, expectedDate);

CREATE TABLE purchase_order_lines (
  id            NVARCHAR(100) NOT NULL PRIMARY KEY,
  poId          NVARCHAR(100) NOT NULL,
  lineNo        INT           NOT NULL,
  itemId        DECIMAL(8,0)  NOT NULL,
  orderUnit     NVARCHAR(20)  NOT NULL,
  packFactor    INT           NOT NULL,
  orderedQty    INT           NOT NULL,    -- order unit
  baseQty       INT           NOT NULL,
  unitCost      DECIMAL(12,3) NOT NULL,
  discount1Percent DECIMAL(6,4) NOT NULL DEFAULT 0,
  discount2Percent DECIMAL(6,4) NOT NULL DEFAULT 0,
  discount3Percent DECIMAL(6,4) NOT NULL DEFAULT 0,
  bonusQty      INT           NOT NULL DEFAULT 0,
  receivedQty   INT           NOT NULL DEFAULT 0,
  lineTotal     DECIMAL(12,3) NOT NULL,
  CONSTRAINT FK_pol_po FOREIGN KEY (poId) REFERENCES purchase_orders(id),
  CONSTRAINT UQ_pol_line UNIQUE (poId, lineNo)
);
CREATE INDEX IX_pol_item ON purchase_order_lines (itemId);
```

**ربط الطلب بأمر الشراء** (لأن سطر شراء واحداً قد يغطي عدة فروع):

```sql
CREATE TABLE purchase_order_sources (
  poLineId      NVARCHAR(100) NOT NULL,
  requestLineId NVARCHAR(100) NOT NULL,
  qtyBase       INT           NOT NULL,
  CONSTRAINT PK_pos PRIMARY KEY (poLineId, requestLineId)
);
```

### 9.6 ربط التحويل بالطلب

```sql
ALTER TABLE stock_transfers ADD sourceRequestId NVARCHAR(100) NULL;
ALTER TABLE stock_transfer_lines ADD sourceRequestLineId NVARCHAR(100) NULL;
CREATE INDEX IX_st_request ON stock_transfers (sourceRequestId);
```

### 9.7 Snapshot للاقتراحات (اختياري لكنه مهم للتدقيق)

```sql
CREATE TABLE replenishment_snapshots (
  runId       NVARCHAR(100) NOT NULL,
  companyId   NVARCHAR(100) NOT NULL,
  branchId    NVARCHAR(100) NOT NULL,
  itemId      DECIMAL(8,0)  NOT NULL,
  asOf        DATETIME2     NOT NULL,
  stockQty    INT           NOT NULL,
  inboundQty  INT           NOT NULL,
  avgDaily    DECIMAL(12,4) NOT NULL,
  coverDays   DECIMAL(8,2)  NOT NULL,
  suggestedQty INT          NOT NULL,
  reasonCode  NVARCHAR(30)  NOT NULL,
  policyJson  NVARCHAR(MAX) NULL,
  CONSTRAINT PK_rs PRIMARY KEY (runId, branchId, itemId)
);
CREATE INDEX IX_rs_lookup ON replenishment_snapshots (companyId, branchId, asOf);
```

### 9.8 الفهارس المطلوبة على الجداول الحالية

```sql
-- تجميع المبيعات لكل صنف (الاستعلام الأثقل)
CREATE INDEX IX_sale_lines_sale_item
  ON sale_lines (saleId, itemId) INCLUDE (qty, returnedQty);

-- ربط المرتجع بسطر البيع
CREATE INDEX IX_return_lines_sale_line
  ON return_lines (saleLineId) INCLUDE (qty);

-- تجميع مخزون الفرع لكل صنف
CREATE INDEX IX_batches_stock
  ON batches (companyId, branchId, itemId)
  INCLUDE (qtyOnHand, expiryDate);

-- العمودان موجودان أصلاً: sales(companyId, branchId, date), purchase_invoices(companyId, branchId, date)
```

> تُقاس الفهارس بـ Execution Plan وLogical Reads قبل/بعد، ولا تُضاف فهارس “احتياطية” بلا استعلام يقودها (وفق Maindeign §1).

---

## 10. واجهات API المقترحة

جميعها تحت `/api/replenishment`، مع `tenantOf(req)` و`resolveBranchScope`:

| Method | المسار | الوصف |
|---|---|---|
| GET | `/suggestions?branchId=&coverDays=&window=&reason=&search=&cursor=&limit=50` | اقتراحات الفرع (server-side paging) |
| GET | `/suggestions/:itemId/explain?branchId=` | تفصيل المعادلة + مبيعات أسبوعية |
| POST | `/requests` | إنشاء/إرسال طلب (Idempotency-Key) |
| GET | `/requests?status=&branchId=&from=&to=&cursor=` | قائمة الطلبات |
| GET | `/requests/:id` | تفاصيل + Timeline |
| POST | `/requests/:id/approve` | اعتماد كلي/جزئي `{lines:[{lineId,approvedQty}], note}` |
| POST | `/requests/:id/reject` | رفض بسبب |
| POST | `/requests/:id/cancel` | إلغاء بسبب |
| GET | `/hq/consolidation?includePending=false` | تجميع HQ + حاجة HQ + القادم |
| POST | `/hq/orders` | إنشاء أوامر شراء حسب المورد `{vendorId, lines, expectedDate}` |
| GET | `/hq/orders` / `/hq/orders/:id` | متابعة أوامر الشراء |
| POST | `/hq/allocate/preview` | معاينة التوزيع |
| POST | `/hq/allocate/confirm` | إنشاء تحويلات |
| GET/PUT | `/policies` | قراءة/تعديل السياسات |
| GET | `/reports/fill-rate` | نسبة التلبية |
| GET | `/reports/cycle-time` | زمن الدورة |
| GET | `/reports/stockouts` | أيام النفاد |

**قواعد الاستجابة:**
- Projection صريح (لا `SELECT *`)، وDTO منفصل: `BranchSuggestionDTO` بلا `cost`، و`HqSuggestionDTO` بالتكلفة.
- `cursor` بدل `offset` للقوائم الكبيرة.
- أخطاء غير مسرّبة (لا SQL/stack).
- `409` عند تعارض `rowVersion`، و`409` عند تكرار `idempotencyKey` بنفس المحتوى (يعيد الطلب الأصلي).

**مثال استجابة مختصرة:**

```json
{
  "asOf": "2026-12-09T09:42:00Z",
  "branchId": "cc-br-001",
  "policy": { "coverDays": 30, "safetyDays": 3, "leadTimeDays": 2 },
  "rows": [
    {
      "itemId": "1001",
      "nameAr": "بانادول أدفانس 500 مجم",
      "barcode": "6281001001234",
      "stock": 45,
      "inbound": 0,
      "sold30": 300,
      "returns30": 0,
      "avgDaily": 10,
      "coverDays": 3.8,
      "targetQty": 330,
      "suggestedQty": 300,
      "orderUnit": "carton",
      "packFactor": 12,
      "reason": "cover_lt_7",
      "severity": "critical",
      "openRequest": null,
      "expiringSoonQty": 7
    }
  ],
  "total": 8,
  "nextCursor": null
}
```

---

## 11. قواعد العمل والاستثناءات (ملخص تنفيذي للتنفيذ)

1. **لا طلب بدون صنف مباع** إلا يدوياً.
2. **لا طلب مكرر** لنفس الصنف والفرع أثناء وجود طلب مفتوح.
3. **الكميات كلها بالوحدة الأساسية داخلياً**؛ العرض بوحدة الشراء.
4. **السقف** `maxLevel` يُطبَّق، و**الحد الأدنى** `reorderLevel` يرفع الهدف فقط عند البطء.
5. **الصلاحية** تُقلّص الكمية، والدفعات المنتهية لا تُحسب متاحة.
6. **الطلبات المعلقة/القادمة** تُخصم دائماً.
7. **الاعتماد الجزئي** يُنشئ Backorder ولا يلغي الباقي.
8. **التكلفة** لا تظهر للفرع.
9. **كل تعديل يدوي** يُسجَّل (من، ماذا، لماذا، قبل/بعد).
10. **التحويل الفعلي** لا يحدث إلا بعد اعتماد HQ، ويُنشئ حركة مخزون واحدة بقفل شرطي.
11. **العمل بلا إنترنت** للعرض والمسودة فقط.
12. **العزل**: شركة/فرع من التوكن، وHQ يتطلب صلاحية.

---

## 12. الأداء

| الطبقة | القرار |
|---|---|
| SQL | تجميع مبيعات يومي (`item_daily_sales`)، فهارس تغطية، لا `SELECT *`، استعلام واحد لكل صفحة |
| الحساب | اقتراحات محسوبة مسبقاً (Snapshot) كل 15 دقيقة + حساب فوري عند الطلب لصفحة واحدة |
| API | Cursor paging 50 صفاً، حقل `total` من استعلام تجميعي منفصل |
| Frontend | `useMemo` للصفوف، Virtualization عند > 200 صف، لا تحميل كتالوج كامل |
| Caching | MemoryCache 5 دقائق للسياسات والموردين؛ إبطال عند التعديل |
| القياس | P95 < 800ms للاقتراحات (10k صنف × 10 فروع)، < 1.5s لخطة HQ؛ Logical Reads قبل/بعد |

**خطة القياس:** سكربت Seed لـ 10k صنف و2M سطر بيع، ثم `SET STATISTICS IO, TIME ON` للاستعلامات الأربعة: الاقتراحات، تفصيل صنف، تجميع HQ، سياسات. تُرفق النتائج في تقرير التنفيذ.

---

## 13. الأمان والتدقيق

- `companyId`/`branchId` من التوكن فقط.
- HQ endpoints محمية بـ `requireAdmin` + صلاحية دور المشتريات.
- إخفاء التكلفة عن الفرع عبر DTO لا عبر CSS.
- Audit Log لكل: إرسال، اعتماد، رفض، تعديل كمية بسبب، إنشاء PO، توزيع، تغيير سياسة.
- Idempotency على الإرسال والاعتماد (شبكات ضعيفة/إعادة محاولة).
- Optimistic concurrency (`rowVersion`) يمنع اعتماد نسخة قديمة.
- لا تُعاد رسائل SQL أو تفاصيل المورد للفرع.

---

## 14. الاختبارات المطلوبة

### 14.1 Unit (دوال نقية في `src/utils/replenishment.ts`)

| # | الحالة | المتوقع |
|---|---|---|
| 1 | 300 مبيع/30، مخزون 45، أمان 3 أيام، كرتون 12 | 288 |
| 2 | نفس الحالة مع 90 يوم = 0 | استخدام 30 |
| 3 | 30 يوم = 0، 90 يوم = 90 | ADD = 1 (وليس 0) |
| 4 | مرتجعات 300 من 300 | ADD = 0، لا اقتراح |
| 5 | مخزون 0 ومبيعات 0 | لا اقتراح |
| 6 | `maxLevel` = 200 والهدف 330 | الهدف 200 |
| 7 | `reorderLevel` = 50 والهدف 20 | الهدف 50 |
| 8 | دفعة تنتهي خلال 60 يوماً و`nearExpiryDays=90` | تُستبعد من المتاح |
| 9 | طلب مفتوح 100 | يُخصم من الاقتراح |
| 10 | معامل 12 والنتيجة 285 | 288 |
| 11 | MOQ 500 والنتيجة 288 | 500 مع تحذير |
| 12 | HQ: طلب 408 + حاجة 396 − مخزون 240 | 564 |
| 13 | توزيع: فرع حرج وفرع عادي والمتاح نصف الحاجة | الحرج أولاً ثم نسبي |
| 14 | صلاحية 45 يوماً ومهلة 10 | سقف الكمية + تحذير |
| 15 | تعارض `rowVersion` | 409 |
| 16 | نفس `idempotencyKey` مرتين | طلب واحد |
| 17 | فرع غير مصرح | 403 |
| 18 | كاشير يطلب رؤية تكلفة | لا يوجد حقل في DTO |

### 14.2 E2E (Playwright)
- فتح النواقص، فلترة «حرج»، تعديل كمية، إرسال، ظهور «قيد التوريد»، ومنع إرسال ثانٍ.
- HQ: استلام الطلب، اعتماد جزئي، ظهور Backorder، إنشاء PO مجمّع حسب المورد.
- التوزيع: إنشاء تحويل، اعتماده، ظهور الحركة في المخزون.
- Offline: تعطيل الشبكة → حفظ مسودة، والإرسال يعرض رسالة واضحة.
- RTL + axe: صفر مخالفات، وترتيب DOM منطقي.
- بذر بيانات معزولة لكل اختبار (نمط `seedData` الحالي، لا مشاركة حالة).

### 14.3 Performance
- 10k صنف/10 فروع/2M سطر: P95 < 800ms للاقتراحات.
- فتح الشاشة لا يجلب أكثر من 50 صفاً.
- لا N+1: استعلام واحد للاقتراحات + واحد للسياسات.

---

## 15. خطة التنفيذ

| المرحلة | النطاق | المخرج | تقدير |
|---|---|---|---|
| **0. الأساس** | `Branch.isHq`, `item_daily_sales`, `replenishment_policies`, فهارس، DTO | Migration + Seed + قياس أداء | 3–5 أيام |
| **1. الفرع** | شاشة النواقص، «لماذا؟»، إرسال طلب، منع التكرار، حالات | شاشة + API + Unit/E2E | 5–7 أيام |
| **2. HQ** | Inbox، اعتماد جزئي، خطة التوريد، PO (مسودة/تصدير) | شاشتان + تقارير أساسية | 6–8 أيام |
| **3. التوزيع** | Allocation، FEFO، تحويلات، Backorder، استلام | ربط كامل بالدورة | 4–6 أيام |
| **4. التلميع** | السياسات، التقارير، الإشعارات، الموسمية، واتساب | إصدار تجريبي | 5–7 أيام |

**الإجمالي التقديري:** 4–6 أسابيع لمطور واحد متمكن، مع اختبارات وأداء. تُنفَّذ المراحل خلف Feature Flag لكل فرع للتحقق التدريجي.

### 15.1 المخاطر والتخفيف
| الخطر | التخفيف |
|---|---|
| دقة المخزون الفعلي منخفضة | جرد افتتاحي + تقرير فروقات + عدم الاعتماد على الاقتراح وحده |
| الإفراط في الطلب للأصناف البطيئة | تصنيف FSN + سقف تغطية + سياسة 30 يوماً للحركة السريعة فقط |
| عدم ثقة الموظفين | «لماذا؟»، تعديل سهل، تجربة على فرع واحد، تدريب |
| البيانات التاريخية ناقصة | Badge «بيانات غير كافية» + تقدير يدوي، لا صمت |
| تعارض مع المخزون المحلي (Local-first) | الطلب لا يحرك مخزوناً؛ التحويل يُعالج عند الاستلام والتسوية |
| مهلة المورد غير معروفة | افتراضي 7 أيام + قياس OTIF تدريجياً |

---

## 16. قرارات مطلوبة من المالك

1. **30 يوماً لكل الأصناف أم حسب الحركة؟** التوصية: 30 للسريع، 21 للمتوسط، Min–Max للبطيء (لتجنب الفائض).
2. **أي فرع هو الرئيسي؟** وهل يبيع تجزئة أم مستودع فقط؟
3. **هل يُعتمد طلب الفرع تلقائياً تحت حد معين** (مثلاً < 2000 ر.س)؟
4. **هل يرى الفرع التكلفة/القيمة؟** التوصية: لا.
5. **هل ننشئ طبقة أوامر شراء الآن أم نبدأ بتصدير فقط؟** التوصية: PO مبسّط + تصدير.
6. **سياسة التوزيع عند النقص:** حرج أولاً أم نسبي؟
7. **هل يُسمح بالبدائل** (نفس المادة/التركيز)؟ ومن يعتمدها؟
8. **اختيار المورد:** المفضل للصنف أم الأفضل سعراً/مهلة؟
9. **حد الصلاحية الحرج:** 90 يوماً؟ وهل تُستبعد الدفعات القريبة من المتاح؟
10. **قناة الإشعار:** داخل النظام فقط أم واتساب/بريد أيضاً؟

---

## 17. المراجع

1. *Reorder point*, Wikipedia. https://en.wikipedia.org/wiki/Reorder_point (accessed 2026-12-09).
2. *Safety stock*, Wikipedia. https://en.wikipedia.org/wiki/Safety_stock (accessed 2026-12-09).
3. *Inventory control*, Wikipedia. https://en.wikipedia.org/wiki/Inventory_control (accessed 2026-12-09).
4. Aprilia P, Hairi FM, Andriani H. **Operational Insights into Hospital Drug Inventory Control Through an Integrated ABC-VEN and Minimum-Maximum Stock Level Approach.** *J Mark Access Health Policy.* 2026;14(4):67. doi:10.3390/jmahp14040067.
5. Jelić AG, Vučenović VT, Vučenović S, et al. **Balancing public health needs and economic sustainability: A dual-matrix model for community pharmacy inventory management.** *Explor Res Clin Soc Pharm.* 2026;22:100727. doi:10.1016/j.rcsop.2026.100727.
6. *Economic order quantity*, Wikipedia. https://en.wikipedia.org/wiki/Economic_order_quantity (accessed 2026-12-09).
7. Yap WS, Cheong WL, Yeap LL. **Pharmacy inventory management practices and constraints in Asia-Pacific hospitals: a systematic review and qualitative synthesis.** *J Pharm Policy Pract.* 2026;19(1):2701922. doi:10.1080/20523211.2026.2701922.
8. Sharma N, Singh K, Madaan N, Jain K. **Beyond Traditional Inventory Matrices: A Multidimensional Inventory and Safety Model for an Outpatient Pharmacy.** *Cureus.* 2026;18(8):e114820. doi:10.7759/cureus.114820.
9. Rojas F, Muñoz-Aguirre LA. **A Service-Constrained Two-Stage Stochastic Programming Framework for Hospital Pharmacy Medication Supply Under Demand Uncertainty.** *Healthcare (Basel).* 2026;14(19):3135. doi:10.3390/healthcare14193135.
10. معايير التطوير المعتمدة — `.mdfile/Maindeign.md`.

---

> **ملاحظة:** النموذج البصري التفاعلي في `docs/mockups/replenishment.html` يوضح الشاشتين (الفرع / الفرع الرئيسي) بنفس الأرقام الواردة في §5.2 و§5.3، ويعمل بالكامل بدون خادم. افتحه في المتصفح لتجربة التدفق.
