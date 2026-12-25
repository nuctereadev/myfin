# MyFin Centralized Authentication & Ed25519 Licensing Architecture

این سند معماری کامل احراز هویت متمرکز، مدیریت لایسنس نسخه ۲، ذخیره‌سازی امن در اندروید (`AndroidKeyStore`)، حفظ حریم خصوصی داده‌های مالی و روش تفکیک کامل نسخه وب و اپلیکیشن اندروید را تشریح می‌کند.

---

## ۱. اصل تفکیک سه‌لایه (Strict Separation)

1. **هویت و حساب کاربری (Online + Shared Schema):**
   - کاربران وب و اندروید از جداول مشترک `"user"`, `"account"` (`providerId = 'credential'`), `"verification"`, `"subscription"`, و `"subscription_event"` استفاده می‌کنند.
   - الگوریتم هش رمز عبور با **Better Auth** (`crypto.scryptSync(password.normalize("NFKC"), saltHex, 64, { N: 16384, r: 16, p: 1 })` با قالب `saltHex:keyHex`) کاملاً یکسان است تا حساب ساخته‌شده در وب روی اندروید و بالعکس معتبر باشد.
   - نسخه وب (Next.js App Router + Better Auth + Prisma 7 + PostgreSQL/Neon) بدون هیچ تغییری روی `/login`, `/register`, `/api/auth/[...all]` و Server Actions به کار خود ادامه می‌دهد.

2. **داده‌های مالی (Strictly Local on Android):**
   - کلیه داده‌های مالی کاربر (تراکنش‌ها، کیف‌پول‌ها، موجودی‌ها، بودجه‌ها، اهداف، بدهی‌ها، پرداخت‌ها، سرمایه‌گذاری‌ها، دسته‌بندی‌ها، کارها و گزارش‌ها) **منحصراً** روی گوشی درون دیتابیس **SQLCipher** (`myfin.db`) با کلید ۳۲ بایتی محافظت‌شده توسط `AndroidKeyStore` (`DbKeyManager.java`) ذخیره می‌شوند.
   - هیچ Endpointی در `backend/` برای آپلود یا همگام‌سازی داده‌های مالی وجود ندارد و `server.ts` هر payload شامل فیلدهای مالی (`transactions`, `wallets`, `balance`, `budgets`, `debts`, `goals`, `investments`, `tasks` و...) را با کد `400` رد می‌کند.

3. **لایسنس و اشتراک متمرکز (Ed25519 Signed Offline Entitlements):**
   - سرور کنترل `backend/` پس از احراز هویت، Envelope امضاشده با کلید خصوصی **Ed25519** (`SignedLicensePayload` نسخه ۲) صادر می‌کند.
   - کلید خصوصی Ed25519 **هرگز** در اپلیکیشن موبایل یا مخزن Git قرار نمی‌گیرد؛ اپلیکیشن اندروید تنها با کلید عمومی (`NEXT_PUBLIC_MYFIN_LICENSE_PUBLIC_KEY`) امضا را به‌صورت آفلاین در کلاینت بررسی می‌کند (`src/lib/licensing/verifier.ts`).

---

## ۲. چرخه حیات حساب کاربری و محافظت داده‌ها در اندروید

### اجرای اول (First Launch) و استفاده بدون حساب
- اگر نشست احراز هویت وجود نداشته باشد و حالت مهمان هنوز انتخاب نشده باشد، `LocalAppShell` کارت خوش‌آمدگویی با چهار گزینه نمایش می‌دهد:
  1. ورود به حساب کاربری (`/account?mode=login`)
  2. ساخت حساب کاربری جدید (`/account?mode=register`)
  3. فراموشی رمز عبور (`/account?mode=forgot`)
  4. **ادامه بدون حساب کاربری (کاملاً آفلاین)** — هیچ اجباری به ثبت‌نام قبل از ثبت تراکنش یا استفاده از امکانات پایه وجود ندارد.

