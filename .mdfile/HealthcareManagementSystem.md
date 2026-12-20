# التحليل الشامل — نظام إدارة المستوصفات والمراكز الطبية في السعودية (HMS)

**النوع:** Healthcare Management System — Enterprise ERP (Modular Monolith)
**الحالة:** Phase 1–2 تحليل وتصميم مقترح — **لا توجد أي تعديلات على DB أو الكود في هذه المرحلة**، وفق `.mdfile/Maindeign.md`: *Analyze first, propose second, implement third.*
**طريقة التوسيم:** `[verified]` مقروء مباشرة من الكود الحالي · `[proposal]` اقتراح يحتاج اعتماد · `[verify]` معلومة تنظيمية/خارجية يجب تأكيدها من مصدر رسمي قبل التنفيذ.

---

## 0. الخلاصة التنفيذية

المطلوب ليس برنامج مواعيد، بل **نظام دورة مريض كاملة** في مجمّع طبي متعدد العيادات في السعودية:
`استقبال → تسجيل/تحقّق → موعد/صف انتظار → كشف الطبيب (EMR) → أوامر مختبر/أشعة → نتائج → وصفة → صرف من الصيدلية → فوترة وتأمين → ملف تاريخي موحّد`، مع محاسبة حسب **مركز تكلفة لكل عيادة**، وقابلية توسّع لعدة فروع.

**أهم قرارين قبل أي كود:**

1. **لا نستبدل نظام الصيدلية العامل.** الواجهة الحالية React 19 + Vite (ليست CRA كما ورد في الطلب) `[verified]` — `package.json:25-29` — والخادم Express/Prisma على `:4300` بـ Zustand/localStorage local-first، و`dotnet-pos` (.NET 10) منفصل على `:5000` للورديات/الهاردوير. الصيدلية (POS/مخزون/ZATCA/Wasfaty/RSD) ناضجة ومختبَرة؛ HMS يرتبط بها عبر واجهات وأحداث، ولا يُعاد بناؤها.
2. **الخادم الخلفي المستهدف (.NET 10 + EF Core + SQL Server + JWT + Worker) سيكون وحدة HMS جديدة** بجانب الأنظمة القائمة وتشارك نفس قاعدة SQL Server ونفس جدول الهوية (`cashier`/`roles`/`permissions`)، بدل توسيع `dotnet-pos` (المصنوع للكاشير/الهاردوير) أو كتابة HMS داخل Express (مخالف للهدف المعماري). — قرار `D1` للاعتماد.

---

## 1. الجرد الحالي — ما يُعاد استخدامه كما هو [verified]

| البنية القائمة | الدليل | دورها في HMS |
|---|---|---|
| **شركة/فرع (Tenant)** | `server/prisma/schema.prisma:216` `Branch{companyId, code, vatNumber, crNumber, glnNo, costCenterId, isHq}`؛ الفرع يُثبَّت لكل جهاز في `server/config/branch.json` ولا يختاره الكاشير (`.mdfile/branch.md:11-17`) | الـ Branch الحالي = فرع المستوصف/المركز. كل عيادة/طبيب/موعد/لقاء (Encounter) يحمل `companyId+branchId` مُستنتَجَين من التوكن والجهاز — لا يُوثق بـ `BranchId` قادم من الواجهة (قاعدة `Maindeign.md` §7). |
| **هوية وصلاحيات** | `schema.prisma:1259` `Cashier/Role/Permission/RolePermission/CashierBranch/PermissionOverride`؛ JWT (`jose` في Express، JwtBearer في dotnet-pos)؛ `src/types/auth.ts:1-15` RBAC v2 snapshot | تُمدَّد بنفس النمط: أدوار طبية (استقبال، طبيب، ممرض، فني مختبر/أشعة، صيدلي، تأمين، محاسب، مدير طبي) وPermissions جديدة بمُسبّق `hms.*`. لا نظام مصادقة ثانٍ. |
| **مراكز التكلفة** | وحدة قائمة كاملة (`src/components/CostCenters/…`, `src/store/costCenterStore.ts`, `.mdfile/costcenter.md`) بمرجعية Legacy `GLCOSTCNTR`؛ و`Branch.costCenterId` | كل عيادة = Cost Center + Revenue Center (حقول `isRevenueCenter` تُضاف للشجرة). كل رسوم خدمة تُرحَّل ببعد مركز تكلفة واحد أساسي (قاعدة الوثيقة: exactly one primary dimension). |
| **صيدلية/مخزون** | `Item/Unit/Batch/Vendor/Offer/InventoryMovement` (`schema.prisma`)؛ سجل أدوية مقيّدة؛ منع بيع منتهٍ؛ FEFO | صرف الوصفة من نفس المخزون/الدفعات. لا مخزون صيدلية موازٍ داخل HMS. |
| **وصفات** | `src/types/prescriptions.ts:72` سجل وصفة مستقل عن الفاتورة: `prescriberId, lines[].dosage (DOS snapshot مجمّد), dispenseEvents[], status active/partially_dispensed/dispensed/expired/cancelled/blocked` + overrideReason | CPOE الطبيب ينتج نفس كائن الوصفة (مصدره `source='hms'` جديد بجانب `private/wasfaty`)، فيعمل الصرف الجزئي/التكرار elbow-to-elbow مع النظام الحالي دون تعديل منطق الصرف. |
| **بيع/ZATCA/Wasfaty/RSD** | وحدات قائمة: `server/src/{zatca,wasfaty,rsd,ubl}` + واجهات `/zatca-setup, /wasfaty-claims, /rsd-reporting, /prescriptions` (`src/App.tsx:269-287`)؛ قاعدة: "البيع يُسجَّل محلياً أولاً ثم يُرسل، والفشل لا يحجب الكاشير" | فوترة الزيارة تنتهي بفاتورة ZATCA عبر نفس المسار (Phase 1/2)؛ وصفة التأمين تمر عبر Wasfaty/NUPCO؛ صرف الأدوية يولّد بلاغ RSD. أي فشل تكامل خارجي لا يوقف الصرف/التحصيل. |
| **ورديات كاشير** | dotnet-pos .NET 10 (`F:\SOURCE\React\dotnet-pos\dotnet-pos.csproj` net10.0 + EF Core SqlServer 10.0.9 + JwtBearer) + `DrawerGate` | تحصيل الاستقبال/الصيدلية يبقى على نفس الوردية. HMS لا يبني نظام ورديات ثانياً. (انفتاح Phase-d الحالية حول Void يبقى قائماً ويُستكمل لاحقاً.) |
| **أرقام مستندات** | `DocumentCounter{companyId,branchId,docKind,nextValue}` (`schema.prisma:258`) بتخصيص ذرّي داخل Transaction | نفس النمط لـ MRN وأرقام اللقاءات/الأوامر: عدّادات خادمية لكل (شركة، فرع، نوع)، لا توليد من الواجهة. |
| **عميل الصيدلية (Customer)** | `src/types/customer.ts`: `nationalId` (10 أرقام، يوافق `PATIENT_ID_NO` القديم)، `vatNumber` (B2B)، `mainAccountId` أسري (`PATIENT_MAIN_NO`) | جسر مهم: مريض HMS ≠ Customer الصيدلية 1:1. انظر §4.3 وقرار `D3`. |

