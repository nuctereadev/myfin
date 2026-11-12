/* MyFin — UI-only interactions. All data below is SAMPLE data. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fa = n => Number(n).toLocaleString('fa-IR');
const icons = () => window.lucide && lucide.createIcons();
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- sample data ---------- */
const NAV = [['dashboard','داشبورد','layout-dashboard'],['transactions','تراکنش‌ها','arrow-left-right'],['payments','پرداخت‌ها','calendar-clock'],['goals','اهداف مالی','target'],['budgets','بودجه‌بندی','pie-chart'],['investments','سرمایه‌گذاری','trending-up'],['reports','گزارش‌ها','bar-chart-3']];
const CAT = {'خرید و وسایل':['shopping-bag','#2563EB'],'خوراک و نوشیدنی':['utensils','#F59E0B'],'خدمات و اینترنت':['wifi','#14B8A6'],'سایر موارد':['more-horizontal','#7C6CF0'],'درآمد':['arrow-down-left','#10B981']};
const MONTHS = ['آذر','دی','بهمن','اسفند','فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان'];
const INC = [18,22,20,26,25,28,24,30,27,31,29,30], EXP = [12,14,13,15,16,15,14,17,15,16,15,14.5];
let TX = [['حقوق ماهانه','درآمد',30000000,'۱۴۰۵/۰۸/۰۱'],['خرید از دیجی‌کالا','خرید و وسایل',-4200000,'۱۴۰۵/۰۸/۱۸'],['رستوران','خوراک و نوشیدنی',-860000,'۱۴۰۵/۰۸/۱۷'],['اینترنت همراه','خدمات و اینترنت',-390000,'۱۴۰۵/۰۸/۱۴'],['هدیه تولد','سایر موارد',-1500000,'۱۴۰۵/۰۸/۱۰']];
const PAY = [['قسط گوشی','smartphone',4200000,'۲ روز دیگر','up'],['بدهی به مادر','heart',3000000,'۹ روز دیگر','up'],['بدهی اسنپ‌پی','credit-card',1850000,'۵ روز دیگر','up'],['قبض برق','zap',620000,'۳ روز پیش','late'],['اجاره ماه قبل','home',9000000,'۱۰ روز پیش','late'],['اینترنت ایرانسل','wifi',390000,'۱۴۰۵/۰۸/۰۲','paid'],['اشتراک موزیک','music',150000,'۱۴۰۵/۰۷/۲۸','paid']];
const ST = {up:['در انتظار','b'],late:['سررسید گذشته','r'],paid:['پرداخت شد','g']};
let GOALS = [['هدف بزرگ من','target',500,32.5],['خرید خودرو','car',800,120],['سفر به ترکیه','plane',90,54],['صندوق اضطراری','shield',150,110]];
const BUD = [['خرید و وسایل',6.5,8],['خوراک و نوشیدنی',3.6,4],['خدمات و اینترنت',2.9,3.2],['حمل‌ونقل',1.2,2.5],['سرگرمی',.9,1.5]];
const INV = [['طلا',19.3,'+۵٫۲٪','coins','#F59E0B'],['سهام',14.5,'+۳٫۱٪','line-chart','#2563EB'],['ارز دیجیتال',9.6,'-۲٫۴٪','bitcoin','#7C6CF0'],['سپرده بانکی',4.8,'+۱٫۵٪','landmark','#14B8A6']];

/* ---------- helpers ---------- */
const bar = (p, c) => `<div class="bar"><i style="--w:${Math.min(p,100)}%;${c ? `--bc:${c}` : ''}"></i></div>`;
const ic = (n, c) => `<span class="ic" style="--c:${c || '#2563EB'}"><i data-lucide="${n}"></i></span>`;
const head = (t, btn = '') => `<div class="ph"><h1>${t}</h1>${btn}</div>`;
const addBtn = (m, t) => `<button class="btn" data-modal="${m}"><i data-lucide="plus"></i>${t}</button>`;
const payRow = p => `<li class="row">${ic(p[1], p[4] === 'late' ? '#F05270' : p[4] === 'paid' ? '#10B981' : '#2563EB')}<div><b>${p[0]}</b><small>${p[3]}</small></div><div class="am"><b>${fa(p[2])} <small>تومان</small></b><span class="pill ${ST[p[4]][1]}">${ST[p[4]][0]}</span></div></li>`;
const toast = msg => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; $('#toasts').append(t); setTimeout(() => t.remove(), 2800); };

