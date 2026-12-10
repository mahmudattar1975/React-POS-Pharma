# تصميم نظام المستخدمين والصلاحيات (RBAC) — نسخة حديثة

تاريخ: 2026-12-10 · الحالة: تصميم مقترح بانتظار الاعتماد
النطاق: إدارة مستخدمي الفروع (الفرع الرئيسي + الصيدليات) وصلاحياتهم في Pharmacy-App + dotnet-pos

## ١) الوضع الحالي (موثق من الكود)

| العنصر | الحالي | القصور |
|---|---|---|
| جدول المستخدمين | `cashier` (Id, Username, PasswordHash, FullName, IsActive, IsAdmin, CreatedOn) | لا بريد/جوال، لا فرع، لا قفل حساب، لا تاريخ دخول |
| الصلاحية | علم ثنائي `IsAdmin` فقط | كل شيء أو لا شيء تقريباً |
| التوكن (dotnet-pos) | 12 ساعة، يدّعي: id + الاسم الكامل + isAdmin | لا أدوار، لا فرع/شركة (يُرفض في وضع production عند :4300 لعدم وجود tenant claims!) |
| فرض الصلاحيات | `:4300` فيه `requireRoles/requireAdmin` جاهزة، dotnet-pos فيه `[Authorize]` عام فقط + فحص IsAdmin يدوي في Cashier/Commission | غير موحد، واجهة dotnet-pos لا تملك مفهوم صلاحية دقيقة |
| إدارة المستخدمين | إنشاء/قائمة/تعطيل فقط (CashierController) | لا تعديل، لا إعادة تعيين كلمة سر، لا بحث |

المبدأ الحاكم للتصميم: **RBAC مع تقييد بالفرع (Branch-scoped ABAC خفيف)** — الأدوار تحمل الصلاحيات، والفرع/الشركة من التوكن الموثق يقيدان النطاق، والخادم هو المرجع الوحيد للقرار (الواجهة تُخفي فقط ولا تحمي).

## ٢) نموذج البيانات المقترح

```sql
-- المستخدم (موجود، يُوسَّع) — مالكه EF في dotnet-pos
cashier (
  Id, Username UNIQUE, PasswordHash, FullName, IsActive, CreatedOn,
  Email NVARCHAR(150) NULL,
  Phone NVARCHAR(30) NULL,
  DefaultBranchId NVARCHAR(100) NULL,        -- الفرع الأساسي (للضغط في التوكن)
  MustChangePassword BIT NOT NULL DEFAULT 0, -- أول دخول / إعادة تعيين
  FailedLoginCount INT NOT NULL DEFAULT 0,   -- قفل بعد 5 محاولات فاشلة / 15 دقيقة
  LockedUntil DATETIME2 NULL,
  LastLoginAt DATETIME2 NULL,
  PermissionVersion INT NOT NULL DEFAULT 1,  -- يُرفع عند أي تغيير صلاحية/دور
  CreatedBy/UpdatedBy + CreatedById/UpdatedById (منظومة التدقيق القائمة)
  -- IsAdmin يبقى مرحلياً كـ superuser أثناء الانتقال ثم يُحذف تدريجياً
)

-- ربط المستخدم بالفروع المسموح له بالعمل فيها (M:N)
cashier_branches (CashierId FK, BranchId NVARCHAR(100), CompanyId, PK(CashierId, BranchId))
  -- قاعدة العمل: الدخول من طرفية فرع غير مربوط = رفض عند الدخول (لا يكفي إخفاء الشاشة)

-- الأدوار (لكل شركة) والصلاحيات (كتالوج مركزي)
roles (Id IDENTITY PK, CompanyId, Code UNIQUE+Company, NameEn, NameAr, Description, IsSystem BIT, IsActive)
permissions (Code NVARCHAR(80) PK, Module, NameEn, NameAr, Description)   -- تُبذَر من الكود
role_permissions (RoleId FK, PermissionCode FK->permissions, PK(RoleId, PermissionCode))

-- تعيينات
cashier_roles (CashierId FK, RoleId FK, PK الاثنين)               -- مستخدم ↔ أدوار (M:N)
cashier_permission_overrides (CashierId FK, PermissionCode, Effect BIT allow/deny, PK الثلاثة)
  -- استثناءات فردية مدروسة (مثال: كاشير ممنوع من خصومات رغم دوره) — القرار النهائي = (أدوار ∪ allow) − deny
```