**ما لا يوجد اليوم إطلاقاً:** Patients بمعنى سريري، MRN، مواعيد/جداول أطباء، عيادات/غرف، لقاءات (Encounters)، ملاحظات سريرية، تشخيصات، أوامر مختبر/أشعة، كتالوج خدمات طبية وأسعار تأمين، مطالبات NPHIES. كلها إضافات HMS صرفة.

---

## 2. الهيكل التنظيمي (القسم C من الطلب)

### 2.1 الكيانات المقترحة `[proposal]` — بأسلوب الجداول الحالية (SQL Server، مفاتيح نصية للرئيسية كـ `branches.id` من نوع `NVarChar(100)`، أو GUID عند اعتماد D2)

```
Companies          (موجودة منطقياً عبر companyId على Branch/Role — تُستخرج كجدول masters عند الحاجة)
Branches           (موجود)  +  BranchSettings: timezone, MRN scheme, operating hours
Departments        id, companyId, branchId?, code, nameAr/En, isClinical   -- طبية/تمريض/مختبر/أشعة/صيدلية/استقبال/تأمين/مالية/إدارة
MedicalSpecialties id, companyId, code, nameAr/En                          -- باطنة، أطفال، أسنان…
Clinics            id, companyId, branchId, departmentId, specialtyId?, costCenterId (إلزامي), revenueCenterId, code, nameAr/En, isActive
ClinicRooms        id, clinicId, branchId, code, name, capacity, equipmentNotes, isActive
MedicalEquipment   id, branchId, roomId?, code, name, status, calibrationDueAt?  -- سجل أصل، لا إدارة صيانة كاملة في MVP
Doctors            id, userId→cashier.id (يربط حساب الدخول), fullNameAr/En,
                   licenseNo (ترخيص SCFHS [verify]), licenseExpiryAt, specialtyId الأساسي, isActive
DoctorSpecialties  (doctorId, specialtyId) PK مركّب       -- طبيب بعدة تخصصات
DoctorClinics      (doctorId, clinicId, branchId, roleInClinic) PK مركّب -- طبيب بعدة عيادات/فروع
DoctorSchedules    id, doctorId, branchId, clinicId, roomId?, dayOfWeek, startTime, endTime, validFrom, validTo, slotMinutes
MedicalStaff       id, userId→cashier.id, staffType (nurse/labTech/radiologyTech/pharmacist/receptionist…), licenseNo?, departmentId
StaffLicenses      id, staffId/doctorId, authority, licenseNo, issuedAt, expiryAt, status  -- تنبيه قبل الانتهاء (Worker)
CostCenters        (موجود) — عيادة ⇒ مركز تكلفة + مركز إيراد
```

### 2.2 قواعد العمل الحاكمة