/* ---------- charts (Chart.js, visual only) ---------- */
const charts = {};
function mk(id, cfg) {
  if (!window.Chart) return;
  charts[id]?.destroy();
  charts[id] = new Chart($('#' + id), cfg);
}
if (window.Chart) {
  Chart.defaults.font.family = 'Vazirmatn';
  Chart.defaults.animation = reduced ? false : { duration: 900 };
}
const tip = { rtl: true, textDirection: 'rtl', titleFont: { family: 'Vazirmatn' }, bodyFont: { family: 'Vazirmatn' }, padding: 10, cornerRadius: 10, displayColors: false, callbacks: { label: c => `${fa(c.parsed.y ?? c.parsed)} میلیون تومان` } };
const grad = (top, bottom) => c => { const { ctx, chartArea: a } = c.chart; if (!a) return; const g = ctx.createLinearGradient(0, a.top, 0, a.bottom); g.addColorStop(0, top); g.addColorStop(1, bottom); return g; };
function trend(n = 6) {
  const l = MONTHS.slice(-n);
  mk('cTrend', { type: 'line', data: { labels: l, datasets: [
    { label: 'درآمد', data: INC.slice(-n), borderColor: '#4C8DFF', backgroundColor: grad('rgba(76,141,255,.45)', 'rgba(76,141,255,0)'), fill: true, tension: .4, pointRadius: 4, pointBackgroundColor: '#fff', pointBorderColor: '#4C8DFF', pointBorderWidth: 2 },
    { label: 'هزینه', data: EXP.slice(-n), borderColor: '#F05270', borderDash: [5, 5], tension: .4, pointRadius: 0 }] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { rtl: true, labels: { color: '#B9C6F0', usePointStyle: true, boxWidth: 8 } }, tooltip: tip },
      scales: { x: { reverse: true, grid: { display: false }, ticks: { color: '#9AA8D6' } }, y: { position: 'right', beginAtZero: true, grid: { color: 'rgba(255,255,255,.07)' }, ticks: { color: '#9AA8D6', callback: v => fa(v) + 'M' } } } } });
}
function donut() {
  const d = [['خرید و وسایل', 45, '#2563EB'], ['خوراک و نوشیدنی', 25, '#F59E0B'], ['خدمات و اینترنت', 20, '#14B8A6'], ['سایر موارد', 10, '#7C6CF0']];
  $('#lg').innerHTML = d.map(x => `<li style="--c:${x[2]}"><i></i>${x[0]}<b>${fa(x[1])}٪</b></li>`).join('');
  mk('cDonut', { type: 'doughnut', data: { labels: d.map(x => x[0]), datasets: [{ data: d.map(x => x[1]), backgroundColor: d.map(x => x[2]), borderWidth: 0, spacing: 3, borderRadius: 4 }] },
    options: { cutout: '72%', plugins: { legend: { display: false }, tooltip: { ...tip, callbacks: { label: c => `${fa(c.parsed)}٪` } } } } });
}
function spark(el) {
  const v = el.dataset.spark.split(',').map(Number), c = el.dataset.c || getComputedStyle(el).getPropertyValue('--c') || '#10B981';
  const W = el.viewBox.baseVal.width, H = el.viewBox.baseVal.height, mx = Math.max(...v), mn = Math.min(...v);
  const pts = v.map((y, i) => [i * W / (v.length - 1), H - 3 - (y - mn) / (mx - mn || 1) * (H - 8)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  el.innerHTML = (el.dataset.fill ? `<path d="${d}L${W} ${H}L0 ${H}Z" fill="${c}" opacity=".15"/>` : '') + `<path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
}

/* ---------- page renderers ---------- */
function renderDash() { $('#dashPay').innerHTML = PAY.filter(p => p[4] === 'up').map(payRow).join(''); donut(); trend(6); $$('[data-spark]').forEach(spark); }
function renderTx() {
  const el = $('#transactions');
  if (!$('#txBody')) el.innerHTML = head('تراکنش‌ها', addBtn('tx', 'ثبت تراکنش جدید')) + `<div class="tools"><label class="search"><i data-lucide="search"></i><input id="q" placeholder="جستجوی تراکنش..." aria-label="جستجو"></label>
    <select class="sel" id="fc" aria-label="فیلتر دسته"><option value="">همه دسته‌ها</option>${Object.keys(CAT).map(c => `<option>${c}</option>`).join('')}</select>
    <select class="sel" id="fd" aria-label="بازه زمانی"><option>این ماه</option><option>۳ ماه اخیر</option><option>امسال</option></select></div>
    <div class="card tw"><table><thead><tr><th>عنوان</th><th>دسته‌بندی</th><th>تاریخ</th><th>مبلغ (تومان)</th></tr></thead><tbody id="txBody"></tbody></table>
    <div class="empty" id="txE"><i data-lucide="inbox"></i><p>تراکنشی پیدا نشد</p></div></div>`;
  const q = ($('#q')?.value || '').trim(), f = $('#fc')?.value || '';
  const rows = TX.filter(t => (!q || t[0].includes(q)) && (!f || t[1] === f));
  $('#txBody').innerHTML = rows.map(t => `<tr><td><div class="c">${ic(CAT[t[1]][0], CAT[t[1]][1])}<b>${t[0]}</b></div></td><td>${t[1]}</td><td>${t[3]}</td><td class="${t[2] > 0 ? 'pos' : 'neg'}" dir="ltr" style="text-align:end">${t[2] > 0 ? '+' : '-'}${fa(Math.abs(t[2]))}</td></tr>`).join('');
  $('#txE').classList.toggle('show', !rows.length);
  icons();
}
function renderPay(tab = 'up') {
  const el = $('#payments');
  if (!$('#payL')) {
    el.innerHTML = head('پرداخت‌ها', addBtn('pay', 'افزودن پرداخت')) + `<div class="tabs" id="pTabs" style="display:inline-flex;margin-bottom:16px"><button data-t="up">پیش رو</button><button data-t="late">سررسید گذشته</button><button data-t="paid">پرداخت‌شده</button></div><div class="card"><ul class="list" id="payL"></ul></div>`;
    $('#pTabs').onclick = e => e.target.dataset.t && renderPay(e.target.dataset.t);
  }
  $$('#pTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
  $('#payL').innerHTML = PAY.filter(p => p[4] === tab).map(payRow).join('');
  icons();
}
function renderGoals() {
  $('#goals').innerHTML = head('اهداف مالی', addBtn('goal', 'هدف جدید')) + `<div class="g2">${GOALS.map(g => { const p = g[3] / g[2] * 100; return `<article class="card gc"><div class="row">${ic(g[1], '#6D5EF0')}<div><b>${g[0]}</b><small>هدف: ${fa(g[2])}M تومان</small></div><b>${fa(p.toFixed(1))}٪</b></div>${bar(p, 'linear-gradient(90deg,#2563EB,#60A5FA)')}<small>${fa(g[3])}M پس‌انداز شده — ${fa((g[2] - g[3]).toFixed(1))}M باقی‌مانده</small></article>`; }).join('')}</div>`;
  icons();
}
function renderBud() {
  $('#budgets').innerHTML = head('بودجه‌بندی') + `<div class="g2">${BUD.map(b => { const p = b[1] / b[2] * 100; return `<article class="card gc"><div class="row"><div><b>${b[0]}</b><small>سقف: ${fa(b[2])}M تومان</small></div><b>${fa(Math.round(p))}٪</b></div>${bar(p, p > 90 ? '#F05270' : p > 70 ? '#F59E0B' : '#2563EB')}<small>${fa(b[1])}M خرج شده — ${fa((b[2] - b[1]).toFixed(1))}M باقی‌مانده</small></article>`; }).join('')}</div>`;
}
function renderInv() {
  $('#investments').innerHTML = head('سرمایه‌گذاری') + `<div class="g2" style="margin-bottom:16px"><article class="card dark"><small style="color:#B9C6F0">ارزش کل پرتفوی</small><div class="big">${fa(48.2)}M <small style="color:#B9C6F0">تومان</small></div><span class="trend"><i data-lucide="trending-up"></i>+۸٪ این ماه</span></article>
    <article class="card"><h3>تخصیص دارایی</h3><div class="cv" style="height:170px"><canvas id="cInv"></canvas></div></article></div>
    <div class="g2">${INV.map(a => `<article class="card"><div class="row">${ic(a[3], a[4])}<div><b>${a[0]}</b><small>${fa(a[1])}M تومان</small></div><span class="pill ${a[2][0] === '-' ? 'r' : 'g'}" dir="ltr">${a[2]}</span></div></article>`).join('')}</div>
    <h3 style="margin:22px 0 10px">تاریخچه سرمایه‌گذاری</h3><div class="card"><ul class="list"><li class="row">${ic('plus', '#10B981')}<div><b>خرید طلا</b><small>۱۴۰۵/۰۸/۱۲</small></div><b>${fa(2000000)}</b></li><li class="row">${ic('plus', '#10B981')}<div><b>خرید سهام</b><small>۱۴۰۵/۰۷/۲۵</small></div><b>${fa(1500000)}</b></li></ul></div>`;
  mk('cInv', { type: 'doughnut', data: { labels: INV.map(a => a[0]), datasets: [{ data: INV.map(a => a[1]), backgroundColor: INV.map(a => a[4]), borderWidth: 0, spacing: 3 }] }, options: { cutout: '68%', maintainAspectRatio: false, plugins: { legend: { position: 'right', rtl: true, labels: { usePointStyle: true } }, tooltip: tip } } });
  icons();
}
function renderRep(n = 6) {
  if (!$('#cRep')) {
    $('#reports').innerHTML = head('گزارش‌ها', `<select class="sel" id="rr" aria-label="بازه گزارش"><option value="3">۳ ماه اخیر</option><option value="6" selected>۶ ماه اخیر</option><option value="12">۱۲ ماه اخیر</option></select>`) +
      `<article class="card" style="margin-bottom:16px"><h3>درآمد و هزینه</h3><div class="cv"><canvas id="cRep"></canvas></div></article>
      <div class="g3">${[['درآمد', 30, 27, 1], ['هزینه', 14.5, 15, 0], ['پس‌انداز', 15.5, 12, 1]].map(r => { const d = Math.round((r[1] - r[2]) / r[2] * 100); return `<article class="card"><small>${r[0]} این ماه نسبت به ماه قبل</small><div class="big">${fa(r[1])}M</div><span class="pill ${(d > 0) === !!r[3] ? 'g' : 'r'}" dir="ltr">${d > 0 ? '+' : ''}${fa(d)}٪</span></article>`; }).join('')}</div>`;
    $('#rr').onchange = e => renderRep(+e.target.value);
  }
  mk('cRep', { type: 'bar', data: { labels: MONTHS.slice(-n), datasets: [{ label: 'درآمد', data: INC.slice(-n), backgroundColor: '#2563EB', borderRadius: 8 }, { label: 'هزینه', data: EXP.slice(-n), backgroundColor: '#F05270', borderRadius: 8 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { rtl: true, labels: { usePointStyle: true } }, tooltip: { ...tip, displayColors: true } }, scales: { x: { reverse: true, grid: { display: false } }, y: { position: 'right', grid: { color: '#EEF1FA' }, ticks: { callback: v => fa(v) + 'M' } } } } });
}
function renderSet() {
  const sw = (t, on, id = '') => `<div class="row"><span>${t}</span><label class="sw"><input type="checkbox" ${on ? 'checked' : ''} ${id ? `id="${id}"` : ''}><i></i></label></div>`;
  $('#settings').innerHTML = head('تنظیمات') + `<div class="g2"><article class="card set"><h3>پروفایل</h3><div class="row"><span class="av">ع</span><div><b>علی محمدی</b><small>ali@example.com</small></div></div><div class="row"><span>واحد پول</span><select class="sel" style="margin-inline-start:auto"><option>تومان</option><option>ریال</option></select></div></article>
    <article class="card set"><h3>اعلان‌ها</h3>${sw('یادآوری پرداخت‌ها', 1)}${sw('گزارش هفتگی', 0)}${sw('پیشرفت اهداف', 1)}</article>
    <article class="card set"><h3>نمایش</h3>${sw('پنهان‌سازی موجودی', 0, 'hideBal')}${sw('کاهش انیمیشن‌ها', reduced)}</article></div>
    <button class="btn" style="margin-top:16px" data-toast="تنظیمات ذخیره شد (نمایشی)">ذخیره تغییرات</button>`;
  $('#hideBal').onchange = e => setBal(e.target.checked);
}
const R = { dashboard: renderDash, transactions: renderTx, payments: () => renderPay(), goals: renderGoals, budgets: renderBud, investments: renderInv, reports: () => renderRep(), settings: renderSet };
const done = new Set();

/* ---------- router ---------- */
function go() {
  const id = R[location.hash.slice(1)] ? location.hash.slice(1) : 'dashboard';
  $$('.page').forEach(p => p.classList.toggle('active', p.id === id));
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === id));
  if (!done.has(id)) { done.add(id); R[id](); }
  icons(); closeAll(); scrollTo({ top: 0 });
}

/* ---------- balance toggle ---------- */
let hidden = false;
function setBal(h) {
  hidden = h;
  $('#bal').textContent = h ? '••••••••' : '۳۲٬۵۰۰٬۰۰۰';
  $('#eye').innerHTML = `<i data-lucide="${h ? 'eye-off' : 'eye'}"></i>`;
  icons();
}

/* ---------- modals ---------- */
const FORMS = {
  tx: ['ثبت تراکنش جدید', [['title', 'عنوان', 'text'], ['amount', 'مبلغ (تومان)', 'number'], ['cat', 'دسته‌بندی', 'select', Object.keys(CAT)], ['date', 'تاریخ', 'text', '۱۴۰۵/۰۸/۲۰']]],
  pay: ['افزودن پرداخت', [['title', 'عنوان پرداخت', 'text'], ['amount', 'مبلغ (تومان)', 'number'], ['date', 'سررسید', 'text', '۱۴۰۵/۰۹/۰۱']]],
  goal: ['هدف مالی جدید', [['title', 'نام هدف', 'text'], ['amount', 'مبلغ هدف (میلیون تومان)', 'number']]]
};
let curForm = 'tx';
function openModal(k) {
  curForm = k; const [t, f] = FORMS[k];
  $('#mt').textContent = t;
  $('#mf').innerHTML = f.map(x => `<label class="fld"><span>${x[1]}</span>${x[2] === 'select' ? `<select name="${x[0]}">${x[3].map(o => `<option>${o}</option>`).join('')}</select>` : `<input name="${x[0]}" type="${x[2]}" value="${x[3] || ''}" ${x[2] === 'number' ? 'min="1" inputmode="numeric"' : ''}>`}<em>این فیلد الزامی است</em></label>`).join('') + '<button class="btn" type="submit">ثبت</button>';
  $('#modal').classList.add('open'); $('#modal').setAttribute('aria-hidden', 'false');
  setTimeout(() => $('#mf input')?.focus(), 50);
}
const closeModal = () => { $('#modal').classList.remove('open'); $('#modal').setAttribute('aria-hidden', 'true'); };
function closeAll() { closeModal(); $$('.dd').forEach(d => d.classList.remove('open')); $('#side').classList.remove('open'); $('#scrim').classList.remove('open'); }

/* ---------- init ---------- */
$('#nav').innerHTML = NAV.map(([id, t, i]) => `<a href="#${id}" data-nav="${id}"><i data-lucide="${i}"></i>${t}</a>`).join('');
$('#navLow').innerHTML = `<a href="#settings" data-nav="settings"><i data-lucide="settings"></i>تنظیمات</a><a href="#" data-toast="از حساب خارج شدید (نمایشی)"><i data-lucide="log-out"></i>خروج از حساب</a>`;
$('#bottom').innerHTML = `<a href="#dashboard" data-nav="dashboard"><i data-lucide="home"></i>خانه</a><a href="#transactions" data-nav="transactions"><i data-lucide="arrow-left-right"></i>تراکنش‌ها</a><button class="fab" data-modal="tx" aria-label="افزودن تراکنش"><i data-lucide="plus"></i></button><a href="#goals" data-nav="goals"><i data-lucide="target"></i>اهداف</a><button id="more"><i data-lucide="layout-grid"></i>بیشتر</button>`;

document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('[data-modal]')) { e.preventDefault(); openModal(t.closest('[data-modal]').dataset.modal); return; }
  if (t.closest('[data-toast]')) { e.preventDefault(); toast(t.closest('[data-toast]').dataset.toast); }
  if (t.closest('[data-close]') || t.id === 'modal') closeModal();
  if (t.closest('#eye')) setBal(!hidden);
  if (t.closest('#menu') || t.closest('#more')) { $('#side').classList.add('open'); $('#scrim').classList.add('open'); }
  if (t.id === 'scrim') closeAll();
  const dd = t.closest('#pBtn') ? '#pDD' : t.closest('#nBtn') ? '#nDD' : null;
  $$('.dd').forEach(d => d.classList.toggle('open', '#' + d.id === dd && !d.classList.contains('open')));
  const tb = t.closest('#tTabs button');
  if (tb) { $$('#tTabs button').forEach(b => b.classList.toggle('on', b === tb)); trend(+tb.dataset.n); }
});
document.addEventListener('keydown', e => e.key === 'Escape' && closeAll());
document.addEventListener('input', e => { if (e.target.id === 'q') renderTx(); });
document.addEventListener('change', e => { if (e.target.id === 'fc') renderTx(); });
$('#mf').addEventListener('submit', e => {
  e.preventDefault(); let ok = true;
  $$('.fld', e.target).forEach(f => { const i = $('input,select', f), bad = !i.value.trim() || (i.type === 'number' && +i.value <= 0); f.classList.toggle('bad', bad); ok = ok && !bad; });
  if (!ok) return;
  const v = Object.fromEntries(new FormData(e.target));
  if (curForm === 'tx') { TX.unshift([v.title, v.cat, v.cat === 'درآمد' ? +v.amount : -v.amount, v.date]); done.has('transactions') && renderTx(); }
  if (curForm === 'goal') { GOALS.push([v.title, 'target', +v.amount, 0]); done.has('goals') && renderGoals(); }
  if (curForm === 'pay') { PAY.unshift([v.title, 'calendar-clock', +v.amount, v.date, 'up']); done.has('payments') && renderPay(); renderDash(); }
  closeModal(); toast('ثبت شد (نمایشی؛ ذخیره‌سازی واقعی انجام نمی‌شود)');
});
window.addEventListener('hashchange', go);
addEventListener('load', () => { icons(); if (!done.has('dashboard')) go(); });
go();
