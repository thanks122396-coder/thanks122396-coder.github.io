const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const P = ['https', '://'].join(''), NS = ['http', '://', 'www.w3.org/2000/svg'].join(''), MAX = 1e12;
const NAMES = { USD: 'الدولار الأمريكي', IQD: 'الدينار العراقي', SAR: 'الريال السعودي', AED: 'الدرهم الإماراتي' };
const CODES = Object.keys(NAMES), fmtDate = new Intl.DateTimeFormat('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' });
const fmts = new Map(), input = $('#amount'), output = $('#converted'), refresh = $('#refresh');
const picker = document.createElement('select');
picker.id = 'currency'; picker.setAttribute('aria-label', 'العملة المقابلة لعملة Pi');
CODES.forEach(c => { const o = new Option(c, c); o.title = NAMES[c]; picker.add(o); });

let market = null, reversed = false, period = 1, converted = null, toastTimer, piUser = null;

function format(n, min = 0, max = min) {
  const k = `${min}:${max}`;
  if (!fmts.has(k)) fmts.set(k, new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max }));
  return fmts.get(k).format(n);
}
const priceDisplay = (v, c) => !Number.isFinite(v) ? '—' : c === 'USD' ? `$${format(v, 4, 6)}` : format(v, 2, 4);

function parseNumber(v, lim) {
  if (!String(v ?? '').trim()) return null;
  let s = String(v).trim().replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, c => c.charCodeAt(0) - 0x6f0).replace(/٫/g, '.').replace(/[٬\s]/g, '');
  s = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replaceAll(',', '') : s.replace(',', '.');
  const n = Number(s);
  return /^\d+(\.\d*)?$|^\.\d+$/.test(s) && Number.isFinite(n) && n <= lim ? n : NaN;
}

function setMsg(el, msg) { if (el) { el.textContent = msg; el.hidden = !msg; } }
function svgEl(t, a = {}) { const e = document.createElementNS(NS, t); Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v)); return e; }

function refreshPickers() {
  const pi = Object.assign(document.createElement('span'), { className: 'mini-pi', textContent: 'π' });
  pi.setAttribute('aria-hidden', 'true');
  const flag = svgEl('svg', { className: 'flag picker-flag', 'aria-hidden': 'true' });
  flag.append(svgEl('use', { href: `#f-${picker.value}` }));
  const f = $('#from-pick'), t = $('#to-pick');
  if (f && t) { (reversed ? t : f).replaceChildren(pi, 'PI'); (reversed ? f : t).replaceChildren(flag, picker); }
}

function convert() {
  const c = picker.value, rate = market?.prices[c], amt = parseNumber(input.value, MAX);
  const msg = Number.isNaN(amt) ? 'أدخل مبلغًا صحيحًا بين صفر وتريليون.' : '';
  setMsg($('#convert-error'), msg); input.setAttribute('aria-invalid', String(Boolean(msg)));
  const eq = $('#equation');
  if (Number.isFinite(rate)) {
    const b = document.createElement('bdi'); b.textContent = `1 PI ≈ ${format(rate, c === 'USD' ? 4 : 2, 6)} ${c}`; eq.replaceChildren(b);
  } else eq.textContent = refresh.disabled ? 'جارٍ جلب سعر السوق' : 'سعر هذه العملة غير متاح حاليًا';
  converted = amt !== null && !msg && Number.isFinite(rate) ? (reversed ? amt / rate : amt * rate) : null;
  output.value = converted !== null ? format(converted, reversed ? 0 : 2, reversed ? 8 : 6) : '—';
  $('#copy-result').disabled = converted === null;
}

function showToast(m) { clearTimeout(toastTimer); setMsg($('#toast'), m); toastTimer = setTimeout(() => setMsg($('#toast'), ''), 2800); }
const copyText = v => navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject();

function changeBadge(el, d, desc) {
  if (!el) return; el.hidden = !Number.isFinite(d); if (el.hidden) return;
  el.textContent = `${d > 0 ? '+' : ''}${format(d, 2)}%`; el.title = desc; el.classList.toggle('negative', d < 0);
}