- **عيادة ← أطباء متعددون** (`DoctorClinics` M:N)، وطبيب قد يعمل في عيادات وفروع متعددين؛ كل انتساب مقيّد بفرع لأن المخزون والورديات والفوترة فرعية.
- **غرف متعددة لكل عيادة**، والجدولة تُسنِد (طبيب × عيادة × غرفة × فترة). تعارض الغرفة أو الطبيب في نفس الفترة يُمنع بقيد/تحقّق خادمي (انظر §5.2).
- **ترخيص ساري شرطٌ للحجز والصرف السريري**: جدولة طبيب منتهٍ ترخيصه، أو وصف أدوية مقيّدة بلا ترخيص صيدلي سارٍ، تُرفض خادمياً (لا واجهة فقط). `[verify]` متطلبات هيئة التخصصات الصحية (SCFHS) لتصنيف الممارسين — تُوثَّق قبل التفعيل الكامل.
- **مركز التكلفة إلزامي للعيادة**: لا يمكن إنشاء عيادة بلا `costCenterId`؛ رسومها تُرحَّل له تلقائياً.

---

## 3. رحلة المريض الكاملة — آلة الحالات (العمود الفقري)

الكائن المحوري هو **اللقاء Encounter** (زيارة واحدة لمريض في يوم/سياق واحد)، وكل شيء آخر (تشخيص، طلبات، وصفة، رسوم) ابنٌ له. بدون Encounter تتحول الشاشات إلى جزر منفصلة.

```
Patient تسجيل/بحث (MRN)
  └─► Appointment محجوز → CheckedIn (استقبال: تحقق هوية/تأمين، دفع/عربون؟)
        └─► Encounter مفتوح ──► WaitingQueue (حسب العيادة)
              ├─► فحص الطبيب: Complaint(SOAP notes) · VitalSigns · Diagnoses(ICD-10)
              ├─►_orders: LabOrder / RadiologyOrder ──► تنفيذ ──► نتيجة/تقرير
              ├─► Prescription (CPOE) ──► صرف صيدلية (Wasfaty إن وُجد تأمين دوائي)
              └─► Charges مستحقة على اللقاء (كشف+مختبر+أشعة+أدوية)
                    └─► Billing: تقسيم مريض/تأمين ──► فاتورة ZATCA ──► إغلاق اللقاء
```

قواعد: (أ) لقاء واحد مفتوح للمريض في الفرع في الوقت نفسه؛ (ب) لا إغلاق مع أوامر `pending` بلا سبب إلغاء موثّق؛ (ج) كل انتقال حالة يُسجَّل في `EncounterEvents` (من/متى/لماذا) — هذا هو أساس الـ Audit الطبي؛ (د) الطوارئ/المشي بدون موعد (Walk-in) تدخل من نفس البوابة دون حجز مسبق.

---

## 4. إدارة المرضى (القسم D من الطلب)

### 4.1 بيانات المريض المقترحة `[proposal]`

```
Patients
  id (PK), companyId, branchId (فرع التسجيل الأصلي homeBranch),
  mrn            -- فريد داخل الشركة (يُحتفظ به عبر الفروع)
  nationalId     -- هوية وطني/إقامة (10 أرقام) | iqamaNo | passportNo + passportExpiry
  idType/idNumber كزوج عام بدل أعمدة ثابتة لكل احتمال
  fullNameAr, fullNameEn, dob, gender, nationality, maritalStatus?,
  bloodType?,
  phoneMobile, phoneAlt, email?, address (مدينة/حي/…)
  emergencyContactName/Relation/Phone
  occupation/employer? (للتأمين الجماعي)
  primaryInsuranceId? (افتراضي، لكن التغطية الفعلية تُقرأ عند اللقاء §8)
  isDeceased/deathDate?  -- soft-hide لا حذف
  mergedIntoId؟ NULL    -- انظر الدمج §4.4
  createdBy/At, updatedBy/At, rowVersion
  UNIQUE(companyId, mrn) · INDEX ناسيونال آي دي · INDEX phone
PatientAllergies      id, patientId, substance/code, severity, reaction, note, recordedBy, isActive
PatientChronicDiseases id, patientId, diagnosisCode (ICD-10), name, diagnosedAt, note
PatientSurgeries      id, patientId, procedureName/code, performedAt, hospital?, note
PatientMedications    id, patientId, itemId?(ربط صيدلي اختياري), nameFreeText, dose, frequency, since, note
PatientInsuranceCards id, patientId, insurerId, policyNo, memberNo, cardExpiry, relation(أساسي/تابع), isPrimary
PatientDocuments      id, patientId, kind (id_card/insurance_card/medical_report…), fileRef, uploadedBy
EmergencyContacts     بدل عمود واحد: صفوف متعددة (can be >1)
```

### 4.2 التعرّفات السعودية والتحقق

- **الهوية الوطنية/الإقامة:** 10 أرقام كما في النظام الحالي (`customer.ts:9`)؛ تحقق بنيوي (الطول + البادئة: `1` مواطن / `2` مقيم `[verify]` مع آلية checksum الوطنية الرسمية قبل الرفض الصارم — نبدأ بتحذير لا منع، حتى لا نرفض إقامات سارية بشريط غير معروف).
- **جواز السفر** للمقيمين الزوّار/المعتمرين: رقم + جنسية + تاريخ انتهاء؛ تنبيه انتهاء عند الاستقبال.
- **MRN:** يُولَّد خادمياً بعدّاد `DocumentCounter` من نوع `mrn` لكل (شركة) — الصيغة المقترحة: بادئة فرع التسجيل + رقم تسلسلي ثابت العرض (`RIY-0001234`)، فريد على مستوى الشركة فيعمل عبر الفروع. `[D4]` اعتماد الصيغة.
- الاسم يخزَّن عربي/إنجليزي معاً؛ لا ترجمة آلية في MVP.