### ذخیره‌سازی امن توکن‌ها (Android Keystore Vault)
- بر خلاف `localStorage` یا Preferences معمولی، توکن دسترسی (`accessToken`), توکن چرخشی (`refreshToken`), اطلاعات نشست، ساعت یکنواخت (`clock HWM`) و لایسنس امضاشده از طریق `SecureStorageManager.java` و متدهای بومی `MyFinDbPlugin` (`setSecureItem`, `getSecureItem`, `removeSecureItem`, `clearSecureNamespace`) رمزگذاری می‌شوند:
  - الگوریتم: **AES-256-GCM** با کلید غیرقابل‌استخراج `myfin.auth.storage.v1` داخل `AndroidKeyStore`.
  - اتصال کلید ذخیره‌سازی به عنوان **GCM AAD** تا کپی کردن Ciphertext بین کلیدهای مختلف غیرممکن باشد.
  - نگهداری امن در SharedPreferences خصوصی اپ (`myfin_secure_vault`, `MODE_PRIVATE`).

### چرخش توکن (Refresh Token Rotation & Replay Defense)
- Access Token با `HMAC-SHA256` و عمر پیش‌فرض ۱۵ دقیقه (`mfa1.*`) صادر می‌شود.
- Refresh Token تصادفی با پیشوند `mfr1.*` فقط به‌صورت هش `SHA-256` در جدول `control_refresh_tokens` ذخیره می‌شود.
- هنگام فراخوانی `/v1/auth/refresh`، توکن فعلی مصرف (`revoked_at`, `replaced_by_id`) و توکن جدید در همان `family_id` صادر می‌شود.
- اگر توکن مصرف‌شده دوباره ارسال شود (Replay Attack)، کل `family_id` فوراً باطل (`revokeRefreshTokenFamily`) و خطای `401` برگردانده می‌شود.

### رفتار هنگام خروج از حساب (Logout)
- فراخوانی `logoutAccount()` (حتی در حالت کاملاً آفلاین و بدون دسترسی به سرور):
  - در صورت آنلاین بودن، `POST /v1/auth/logout` را برای ابطال Refresh Token به سرور ارسال می‌کند.
  - نشست احراز هویت و توکن‌ها را از `SecureVault` حذف می‌کند.
  - در صورتی که لایسنس به حساب کاربری متصل بوده (`accountId !== "local"`)، آن لایسنس را پاک کرده و پلن را به `FREE` برمی‌گرداند.
  - **هیچ داده مالی در دیتابیس SQLCipher حذف، بازنشانی یا قفل نمی‌شود** و کاربر بلافاصله می‌تواند به صورت آفلاین به کار ادامه دهد.

### تعویض حساب کاربری (Account Switching)
- دیتابیس SQLCipher گوشی متعلق به `LOCAL_USER_ID = "local"` باقی می‌ماند تا با خروج از حساب یا قطع اینترنت از بین نرود.
- اگر کاربر قبلاً با حساب `A` وارد شده و داده‌های مالی محلی در دیتابیس وجود دارند و سپس حساب `B` وارد شود (`finalizeSignIn` در `src/lib/licensing/account-client.ts`):
  - عملیات ورود متوقف شده و `pendingAccountSwitch` به کاربر نمایش داده می‌شود (تعداد تراکنش‌ها، کیف‌پول‌ها، بودجه‌ها، اهداف و بدهی‌ها).
  - کاربر بین **سه گزینه صریح** انتخاب می‌کند:
    1. حفظ داده‌های محلی فعلی و ادامه با حساب جدید
    2. دریافت فایل پشتیبان JSON (`store.exportJsonBackup()`) پیش از ادامه
    3. انصراف از ورود (ابطال نشست جدید و حفظ وضعیت قبلی بدون تغییر در دیتابیس مالی)

---

## ۳. ساختار لایسنس نسخه ۲ و سیاست آفلاین

### فیلدهای `SignedLicensePayload` (نسخه ۲)
- `v`: `2` (پشتیبانی عقب‌سازگار از `v: 1` حفظ شده است)
- `kind`: `"myfin.license"`
- `licenseId`: شناسه یکتای لایسنس در جدول `control_licenses`
- `accountId`: شناسه حساب کاربری (یا `"local"` برای لایسنس دستگاه شخصی بدون حساب ابری)
- `deviceId`: شناسه دستگاه متصل (`MYFIN-ANDROID-...`)
- `jti`: شناسه یکتای توکن برای ردیابی و ابطال
- `plan`: `"FREE" | "PRO"`
- `permanent`: `boolean` (`true` برای Pro دائمی)
- `suspended`: `boolean`
- `revoked`: `boolean` (اختیاری)
- `issuedAt`: تاریخ صدور ISO
- `expiresAt`: تاریخ انقضای ISO یا `null` در حالت دائمی
- `maxOfflineDays`: حداکثر فاصله مجاز استفاده آفلاین بدون اعتبارسنجی مجدد آنلاین

