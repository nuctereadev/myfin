# MyFin Control-Plane Backend (Node.js + PostgreSQL)

سرویس احراز هویت و مدیریت متمرکز حساب کاربری و لایسنس نسخه اندروید MyFin (بدون دریافت یا ذخیره هیچ‌گونه اطلاعات مالی):

- احراز هویت مشترک با نسخه وب (`scrypt` سازگار با Better Auth + جداول `"user"`, `"account"`, `"verification"`, `"subscription"`)
- صدور توکن دسترسی کوتاه‌مدت HMAC-SHA256 و چرخش Refresh Token هش‌شده با دفاع Replay Attack
- صدور لایسنس امضاشده Ed25519 نسخه ۲ (`licenseId`, `accountId`, `deviceId`, `plan`, `permanent`, `expiresAt`, `maxOfflineDays`, `revoked`)
- مدیریت دستگاه‌ها، تعلیق حساب، لغو/تمدید/ارتقای Pro و لاگ ممیزی بدون هیچ فیلد مالی
- پیکربندی تبلیغات (پیش‌فرض غیرفعال `enabled: false`) و Feature Flags
- پنل مدیریت فارسی و RTL در مسیر `/admin`
- رد صریح (`400`) هر درخواستی که فیلد مالی (`transactions`, `wallets`, `balance`, `budgets`, `debts`, `goals`, `investments`, `tasks`) ارسال کند.

## راه‌اندازی سریع

1. ایجاد `.env` از روی `.env.example` در پوشه `backend/`.
2. تولید جفت‌کلید Ed25519:
   ```bash
   cd backend
   node src/cli.ts generate-keys
   ```
   مقدار `ED25519_PUBLIC_KEY_HEX` را هم در `backend/.env` و هم در `NEXT_PUBLIC_MYFIN_LICENSE_PUBLIC_KEY` (هنگام بیلد موبایل) قرار دهید و `ED25519_PRIVATE_KEY_PEM` را منحصراً روی سرور نگه دارید.
3. اعمال Schema روی PostgreSQL (سرویس هنگام استارت نیز `applySchema()` را اجرا می‌کند، یا دستی با `psql`):
   ```bash
   psql "$DATABASE_URL" -f sql/schema.sql
   psql "$DATABASE_URL" -f sql/002_accounts_and_licenses.sql
   ```
4. ساخت اولین مدیر (`SUPER_ADMIN`):
   ```bash
   DATABASE_URL="postgresql://..." node src/cli.ts create-admin --email admin@example.com --password "StrongPassword123" --name "مدیر سیستم"
   ```
5. اجرای سرویس روی Node 22+:
   ```bash
   node --env-file=.env src/index.ts
   ```
6. ورود به پنل فارسی RTL در مرورگر: `http://localhost:4100/admin`

برای مستندات کامل معماری، سیاست آفلاین، جدول مسیرهای API و دستورات بیلد APK به [مستندات احراز هویت و لایسنس](../docs/AUTH_AND_LICENSING.md) مراجعه کنید.