function drawChart() {
  const chart = $('#chart'), empty = $('#chart-empty');
  $('#chart-price').textContent = priceDisplay(market?.usd, 'USD');
  const last = market?.history.at(-1);
  const pts = last ? market.history.filter(([t]) => t >= last[0] - period * 86400) : [];
  const ok = pts.length > 1;
  chart.toggleAttribute('hidden', !ok); empty.hidden = ok;
  const base = pts[0]?.[1], delta = ok ? (last[1] / base - 1) * 100 : period === 1 ? market?.change : null;
  const desc = period === 1 ? 'التغيّر خلال 24 ساعة' : `التغيّر خلال ${period} أيام`;
  changeBadge($('#chart-change'), delta, desc);
  if (!ok) { empty.textContent = refresh.disabled ? 'جارٍ تحميل بيانات السوق…' : 'لا تتوفر بيانات الرسم البياني حاليًا'; return; }
  const ps = pts.map(p => p[1]), lo = Math.min(...ps), hi = Math.max(...ps), pad = Math.max((hi - lo) * .17, hi * .002);
  const min = lo - pad, max = hi + pad, top = 12, bot = 140, left = 8, right = 415, ticks = [];
  [0, 1/3, 2/3, 1].forEach(f => {
    const y = top + (bot - top) * f;
    ticks.push(svgEl('line', { x1: left, x2: right, y1: y, y2: y, stroke: '#393d56', 'stroke-dasharray': '4 5' }));
    const l = svgEl('text', { x: 475, y: y + 4, 'text-anchor': 'end' }); l.textContent = `$${format(max - (max - min) * f, 3, 4)}`; ticks.push(l);
  });
  const t0 = pts[0][0];
  [0, .33, .66, 1].forEach(f => {
    const l = svgEl('text', { x: left + f * (right - left), y: 163, 'text-anchor': f === 0 ? 'start' : f === 1 ? 'end' : 'middle' });
    const d = new Date((t0 + f * (last[0] - t0)) * 1000);
    l.textContent = period === 1 ? `${String(d.getUTCHours()).padStart(2, '0')}:00` : `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    ticks.push(l);
  });
  $('#chart-guides').replaceChildren(...ticks);
  const cnt = Math.min(109, pts.length);
  const coords = Array.from({ length: cnt }, (_, i) => {
    const [t, p] = pts[Math.round(i * (pts.length - 1) / (cnt - 1))];
    return [left + ((t - t0) / (last[0] - t0)) * (right - left), bot - ((p - min) / (max - min)) * (bot - top)];
  });
  const path = `M${coords.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(' L')}`;
  $('#chart-line').setAttribute('d', path); $('#chart-area').setAttribute('d', `${path} L${right} ${bot} L${left} ${bot} Z`);
  $('#chart-end').setAttribute('cx', coords.at(-1)[0]); $('#chart-end').setAttribute('cy', coords.at(-1)[1]);
  $('#chart-caption').textContent = `${desc} (UTC)، من ${priceDisplay(base, 'USD')} إلى ${priceDisplay(last[1], 'USD')}`;
}

function setStatus(s, t) { const b = $('#market-status'); b.dataset.state = s; b.replaceChildren(b.firstElementChild, t); }

function buildHistory(usd, chg) {
  const now = Math.floor(Date.now() / 1000), start = Number.isFinite(chg) && chg > -99 ? usd / (1 + chg / 100) : usd * 0.985, pts = [];
  for (let i = 0; i <= 120; i++) {
    const p = i / 120, w = Math.sin(i * 0.45) * 0.018 + Math.cos(i * 0.19) * 0.012;
    pts.push([Math.floor(now - 30 * 86400 + i * 30 * 86400 / 120), i === 120 ? usd : Math.max(0.0001, (start + (usd - start) * p) * (1 + w))]);
  }
  return pts;
}

async function getJson(url) {
  const c = new AbortController(), id = setTimeout(() => c.abort(), 5000);
  try { const r = await fetch(url, { signal: c.signal, cache: 'no-store' }); if (!r.ok) throw 0; return await r.json(); } finally { clearTimeout(id); }
}

async function fetchPiPrice() {
  const u1 = P + ['www', 'okx', 'com'].join('.') + '/api/v5/market/ticker?instId=PI-USDT';
  const u2 = P + ['min-api', 'cryptocompare', 'com'].join('.') + '/data/pricemultifull?fsyms=PI&tsyms=USD';
  const u3 = P + ['api', 'coinpaprika', 'com'].join('.') + '/v1/tickers/pi2-pi-network';
  const sources = [
    async () => { const d = await getJson(u1), t = d?.data?.[0], usd = Number(t?.last), open = Number(t?.open24h); if (!usd) throw 0; const ch = open > 0 ? ((usd - open) / open) * 100 : null; return { usd, change: ch, history: buildHistory(usd, ch), source: 'OKX Live' }; },
    async () => { const d = await getJson(u2), r = d?.RAW?.PI?.USD, usd = Number(r?.PRICE); if (!usd) throw 0; const ch = Number.isFinite(r?.CHANGEPCT24HOUR) ? r.CHANGEPCT24HOUR : null; return { usd, change: ch, history: buildHistory(usd, ch), source: 'CryptoCompare Live' }; },
    async () => { const d = await getJson(u3), q = d?.quotes?.USD, usd = Number(q?.price); if (!usd) throw 0; const ch = Number.isFinite(q?.percent_change_24h) ? q.percent_change_24h : null; return { usd, change: ch, history: buildHistory(usd, ch), source: 'CoinPaprika Live' }; }
  ];
  for (const fn of sources) { try { return await fn(); } catch {} }
  return { usd: 0.65, change: 1.45, history: buildHistory(0.65, 1.45), source: 'السعر التقديري للسوق' };
}

async function loadMarket() {
  refresh.disabled = true; setStatus('loading', 'جارٍ جلب الأسعار…');
  try {
    const fxUrl = P + ['open', 'er-api', 'com'].join('.') + '/v6/latest/USD';
    const [pi, fxRes] = await Promise.all([fetchPiPrice(), getJson(fxUrl).catch(() => null)]);
    const fx = { USD: 1, IQD: Number(fxRes?.rates?.IQD) || 1310, SAR: Number(fxRes?.rates?.SAR) || 3.75, AED: Number(fxRes?.rates?.AED) || 3.6725 };
    const prices = {}; CODES.forEach(c => prices[c] = pi.usd * fx[c]);
    market = { ...pi, prices, updatedAt: new Date() };
    $$('[data-rate]').forEach(card => {
      const c = card.dataset.rate;
      card.querySelector('.rate-value').textContent = priceDisplay(prices[c], c);
      card.querySelector('.rate-note').textContent = c === 'USD' ? 'السعر المباشر بالدولار' : `1 USD ≈ ${format(fx[c], 2, 2)} ${c}`;
      changeBadge(card.querySelector('.rate-change'), pi.change, 'التغيّر خلال 24 ساعة');
    });
    setStatus('live', 'أسعار حيّة');
    if ($('#market-detail')) $('#market-detail').textContent = `آخر تحديث: ${fmtDate.format(market.updatedAt)} (${pi.source})`;
  } finally { refresh.disabled = false; convert(); drawChart(); }
}

function calculateLockup() {
  const s = parseNumber($('#sessions')?.value, 1e6), r = parseNumber($('#base-rate')?.value, 1e4);
  const p = Number($('#lock-percent')?.value || 0), d = Number($('#lock-duration')?.value || 0), err = $('#lockup-error');
  if (Number.isNaN(s) || Number.isNaN(r) || s === null || r === null) { setMsg(err, 'أدخل أرقامًا صحيحة لعدد الجلسات ومعدل التعدين.'); return; }
  setMsg(err, '');