### 4.3 المريض × عميل الصيدلية — قرار `D3`

`Customer` الحالي حساب نقاط/خصم للبيع بالتجزئة. **المقترح:** Patient كيان سريري جديد (مالك الحقيقة الطبية)؛ وعند أول صرف يُربط بـ `Customer` عبر `Patients.pharmacyCustomerId?` (يُنشأ تلقائياً أو يُقترح ربطه من الاستقبال بنفس رقم الهوية/الجوال). منع العكس: لا يُشتق سجل سريري من عميل بيع. الحساسية: `nationalId` يُقنَّع جزئياً في الواجهة (`••••••1234`) ويظهر كاملاً بصلاحية `hms.patient.viewSensitiveId` مع Audit.

### 4.4 منع التكرار والدمج (Duplicate Detection + Merge)

1. **عند التسجيل فحص فوري** (بحث خادمي، لا تحميل قائمة): مطابقة دقيقة على `idNumber` أو `phone`، ثم مطابقة مرشّحة مرجّحة: الاسم بعد تطبيع عربي (إزالة ة/هـ، ال التعريف، الحركات، ترتيب الأجزاء) + تاريخ الميلاد + الجنس. النتيجة تُعرَض للاستقبال قبل الحفظ: "يوجد مريض مشابه — افتحه / سجّل كشخص جديد بسبب موثّق".
2. **الدمج Merge** (صلاحية مدير طبي/مدير مركز فقط): يختار الاستقبال/المدير السجل الباقي (Survivor)؛ تُنقل كل الأبناء (لقاءات، حساسية، أوامر، وصفات) أو تُوثَّق كمهاجرة، ويُضبط `mergedIntoId` على المهزوم فيصبح غير قابل للتحرير/البحث (يبقى قابلاً للتتبع من شاشة الدمج)، مع سجل `PatientMerges{survivorId, mergedId, reason, mergedBy, movedCountsJson}` بلا حذف فيزيائي أبداً. MRN المهزوم يبقى بحثاً يحوّل للباقي (حتى لا تضيع أي إحالة ورقية قديمة).
3. الفحص الدوري الخلفي (Worker Service): تقرير مرشحي تكرار أسبوعي للإدارة بدل دمج آلي صامت — الدمج قرار بشري دائماً.

### 4.5 الملف الطولي الموحّد (Unified Longitudinal History)

صفحة مريض واحدة، خط زمني (Timeline) **إسقاطٌ قرائي** (Projection) لا نسخ بيانات: لقاءات ← تشخيصات/ملاحظات/إجراءات، علامات حيوية، طلبات ونتائج مختبر، تقارير أشعة، وصفات وصرف، إحالات، شهادات طبية، بحسب التاريخ ثم النوع. كل عنصر يفتح مصدره الأصلي (Drill-down)، والتنبيهات السريرية (حساسية خطرة، أمراض مزمنة، أدوية حالية) مثبتة أعلى الصفحة دائماً. الأداء: ترقيم (Pagination) لكل نوع + بحث خادمي، وفق `Maindeign` §2/§4 — لا تحميل ملف كامل دفعة واحدة.

---

## 5. العيادات والمواعيد والسجل السريري (Overview — تفاصيلها المراحل التالية)

### 5.1 المواعيد `[proposal]`

```
Appointments  id, patientId, branchId, clinicId, doctorId, roomId?,
              scheduledStart/End, source (reception/phone/online?),
              status: booked/confirmed/checked_in/completed/cancelled/no_show/rescheduled,
              reasonForVisit?, bookedBy, patientInstruction?
```
حجز بمكتب (Walk-in) اختياري الموعد. إعادة الجدولة تحفظ سجل الحجز الأصلي.

### 5.2 منع التعارض (Scheduling Integrity)

- لا تداخل لمواعيد نفس الطبيب في الفرع (نافذة زمنية متداخلة) — تحقّق خادمي داخل Transaction مع قفل نطاقي أو جدول Slots مسبق الإنشاء من `DoctorSchedules` (المقترح: Slots مادية يومية تُحجز ذرّياً، فتمنع سباق الحجز المزدوج دون الاعتماد على الواجهة).
- تداخل الغرفة لنفس الفترة يُمنع بنفس الآلية؛ سعة الغرفة ووقت الإجراء للأشعة/المختبر تُراعى في لاحق المراحل.
- معرفة "ما تبقى اليوم" تُقرأ من Slots لا من عدّ مواعيد.

### 5.3 السجل السريري EMR ومؤشرات السلامة

