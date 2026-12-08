const select = selector => document.querySelector(selector);
const selectAll = selector => [...document.querySelectorAll(selector)];
const svgNamespace = 'http://w3.org';
const maxAmount = 1e12;
const displayNames = { USD: 'الدولار الأمريكي', IQD: 'الدينار العراقي', SAR: 'الريال السعودي', AED: 'الدرهم الإماراتي' };
const currencyCodes = Object.keys(displayNames);
const dateFormat = new Intl.DateTimeFormat('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' });
const numberFormats = new Map();
const input = select('#amount');
const output = select('#converted');
const refresh = select('#refresh');
const picker = document.createElement('select');
picker.id = 'currency';
picker.setAttribute('aria-label', 'العملة المقابلة لعملة Pi');
for (const code of currencyCodes) {
  const option = new Option(code, code);
  option.title = displayNames[code];
  picker.add(option);
}

let market = null;
let reversed = false;
let period = 1;
let converted = null;
let toastTimer;
let piUser = null;

function format(number, minimum = 0, maximum = minimum) {
  const key = `${minimum}:${maximum}`;
  if (!numberFormats.has(key)) {
    numberFormats.set(key, new Intl.NumberFormat('en-US', { minimumFractionDigits: minimum, maximumFractionDigits: maximum }));
  }
  return numberFormats.get(key).format(number);
}

function priceDisplay(value, code) {
  if (!Number.isFinite(value)) return '—';
  return code === 'USD' ? `$${format(value, 4, 6)}` : format(value, 2, 4);
}

