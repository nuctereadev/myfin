/**
 * Self-contained Persian RTL Admin Panel HTML rendered at GET /admin.
 * Zero financial data exists anywhere in this control plane.
 */
export function renderAdminHtml(authenticated: boolean, publicKeyHex: string): string {
  const escapedPub = publicKeyHex.replace(/[^a-fA-F0-9]/g, "");
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>پنل مدیریت لایسنس و پیکربندی | MyFin</title>
  <style>
    :root {
      --bg: #f4f6fb;
      --card: #ffffff;
      --ink: #101a36;
      --muted: #64748b;
      --primary: #2563eb;
      --primary-ink: #ffffff;
      --ok: #10b981;
      --warn: #f59e0b;
      --danger: #e11d48;
      --border: #e2e8f0;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Tahoma, Vazirmatn, system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.7;
    }
    header {
      background: linear-gradient(135deg, #101a36, #172554);
      color: #fff;
      padding: 18px 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    header h1 { margin: 0; font-size: 19px; }
    header small { color: #b9c6f0; display: block; font-size: 12px; }
    main { max-width: 1180px; margin: 22px auto; padding: 0 16px 40px; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 18px;
      margin-bottom: 16px;
      box-shadow: 0 4px 16px rgba(16, 26, 54, 0.04);
    }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .stat b { display: block; font-size: 24px; margin-top: 4px; }
    .stat small { color: var(--muted); }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .fld { display: flex; flex-direction: column; gap: 4px; min-width: 160px; flex: 1; }
    .fld label { font-size: 12px; color: var(--muted); font-weight: 600; }
    input, select, textarea {
      font: inherit;
      padding: 9px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: #fff;
      color: var(--ink);
    }
    button, .btn {
      font: inherit;
      font-weight: 600;
      border: 0;
      border-radius: 10px;
      padding: 9px 14px;
      cursor: pointer;
      background: var(--primary);
      color: var(--primary-ink);
    }
    .btn.ghost { background: #eef2ff; color: var(--ink); }
    .btn.danger { background: #ffe4e6; color: var(--danger); }
    .btn.ok { background: #d1fae5; color: #065f46; }
    .btn.sm { padding: 6px 10px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 10px 8px; border-bottom: 1px solid var(--border); text-align: right; vertical-align: top; }
    th { color: var(--muted); font-size: 12px; }
    .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .pill.pro { background: #d1fae5; color: #065f46; }
    .pill.free { background: #e2e8f0; color: #334155; }
    .pill.sus { background: #ffe4e6; color: #9f1239; }
    .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; direction: ltr; unicode-bidi: embed; }
    .msg { padding: 10px 14px; border-radius: 10px; background: #eff6ff; color: #1e3a8a; margin-bottom: 12px; display: none; }
    .msg.err { background: #ffe4e6; color: #9f1239; }
    .switch { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 6px 0; }
    @media (max-width: 720px) { .tw { overflow-x: auto; } }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>کنترل پنل مستقل MyFin</h1>
      <small>مدیریت دستگاه‌ها، لایسنس Ed25519، پرچم امکانات و تبلیغات — بدون ذخیره اطلاعات مالی کاربران</small>
    </div>
    ${authenticated ? '<button class="btn ghost sm" onclick="logout()">خروج از پنل</button>' : ""}
  </header>
  <main>
    <div id="banner" class="msg"></div>
    ${
      !authenticated
        ? `<section class="card" style="max-width:440px;margin:40px auto">
            <h2 style="margin-top:0">ورود مدیر سیستم</h2>
            <p style="color:var(--muted);font-size:13px">توکن دسترسی مدیریتی را وارد کنید.</p>
            <form onsubmit="return doLogin(event)">
              <div class="fld" style="margin-bottom:12px">
                <label for="token">توکن مدیریت (ADMIN_ACCESS_TOKEN)</label>
                <input id="token" type="password" autocomplete="current-password" required />
              </div>
              <button type="submit" style="width:100%">ورود امن به پنل</button>
            </form>
          </section>`
        : `<section class="card">
            <div class="row" style="justify-content:space-between">
              <div>
                <b>کلید عمومی Ed25519 سرور</b>
                <div class="mono" style="color:var(--muted);word-break:break-all">${escapedPub}</div>
              </div>
              <button class="btn ghost sm" onclick="loadOverview()">به‌روزرسانی داده‌ها</button>
            </div>
          </section>

          <div class="grid">
            <article class="card stat"><small>کل دستگاه‌ها</small><b id="st-devices">—</b></article>
            <article class="card stat"><small>دستگاه‌های معلق</small><b id="st-suspended">—</b></article>
            <article class="card stat"><small>لایسنس‌های Pro فعال</small><b id="st-pro">—</b></article>
            <article class="card stat"><small>نسخه پیکربندی امضاشده</small><b id="st-cfg">—</b></article>
          </div>

          <section class="card">
            <h2 style="margin-top:0">صدور لایسنس دستگاه (تکی یا Pro دائمی)</h2>
            <form onsubmit="return issueLicense(event)">
              <div class="row">
                <div class="fld"><label>شناسه دستگاه (Device ID)</label><input id="lic-dev" placeholder="مثلاً ANDROID-..." required /></div>
                <div class="fld"><label>برچسب دستگاه</label><input id="lic-label" placeholder="مثلاً گوشی شخصی" /></div>
                <div class="fld"><label>پلن</label><select id="lic-plan"><option value="PRO">حرفه‌ای (PRO)</option><option value="FREE">رایگان (FREE)</option></select></div>
                <div class="fld"><label>نوع اعتبار</label><select id="lic-perm"><option value="0">مدت‌دار</option><option value="1">Pro دائمی (دستگاه شخصی)</option></select></div>
                <div class="fld"><label>مدت (روز)</label><input id="lic-days" type="number" min="1" max="3650" value="365" /></div>
              </div>
              <div class="row" style="margin-top:10px">
                <div class="fld"><label>یادداشت</label><input id="lic-note" placeholder="توضیح اختیاری" /></div>
                <button type="submit" style="margin-top:20px">صدور و امضای لایسنس</button>
              </div>
            </form>
            <div id="token-box" style="display:none;margin-top:12px">
              <label style="font-size:12px;color:var(--muted)">توکن آفلاین امضاشده (قابل کپی مستقیم داخل اپ موبایل):</label>
              <textarea id="issued-token" rows="3" class="mono" style="width:100%" readonly></textarea>
            </div>
          </section>

          <section class="card">
            <div class="row" style="justify-content:space-between;margin-bottom:10px">
              <h2 style="margin:0">دستگاه‌ها و وضعیت لایسنس</h2>
              <input id="search-dev" placeholder="جست‌وجوی شناسه یا برچسب..." oninput="loadOverview()" style="max-width:260px" />
            </div>
            <div class="tw">
              <table>
                <thead><tr><th>دستگاه</th><th>نسخه</th><th>پلن</th><th>اعتبار</th><th>وضعیت</th><th>عملیات</th></tr></thead>
                <tbody id="dev-body"></tbody>
              </table>
            </div>
          </section>

          <section class="card">
            <h2 style="margin-top:0">پیکربندی، Feature Flags و تبلیغات (Config امضاشده)</h2>
            <form onsubmit="return saveConfig(event)">
              <div class="row">
                <div class="fld"><label>حداقل نسخه پشتیبانی‌شده</label><input id="cfg-min" /></div>
                <div class="fld"><label>آخرین نسخه منتشرشده</label><input id="cfg-latest" /></div>
                <div class="fld"><label>سقف بودجه رایگان</label><input id="cfg-budgets" type="number" min="1" max="100" /></div>
                <div class="fld"><label>سقف هدف رایگان</label><input id="cfg-goals" type="number" min="1" max="100" /></div>
                <div class="fld"><label>ماه تاریخچه رایگان</label><input id="cfg-months" type="number" min="1" max="60" /></div>
              </div>
              <div class="row" style="margin-top:10px;gap:20px">
                <label class="switch"><input type="checkbox" id="cfg-maint" /> حالت نگهداری (Maintenance)</label>
                <label class="switch"><input type="checkbox" id="cfg-ads" /> فعال‌سازی تبلیغات (پیش‌فرض خاموش)</label>
                <label class="switch"><input type="checkbox" id="cfg-ad-dash" /> جایگاه بنر داشبورد</label>
                <label class="switch"><input type="checkbox" id="cfg-ad-rep" /> جایگاه بینابینی گزارش</label>
                <label class="switch"><input type="checkbox" id="cfg-ad-set" /> جایگاه بنر تنظیمات</label>
              </div>
              <div class="row" style="gap:20px">
                <label class="switch"><input type="checkbox" id="ff-tasks" /> تسک‌ها و یادآورها</label>
                <label class="switch"><input type="checkbox" id="ff-wg" /> گروه‌بندی کیف‌پول‌ها</label>
                <label class="switch"><input type="checkbox" id="ff-adv" /> گزارش پیشرفته</label>
                <label class="switch"><input type="checkbox" id="ff-rec" /> تطبیق موجودی</label>
                <label class="switch"><input type="checkbox" id="ff-exp" /> خروجی و پشتیبان</label>
              </div>
              <button type="submit" style="margin-top:12px">ذخیره و انتشار Config امضاشده</button>
            </form>
          </section>

          <section class="card">
            <h2 style="margin-top:0">گزارش رویدادهای مدیریتی</h2>
            <div class="tw">
              <table>
                <thead><tr><th>زمان</th><th>عملیات</th><th>هدف</th><th>جزئیات</th></tr></thead>
                <tbody id="audit-body"></tbody>
              </table>
            </div>
          </section>`
    }
  </main>
  <script>
    function showMsg(text, err) {
      const el = document.getElementById("banner");
      el.textContent = text;
      el.className = err ? "msg err" : "msg";
      el.style.display = "block";
    }
    async function doLogin(e) {
      e.preventDefault();
      const token = document.getElementById("token").value;
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) return showMsg("توکن نادرست است", true);
      location.reload();
    }
    async function logout() {
      await fetch("/api/admin/logout", { method: "POST" });
      location.reload();
    }
    function esc(s) {
      return String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    }
    async function loadOverview() {
      const q = encodeURIComponent((document.getElementById("search-dev")?.value || "").trim());
      const res = await fetch("/api/admin/overview?q=" + q);
      if (res.status === 401) return location.reload();
      const data = await res.json();
      document.getElementById("st-devices").textContent = data.stats.devices;
      document.getElementById("st-suspended").textContent = data.stats.suspended;
      document.getElementById("st-pro").textContent = data.stats.activePro;
      document.getElementById("st-cfg").textContent = "v" + data.config.version;

      document.getElementById("cfg-min").value = data.config.minSupportedVersion;
      document.getElementById("cfg-latest").value = data.config.latestVersion;
      document.getElementById("cfg-maint").checked = !!data.config.maintenanceMode;
      document.getElementById("cfg-ads").checked = !!data.config.adsEnabled;
      document.getElementById("cfg-ad-dash").checked = !!data.config.adsPlacements?.dashboardBanner;
      document.getElementById("cfg-ad-rep").checked = !!data.config.adsPlacements?.reportsInterstitial;
      document.getElementById("cfg-ad-set").checked = !!data.config.adsPlacements?.settingsBanner;
      document.getElementById("cfg-budgets").value = data.config.limits?.freeMaxBudgets ?? 5;
      document.getElementById("cfg-goals").value = data.config.limits?.freeMaxGoals ?? 3;
      document.getElementById("cfg-months").value = data.config.limits?.freeHistoryMonths ?? 3;
      document.getElementById("ff-tasks").checked = data.config.featureFlags?.tasks !== false;
      document.getElementById("ff-wg").checked = data.config.featureFlags?.walletGroups !== false;
      document.getElementById("ff-adv").checked = data.config.featureFlags?.advancedReports !== false;
      document.getElementById("ff-rec").checked = data.config.featureFlags?.reconciliation !== false;
      document.getElementById("ff-exp").checked = data.config.featureFlags?.exports !== false;

      const tbody = document.getElementById("dev-body");
      tbody.innerHTML = data.devices.map(d => {
        const lic = d.license;
        const plan = lic && lic.status === "ACTIVE" ? lic.plan : "FREE";
        const exp = !lic ? "—" : lic.isPermanent ? "دائمی" : (lic.expiresAt ? lic.expiresAt.slice(0, 10) : "—");
        return \`<tr>
          <td><b>\${esc(d.label || "بدون نام")}</b><div class="mono">\${esc(d.deviceId)}</div></td>
          <td>\${esc(d.appVersion)}</td>
          <td><span class="pill \${plan === "PRO" ? "pro" : "free"}">\${esc(plan)}</span></td>
          <td>\${esc(exp)}</td>
          <td>\${d.suspended ? '<span class="pill sus">معلق</span>' : '<span class="pill pro">فعال</span>'}</td>
          <td class="row">
            <button class="btn ok sm" onclick="grant('\${esc(d.deviceId)}', true)">Pro دائمی</button>
            <button class="btn ghost sm" onclick="grant('\${esc(d.deviceId)}', false)">Pro ۱ساله</button>
            <button class="btn danger sm" onclick="toggleSuspend('\${esc(d.deviceId)}', \${!d.suspended})">\${d.suspended ? "رفع تعلیق" : "تعلیق"}</button>
            <button class="btn danger sm" onclick="revokeLic('\${esc(d.deviceId)}')">لغو</button>
          </td>
        </tr>\`;
      }).join("");

      const abody = document.getElementById("audit-body");
      abody.innerHTML = data.audits.map(a => \`<tr>
        <td class="mono">\${esc(a.createdAt.slice(0, 19).replace("T", " "))}</td>
        <td><b>\${esc(a.action)}</b></td>
        <td class="mono">\${esc(a.targetType)}:\${esc(a.targetId)}</td>
        <td class="mono">\${esc(JSON.stringify(a.details))}</td>
      </tr>\`).join("");
    }
    async function issueLicense(e) {
      e.preventDefault();
      const body = {
        deviceId: document.getElementById("lic-dev").value.trim(),
        label: document.getElementById("lic-label").value.trim(),
        plan: document.getElementById("lic-plan").value,
        isPermanent: document.getElementById("lic-perm").value === "1",
        days: Number(document.getElementById("lic-days").value || 365),
        note: document.getElementById("lic-note").value.trim(),
      };
      const res = await fetch("/api/admin/devices/license", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return showMsg(data.error || "خطا در صدور", true);
      document.getElementById("issued-token").value = data.envelope.token;
      document.getElementById("token-box").style.display = "block";
      showMsg("لایسنس با موفقیت صادر و امضا شد.");
      loadOverview();
    }
    async function grant(deviceId, permanent) {
      const res = await fetch("/api/admin/devices/license", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId, plan: "PRO", isPermanent: permanent, days: 365 }),
      });
      const data = await res.json();
      if (!res.ok) return showMsg(data.error || "خطا", true);
      document.getElementById("issued-token").value = data.envelope.token;
      document.getElementById("token-box").style.display = "block";
      showMsg("لایسنس " + (permanent ? "دائمی" : "یک‌ساله") + " برای " + deviceId + " صادر شد.");
      loadOverview();
    }
    async function toggleSuspend(deviceId, suspended) {
      const res = await fetch("/api/admin/devices/suspend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId, suspended }),
      });
      if (!res.ok) return showMsg("خطا در تغییر وضعیت تعلیق", true);
      showMsg(suspended ? "دستگاه معلق شد." : "تعلیق دستگاه برداشته شد.");
      loadOverview();
    }
    async function revokeLic(deviceId) {
      const res = await fetch("/api/admin/devices/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId }),
      });
      if (!res.ok) return showMsg("خطا در لغو لایسنس", true);
      showMsg("لایسنس دستگاه لغو شد.");
      loadOverview();
    }
    async function saveConfig(e) {
      e.preventDefault();
      const body = {
        minSupportedVersion: document.getElementById("cfg-min").value.trim() || "1.0.0",
        latestVersion: document.getElementById("cfg-latest").value.trim() || "1.0.0",
        maintenanceMode: document.getElementById("cfg-maint").checked,
        adsEnabled: document.getElementById("cfg-ads").checked,
        adsPlacements: {
          dashboardBanner: document.getElementById("cfg-ad-dash").checked,
          reportsInterstitial: document.getElementById("cfg-ad-rep").checked,
          settingsBanner: document.getElementById("cfg-ad-set").checked,
        },
        featureFlags: {
          tasks: document.getElementById("ff-tasks").checked,
          walletGroups: document.getElementById("ff-wg").checked,
          advancedReports: document.getElementById("ff-adv").checked,
          reconciliation: document.getElementById("ff-rec").checked,
          exports: document.getElementById("ff-exp").checked,
        },
        limits: {
          freeMaxBudgets: Number(document.getElementById("cfg-budgets").value || 5),
          freeMaxGoals: Number(document.getElementById("cfg-goals").value || 3),
          freeHistoryMonths: Number(document.getElementById("cfg-months").value || 3),
        },
      };
      const res = await fetch("/api/admin/config", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) return showMsg("خطا در ذخیره پیکربندی", true);
      showMsg("پیکربندی جدید ذخیره و با کلید Ed25519 امضا شد.");
      loadOverview();
    }
    ${authenticated ? "loadOverview();" : ""}
  </script>
</body>
</html>`;
}