قرارات تصميمية مقصودة:
- **الصلاحية كود نصي** (`inventory.items.edit`) لا سطر في جدول دائم التغيير — الكتالوج يُبذر من ثوابت الكود في الطرفين، والجدول مرجع للواجهة والربط.
- **لا FK من الصلاحيات إلى جداول العمل** — الربط عبر جداول التعيين فقط (مرونة + بلا قيود متسلسلة).
- **الحذف ممنوع**: المستخدمون يُعطَّلون (`IsActive`) بدل الحذف، والأدوار المُعرَّفة نظامياً (`IsSystem`) غير قابلة للحذف (تُعطَّل أدوار المستخدم المخصصة فقط). التاريخ يبقى قابلاً للتفسير.

## ٣) كتالوج الصلاحيات (Module.Action)

| الوحدة | أمثلة الصلاحيات |
|---|---|
| `pos.*` | `pos.sale.create`, `pos.sale.void`, `pos.return.create`, `pos.price.override`, `pos.discount.manual` |
| `shift.*` | `shift.open`, `shift.close`, `shift.paidInOut`, `shift.viewOthers` |
| `inventory.*` | `inventory.items.edit`, `inventory.items.import`, `inventory.items.delete`, `inventory.stock.adjust`, `inventory.transfers.request/approve/reject` |
| `purchasing.*` | `purchasing.invoice.create/edit`, `purchasing.invoice.approve`, `purchasing.returns.create`, `purchasing.vendors.edit` |
| `delivery.*` | `delivery.orders.create`, `delivery.orders.dispatch`, `delivery.couriers.manage`, `delivery.settings.edit` |
| `masters.*` | `masters.brands/units/locations/categories/manufacturers/vendors` (إنشاء/تحرير) |
| `reports.*` | `reports.view`, `reports.inventory`, `reports.financial` |
| `settings.*` | `settings.hardware.edit`, `settings.branches.edit`, `settings.zatca`, `settings.rsd`, `settings.wasfaty` |
| `admin.*` | `admin.users.manage`, `admin.roles.manage`, `admin.audit.view` |

أدوار افتراضية تُبذر لكل شركة: **Admin** (كل شيء — يعادل IsAdmin الحالي)، **Pharmacist-in-charge**، **Cashier**، **Inventory Manager**، **Purchasing Officer**، **Report Viewer**، **Delivery Supervisor**، **Read-only Auditor**.

## ٤) التوكن والفرض (Enforcement)

- **توكن v2** (يصدره dotnet-pos عند الدخول، 12 ساعة كما هو — مناسب للشيفت):
  `sub/id, username, name, roles[], perms[] (لقطة الواجهة فقط), permVersion, companyId, branchId (فرع الطرفية إن كان المستخدم مربوطاً به، وإلا رفض الدخول)`.
- **القرار للعمليات الحساسة من قاعدة البيانات في كل طلب** لدى الطرفين:
  - `:4300`: middleware جديد `requirePermission(code)` يقرأ التعيينات الفعلية (أدوار + استثناءات) مع احترام `PermissionVersion` لإبطال لقطة التوكن القديمة فوراً عند أي تغيير.
  - `dotnet-pos`: attribute `[HasPermission("pos.sale.void")]` جديد (Filter) بنفس المنطق، ويحل محل فحوص IsAdmin اليدوية تدريجياً.
