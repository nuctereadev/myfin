# MyFin Control-Plane Backend (Node.js + PostgreSQL)

سرویس مدیریتی مستقل برای نسخه اندروید MyFin:
- مدیریت دستگاه‌ها و لایسنس‌های Pro (مدت‌دار و Pro دائمی)
- کنترل Feature Flags، محدودیت‌های Free/Pro و پیکربندی تبلیغات (پیش‌فرض غیرفعال)
- امضای دیجیتال Ed25519 برای توکن‌های لایسنس و پیکربندی (قابل اعتبارسنجی آفلاین در موبایل)
- پنل مدیریت فارسی و RTL در مسیر `/admin`
- بدون ذخیره یا دریافت هیچ‌گونه اطلاعات مالی کاربران (تراکنش، موجودی، کیف‌پول، هدف یا بدهی)

## راه‌اندازی

1. متغیرهای `.env` را از `.env.example` بسازید.
2. جفت‌کلید Ed25519 بسازید:
   ```bash
   cd backend
   node src/cli.ts generate-keys
   ```
   مقدار `ED25519_PUBLIC_KEY_HEX` را هم در `.env` سرور و هم در `NEXT_PUBLIC_MYFIN_LICENSE_PUBLIC_KEY` (یا هنگام بیلد موبایل) قرار دهید.
3. اجرا روی Node 22+:
   ```bash
   node --env-file=.env src/index.ts
   ```
4. ورود به پنل فارسی: `http://localhost:4100/admin`