### قوانین اعتبارسنجی آفلاین و محدودیت‌های واقعی
1. **حداکثر فاصله بررسی آفلاین (`maxOfflineDays`):**
   - پیش‌فرض سرور برای لایسنس‌های عادی **۳۰ روز** (`DEFAULT_MAX_OFFLINE_DAYS`) و برای لایسنس دائمی صادرشده با CLI برابر **۳۶۵۰ روز** است.
   - اگر زمان دستگاه بیش از `maxOfflineDays` روز پس از آخرین تأیید آنلاین (`max(issuedAt, lastVerifiedAt)`) بگذرد، وضعیت موقتاً با کد `offline_grace_expired` به `FREE` برمی‌گردد تا کاربر با اتصال کوتاه به اینترنت لایسنس تازه دریافت کند.
2. **حفاظت در برابر عقب بردن ساعت (`clock_rollback`):**
   - بالاترین زمان مشاهده‌شده (`myfin:clock:hwm:v1`) در `SecureVault` نگهداری می‌شود (با تلرانس ۵ دقیقه). عقب بردن ساعت بیشتر از ۵ دقیقه دسترسی `PRO` را به `FREE` برمی‌گرداند.
3. **رفتار پس از انقضای Pro:**
   - پلن با کد `expired` به `FREE` برمی‌گردد؛ تمام کیف‌پول‌ها، تراکنش‌ها، بودجه‌ها و داده‌های ساخته‌شده در دوران Pro **کاملاً قابل مشاهده و حفظ‌شده باقی می‌مانند** و تنها ساخت موارد جدید بیش از سقف `FREE` محدود می‌شود.
4. **محدودیت واقعی لغو لایسنس در حالت کاملاً آفلاین:**
   - اگر مدیر لایسنسی را در سرور لغو (`REVOKE`) یا تعلیق (`SUSPEND`) کند اما گوشی به‌طور دائمی در Airplane Mode باشد، لغو نمی‌تواند به‌صورت آنی روی گوشی اعمال شود؛ این محدودیت ذاتی آفلاین تا اولین همگام‌سازی (`/v1/license/refresh`) یا پایان پنجره `maxOfflineDays` پابرجا است و در همان لحظه اتصال اعمال می‌شود.
5. **نصب مجدد اپلیکیشن یا تغییر گوشی:**
   - به علت پاک شدن Sandbox در حذف/نصب مجدد روی اندروید، کاربر با ورود مجدد و زدن دکمه «به‌روزرسانی و بررسی لایسنس» یا با بازیابی فایل بکاپ JSON/DB محلی، لایسنس و داده‌های خود را بازیابی می‌کند. برای تغییر گوشی، مدیر می‌تواند لایسنس دستگاه قدیمی را در پنل `/admin` غیرفعال (`deactivate` / `revoke`) کرده و دستگاه جدید را فعال کند.

---

## ۴. مایگریشن‌ها و متغیرهای محیطی (Environment Variables)

### فایل‌های SQL کنترل‌پلین
- [backend/sql/schema.sql](../backend/sql/schema.sql): جداول پایه حساب/اشتراک سازگار با وب + دستگاه‌ها، لایسنس‌ها و تنظیمات پلتفرم.
- [backend/sql/002_accounts_and_licenses.sql](../backend/sql/002_accounts_and_licenses.sql): افزودن ستون‌های `user_id`, `deactivated_at` به `control_devices` و `user_id`, `version`, `token_jti`, `deactivated_at` به `control_licenses` + جدول‌های `control_refresh_tokens` و `control_audit_logs`.