- **ملاحظة اللقاء (EncounterNote):** شكوى رئيسية، SOAP (`subjective/objective/assessment/plan`) كنص حر منظّم + قوالب لكل تخصص لاحقاً.
- **VitalSigns Flowsheet:** طول/وزن/BMI، ضغط، نبض، حرارة، تنفس، أكسجين، سكر — لكل لقاء قياسات متعددة بتوقيت وقائس (`recordedBy`).
- **التشخيصات:** `EncounterDiagnosis{icd10Code, nameAr/En snapshot, type primary/secondary, isChronic}`. الكود يُخزَّن كنص + اسم مجمّد (لأن تعديل الكتالوج لاحقاً لا يجب أن يعيد كتابة تاريخ المريض — نفس فلسفة Sigs المجمّدة في الوصفات الحالية).
- **تنبيهات صارمة (Hard stops):** حساسية مُدوّنة ضد دواء الوصفة، دواء مقيّد/منتهي الصلاحية، جرعة تتجاوز المرجع — تُمنع أو تتطلب تجاوزاً بسبب يُسجَّل (نفس نمط `overrideReason` الحالي في `DispenseEvent`).
- **إحالات Referrals** لعيادة/جهة خارجية ككائن مستقل بحالة (sent/received) يدخل الخط الزمني.

> تفاصيل هذا القسم (قوالب التخصصات، ICD-10/SNOMED `[verify]` ترخيص SNOMED، علامات حيوية للأطفال…) تُفصَّل في تحليل Phase 3 بعد اعتماد الأساس.

---

## 6. المختبر والأشعة (Diagnostics) — هيكل عام

```
ServiceCatalog   (كتالوج خدمات موحّد: كشوفات/تحاليل/أشعة/إجراءات)
  code, nameAr/En, category(lab/radiology/procedure/consultation),
  loincCode? (مختبر), cptOrLocalCode? `[verify CHI procedure list]`,
  defaultPriceCash, costCenterId (عادة مركز المختبر/الأشعة لا العيادة الطالبة)
LabOrders/RadiologyOrders  id, encounterId, patientId, serviceId, priority(routine/urgent),
  status: ordered/sample_collected/in_lab/partially_resulted/resulted/validated/cancelled,
  orderedBy(doctor), specimenType?, fasting?
LabResults       orderLine, testCode, valueText/valueNumeric, unit, refRange snapshot,
                 flags(H/L/critical), performedBy, validatedBy(قبول أخصائي), validatedAt
RadiologyReports order, modality(XR/CT/US/MRI…), findings, impression, reporterDrId, status draft/final, +imageRef خارجي (PACS)
```
قواعد: النتيجة لا تُعتمد (Validate) إلا من فني/أخصائي مخوّل؛ النتائج الحرجة (Critical) تتطلب إشعاراً موثّقاً للطبيب الطالب؛ التعديل بعد الاعتماد يتم بـ Amendment (سطر جديد يلغي القديم) لا بالكتابة فوقه. الربط مع أجهزة المختبر (HL7 AST/ORU) و PACS/DICOM هي وحدات تكامل لاحقة `[verify]` احتياج المنشأة الفعلي، وليست MVP.

---

## 7. الصيدلية داخل HMS (إعادة استخدام لا إعادة بناء)

1. وصفة الطبيب (CPOE) تُنشاء من لوحة اللقاء: اختيار صنف من كتالوج الصيدلية الحالي (بحث خادمي بالباركود/الاسم كالـPOS)، جرعة DOS من الماستر الحالي، عدد + تكرارات — وتُحفظ كـ `Prescription{source='hms', encounterId}` في نفس سجل الوصفات الحالي، فتعمل دورة الصرف الحالية (كلي/جزئي/مجدول) كما هي.
2. إن كان الدواء عبر التأمين اللوجستي، يستمر مسار Wasfaty الحالي (lookup→authorization→dispense→claim) دون تغيير `[verified: server/src/wasfaty]`.
3. الصرف يخصم من `Batch` الفرع الحالي، يولّد بلاغ RSD، ويُرحَّل رسم الدواء كرسوم لقاء عند الصرف (لا عند الوصفة)؛ الشراء الخارجي بدون وصفة يبقى بيع POS عادياً كما هو.
4. الأدوية المقيّدة: نفس السجل الإلزامي الحالي.

---

## 8. المالية والتأمين (Financial ERP)

### 8.1 محرك الرسوم والفوترة

```
EncounterCharges  id, encounterId, serviceId (خدمة أو صنف دواء),
  qty, unitPrice snapshot (حسب فئة السعر وقت الخدمة), discount%,
  vatRate snapshot, costCenterId, revenueCenterId,
  payerType: patient/insurance/split, status: pending/invoiced/paid/written_off
InvoiceLines → ZATCA (البيع/الخدمة يمر عبر خدمة الفوترة الحالية بعد إغلاق اللقاء أو كفواتير مرحلية)
```
قواعد: السعر يُجمّد في السطر (Snapshot) — تغيير الكتالوج لا يعيد كتابة فاتورة قديمة؛ كل سطر يحمل مركز تكلفة واحداً أساسياً؛ كسور/تقريب الضريبة بنفس منطق POS الحالي (Decimal، لا Float — `Maindeign` §5).

### 8.2 التأمين `[verify جميع الأكواد والبوابات قبل التنفيذ]`