- تغيير صلاحيات مستخدم يرفع `PermissionVersion` فوراً: الجلسات القديمة تُرفض عند أول عملية محمية وتُجبر على إعادة الدخول (لا انتظار انتهاء التوكن 12 ساعة).
- الواجهة: إخفاء القوائم والأزرار حسب `perms[]` في التوكن (تجربة فقط)، والخادم يرفض أي تجاوز مهما أُخفي.

## ٥) الشاشات العصرية (Settings > Users & Roles)

على نمط شاشاتنا الحالية (MUI + ثيم النظام + جداول مُرقّمة):

1. **تبويب Users:** بحث فوري (اسم/مستخدم/جوال/بريد) + فلتر حالة/فرع/دور؛ جدول: أفاتار أحرف أولى، الاسم، المستخدم، أفرع شارات (chips)، أدوار شارات، الحالة (نشط/مقفل/معطّل)، آخر دخول، إجراءات (تحرير، إعادة تعيين كلمة سر، تعطيل/تفعيل، قفل/فك قفل).
2. **معالج إضافة مستخدم (Wizard من ٣ خطوات):** ① البيانات الأساسية (الاسم الكامل، المستخدم، بريد، جوال، كلمة سر مؤقتة مع `MustChangePassword`) ② الفرع الرئيسي + أفرع إضافية (اختيار متعدد) ③ الأدوار (بطاقات اختيار) + استثناءات مباشرة اختيارية (Allow/Deny) مع معاينة النتيجة النهائية للصلاحيات قبل الحفظ.
3. **تبويب Roles:** بطاقات أدوار (عدد المستخدمين، عدد الصلاحيات، نظامي/مخصص) + محرر **مصفوفة صلاحيات** (وحدات قابلة للطي ← شبكة Checkbox لكل صلاحية + «تحديد الوحدة كلها») — وهي الطريقة الأسرع والأوضح للإدارة اليومية.
4. **تبويب Permissions (للقراءة):** كتالوج الوحدات والصلاحيات مع وصفها (مرجع سريع للمدير).
5. تنبيهات حراسة: منع حذف/تعطيل آخر Admin، منع إزالة صلاحية المستخدم لنفسه المؤثرة على الدخول (Lockout guard)، وتأكيد مزدوج قبل منح `admin.*`.

## ٦) خطة الانتقال (بلا كسر أي مستخدم قائم)

| مرحلة | المحتوى |
|---|---|
| **P1 — المخطط والبذور** | هجرات (Prisma + EF gauges): جداول roles/permissions/التعيينات + أعمدة cashier الجديدة؛ بذر الكتالوج والأدوار الافتراضية؛ ترحيل كل `IsAdmin=true` إلى دور Admin |
| **P2 — واجهات API** | dotnet-pos: توسيع CashierController (تعديل/بحث/إعادة تعيين/قفل) + Roles/Permissions controllers + توكن v2 بصلاحيات وفرع و`PermissionVersion`؛ :4300: `requirePermission` |
| **P3 — الشاشات** | Settings > Users & Roles كما في §٥ |
| **P4 — الفرض التدريجي** | تفعيل الفحوص وحدةً وحدة (وضع ظلّي أولاً: تسجيل الرفض دون منع) ثم فرض كامل؛ إزالة الاعتماد على `IsAdmin` والاحتفاظ به كـsuperuser احتياطي مرحلياً ثم إلغاؤه |

## ٧) ضوابط لا تقبل المساومة

- كلمة السر: تجزئة قوية قائمة (PasswordHasher) + سياسة طول أدنى + `MustChangePassword` + قفل بعد محاولات فاشلة؛ لا كلمة سر تُعرض أو تُسجل في أي سجل.
- كل تغيير صلاحية يُدقق (securityAudit + أعمدة التدقيق الجديدة CreatedById) مع القيمة القديمة/الجديدة.
- لا صلاحية تُمنح من العميل: الخادم يتحقق دائماً من قاعدة البيانات للعمليات الكتابية.
- مستخدم بلا دور فعّال = لا صلاحيات (deny-by-default) إلا الـAdmin المرحلي.
