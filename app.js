const select = selector => document.querySelector(selector);
const selectAll = selector => [...document.querySelectorAll(selector)];
const svgNamespace = 'http://www.w3.org/2000/svg';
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
  if (!value.trim()) return null;
  let normalized = value.trim().replace(/[٠-٩]/g, character => String(character.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, character => String(character.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, '.').replace(/[٬\s]/g, '');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(normalized)) normalized = normalized.replaceAll(',', '');
  else normalized = normalized.replace(',', '.');
  const number = Number(normalized);
  return /^\d+(\.\d*)?$|^\.\d+$/.test(normalized) && Number.isFinite(number) && number <= upperLimit ? number : NaN;
}

function setMessage(target, message) {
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
  (reversed ? to : from).replaceChildren(pi, 'PI');
  (reversed ? from : to).replaceChildren(flag, picker);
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

async function fetchLiveMarket() {
  const [priceRes, chartRes, fxRes] = await Promise.all([
    fetch('https://coingecko.com', { signal: AbortSignal.timeout(12000) }),
    fetch('https://coingecko.com', { signal: AbortSignal.timeout(12000) }).catch(() => null),
    fetch('https://er-api.com', { signal: AbortSignal.timeout(12000) }).catch(() => null),
  ]);
  if (!priceRes.ok) throw new Error('Pi price unavailable');
  const priceJson = await priceRes.json();
  const piData = priceJson['pi-network'];
  const usd = Number(piData?.usd);
  if (!Number.isFinite(usd) || usd <= 0) throw new Error('Invalid Pi price');
  const change = Number.isFinite(piData?.usd_24h_change) ? piData.usd_24h_change : null;

  let fxRates = { IQD: 1310, SAR: 3.75, AED: 3.6725 };
  let fxUpdatedAt = null;
  if (fxRes && fxRes.ok) {
    const fxJson = await fxRes.json();
    if (fxJson?.rates) {
      fxRates = {
        IQD: Number(fxJson.rates.IQD) || 1310,
        SAR: Number(fxJson.rates.SAR) || 3.75,
        AED: Number(fxJson.rates.AED) || 3.6725,
      };
      fxUpdatedAt = fxJson.time_last_update_unix ? fxJson.time_last_update_unix * 1000 : Date.now();
    }
  }

  let history = [];
  if (chartRes && chartRes.ok) {
    const chartJson = await chartRes.json();
    if (Array.isArray(chartJson?.prices)) {
      history = chartJson.prices
        .filter(item => Array.isArray(item) && Number.isFinite(item[0]) && Number.isFinite(item[1]))
        .map(([ms, price]) => [Math.floor(ms / 1000), price]);
    }
  }

  return {
    usd,
    change,
    prices: {
      USD: usd,
      IQD: usd * fxRates.IQD,
      SAR: usd * fxRates.SAR,
      AED: usd * fxRates.AED,
    },
    history,
    observedAt: Date.now(),
    source: 'CoinGecko Live',
    fxUpdatedAt,
  };
}

async function loadMarket() {
  if (refresh.disabled) return;
  refresh.disabled = true;