- المستويات: **Eligibility** (تحقق التغطية وسريانها) ← **Pre-Authorization** (موافقة مسبقة للإجراءات/الدخول) ← **Claim** (مطالبة بتشخيصات وإجراءات مبرّرة) ← **Remittance/Rejection** (تسوية/رفض بسبب كود) ← تحصيل فرق المريض (Co-pay/Deductible).
- البوابة الوطنية: **NPHIES** (منصة مجلس الضمان الصحي CHI) عبر FHIR APIs، والسجل الحالي للتأمين الدوائي **Wasfaty/NUPCO** منفصل وموجود فعلياً. `[verify]` نطاق إلزامية NPHIES للمنشآت الخاصة وجدولها الزمني من CHI.
- نموذج البيانات: `InsurancePolicies{Payer(شركة تأمين), policyNo, class}`, `EligibilityChecks{}`, `PreAuths{status, approvedAmount, expiry}`, `Claims{status, nphiesRef}`, `ClaimLines{…rejectionReason}`.
- **MVP مقترح:** جدولة التأمين تسجيلاً ومطالبة يدوية/ملف (بدون NPHIES الحي) في Phase أولى، ثم ربط NPHIES الكامل Phase لاحقة — يُعتمد في `D5`.

### 8.3 التكامل المحاسبي

المستوصف يستخدم اليوم وحدات مراكز التكلفة والمصروفات القائمة؛ رسوم العيادات تُغذّي نفس الشجرة، وعمولات الأطباء تُحتسب على نفس نمط حوافز الصيدلية القائم (IncentiveItems) لكن بقاعدة رسوم الكشف/الإجراءات — `[proposal]` UNITS منفصلة للحسابات، آلية احتساب واحدة مجرّبة.

---

## 9. التكاملات الحكومية والخارجية

| التكامل | الحالة | دور HMS |
|---|---|---|
| ZATCA (فوترة إلكترونية مراحل 1/2) | `[verified]` موجود (server/src/zatca, ubl) | فوترة رسوم اللقاء بنفس المسار ونفس أساليب الحفظ-ثم-الإرسال |
| Wasfaty/NUPCO | `[verified]` موجود بمحولات Mock/Live | وصفة التأمين الدوائي كما هي |
| RSD/SFDA Track & Trace | `[verified]` موجود بـ Outbox | بلاغ صرف الأدوية كما هو |
| NPHIES/CHI (تأمين) | غير موجود — `[verify]` | Eligibility/PreAuth/Claim عبر FHIR |
| HL7 FHIR R4 (تبادل/ملف موحّد) | غير موجود | واجهات قراءة/كتابة لـ Patient/Encounter/Observation/DiagnosticReport — `[verify Saudi FHIR IG]` |
| Sehhaty/MOH `[verify]` | غير موجود | مواعيد/مزامنة عند توفر بوابة رسمية |
| مختبر (ASTM/HL7) وأشعة (DICOM/PACS) | غير موجود | تكاملات مرحلية حسب أجهزة المنشأة |
| SMS/WhatsApp تذكير مواعيد | غير موجود (يوجد nodemailer) | بوابة واحدة خلف محوّل، القوالب عربي/إنجليزي |

قاعدة حاكمة من النظام الحالي تُعمَّم: **كل تكامل خارجي خلف Adapter بمحول Mock واضح، وكل إرسال فاشل ⇒ Outbox + إعادة آلية، والعمل الطبي/الصرف المحلي لا يتوقف أبداً على بوابة خارجية.** (نفس فلسفة `rsdOutboxStore/pendingSyncStore`.)

---

## 10. المعمارية التقنية المقترحة

### 10.1 التعارض بين المستهدف والواقع — يُحسم بـ D1/D2

| | الطلب المستهدف | الواقع المرصود `[verified]` |
|---|---|---|
| واجهة | React (CRA) | React 19 + Vite 8 + MUI 9 + Zustand (`package.json:19-29`) — **لا CRA ولا حاجة له** |
| خادم HMS | ASP.NET Core .NET 10 + EF Core | dotnet-pos .NET 10 موجود لكنه POS/ورديات/هاردوير. Express/Prisma الحالي هو خادم الصيدلية |
| قاعدة | SQL Server | SQL Server فعلياً (Prisma provider=sqlserver) — متوافق |
| مصادقة | JWT | JWT فعلياً في النظامين (jose/JwtBearer) على نفس جدول `cashier` — متوافق وقابل لإعادة الاستخدام فوراً |
| معالجة خلفية | Worker Services | Express intervals حالياً؛ دورات HMS غير الحرجة (تذكيرات/تنبيهات تراخيص/تقارير تكرار) تُنفّذ كـ Worker في مشروع .NET |

### 10.2 التوصية `[proposal]`

**Modular Monolith جديد باسم `hms-api` (.NET 10، EF Core، SQL Server) مكوّن الوحدات:**