### متغیرهای محیطی سرور کنترل (`backend/`)
| نام متغیر | کاربرد | الزامی |
| --- | --- | --- |
| `PORT` | پورت HTTP سرور کنترل (پیش‌فرض `4100`) | خیر |
| `DATABASE_URL` | آدرس اتصال PostgreSQL | بله |
| `ADMIN_SECRET` | کلید امضای کوکی نشست مدیر و Access Tokenهای HMAC | بله |
| `ADMIN_ACCESS_TOKEN` | توکن ورود مستقیم ادمین به پنل مدیریت | بله |
| `ED25519_PRIVATE_KEY_PEM` | کلید خصوصی Ed25519 برای امضای لایسنس و Config (فقط سرور) | بله |
| `ED25519_PUBLIC_KEY_HEX` | کلید عمومی Ed25519 (درصورت خالی بودن از کلید خصوصی مشتق می‌شود) | خیر |
| `RESEND_API_KEY` | کلید API سرویس Resend برای ارسال ایمیل OTP و بازیابی رمز | در Production |
| `EMAIL_FROM` | آدرس فرستنده ایمیل (پیش‌فرض `MyFin <no-reply@myfin.dequa.ir>`) | خیر |

### متغیرهای محیطی بیلد موبایل (`mobile/`)
| نام متغیر | کاربرد |
| --- | --- |
| `NEXT_PUBLIC_MYFIN_LICENSE_PUBLIC_KEY` | کلید عمومی هگز Ed25519 برای تأیید آفلاین امضای لایسنس و Config |
| `NEXT_PUBLIC_MYFIN_CONTROL_URL` | آدرس HTTPS پیش‌فرض سرور حساب و لایسنس |

---

## ۵. مستندات API (نسخه v1 و Admin)

### احراز هویت و حساب کاربری (`/v1/auth/*`, `/v1/account/*`)
- `POST /v1/auth/register` — ثبت‌نام با نام، ایمیل و رمز عبور + ثبت دستگاه و صدور توکن و لایسنس امضاشده (Rate-limited)
- `POST /v1/auth/login` — ورود با ایمیل و رمز عبور + صدور Access/Refresh Token و لایسنس v2 (Rate-limited)
- `POST /v1/auth/refresh` — چرخش Refresh Token و تشخیص Replay Attack
- `POST /v1/auth/logout` — ابطال Refresh Token
- `POST /v1/auth/forgot-password` — ارسال کد/توکن یک‌بارمصرف بازیابی رمز عبور (Rate-limited)
- `POST /v1/auth/reset-password` — تغییر رمز عبور با `{ email, code, newPassword }` و باطل کردن تمام Refresh Tokenهای فعال
- `POST /v1/auth/verify-email/request` — (نیازمند Bearer Token) ارسال کد OTP شش‌رقمی تأیید ایمیل
- `POST /v1/auth/verify-email/confirm` — (نیازمند Bearer Token) تأیید ایمیل با `{ code }`
- `GET /v1/account/me` — (نیازمند Bearer Token) دریافت اطلاعات حساب، اشتراک، دستگاه‌ها و تاریخچه ۱۰ لایسنس اخیر

### دستگاه، لایسنس و پیکربندی
- `POST /v1/devices/register` — (نیازمند Bearer Token) ثبت یا به‌روزرسانی برچسب/پلتفرم دستگاه برای حساب کاربری
- `POST /v1/license/activate` و `POST /v1/license/refresh` — صدور/تازه‌سازی لایسنس امضاشده v2 (با حساب احرازهویت‌شده یا بر اساس دستگاه ثبت‌شده)
- `GET /v1/license/status?deviceId=...` — دریافت خلاصه وضعیت لایسنس بدون فیلد مالی
- `POST /v1/license/deactivate` — (نیازمند Bearer Token) غیرفعال‌سازی کنترل‌شده لایسنس دستگاه فعلی کاربر
- `POST /v1/license/revoke` — (نیازمند Bearer Token) ابطال لایسنس دستگاه کاربر با ثبت لاگ ممیزی
- `POST /v1/config` — دریافت پیکربندی امضاشده (Feature Flags، محدودیت‌ها و تنظیمات غیرفعال پیش‌فرض تبلیغات)
- `GET /health` — بررسی سلامت سرویس و تعداد کاربران/دستگاه‌ها/لایسنس‌ها

