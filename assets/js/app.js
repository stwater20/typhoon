/* 颱風假機率計算器：縣市資料、估算模型、介面互動。
 */
(function () {
  'use strict';

  // 近10年颱風假機率(%)，資料來源見 README。順序沿用舊版，舊版 localStorage 存的 index 才對得起來。
  // row／col 是縣市比較那張方格地圖的位置。
  const COUNTIES = [
    { code: 'PIF', name: '屏東縣', pct: 87.5, hint: '含恆春半島', row: 9, col: 3 },
    { code: 'KHH', name: '高雄市', pct: 84.4, row: 8, col: 3 },
    { code: 'TNN', name: '台南市', pct: 75.0, row: 8, col: 2 },
    { code: 'HUA', name: '花蓮縣', pct: 71.9, row: 4, col: 4 },
    { code: 'CYQ', name: '嘉義縣', pct: 65.6, row: 6, col: 3 },
    { code: 'PEN', name: '澎湖縣', pct: 62.5, row: 6, col: 1 },
    { code: 'TTT', name: '台東縣', pct: 62.5, row: 7, col: 4 },
    { code: 'CYI', name: '嘉義市', pct: 59.4, row: 7, col: 2 },
    { code: 'ILA', name: '宜蘭縣', pct: 56.3, row: 2, col: 4 },
    { code: 'YUN', name: '雲林縣', pct: 56.3, row: 6, col: 2 },
    { code: 'NAN', name: '南投縣', pct: 50.0, row: 5, col: 3 },
    { code: 'NWT', name: '新北市', pct: 46.9, row: 2, col: 3 },
    { code: 'LIE', name: '連江縣', pct: 46.9, hint: '馬祖', row: 1, col: 1 },
    { code: 'TPE', name: '台北市', pct: 43.8, row: 1, col: 3 },
    { code: 'KEE', name: '基隆市', pct: 43.8, row: 1, col: 4 },
    { code: 'CHA', name: '彰化縣', pct: 43.8, row: 5, col: 2 },
    { code: 'TXG', name: '台中市', pct: 43.8, row: 4, col: 3 },
    { code: 'HSQ', name: '新竹縣', pct: 43.8, row: 3, col: 3 },
    { code: 'KIN', name: '金門縣', pct: 43.8, row: 3, col: 1 },
    { code: 'TAO', name: '桃園市', pct: 40.6, row: 2, col: 2 },
    { code: 'HSZ', name: '新竹市', pct: 40.6, row: 3, col: 2 },
    { code: 'MIA', name: '苗栗縣', pct: 40.6, row: 4, col: 2 },
  ];
  const AVG_PCT = COUNTIES.reduce((s, c) => s + c.pct, 0) / COUNTIES.length;
  const byCode = Object.fromEntries(COUNTIES.map((c) => [c.code, c]));

  // ---------- 小工具 ----------
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    set(key, val) { try { localStorage.setItem(key, val); } catch (e) { /* 私密模式等 */ } },
  };
  const $ = (id) => document.getElementById(id);

  // 台灣時間（UTC+8）的 YYYY-MM-DD，與使用者裝置時區無關
  function twDate(offsetDays) {
    const d = new Date(Date.now() + 8 * 3600e3 + (offsetDays || 0) * 86400e3);
    return d.toISOString().slice(0, 10);
  }

  let toastTimer;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true, () => false);
    }
    return Promise.resolve(false);
  }

  // 帶上目前的條件，朋友打開就是同一組數字
  function shareUrl() {
    const v = readInput();
    const q = new URLSearchParams({ c: currentCode, w: v.avgWind, g: v.gust, r: v.rainAmount });
    if (v.rainThreshold === 200) q.set('t', '200');
    if (v.disasterRisk) q.set('d', '1');
    return `${location.origin}${location.pathname}?${q}`;
  }

  function shareText() {
    const name = byCode[currentCode].name;
    return wishing
      ? `🙏 我覺得${name}${chiefOf(byCode[currentCode])}想放颱風假（許願，不是公告）`
      : `🌀 ${name} ${fullDate($('date').value)}颱風假機率試算：${current.pct}%（試算，非停班停課公告）`;
  }

  function share(kind) {
    const url = shareUrl();
    const msg = shareText();
    if (kind === 'facebook') {
      window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, '_blank', 'noopener,width=600,height=500');
    } else if (kind === 'threads') {
      window.open(`https://www.threads.net/intent/post?text=${encodeURIComponent(msg + ' ' + url)}`, '_blank', 'noopener');
    } else if (kind === 'line') {
      window.open(`https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(url)}&text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    } else {
      copyText(msg + ' ' + url).then((ok) => toast(ok ? '已複製，貼到哪裡都可以' : '複製失敗，請手動複製網址'));
    }
  }

  // ---------- 縣市選擇 ----------
  let currentCode = (function () {
    const saved = store.get('typhoon-county-code');
    if (saved && byCode[saved]) return saved;
    const legacyIdx = store.get('typhoon-county'); // 舊版存的是陣列 index
    if (legacyIdx !== null && COUNTIES[legacyIdx]) return COUNTIES[legacyIdx].code;
    return 'NWT';
  })();

  function setCounty(code) {
    if (!byCode[code] || code === currentCode) return;
    currentCode = code;
    store.set('typhoon-county-code', code);
    if (useForecast) applyForecast();
    $('county').value = code;
    render();
  }

  function fillCountySelect(sel) {
    COUNTIES.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.code;
      opt.textContent = c.hint ? `${c.name}（${c.hint}）` : c.name;
      sel.appendChild(opt);
    });
    sel.value = currentCode;
  }

  // ---------- 定位 ----------
  function normalizeName(s) { return (s || '').replace(/臺/g, '台'); }

  function findCountyCode(candidates) {
    const normed = candidates.filter(Boolean).map(normalizeName);
    const hit = COUNTIES.find((c) => normed.some((s) => s.includes(c.name)));
    return hit ? hit.code : null;
  }

  function locateMe() {
    const btn = $('locateBtn');
    const status = $('locateStatus');
    if (!navigator.geolocation) {
      status.textContent = '此瀏覽器不支援定位功能，請手動選擇縣市。';
      return;
    }
    btn.disabled = true;
    status.textContent = '正在定位…';
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude, longitude } = pos.coords;
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&accept-language=zh-TW&zoom=10`;
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error('reverse geocoding failed');
        const data = await res.json();
        const addr = data.address || {};
        const code = findCountyCode([addr.county, addr.city, addr.state, addr.town, addr.city_district, data.display_name]);
        if (code) {
          setCounty(code);
          status.textContent = `已定位到：${byCode[code].name}`;
        } else {
          status.textContent = '定位成功，但無法對應到台灣縣市，請手動選擇。';
        }
      } catch (e) {
        status.textContent = '取得地區資訊失敗（可能離線或服務暫時無法使用），請手動選擇。';
      } finally {
        btn.disabled = false;
      }
    }, (err) => {
      btn.disabled = false;
      status.textContent = err.code === 1 ? '定位權限被拒絕，請手動選擇縣市。'
        : err.code === 3 ? '定位逾時，請再試一次或手動選擇。'
        : '無法取得目前位置，請手動選擇縣市。';
    }, { timeout: 8000 });
  }

  // ---------- 估算模型 ----------
  const WIND_LAW = 7;
  const GUST_LAW = 10;

  function estimate({ code, avgWind, gust, rainThreshold, rainAmount, disasterRisk }) {
    const exposure = byCode[code].pct / AVG_PCT;
    const windMeetsLaw = avgWind >= WIND_LAW;
    const gustMeetsLaw = gust >= GUST_LAW;
    const rainMeetsLaw = rainAmount >= rainThreshold && disasterRisk;
    const met = windMeetsLaw || gustMeetsLaw || rainMeetsLaw;

    // 未達門檻只剩地方裁量：風雨越接近門檻越高，最多 8
    const near = Math.min(1, Math.max(0, (avgWind - 2) / 4, (gust - 4) / 5, rainAmount / rainThreshold));
    const base = met ? 65 : 1 + 7 * near;
    const windBonus = Math.max(0, avgWind - WIND_LAW) * 6;
    const gustBonus = Math.max(0, gust - GUST_LAW) * 4;
    const rainBonus = rainMeetsLaw ? Math.min(20, ((rainAmount - rainThreshold) / rainThreshold) * 20) : 0;

    const raw = (base + windBonus + gustBonus + rainBonus) * exposure;
    return {
      pct: Math.round(Math.min(98, Math.max(1, raw))),
      met, windMeetsLaw, gustMeetsLaw, rainMeetsLaw, exposure,
      base, bonus: windBonus + gustBonus + rainBonus,
    };
  }

  // 風力級數說明：[風速 m/s, 體感]，依中央氣象署蒲福風級表改寫
  const SCALE = {
    1: ['0.3–1.5', '幾乎沒有風'], 2: ['1.6–3.3', '臉上感覺得到風'],
    3: ['3.4–5.4', '樹葉一直晃'], 4: ['5.5–7.9', '紙屑會被吹起來'], 5: ['8–10.7', '小樹開始搖'],
    6: ['10.8–13.8', '撐傘很吃力'], 7: ['13.9–17.1', '整棵樹在搖，逆風難走'], 8: ['17.2–20.7', '小樹枝會折斷'],
    9: ['20.8–24.4', '招牌、屋瓦可能受損'], 10: ['24.5–28.4', '樹可能被連根拔起'], 11: ['28.5–32.6', '陸上少見，災情嚴重'],
    12: ['32.7–36.9', '破壞力極大'], 13: ['37–41.4', '破壞力極大'], 14: ['41.5–46.1', '破壞力極大'],
    15: ['46.2–50.9', '破壞力極大'], 16: ['51 以上', '破壞力極大'],
  };
  const speed = (n) => `每秒 ${SCALE[n][0]} 公尺`;

  const PRESETS = {
    edge: { wind: 5, gust: 8, rain: 80, risk: false },
    band: { wind: 7, gust: 10, rain: 200, risk: false },
    hit: { wind: 10, gust: 14, rain: 500, risk: true },
  };

  // 結果下方的俏皮話，每次隨機挑一句
  const QUIPS = {
    high: ['棉被枕頭準備好，明天大概率可以躺平 🛌', '可以開始想明天要追哪部劇了 🍿', '泡麵、零食、行動電源，颱風假三寶備好了嗎？', '老闆的訊息可以先已讀了（誤）'],
    mid: ['建議睡前再 check 一次氣象署跟縣市政府粉專公告', '五五波，今晚 10 點前請保持手機有電 🔋', '可以先把鬧鐘設好，再偷偷期待一下', '這種時候最適合一直重新整理人事總處網頁'],
    low: ['鬧鐘還是先設一下，別太早開香檳', '雨傘記得帶，假可能放不到 ☔', '心裡可以期待，但報告還是要寫', '先別急著跟同事說明天見不到了'],
    none: ['大概率要正常上班上課，早點睡吧', '颱風可能只是路過打個招呼 👋', '明天的你還是要準時打卡喔', '今晚的放假夢，留到下次颱風再做'],
  };
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  // 連按「我覺得市長想放」會越講越誇張
  let wishCount = parseInt(store.get('typhoon-wish-count'), 10) || 0;
  function wishLine(n, chief) {
    if (n === 1) return '這是許願不是估算 🙏 真正放不放，還是要看今晚的官方公告';
    if (n < 5) return `第 ${n} 次許願，${chief}好像有點感應了 👀（但還是要看官方公告）`;
    if (n < 10) return `你已經許願 ${n} 次了，${chief}應該聽到了吧 📣`;
    if (n < 30) return `許願 ${n} 次！這份誠意足以感動天地，但感動不了人事總處 😂`;
    return `許願 ${n} 次的你，就是本站最虔誠的颱風假信徒 🙇`;
  }

  // 撒一陣 emoji，兩三秒後自己消失；使用者設定減少動態效果時不播
  function emojiRain(emojis) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (document.querySelector('.emoji-rain')) return; // 連按時不疊加
    const wrap = document.createElement('div');
    wrap.className = 'emoji-rain';
    wrap.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 26; i++) {
      const el = document.createElement('span');
      el.textContent = pick(emojis);
      el.style.left = `${Math.random() * 100}%`;
      el.style.fontSize = `${18 + Math.random() * 18}px`;
      el.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
      el.style.animationDelay = `${Math.random() * 0.6}s`;
      wrap.appendChild(el);
    }
    document.body.appendChild(wrap);
    setTimeout(() => wrap.remove(), 3800);
  }

  // 首長稱謂：直轄市與市是市長，其餘是縣長
  const chiefOf = (county) => (county.name.endsWith('市') ? '市長' : '縣長');

  // ---------- 氣象署預報 ----------
  // 由 GitHub Actions 定時整理好的檔案（scripts/update_forecast.py），授權碼不會出現在網頁上
  const FORECAST_URL = 'https://raw.githubusercontent.com/stwater20/typhoon/data/forecast.json';
  const STALE_HOURS = 12;
  let forecast = null;
  let useForecast = true; // 使用者自己拉滑桿或套範例後就關掉，不蓋掉他的數字
  let forecastFailed = false;

  const hoursOld = () => (Date.now() - Date.parse(forecast.updated)) / 3600e3;
  const forecastDay = () => forecast && hoursOld() < STALE_HOURS && forecast.counties[currentCode]
    ? forecast.counties[currentCode][$('date').value] : null;

  async function loadForecast() {
    try {
      const res = await fetch(FORECAST_URL, { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      if (!data.counties || !Date.parse(data.updated)) throw new Error('格式不對');
      forecast = data;
      forecastFailed = false;
    } catch (e) {
      forecastFailed = !forecast;
    }
    if (useForecast) applyForecast();
    render();
  }

  function applyForecast() {
    const day = forecastDay();
    if (!day) return;
    $('wind').value = day.wind;
    $('gust').value = day.gust;
    $('rain-amount').value = day.rain;
    $('disasterRisk').checked = false;
  }

  function ago() {
    const h = hoursOld();
    return h < 1 ? `${Math.max(1, Math.round(h * 60))} 分鐘前` : `${Math.round(h)} 小時前`;
  }

  function renderForecast() {
    const day = forecastDay();
    const btn = $('forecastBtn');
    const note = $('forecastNote');
    btn.disabled = !day;
    btn.setAttribute('aria-pressed', String(!!day && useForecast));
    note.classList.toggle('alert', !!day && day.typhoon === 'land');
    if (!day) {
      note.textContent = forecastFailed ? '暫時讀不到氣象署預報，請自己拉滑桿。'
        : !forecast ? '正在讀取氣象署預報…'
        : hoursOld() >= STALE_HOURS ? '氣象署預報太久沒更新，先不採用，請自己拉滑桿。'
        : '氣象署只有未來 7 天的預報，這天請自己拉滑桿。';
      return;
    }
    const parts = [`${byCode[currentCode].name}預報風力 ${day.wind} 級${day.atLeast ? '以上' : ''}`];
    if (day.typhoon === 'land') parts[0] = `陸上颱風警報，${byCode[currentCode].name}以平均風 ${day.wind} 級、陣風 ${day.gust} 級試算`;
    if (day.typhoon === 'sea') parts.push('海上颱風警報中');
    if (day.notes) parts.push(`${day.notes.join('、')}特報`);
    if (!day.typhoon) parts.push('沒有颱風警報');
    note.textContent = `${parts.join('，')}。中央氣象署，${ago()}更新。`;
  }

  // ---------- 讀取輸入、更新畫面 ----------
  let wishing = false; // 「我覺得市長想放」：畫面顯示 100%，但標明是許願
  let current = null;
  let lastTier = '';

  function readInput() {
    return {
      code: currentCode,
      avgWind: Number($('wind').value),
      gust: Number($('gust').value),
      rainAmount: Number($('rain-amount').value),
      rainThreshold: Number(document.querySelector('input[name="terrain"]:checked').value),
      disasterRisk: $('disasterRisk').checked,
    };
  }

  function dateLabel() {
    const iso = $('date').value;
    // 淡季的「明天」不硬套日期，跟每日排程寫進頁面的文字一致
    if (!iso) return '明天';
    const [, m, d] = iso.split('-').map(Number);
    if (iso === twDate(1) && !inSeason(m)) return '明天';
    return fullDate(iso);
  }
  // 分享出去的圖和文字一律用實際日期，不然隔天看到「明天」會搞錯
  function fullDate(iso) {
    const [, m, d] = (iso || twDate(1)).split('-').map(Number);
    const dow = '日一二三四五六'[new Date((iso || twDate(1)) + 'T00:00:00Z').getUTCDay()];
    return `${m}/${d}（${dow}）`;
  }
  const inSeason = (month) => month >= 5 && month <= 11;

  // 數字用滾動的方式變化；使用者設定減少動態效果時直接換
  let shown = null, tween = 0;
  function setPercent(to) {
    cancelAnimationFrame(tween);
    const from = shown;
    if (from === null || from === to || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown = to;
      $('percent').textContent = `${to}%`;
      return;
    }
    const t0 = performance.now();
    (function step(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 320));
      shown = Math.round(from + (to - from) * (1 - (1 - p) ** 3));
      $('percent').textContent = `${shown}%`;
      if (p < 1) tween = requestAnimationFrame(step);
    })(t0);
  }

  // 門檻刻度要對齊滑桿圓鈕的中心，圓鈕寬 28px
  function placeTick(input, name, value, label) {
    const at = (v) => { const p = (v - input.min) / (input.max - input.min); return `calc(${p * 100}% + ${14 - 28 * p}px)`; };
    const box = $(`${name}Box`);
    box.style.setProperty('--at', at(value));
    box.style.setProperty('--now', at(input.value));
    box.classList.toggle('met', Number(input.value) >= value);
    $(`${name}Tick`).textContent = label;
  }

  function verdictOf(r) {
    if (!r.met) return r.near === 'one' ? '離門檻只差一點' : '還沒到法規門檻';
    if (r.pct >= 85) return '已達門檻，機會很大';
    if (r.pct >= 60) return '已達門檻，等縣市長決定';
    return '已達門檻，但這裡較少放';
  }

  function render() {
    const v = readInput();
    const county = byCode[currentCode];
    const r = estimate(v);
    if (v.avgWind === WIND_LAW - 1 || v.gust === GUST_LAW - 1) r.near = 'one';
    current = r;

    setPercent(wishing ? 100 : r.pct);
    $('percentCaption').textContent = wishing ? `許願模式，真的估算是 ${r.pct}%` : '估算機率，非官方公告';
    $('verdict').textContent = wishing ? `${chiefOf(county)}說放就放` : verdictOf(r);
    const hero = document.querySelector('.hero');
    hero.classList.toggle('wishing', wishing);
    hero.classList.toggle('met', r.met);
    $('why').classList.toggle('met', r.met);
    $('wishChief').textContent = chiefOf(county);

    $('windOut').innerHTML = `${v.avgWind}<small>級</small>`;
    $('gustOut').innerHTML = `${v.gust}<small>級</small>`;
    $('rainOut').innerHTML = `${v.rainAmount}<small>毫米</small>`;
    $('windHint').textContent = SCALE[v.avgWind][1];
    $('gustHint').textContent = SCALE[v.gust][1];
    $('rainHint').textContent = v.rainAmount >= v.rainThreshold && !v.disasterRisk ? '還要有致災之虞才算達標' : '';
    $('wind').setAttribute('aria-valuetext', `${v.avgWind} 級，${speed(v.avgWind)}，門檻 ${WIND_LAW} 級`);
    $('gust').setAttribute('aria-valuetext', `${v.gust} 級，${speed(v.gust)}，門檻 ${GUST_LAW} 級`);
    $('rain-amount').setAttribute('aria-valuetext', `${v.rainAmount} 毫米，門檻 ${v.rainThreshold} 毫米`);
    $('windOut').title = speed(v.avgWind);
    $('gustOut').title = speed(v.gust);
    placeTick($('wind'), 'wind', WIND_LAW, `門檻 ${WIND_LAW} 級`);
    placeTick($('gust'), 'gust', GUST_LAW, `門檻 ${GUST_LAW} 級`);
    placeTick($('rain-amount'), 'rain', v.rainThreshold, `門檻 ${v.rainThreshold} 毫米`);
    $('rainBox').classList.toggle('met', r.rainMeetsLaw);

    document.querySelectorAll('[data-preset]').forEach((b) => {
      const q = PRESETS[b.dataset.preset];
      b.setAttribute('aria-pressed', String(!useForecast && q.wind === v.avgWind && q.gust === v.gust && q.rain === v.rainAmount && q.risk === v.disasterRisk));
    });

    const rainNote = r.rainMeetsLaw ? '達標'
      : v.rainAmount >= v.rainThreshold ? '雨量夠了，還要「已有災情或可能致災」'
      : `還差 ${v.rainThreshold - v.rainAmount} 毫米`;
    const items = [
      ['平均風力', '7 級以上', v.avgWind / WIND_LAW, r.windMeetsLaw, r.windMeetsLaw ? '達標' : `還差 ${WIND_LAW - v.avgWind} 級`],
      ['最大陣風', '10 級以上', v.gust / GUST_LAW, r.gustMeetsLaw, r.gustMeetsLaw ? '達標' : `還差 ${GUST_LAW - v.gust} 級`],
      ['累積雨量', `${v.rainThreshold} 毫米以上，且有致災之虞`, v.rainAmount / v.rainThreshold, r.rainMeetsLaw, rainNote],
    ];
    $('checklist').innerHTML = items.map(([title, rule, ratio, ok, note]) => `
      <div class="law${ok ? ' met' : ''}">
        <div class="law-top"><b>${title}</b><span>${rule}</span><em>${note}</em></div>
        <div class="law-bar"><i style="width:${Math.min(100, ratio * 100).toFixed(0)}%"></i></div>
      </div>`).join('') + '<p class="hint">三項符合任何一項，縣市就可以停班停課。</p>';

    const term = (n, cap) => `<span class="term"><b class="num">${n}</b><small>${cap}</small></span>`;
    $('whyPct').textContent = ` ${r.pct}%`;
    $('equation').innerHTML = `${r.bonus ? '<i>(</i>' : ''}${term(r.base.toFixed(0), r.met ? '已達門檻' : '未達門檻')}`
      + (r.bonus ? `<i>+</i>${term(r.bonus.toFixed(0), '風雨加成')}<i>)</i>` : '')
      + `<i>×</i>${term(r.exposure.toFixed(2), `${county.name}歷史係數`)}<i>=</i>${term(`${r.pct}%`, '估算機率')}`;

    // 換了區間才換一句話，拉滑桿時不會一直跳
    const tier = wishing ? `wish${wishCount}` : r.pct >= 85 ? 'high' : r.pct >= 60 ? 'mid' : r.met ? 'low' : 'none';
    if (tier !== lastTier) {
      $('msgBottom').textContent = wishing ? wishLine(wishCount, chiefOf(county)) : pick(QUIPS[tier]);
      if (tier === 'high' && lastTier) emojiRain(['🏖️', '🛌', '🍿', '🎮']);
      lastTier = tier;
    }

    $('heroDate').textContent = dateLabel();
    $('dateFace').textContent = fullDate($('date').value);
    const day = $('date').value ? new Date($('date').value + 'T00:00:00Z').getUTCDay() : 1;
    $('holidayNote').hidden = !(day === 0 || day === 6);

    renderForecast();
    renderMap();
    window.StormScene.set({ wind: v.avgWind, gust: v.gust, rain: v.rainAmount });
  }

  function onInput(e) {
    wishing = false;
    if (e.target.type === 'range') useForecast = false;
    // 陣風不會比平均風力小，拉過頭時一起移動
    const wind = $('wind'), gust = $('gust');
    if (e.target === wind && +gust.value < +wind.value) gust.value = wind.value;
    if (e.target === gust && +wind.value > +gust.value) wind.value = gust.value;
    render();
  }

  function applyPreset(name) {
    useForecast = false;
    const q = PRESETS[name];
    $('wind').value = q.wind;
    $('gust').value = q.gust;
    $('rain-amount').value = q.rain;
    $('disasterRisk').checked = q.risk;
    wishing = false;
    render();
  }

  function wish() {
    wishing = true;
    wishCount += 1;
    store.set('typhoon-wish-count', String(wishCount));
    render();
    toast($('msgBottom').textContent);
    emojiRain(['🙏', '🏖️', '🎉', '🛌']);
  }

  // 從分享連結帶入條件；數值超出範圍時滑桿會自己夾住
  function loadFromUrl() {
    const q = new URLSearchParams(location.search);
    if (q.has('w') || q.has('g') || q.has('r')) useForecast = false;
    if (byCode[q.get('c')]) currentCode = q.get('c');
    [['w', 'wind'], ['g', 'gust'], ['r', 'rain-amount']].forEach(([k, id]) => {
      if (/^\d{1,3}$/.test(q.get(k) || '')) $(id).value = q.get(k);
    });
    if (+$('gust').value < +$('wind').value) $('gust').value = $('wind').value;
    if (q.get('t') === '200') document.querySelector('input[name="terrain"][value="200"]').checked = true;
    if (q.get('d') === '1') $('disasterRisk').checked = true;
  }

  // ---------- 縣市比較 ----------
  const RANKED = COUNTIES.slice().sort((a, b) => b.pct - a.pct);

  function buildMap() {
    COUNTIES.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile';
      b.id = `tile-${c.code}`;
      b.style.gridRow = c.row;
      b.style.gridColumn = c.col;
      b.style.setProperty('--p', ((c.pct - 40) / 48).toFixed(2));
      b.classList.toggle('deep', c.pct >= 70);
      b.setAttribute('aria-label', `${c.name} ${c.pct}%`);
      b.innerHTML = `<span>${c.name.slice(0, /^(新竹|嘉義)/.test(c.name) ? 3 : 2)}</span><b class="num">${Math.round(c.pct)}</b>`;
      b.addEventListener('click', () => setCounty(c.code));
      $('tileMap').appendChild(b);
    });
    // 分布條：每個縣市一個點，看得出所選縣市落在哪裡
    const at = (pct) => `${((pct - 35) / 55) * 100}%`;
    const values = [...new Set(COUNTIES.map((c) => c.pct))];
    $('strip').innerHTML = `<span class="avg" style="left:${at(AVG_PCT)}">平均</span>`
      + values.map((v) => `<i data-pct="${v}" style="left:${at(v)}"></i>`).join('');
  }

  function renderMap() {
    const c = byCode[currentCode];
    COUNTIES.forEach((x) => $(`tile-${x.code}`).setAttribute('aria-pressed', String(x.code === currentCode)));
    $('strip').querySelectorAll('i').forEach((i) => i.classList.toggle('on', Number(i.dataset.pct) === c.pct));
    const rank = RANKED.findIndex((x) => x.pct === c.pct) + 1;
    const tied = COUNTIES.filter((x) => x.pct === c.pct).length > 1;
    const diff = c.pct - AVG_PCT;
    $('mapName').textContent = c.name;
    $('mapPct').textContent = `${c.pct}%`;
    $('mapNote').textContent = `22 縣市中${tied ? '並列' : ''}第 ${rank}，比平均 ${AVG_PCT.toFixed(1)}% ${diff >= 0 ? '高' : '低'} ${Math.abs(diff).toFixed(1)} 個百分點。`;
  }

  // ---------- 分享結果圖 ----------
  // 圖上一定要有「不是停班停課公告」，避免被當成放假消息轉傳
  async function makeCard() {
    if (document.fonts && document.fonts.load) {
      await Promise.all([...['500', '700', '900'].map((w) => document.fonts.load(`${w} 40px "Noto Sans TC"`, '颱風假機率試算公告')),
        document.fonts.load('800 40px "Bricolage Grotesque"', '0123456789%')]).catch(() => {});
    }
    const v = readInput();
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const font = (w, px) => { g.font = `${w} ${px}px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif`; };
    const css = getComputedStyle(document.querySelector('.hero'));
    const ink = css.getPropertyValue('--text').trim();
    // 背景直接用首頁當下的天空和街景
    const [top, low] = ['--sky-now-top', '--sky-now-low'].map((k) => {
      const probe = document.createElement('i');
      probe.style.color = `var(${k})`;
      document.querySelector('.hero').appendChild(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
    const sky = g.createLinearGradient(0, 0, 0, H - 190);
    sky.addColorStop(0, top); sky.addColorStop(1, low);
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.drawImage(await window.StormScene.toImage(W, H - 190), 0, 0, W, H - 190);

    g.fillStyle = ink;
    font(700, 46); g.fillText(`${byCode[currentCode].name}　${fullDate($('date').value)}`, 76, 124);
    font(900, 64); g.fillText(wishing ? `我覺得${chiefOf(byCode[currentCode])}想放` : '颱風假機率試算', 76, 212);
    g.font = '800 340px "Bricolage Grotesque","Noto Sans TC",sans-serif';
    g.fillText(wishing ? '100%' : `${current.pct}%`, 58, 500);
    font(700, 44); g.fillText(wishing ? `純許願，實際試算是 ${current.pct}%` : verdictOf(current), 76, 586);
    font(500, 36); g.fillText(`平均風 ${v.avgWind} 級　陣風 ${v.gust} 級　雨量 ${v.rainAmount} 毫米`, 76, 646);

    g.fillStyle = '#0f2a3f'; g.fillRect(0, H - 190, W, 190);
    g.fillStyle = '#ffffff';
    font(900, 46); g.fillText('這不是停班停課公告', 76, H - 108);
    font(500, 32); g.fillText('以人事行政總處及縣市政府公告為準', 76, H - 54);
    font(700, 32); g.textAlign = 'right'; g.fillText('typhoon.sectools.tw', W - 60, H - 54);
    return new Promise((res) => cv.toBlob(res, 'image/png'));
  }

  async function shareCard() {
    const btn = $('cardBtn');
    btn.disabled = true;
    try {
      const file = new File([await makeCard()], 'typhoon-day.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: `${shareText()} ${shareUrl()}` });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        toast('圖片已下載');
      }
    } catch (e) {
      if (e.name !== 'AbortError') toast('圖片產生失敗，請再試一次');
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- 主題 ----------
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#a5d8f7' : '#10233b');
    store.set('typhoon-theme', theme);
  }

  // ---------- 初始化 ----------
  function init() {
    loadFromUrl();
    fillCountySelect($('county'));
    buildMap();
    $('date').value = twDate(1);

    $('county').addEventListener('change', (e) => { wishing = false; setCounty(e.target.value); });
    $('date').addEventListener('change', () => { if (useForecast) applyForecast(); render(); });
    $('forecastBtn').addEventListener('click', () => { useForecast = true; wishing = false; applyForecast(); render(); });
    $('calcForm').addEventListener('submit', (e) => e.preventDefault());
    ['wind', 'gust', 'rain-amount'].forEach((id) => $(id).addEventListener('input', onInput));
    $('disasterRisk').addEventListener('change', onInput);
    document.querySelectorAll('input[name="terrain"]').forEach((el) => el.addEventListener('change', onInput));
    document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => applyPreset(b.dataset.preset)));
    $('locateBtn').addEventListener('click', locateMe);
    $('wishBtn').addEventListener('click', wish);
    $('cardBtn').addEventListener('click', shareCard);
    $('themeBtn').addEventListener('click', () => {
      applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
    });
    applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
    document.querySelectorAll('[data-share]').forEach((btn) => {
      btn.addEventListener('click', () => share(btn.dataset.share));
    });
    $('year').textContent = String(new Date().getFullYear());
    render();
    loadForecast();
    // 分頁放著很久再回來時更新一次；颱風夜很多人會一直開著
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && (!forecast || hoursOld() > 0.5)) loadForecast();
    });
  }

  init();
})();