```
Hms.Api (Host: JWT من نفس مفتاح/جدول النظام الحالي، CORS للواجهة الحالية)
 ├─ Organization   (Departments/Clinics/Rooms/Equipment/Doctors/Schedules)
 ├─ Patients       (MRN/Allergy/Chronic/Merge/Audit)
 ├─ Scheduling     (Slots/Appointments/Queue)
 ├─ Clinical       (Encounters/Notes/Vitals/Diagnoses/Referrals)
 ├─ Diagnostics    (Lab/Radiology orders/results)
 ├─ PharmacyBridge (CPOE→Prescription, رسوم صرف)   ── يكتب عبر Express API الصيدلي، لا يكتب جداولها مباشرة
 ├─ Billing        (ServiceCatalog/Charges/Insurance/ZATCA bridge)
 └─ Integration    (NPHIES, FHIR facade, Outbox publisher, Workers)
```
- **ملكية DB:** جداول HMS جديدة في نفس خادم/قاعدة `PharmaDB` (أسماء `hms_*` أو بوادي `dbo.` واضحة)، **تقرأ** `branches/cashier/roles/permissions/items/batches` (مصدر الحقيقة للصيدلية)، وتكتب بياناتها فقط عبر EF. أي كتابة على جداول الصيدلية تتم حصراً عبر Express API الحالي (حتى لا تُخترق قواعد المخزون المجرّبة). `[D2 بديل: قاعدة HMS منفصلة على نفس الخادم — يُرفض مبدئياً لأنه يكسر JOINs المرجعية البسيطة دون مكسب]`.
- **الواجهة:** تضاف صفحات HMS إلى نفس React/Vite SPA (مسارات `/hms/patients`, `/hms/appointments`…) تحت نفس `RequireAuth` و `DrawerGate` الحاليين (وردية الاستقبال تُفتح كما اليوم)، ولا SPA ثانية. الوصول الطبي لا يُحبَس خلف وردية كاشير؟ `[D7]` — يُقترح: بوابة الوردية للصيدلية/التحصيل فقط، وHMS السريري يعمل بجلسته دون بوابة وردية صارمة (يستمر الكاشير مسؤولاً عن تحصيله).
- **Offline:** نفس فلسفة النظام الحالي لكن بنطاق مختلف: الـ **POS يبقى local-first دائماً**؛ أما HMS السريري (مواعيد/EMR/نتائج) فيتطلب اتصالاً بالخادم (بيانات طبية موحّدة لا تُجزَّأ)، مع قراءة مخبأة للملف لا تحرير Offline في MVP. `[D6]`
- **أداء (`Maindeign`):** EF مع `AsNoTracking` للقراءات، Projection صريح عبر DTOs، بحث خادمي بالفهرس الدقيق (MRN/NationalId/Phone) لا `LIKE %x%` على الجداول الكبيرة، Pagination إلزامي في كل قائمة، لا تحميل كتالوج كامل عند فتح شاشة.

### 10.3 التوثيق والأمن والخصوصية الطبية

- JWT بنفس الآلية الحالية + Claims: `companyId, branchId(s), roles, permissions, permVersion`؛ الخادم يتحقق من الفرع/الشركة من التوكن وDB في كل طلب ولا يثق بالواجهة. فشل = 403 بصوت غير مُسرِّب لتفاصيل SQL.
- **RBAC طبي:** صلاحيات دقيقة: `hms.patient.view`, `.viewSensitiveId`, `.merge`, `hms.encounter.write`, `hms.lab.validate`, `hms.radiology.finalize`, `hms.prescription.override`, `hms.insurance.submit`… مع Break-the-Glass: وصول طبيب لملف خارج عياداته يتطلب سبباً يُسجَّل ويظهر في تقرير رقابي.
- **Audit طبي غير قابل للعبث:** كل قراءة ملف سريري حساسة وكل كتابة/دمج/تجاوز تُسجَّل (من/مريض/لقاء/فعل/متى/IP) في جدول إلحاقي فقط (Append-only)، ويُحظر التعديل/الحذف عليه برمجياً.
- **PDPL وحماية البيانات الصحية:** `[verify]` تصنيف البيانات الصحية ومتطلبات نظام حماية البيانات الشخصية (PDPL) ولائحته التنفيذية، ومتطلبات التوطين/الاستضافة إن وُجدت لبيانات MUS… تُوثق قانونياً قبل Go-Live؛ تقنياً: تشفير اتصال TLS، تشفير نسخ احتياطية، إخفاء هوية في التقارير، صلاحية حد أدنى، لا مفاتيح بوابات في الواجهة أبداً (نفس قاعدة RSD الحالية).
- **الاحتفاظ بالسجلات الطبية:** مدة الاحتفاظ وإتلاف الملفات تحكمها أنظمة وزارة الصحة `[verify — لا تُعتمد مدد من الذاكرة]`؛ يُبنى النظام بسياسة Retention قابلة للضبط + Soft-delete فقط في MVP.

---

## 11. فهارس SQL Server المقترحة (مبدئية، `[proposal]` وفق أداء المشروع)

- `Patients`: فريد `(companyId, mrn)`؛ غير فريد `(companyId, idNumber)` لكشف التكرار السريع؛ `(companyId, phone)`؛ `(homeBranchId, lastNameAr)` للبحث بالاسم المُطبَّع (`normalizedName` عمود مشتق عند الكتابة).
- `Appointments/Slots`: فريد `(branchId, doctorId, slotStart)` للـ Slot المحجوز؛ فهارس `(branchId, scheduledStart, status)` لقوائم اليوم.
- `Encounters`: `(patientId, startedAt DESC)`، `(branchId, status, startedAt)` لقائمة الانتظار.
- `EncounterCharges`: `(encounterId)`، `(costCenterId, chargedAt)` لتقارير مراكز التكلفة.
- `LabResults/RadiologyReports`: `(orderId)` + `(patientId, resultedAt)`.
- لا `SELECT *` ولا أرقام باركود رقمية (قاعدة قائمة §2 بالوثيقة المرجعية)؛ قياس Execution Plan قبل/بعد كل استعلام ثقيل واجب عند التنفيذ.