### پنل و APIهای مدیریت (فقط `ADMIN` / `SUPER_ADMIN` یا `ADMIN_ACCESS_TOKEN`)
- `GET /admin` — پنل مدیریت وب فارسی و RTL
- `POST /api/admin/login` — ورود مدیر با ایمیل+رمز ادمین یا `ADMIN_ACCESS_TOKEN` (ست کردن کوکی `HttpOnly` به نام `myfin_ctrl_admin`)
- `POST /api/admin/logout` — خروج از پنل مدیریت
- `GET /api/admin/overview` — لیست کاربران، جستجو با `?q=...`، دستگاه‌ها، لایسنس‌ها، تنظیمات و ۵۰ رویداد اخیر ممیزی
- `POST /api/admin/users/subscription` — اکشن‌های `GRANT_PRO`, `PERMANENT_PRO`, `RENEW`, `REVOKE`
- `POST /api/admin/users/status` — تغییر وضعیت حساب به `ACTIVE` یا `SUSPENDED`
- `POST /api/admin/devices/license` — صدور مستقیم لایسنس برای یک دستگاه (`FREE`/`PRO`، دائمی یا مدت‌دار، `maxOfflineDays`)
- `POST /api/admin/devices/suspend` — تعلیق یا رفع تعلیق لایسنس دستگاه
- `POST /api/admin/devices/revoke` — ابطال لایسنس و دستگاه
- `POST /api/admin/devices/deactivate` — غیرفعال‌سازی کنترل‌شده لایسنس دستگاه برای انتقال یا تعویض گوشی
- `POST /api/admin/config` — به‌روزرسانی Feature Flags، محدودیت‌های Free و جایگاه تبلیغات (پیش‌فرض خاموش)

---

## ۶. دستورات دقیق اجرا، مدیریت و ساخت APK

### ۱. راه‌اندازی و مایگریشن بک‌اند
```bash
cd backend
cp .env.example .env
node src/cli.ts generate-keys
# کلیدهای خروجی را در backend/.env ذخیره کنید
psql "$DATABASE_URL" -f sql/schema.sql
psql "$DATABASE_URL" -f sql/002_accounts_and_licenses.sql
```

### ۲. ساخت اولین مدیر سیستم (`SUPER_ADMIN`)
```bash
cd backend
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/myfin_control" \
  node src/cli.ts create-admin \
  --email "admin@example.com" \
  --password "ChangeMeStrong123" \
  --name "مدیر MyFin"
```

### ۳. صدور لایسنس Pro دائمی برای دستگاه شخصی (CLI آفلاین)
```bash
cd backend
ED25519_PRIVATE_KEY_PEM="..." \
  node src/cli.ts issue-license \
  --device-id "MYFIN-ANDROID-YOUR_DEVICE_ID" \
  --account-id "local" \
  --permanent \
  --note "Personal Permanent Pro"
```

### ۴. ساخت APK دیباگ (`Debug APK`)
```bash
# در ریشه پروژه
NEXT_PUBLIC_MYFIN_LICENSE_PUBLIC_KEY="<HEX>" pnpm run build:mobile
pnpm exec cap sync android

# PowerShell (یا bash روی لینوکس/مک):
cd android
./gradlew testDebugUnitTest assembleDebug --no-daemon
# خروجی: android/app/build/outputs/apk/debug/app-debug.apk
```

### ۵. ساخت APK انتشار امضاشده (`Signed Release APK`)
> **نکته امنیتی:** فایل Keystore و رمزهای امضا را هرگز وارد Git نکنید. متغیرهای محیطی زیر را قبل از اجرا در نشست محلی یا CI تنظیم کنید:

```bash
export MYFIN_UPLOAD_STORE_FILE="/path/to/myfin-release.jks"
export MYFIN_UPLOAD_STORE_PASSWORD="YOUR_KEYSTORE_PASSWORD"
export MYFIN_UPLOAD_KEY_ALIAS="myfin"
export MYFIN_UPLOAD_KEY_PASSWORD="YOUR_KEY_PASSWORD"

cd android
./gradlew assembleRelease --no-daemon
# خروجی امضاشده: android/app/build/outputs/apk/release/app-release.apk
```
*(اگر متغیر `MYFIN_UPLOAD_STORE_FILE` تنظیم نشود، فایل خروجی به‌صورت unsigned ساخته می‌شود و نیازمند امضا پیش از انتشار است.)*