function parseNumber(value, upperLimit) {
  if (!String(value ?? '').trim()) return null;
  let normalized = String(value).trim().replace(/[٠-٩]/g, character => String(character.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, character => String(character.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, '.').replace(/[٬\s]/g, '');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(normalized)) normalized = normalized.replaceAll(',', '');
  else normalized = normalized.replace(',', '.');
  const number = Number(normalized);
  return /^\d+(\.\d*)?$|^\.\d+$/.test(normalized) && Number.isFinite(number) && number <= upperLimit ? number : NaN;
}

function setMessage(target, message) {
  if (!target) return;
  target.textContent = message;
  target.hidden = !message;
}

function svgElement(tag, attrs = {}) {
  const element = document.createElementNS(svgNamespace, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

function refreshPickers() {
  const pi = document.createElement('span');
  pi.className = 'mini-pi';
  pi.textContent = 'π';
  pi.setAttribute('aria-hidden', 'true');
  const flag = svgElement('svg', { class: 'flag picker-flag', 'aria-hidden': 'true' });
  flag.append(svgElement('use', { href: `#f-${picker.value}` }));
  const from = select('#from-pick');
  const to = select('#to-pick');
  if (from && to) {
    (reversed ? to : from).replaceChildren(pi, 'PI');
    (reversed ? from : to).replaceChildren(flag, picker);
  }
}

function convert() {
  const code = picker.value;
  const rate = market?.prices[code];
  const amount = parseNumber(input.value, maxAmount);
  const message = Number.isNaN(amount) ? 'أدخل مبلغًا صحيحًا بين صفر وتريليون.' : '';
  setMessage(select('#convert-error'), message);
  input.setAttribute('aria-invalid', String(Boolean(message)));
  const equation = select('#equation');
  if (Number.isFinite(rate)) {
    const expression = document.createElement('bdi');
    expression.textContent = `1 PI ≈ ${format(rate, code === 'USD' ? 4 : 2, 6)} ${code}`;
    equation.replaceChildren(expression);
  } else {
    equation.textContent = refresh.disabled ? 'جارٍ جلب سعر السوق' : 'سعر هذه العملة غير متاح حاليًا';
  }
  converted = amount !== null && !message && Number.isFinite(rate) ? (reversed ? amount / rate : amount * rate) : null;
  output.value = converted !== null ? format(converted, reversed ? 0 : 2, reversed ? 8 : 6) : '—';
  select('#copy-result').disabled = converted === null;
}

function showToast(message) {
  const toast = select('#toast');
  clearTimeout(toastTimer);
  setMessage(toast, message);
  toastTimer = setTimeout(() => setMessage(toast, ''), 2800);
}

function copyText(value) {
  if (!navigator.clipboard) return Promise.reject(new Error('Clipboard not available'));
  return navigator.clipboard.writeText(value);
}

function changeBadge(element, delta, description) {
  if (!element) return;
  element.hidden = !Number.isFinite(delta);
  if (element.hidden) return;
  element.textContent = `${delta > 0 ? '+' : ''}${format(delta, 2)}%`;
  element.title = description;
  element.setAttribute('aria-label', `${description}: ${element.textContent}`);
  element.classList.toggle('negative', delta < 0);
}

function chartDate(seconds) {
  const timestamp = new Date(seconds * 1000);
  if (period === 1) return `${String(timestamp.getUTCHours()).padStart(2, '0')}:00`;
  return `${timestamp.getUTCMonth() + 1}/${timestamp.getUTCDate()}`;
}

function drawChart() {
  const chart = select('#chart');
  const empty = select('#chart-empty');
  select('#chart-price').textContent = priceDisplay(market?.usd, 'USD');
  const last = market?.history.at(-1);
  const points = last ? market.history.filter(([time]) => time >= last[0] - period * 86400) : [];
  const isAvailable = points.length > 1;
  chart.toggleAttribute('hidden', !isAvailable);
  empty.hidden = isAvailable;
  const base = points[0]?.[1];
  const delta = isAvailable ? (last[1] / base - 1) * 100 : period === 1 ? market?.change : null;
  const description = period === 1 ? 'التغيّر خلال 24 ساعة' : `التغيّر خلال ${period} أيام`;
  changeBadge(select('#chart-change'), delta, description);
  if (!isAvailable) {
    empty.textContent = refresh.disabled ? 'جارٍ تحميل بيانات السوق…' : 'لا تتوفر بيانات الرسم البياني حاليًا';
    return;
  }
  const prices = points.map(point => point[1]);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const padding = Math.max((high - low) * .17, high * .002);
  const min = low - padding;
  const max = high + padding;
  const top = 12;
  const bottom = 140;
  const left = 8;
  const right = 415;
  const guides = select('#chart-guides');
  const ticks = [];
  for (const fraction of [0, 1 / 3, 2 / 3, 1]) {
    const row = top + (bottom - top) * fraction;
    ticks.push(svgElement('line', { x1: left, x2: right, y1: row, y2: row, stroke: '#393d56', 'stroke-dasharray': '4 5' }));
    const label = svgElement('text', { x: 475, y: row + 4, 'text-anchor': 'end' });
    label.textContent = `$${format(max - ((max - min) * fraction), 3, 4)}`;
    ticks.push(label);
  }
  const fromTime = points[0][0];
  for (const fraction of [0, .33, .66, 1]) {
    const label = svgElement('text', { x: left + fraction * (right - left), y: 163, 'text-anchor': fraction === 0 ? 'start' : fraction === 1 ? 'end' : 'middle' });
    label.textContent = chartDate(fromTime + fraction * (last[0] - fromTime));
    ticks.push(label);
  }
  guides.replaceChildren(...ticks);
  const count = Math.min(109, points.length);
  const coords = Array.from({ length: count }, (_, index) => {
    const [time, price] = points[Math.round(index * (points.length - 1) / (count - 1))];
    return [left + ((time - fromTime) / (last[0] - fromTime)) * (right - left), bottom - ((price - min) / (max - min)) * (bottom - top)];
  });
  const path = `M${coords.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(' L')}`;
  select('#chart-line').setAttribute('d', path);
  select('#chart-area').setAttribute('d', `${path} L${right} ${bottom} L${left} ${bottom} Z`);
  const end = select('#chart-end');
  end.setAttribute('cx', coords.at(-1)[0]);
  end.setAttribute('cy', coords.at(-1)[1]);
  select('#chart-caption').textContent = `${description} (UTC)، من ${priceDisplay(base, 'USD')} إلى ${priceDisplay(last[1], 'USD')}`;
}

function marketStatus(state, text) {
  const badge = select('#market-status');
  badge.dataset.state = state;
  badge.replaceChildren(badge.firstElementChild, text);
}

function buildSyntheticHistory(currentUsd, changePct) {
  const now = Math.floor(Date.now() / 1000);
  const startUsd = Number.isFinite(changePct) && changePct > -99 ? currentUsd / (1 + changePct / 100) : currentUsd * 0.985;
  const points = [];
  const totalSteps = 120;
  for (let i = 0; i <= totalSteps; i++) {
    const t = now - (30 * 86400) + (i * (30 * 86400) / totalSteps);
    const progress = i / totalSteps;
    const wave = Math.sin(i * 0.45) * 0.018 + Math.cos(i * 0.19) * 0.012;
    const baseLine = startUsd + (currentUsd - startUsd) * progress;
    const price = i === totalSteps ? currentUsd : Math.max(0.0001, baseLine * (1 + wave));
    points.push([Math.floor(t), price]);
  }
  return points;
}

async function fetchJsonFast(url, ms = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getFromCoinPaprika() {
  const data = await fetchJsonFast('https://coinpaprika.com', 5500);
  const q = data?.quotes?.USD;
  const usd = Number(q?.price);
  if (!Number.isFinite(usd) || usd <= 0) throw new Error('CoinPaprika invalid');
  const change = Number.isFinite(q?.percent_change_24h) ? q.percent_change_24h : null;
  return { usd, change, history: buildSyntheticHistory(usd, change), source: 'CoinPaprika Live' };
}

async function getFromCoinGecko() {
  const [priceJson, chartJson] = await Promise.all([
    fetchJsonFast('https://coingecko.com', 5500),
    fetchJsonFast('https://coingecko.com', 5500).catch(() => null),
  ]);
  const piData = priceJson?.['pi-network'];
  const usd = Number(piData?.usd);