---

## 12. خارطة مراحل التنفيذ المقترحة

| Phase | النطاق | بوابة الاعتماد |
|---|---|---|
| **1 — الأساس** | hms-api skeleton + JWT المشترك + Organization (عيادات/غرف/أطباء/جداول) + Patients كاملاً (§4) + شاشات الاستقبال/بحث المريض | اعتماد D1–D4؛ اختبارات وحدة/تكامل للـ MRN والدمج |
| **2 — المواعيد واللقاء** | Slots، صف انتظار، Encounter + ملاحظات/Vitals/Diagnoses + Timeline المريض | اختبارات تعارض جدول، Regression على مسارات مريض معروفة |
| **3 — التشخيص والصيدلية** | أوامر مختبر/أشعة ونتائج، CPOE→وصفة قائمة، صرف و Wasfaty/RSD كما هي | E2E: لقاء→طلب→نتيجة→وصفة→صرف |
| **4 — الفوترة والتأمين** | ServiceCatalog، رسوم لقاء حسب العيادة=مركز تكلفة، تقسيم مريض/تأمين، فاتورة ZATCA؛ NPHIES حسب D5 | مطابقة مالية مع POS الحالي، أرقام أداء قبل/بعد |
| **5 — التكاملات المتقدمة** | FHIR facade، أجهزة مختبر/PACS (إن لزم)، تذكيرات، Sehhaty `[verify]` | مراجعة أمنية + امتثال PDPL |

كل مرحلة تلتزم بوابات المشروع الإلزامية: `npm run build` + `npm run lint` + `npm test` + `npm run test:e2e` (قائمة مرجعية `.mdfile/Maindeign.md` §10) وقياس أداء موثّق قبل/بعد.

---

## 13. المخاطر والأسئلة المفتوحة — قرارات مطلوبة للاعتماد `[D]`

| # | القرار | التوصية | البديل/الأثر |
|---|---|---|---|
| D1 | مكان خادم HMS | مشروع `.NET 10` جديد (Modular Monolith) يشارك هوية/قاعدة النظام، لا توسيع dotnet-pos ولا كتابة HMS في Express | توسيع dotnet-pos: أسرع انطلاقاً لكن يخلط اهتمامات هاردوير/ورديات بمجال سريري متطور |
| D2 | مكان DB | جداول HMS في نفس PharmaDB؛ قراءة كتالوج الصيدلية + كتابة عبر Express API حصراً | قاعدة منفصلة: عزل أفضل، JOINs أبتر بلا مكسب حقيقي |
| D3 | Patient مقابل Customer | Patient سريري جديد، ربط اختياري بـ Customer عند أول صرف | توحيدهما: يلوث حساب النقاط ببيانات سريرية |
| D4 | صيغة MRN | بادئة فرع التسجيل + تسلسل شركوي (`RIY-0001234`) | تسلسل لكل فرع: يكسر وحدة الملف عبر الفروع |
| D5 | مدى التأمين في MVP | تسجيل تأمين + مطالبة مهيأة، ربط NPHIES الحي في مرحلة 4/5 بعد `[verify]` من CHI | ربط فوري: مخاطر جدول زمني/شهادات خارجية |
| D6 | العمل دون اتصال | POS كما هو؛ HMS السريري Online-only في MVP مع قراءة كاش | Offline كامل: تعقيد مزامنة سريرية مرتفع بلا حاجة مثبتة |
| D7 | بوابة الوردية على HMS؟ | لا — تُحصر في التحصيل/صرف الصيدلية؛ الشاشات الطبية بجلستها | حصر كل شيء: عائق تشغيلي للأطباء بلا وردية كاشير |
| D8 | الموافقة القانونية/التنظيمية | توثيق SCFHS وCHI/NPHIES وPDPL ومدد الاحتفاظ من مصادر رسمية قبل Phase 4 | المضي دونها: خطر امتثال — النصوص `[verify]` هنا لا تُبنى عليها افتراضات |

**لا يُبدأ أي تنفيذ (لا Migration ولا شاشة) قبل اعتماد D1–D4 صراحة.**

---

## 14. تحقق المرحلة الحالية

- فُحص: `package.json`, `src/App.tsx` (مسارات/بوابات)، `src/types/{auth,prescriptions,customer}.ts`, `server/…/schema.prisma` (نماذج Branch/Cashier/Role/DocumentCounter بقية 50+ نموذجاً)، `server/prisma/dotnet-pos-schema.prisma`، مشروع `dotnet-pos` (.NET 10)، ووثائق `branch.md` و`costcenter.md` و`Maindeign.md` كاملة.
- لم يُعدَّل أي كود أو قاعدة في هذه المرحلة. الوثيقة التالية بعد الاعتماد: خطة Phase 1 التنفيذية بمخططات SQL النهائية وأسماء الملفات وقائمة اختبارات Regression قبل الكتابة الأولى.
