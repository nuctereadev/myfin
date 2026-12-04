/**
 * Persian, RTL transactional email templates.
 *
 * Email clients ignore modern CSS, so everything is inline and table based, and
 * no external images are used (the logo is drawn with styled text) so messages
 * render even when remote images are blocked.
 */

const INK = "#101A36";
const MUTED = "#5C6785";
const BRAND = "#2563EB";
const BRAND_DARK = "#172554";
const SURFACE = "#F4F6FF";
const BORDER = "#E3E8F5";

const FONT_STACK =
  "Tahoma, 'Segoe UI', 'Iranian Sans', Arial, sans-serif";

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function layout({
  title,
  preheader,
  content,
}: {
  title: string;
  preheader: string;
  content: string;
}): string {
  return `<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:28px 12px;background:${SURFACE};font-family:${FONT_STACK};color:${INK};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid ${BORDER};border-radius:20px;">
      <tr>
        <td style="padding:26px 30px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding:0 0 0 10px;">
                <span style="display:inline-block;width:34px;height:34px;border-radius:11px;background:linear-gradient(135deg,${BRAND},${BRAND_DARK});color:#ffffff;font-family:${FONT_STACK};font-size:17px;font-weight:700;line-height:34px;text-align:center;">M</span>
              </td>
              <td style="font-family:${FONT_STACK};font-size:18px;font-weight:700;color:${INK};">MyFin</td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:22px 30px 6px;">${content}</td>
      </tr>
      <tr>
        <td style="padding:0 30px 28px;">
          <hr style="border:none;border-top:1px solid ${BORDER};margin:22px 0 16px;" />
          <p style="margin:0 0 6px;font-family:${FONT_STACK};font-size:11.5px;line-height:1.9;color:${MUTED};">
            این ایمیل به‌صورت خودکار از طرف MyFin ارسال شده است. به این پیام پاسخ ندهید.
          </p>
          <p style="margin:0;font-family:${FONT_STACK};font-size:11.5px;line-height:1.9;color:${MUTED};">
            MyFin — مدیریت مالی شخصی، فارسی و امن.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 18px;">
    <tr>
      <td style="border-radius:12px;background:${BRAND};">
        <a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 26px;border-radius:12px;background:${BRAND};color:#ffffff;font-family:${FONT_STACK};font-size:14px;font-weight:700;text-decoration:none;">${escapeHtml(label)}</a>
      </td>
    </tr>
  </table>`;
}

export function resetPasswordEmail({
  name,
  resetUrl,
  expiresInMinutes,
}: {
  name?: string | null;
  resetUrl: string;
  expiresInMinutes: number;
}): EmailContent {
  const displayName = (name ?? "").trim();
  const greeting = displayName ? `سلام ${displayName}،` : "سلام،";
  const duration = `${expiresInMinutes} دقیقه`;
  const safeUrl = escapeHtml(resetUrl);

  const content = `
    <h1 style="margin:0 0 10px;font-family:${FONT_STACK};font-size:20px;line-height:1.6;color:${INK};">
      تعیین رمز عبور جدید
    </h1>
    <p style="margin:0 0 12px;font-family:${FONT_STACK};font-size:13.5px;line-height:2;color:${INK};">
      ${escapeHtml(greeting)}
    </p>
    <p style="margin:0;font-family:${FONT_STACK};font-size:13.5px;line-height:2;color:${MUTED};">
      برای حساب MyFin با این ایمیل درخواست بازیابی رمز عبور ثبت شده است. با دکمهٔ زیر رمز جدیدت را انتخاب کن.
    </p>
    ${button(resetUrl, "تعیین رمز عبور جدید")}
    <p style="margin:0 0 6px;font-family:${FONT_STACK};font-size:11.5px;line-height:1.9;color:${MUTED};">
      اگر دکمه باز نشد، این نشانی را در مرورگر باز کن:
    </p>
    <p style="margin:0 0 14px;font-family:${FONT_STACK};font-size:11.5px;line-height:1.9;color:${BRAND};word-break:break-all;direction:ltr;text-align:left;">
      <a href="${safeUrl}" style="color:${BRAND};text-decoration:underline;">${safeUrl}</a>
    </p>
    <p style="margin:0;padding:12px 14px;background:${SURFACE};border:1px solid ${BORDER};border-radius:12px;font-family:${FONT_STACK};font-size:11.5px;line-height:1.9;color:${MUTED};">
      این لینک تا ${duration} معتبر است و فقط یک‌بار می‌توان از آن استفاده کرد. اگر تو این درخواست را ندادی، این ایمیل را نادیده بگیر؛ رمز فعلی‌ات تغییر نمی‌کند.
    </p>`;

  const text = [
    greeting,
    "",
    "برای حساب MyFin درخواست بازیابی رمز عبور ثبت شده است.",
    `با باز کردن این لینک رمز جدیدت را انتخاب کن (تا ${duration} معتبر است):`,
    resetUrl,
    "",
    "اگر درخواست ندادی، این ایمیل را نادیده بگیر؛ رمز فعلی تغییر نمی‌کند.",
    "",
    "MyFin — مدیریت مالی شخصی",
  ].join("\n");

  return {
    subject: "تعیین رمز عبور جدید MyFin",
    html: layout({
      title: "تعیین رمز عبور جدید MyFin",
      preheader: `لینک بازیابی رمز عبور MyFin — تا ${duration} معتبر است.`,
      content,
    }),
    text,
  };
}
