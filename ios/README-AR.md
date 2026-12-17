# تطبيق اشريلي على iOS (بدون Mac)

التطبيق يفتح موقع اشريلي (chrili.pages.dev) داخل تطبيق iPhone حقيقي، مثل نسخة أندرويد.
كل تحديث على الموقع يظهر في التطبيقين بدون نشر نسخة جديدة.
البناء يتم على أجهزة Apple في سحابة GitHub، فيكفي جهاز ويندوز ومتصفح.

## الجديد في 1.1 (16 ديسمبر 2026)
- ألوان التصميم الجديد: أزرق ليلي #14213D، عاجي #F7F3EA، ذهبي #E3A33B (شاشة التحميل، وخلفية شريط الحالة بعد التحميل).
- رسائل التطبيق نفسها (لا يوجد اتصال، نوافذ التأكيد) تتبع لغة الموقع: العربية أو الفرنسية حسب زر FR / ع.
- زر «إشعارات» يختفي داخل تطبيق iOS لأن إشعارات الموقع لا تعمل فيه.
- باقي الميزات (الدفع بـ Bankily وMasrvi وSedad، السلة، المتابعة، الفرنسية، حذف الحساب، لوحة التحكم، واجهة المؤثّر) تأتي من الموقع مباشرة.

## 1. تجربة البناء الآن (مجاناً، بدون حساب Apple)
GitHub ← المستودع Chrili ← Actions ← ios-build ← Run workflow (اترك خيار TestFlight فارغاً) ← Run.
هذا يتأكد فقط أن التطبيق يُبنى بدون أخطاء.

## 2. حساب Apple Developer (مرة واحدة)
1. اشترك في Apple Developer Program من developer.apple.com (99 دولاراً في السنة).
2. Certificates, Identifiers & Profiles ← Identifiers ← + ← App IDs ← App:
   Bundle ID (Explicit) = `com.chrili.app`
3. App Store Connect ← Apps ← + ← New App: المنصة iOS، الاسم «اشريلي - Chrili»، اختر Bundle ID السابق، SKU مثلاً `chrili-ios`.
4. App Store Connect ← Users and Access ← Integrations ← App Store Connect API ← أنشئ مفتاحاً بصلاحية **Admin** (لازمة لتوقيع التطبيق في السحابة).
   حمّل ملف `AuthKey_....p8` (يُحمّل مرة واحدة فقط) واحفظ Key ID وIssuer ID.
5. رقم الفريق Team ID تجده في developer.apple.com ← Account ← Membership details.

## 3. الأسرار في GitHub (لا ترسلها لأحد)
المستودع ← Settings ← Secrets and variables ← Actions ← New repository secret، وأضف أربعة:
- `APPLE_TEAM_ID` = رقم الفريق
- `ASC_KEY_ID` = Key ID
- `ASC_ISSUER_ID` = Issuer ID
- `ASC_KEY_P8` = افتح ملف ‎.p8 بالمفكرة (Notepad) والصق محتواه كاملاً

## 4. إرسال التطبيق إلى هاتفك
1. Actions ← ios-build ← Run workflow ← ضع علامة على خيار TestFlight ← Run.
2. بعد انتهاء البناء ومعالجة Apple (قد تأخذ وقتاً)، تظهر النسخة في App Store Connect ← التطبيق ← TestFlight.
3. أضف نفسك في Internal Testing، ثم ثبّت تطبيق TestFlight على الآيفون وافتح الدعوة.

## الملفات
- `project.yml` : وصف المشروع (يُنشأ منه ملف Xcode تلقائياً)
- `Chrili/ChriliApp.swift` و`Chrili/ContentView.swift` و`Chrili/ChriliWebView.swift` : كود التطبيق
- `Chrili/Assets.xcassets` : الأيقونة
- `.github/workflows/ios-build.yml` : البناء السحابي

## ما لم يُعمل بعد
- إشعارات الهاتف داخل تطبيق iOS تحتاج إشعارات Apple الأصلية (APNs) وتعديل دالة push في Supabase.
- قد ترفض Apple تطبيقاً يعرض موقعاً فقط (القاعدة 4.2)، والإشعارات الأصلية تقلّل هذا الخطر قبل النشر على App Store.
