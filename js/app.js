// Market Desk - Client-Side SPA Controller

const state = {
  view: 'replay', // replay | live | atm | atm-research | chips | disposition | self-reports
  dataset: null,
  currentIdx: 0,
  playing: false,
  timerId: null,
  speed: 3,
  interval: 1, // 1 | 5 | 15 | 60 | 'D'
  expandedChart: false,
  tradeTab: 'trade', // trade | trial
  tradeFilter: 'all', // all | big | xl
  distWin: 15,
  chipsSection: 'overview',
  dispTab: 'risk',
  atmData: generateAtmData('TXF202701')
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}

function initSelectors() {
  const yearSel = $('#select-year');
  const monthSel = $('#select-month');
  for (let y = 2026; y >= 2018; y--) {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = `${y} 年`;
    yearSel.appendChild(opt);
  }
  for (let m = 12; m >= 1; m--) {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = `${m} 月`;
    monthSel.appendChild(opt);
  }
  yearSel.value = '2026';
  monthSel.value = '12';
  populateDays();
  yearSel.addEventListener('change', populateDays);
  monthSel.addEventListener('change', populateDays);
}

function populateDays() {
  const y = Number($('#select-year').value);
  const m = Number($('#select-month').value);
  const daySel = $('#select-day');
  const days = generateTradingDays(y, m);
  daySel.innerHTML = '';
  days.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d.date;
    opt.textContent = d.label;
    daySel.appendChild(opt);
  });
}

function loadReplay(code, dateStr, jumpToSec = 10 * 3600) {
  stopPlayback();
  const cleanCode = String(code || '2330').trim() || '2330';
  $('#input-stock-code').value = cleanCode;
  state.dataset = generateReplayDataset(cleanCode, dateStr);
  const slider = $('#timeline-slider');
  slider.max = String(state.dataset.events.length - 1);

  // Jump to requested time (default 10:00:00 so charts and tables are richly populated)
  let targetIdx = 0;
  for (let i = 0; i < state.dataset.events.length; i++) {
    if (state.dataset.events[i].timeSec >= jumpToSec) {
      targetIdx = i;
      break;
    }
  }
  state.currentIdx = targetIdx;

  // Session dates pills
  const sdWrap = $('#session-dates');
  sdWrap.innerHTML = '';
  state.dataset.sessionDates.forEach((sd) => {
    const b = document.createElement('span');
    b.className = sd === dateStr ? 'badge badge-accent mono' : 'badge badge-muted mono';
    b.textContent = sd;
    sdWrap.appendChild(b);
  });

  $('#replay-meta-left').textContent = `${state.dataset.stock.code} ${state.dataset.stock.name} · ${state.dataset.date} ｜ 已載入高擬真 Tick／五檔資料`;
  $('#kpi-code').textContent = state.dataset.stock.code;

  renderReplayFrame();
}

function stopPlayback() {
  state.playing = false;
  if (state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
  const btn = $('#btn-pb-play');
  if (btn) btn.textContent = '▶ 播放回放';
  const st = $('#kpi-status');
  if (st) st.textContent = '已暫停';
}

function togglePlayback() {
  if (state.playing) {
    stopPlayback();
    return;
  }
  state.playing = true;
  $('#btn-pb-play').textContent = '❚❚ 暫停';
  $('#kpi-status').textContent = '回放中';
  state.timerId = setInterval(() => {
    const step = Math.max(1, Math.round(state.speed / 2));
    if (state.currentIdx >= state.dataset.events.length - 1) {
      stopPlayback();
      return;
    }
    state.currentIdx = Math.min(state.dataset.events.length - 1, state.currentIdx + step);
    renderReplayFrame();
  }, 180);
}

function renderReplayFrame() {
  const ds = state.dataset;
  if (!ds) return;
  const ev = ds.events[state.currentIdx];

  // KPIs
  const diff = ev.price - ds.refPrice;
  const diffPct = ds.refPrice > 0 ? (diff / ds.refPrice) * 100 : 0;
  const pCls = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  const priceEl = $('#kpi-price');
  priceEl.textContent = ev.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  priceEl.className = `kpi-value ${pCls}`;
  $('#kpi-price-meta').textContent = `漲跌 ${diff >= 0 ? '+' : ''}${diff.toFixed(2)} (${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}%) · 平盤價 ${ds.refPrice.toFixed(2)}`;

  $('#kpi-vol').textContent = Math.round(ev.cumVol).toLocaleString();
  let tradeCountSoFar = 0;
  for (let i = 0; i <= state.currentIdx; i++) if (ds.events[i].kind === 'trade') tradeCountSoFar++;
  $('#kpi-vol-meta').textContent = `${tradeCountSoFar.toLocaleString()} 筆成交 · 資料揭示累積量`;

  const ob = ev.orderBook;
  const obTot = Math.max(1, ob.bidSum + ob.askSum);
  const bidPct = (ob.bidSum / obTot) * 100;
  const askPct = 100 - bidPct;
  $('#kpi-bid-sum').textContent = ob.bidSum.toLocaleString();
  $('#kpi-ask-sum').textContent = ob.askSum.toLocaleString();
  $('#kpi-ob-ratio').textContent = `委買 ${bidPct.toFixed(1)}% · 委賣 ${askPct.toFixed(1)}%`;

  $('#kpi-time').textContent = ev.time;
  $('#kpi-progress').textContent = `${(state.currentIdx + 1).toLocaleString()} / ${ds.events.length.toLocaleString()} 筆行情`;
  $('#kpi-status').textContent = state.playing ? '回放中' : ev.kind === 'trial' ? '試撮' : '已暫停';
  $('#timeline-slider').value = String(state.currentIdx);
  $('#input-jump-time').value = ev.time;

  // K-line Chart
  const intLabel = state.interval === 'D' ? '日 K 線' : `${state.interval} 分 K 線`;
  $('#kline-title').textContent = intLabel;
  $('#kline-subtitle').textContent = `${ds.stock.code} ${ds.stock.name} · 回放 ${ds.date} · 前 3 個交易日脈絡`;
  $('#kline-vwap').textContent = ev.vwap.toFixed(2);
  const bars = aggregateBars(ds, state.currentIdx, state.interval, state.expandedChart);
  drawKlineChart($('#canvas-kline'), bars, { showVwap: true });

  // Order book
  const obBody = $('#orderbook-tbody');
  const maxQty = Math.max(...ob.bids.map((b) => b.qty), ...ob.asks.map((a) => a.qty), 1);
  const spread = (ob.asks[0].price - ob.bids[0].price).toFixed(2);
  $('#ob-spread').textContent = `價差 ${spread}`;
  obBody.innerHTML = ob.bids
    .map((b, i) => {
      const a = ob.asks[i];
      const bDiffCls = b.diff > 0 ? 'up' : b.diff < 0 ? 'down' : 'flat';
      const aDiffCls = a.diff > 0 ? 'up' : a.diff < 0 ? 'down' : 'flat';
      const bW = Math.round((b.qty / maxQty) * 100);
      const aW = Math.round((a.qty / maxQty) * 100);
      return `<tr>
        <td class="${bDiffCls}">${b.diff > 0 ? '+' : ''}${b.diff}</td>
        <td class="ob-bar-cell"><span class="ob-bar bid" style="width:${bW}%"></span><span class="ob-val">${b.qty}</span></td>
        <td class="center up">${b.price.toFixed(2)}</td>
        <td class="center down">${a.price.toFixed(2)}</td>
        <td class="ob-bar-cell"><span class="ob-bar ask" style="width:${aW}%"></span><span class="ob-val">${a.qty}</span></td>
        <td class="${aDiffCls}">${a.diff > 0 ? '+' : ''}${a.diff}</td>
      </tr>`;
    })
    .join('');
  $('#ob-bar-bid').style.width = `${bidPct.toFixed(1)}%`;
  $('#ob-bar-ask').style.width = `${askPct.toFixed(1)}%`;
  $('#ob-bid-label').textContent = `委買 ${bidPct.toFixed(1)}%`;
  $('#ob-ask-label').textContent = `委賣 ${askPct.toFixed(1)}%`;

  // Trades / Trial-match Table
  renderTradesTable();

  // Distribution
  renderDistribution();
}

function renderTradesTable() {
  const ds = state.dataset;
  if (!ds) return;
  const thead = $('#trades-thead');
  const tbody = $('#trades-tbody');
  const filterSel = $('#select-trade-filter');

  if (state.tradeTab === 'trial') {
    filterSel.classList.add('hidden');
    $('#trades-subtitle').textContent = '盤前 08:30–09:00 試撮揭示參考價與預估量';
    thead.innerHTML = '<tr><th>揭示時間</th><th class="num">試撮參考價</th><th class="num">預估量(張)</th><th>狀態</th></tr>';
    const rows = ds.events.slice(0, state.currentIdx + 1).filter((e) => e.kind === 'trial');
    $('#trades-count').textContent = `${rows.length} 筆`;
    tbody.innerHTML = rows
      .slice(-120)
      .reverse()
      .map(
        (r) => `<tr>
          <td class="mono">${r.time}</td>
          <td class="num">${r.price.toFixed(2)}</td>
          <td class="num">${r.qty.toLocaleString()}</td>
          <td><span class="badge badge-muted">試撮</span></td>
        </tr>`
      )
      .join('');
    return;
  }

  filterSel.classList.remove('hidden');
  $('#trades-subtitle').textContent = '開盤迄今完整成交（最新 150 筆即時渲染）';
  thead.innerHTML = '<tr><th>時間</th><th class="num">成交價</th><th class="num">張數</th><th>單別</th><th>內外盤</th><th class="num">合併</th></tr>';
  let rows = ds.events.slice(0, state.currentIdx + 1).filter((e) => e.kind === 'trade');
  if (state.tradeFilter === 'big') rows = rows.filter((r) => r.sizeClass === '大單' || r.sizeClass === '特大單');
  if (state.tradeFilter === 'xl') rows = rows.filter((r) => r.sizeClass === '特大單');
  $('#trades-count').textContent = `${rows.length.toLocaleString()} 筆`;

  tbody.innerHTML = rows
    .slice(-150)
    .reverse()
    .map((r) => {
      const pCls = r.price > ds.refPrice ? 'up' : r.price < ds.refPrice ? 'down' : 'flat';
      const sBadge =
        r.sizeClass === '特大單'
          ? 'badge-red'
          : r.sizeClass === '大單'
          ? 'badge-amber'
          : r.sizeClass === '中單'
          ? 'badge-blue'
          : 'badge-muted';
      const sideCls = r.side === '外盤' ? 'up' : r.side === '內盤' ? 'down' : 'flat';
      return `<tr>
        <td class="mono">${r.time}</td>
        <td class="num ${pCls}">${r.price.toFixed(2)}</td>
        <td class="num">${r.qty}</td>
        <td><span class="badge ${sBadge}">${r.sizeClass}</span></td>
        <td class="${sideCls}">${r.side}</td>
        <td class="num">${r.mergedCount}</td>
      </tr>`;
    })
    .join('');
}

function renderDistribution() {
  const ds = state.dataset;
  if (!ds) return;
  const dist = computeDistribution(ds.events, state.currentIdx, state.distWin);
  $('#dist-recent-title').textContent = `單別分析 · 近 ${state.distWin} 分鐘（萬元）`;
  $('#dist-subtitle').textContent = `開盤價 ${ds.openPrice.toFixed(2)} 元 · 適用門檻「${ds.tier.label}」（中單 ${ds.tier.med} / 大單 ${ds.tier.big} / 特大單 ${ds.tier.xl} 萬）`;

  const keys = ['特大單', '大單', '中單', '小單'];
  const fillTable = (sel, bucket) => {
    const tbody = $(`${sel} tbody`);
    tbody.innerHTML = keys
      .map((k) => {
        const b = bucket[k].buy;
        const s = bucket[k].sell;
        const net = b - s;
        return `<tr>
          <td>${k}</td>
          <td class="num up">${Math.round(b).toLocaleString()}</td>
          <td class="num down">${Math.round(s).toLocaleString()}</td>
          <td class="num ${net >= 0 ? 'up' : 'down'}">${net >= 0 ? '+' : ''}${Math.round(net).toLocaleString()}</td>
        </tr>`;
      })
      .join('');
  };
  fillTable('#dist-table-total', dist.total);
  fillTable('#dist-table-recent', dist.recent);

  const bigBuy = dist.total['特大單'].buy + dist.total['大單'].buy;
  const bigSell = dist.total['特大單'].sell + dist.total['大單'].sell;
  const bigSum = bigBuy + bigSell;
  if (bigSum > 0) {
    const bigBuyPct = (bigBuy / bigSum) * 100;
    $('#dist-big-pct').textContent = `買 ${bigBuyPct.toFixed(1)}% / 賣 ${(100 - bigBuyPct).toFixed(1)}%`;
    $('#dist-big-buy').style.width = `${bigBuyPct.toFixed(1)}%`;
    $('#dist-big-sell').style.width = `${(100 - bigBuyPct).toFixed(1)}%`;
  } else {
    $('#dist-big-pct').textContent = '尚無成交';
    $('#dist-big-buy').style.width = '50%';
    $('#dist-big-sell').style.width = '50%';
  }

  const smallBuy = dist.total['小單'].buy;
  const smallSell = dist.total['小單'].sell;
  const smallSum = smallBuy + smallSell;
  if (smallSum > 0) {
    const smallBuyPct = (smallBuy / smallSum) * 100;
    $('#dist-small-pct').textContent = `買 ${smallBuyPct.toFixed(1)}% / 賣 ${(100 - smallBuyPct).toFixed(1)}%`;
    $('#dist-small-buy').style.width = `${smallBuyPct.toFixed(1)}%`;
    $('#dist-small-sell').style.width = `${(100 - smallBuyPct).toFixed(1)}%`;
  } else {
    $('#dist-small-pct').textContent = '尚無成交';
    $('#dist-small-buy').style.width = '50%';
    $('#dist-small-sell').style.width = '50%';
  }

  const segColors = { 特大單: '#ff667b', 大單: '#f5b95b', 中單: '#6bb4ff', 小單: '#8290a6' };
  const segments = keys.map((k) => ({
    label: k,
    value: dist.total[k].buy + dist.total[k].sell,
    color: segColors[k]
  }));
  drawDonutChart($('#canvas-dist-donut'), segments);
  const totalAll = Math.max(1, segments.reduce((s, x) => s + x.value, 0));
  $('#dist-donut-legend').innerHTML = segments
    .map(
      (s) => `<div style="display:flex;align-items:center;gap:8px">
        <span style="width:10px;height:10px;border-radius:3px;background:${s.color};flex-shrink:0"></span>
        <span>${s.label}</span>
        <span class="mono" style="margin-left:auto;color:var(--text-soft)">${((s.value / totalAll) * 100).toFixed(1)}%</span>
      </div>`
    )
    .join('');
}

// Secondary views rendering
function renderAtmView() {
  const d = state.atmData;
  const showMa = $('#atm-toggle-ma').checked;
  const showFlip = $('#atm-toggle-flip').checked;
  drawKlineChart($('#canvas-atm-kline'), d.bars, {
    showVwap: true,
    showMa,
    flipLines: showFlip
      ? [
          { value: d.gammaFlip, label: `Gamma Flip ${d.gammaFlip}`, color: '#f5b95b' },
          { value: d.gexPlusFlip, label: `GEX+ Flip ${d.gexPlusFlip}`, color: '#b9a0ff' }
        ]
      : null
  });
  drawLineChart($('#canvas-atm-straddle'), d.labels, d.straddle, { color: '#b9a0ff' });
  drawLineChart($('#canvas-atm-iv'), d.labels, d.atmIv, { color: '#6bb4ff', fill: 'rgba(107,180,255,0.2)', decimals: 2 });
  drawBarChart($('#canvas-atm-gex'), d.labels, d.gexPlus);
  drawBarChart($('#canvas-atm-vex'), d.labels, d.vex);
}

function renderAtmResearchView() {
  const d = state.atmData;
  drawBarChart($('#canvas-res-gex'), d.strikes, d.strikeGex);
  drawBarChart($('#canvas-res-vex'), d.strikes, d.strikeVex);
}

function renderChipsView() {
  $('#table-chips-spot tbody').innerHTML = CHIPS_DATA.spotInstitutional
    .map(
      (r) => `<tr>
        <td><strong>${r.name}</strong></td>
        <td class="num">${r.buy.toFixed(1)}</td>
        <td class="num">${r.sell.toFixed(1)}</td>
        <td class="num ${r.net >= 0 ? 'up' : 'down'}">${r.net >= 0 ? '+' : ''}${r.net.toFixed(1)}</td>
      </tr>`
    )
    .join('');

  $('#table-chips-futures tbody').innerHTML = CHIPS_DATA.futuresOi
    .map(
      (r) => `<tr>
        <td>${r.name}</td>
        <td class="num">${r.long ? r.long.toLocaleString() : '-'}</td>
        <td class="num">${r.short ? r.short.toLocaleString() : '-'}</td>
        <td class="num ${r.net >= 0 ? 'up' : 'down'}">${r.net >= 0 ? '+' : ''}${r.net.toLocaleString()}</td>
        <td class="num ${r.delta >= 0 ? 'up' : 'down'}">${r.delta >= 0 ? '+' : ''}${r.delta.toLocaleString()}</td>
      </tr>`
    )
    .join('');

  $('#table-chips-credit tbody').innerHTML = CHIPS_DATA.credit
    .map(
      (r) => `<tr>
        <td>${r.metric}</td>
        <td class="num">${r.value}</td>
        <td class="num">${r.change}</td>
      </tr>`
    )
    .join('');

  $('#table-chips-macro tbody').innerHTML = CHIPS_DATA.macroCalendar
    .map(
      (r) => `<tr>
        <td class="mono">${r.date} ${r.time}</td>
        <td>${r.event}</td>
        <td class="num">${r.forecast}</td>
        <td class="num">${r.prev}</td>
        <td><span class="badge ${r.impact === '高' ? 'badge-red' : 'badge-amber'}">${r.impact}</span></td>
      </tr>`
    )
    .join('');

  $$('.chips-section').forEach((sec) => {
    const key = sec.dataset.chipsSec;
    sec.classList.toggle('hidden', state.chipsSection !== 'overview' && state.chipsSection !== key);
  });
}

function renderDispositionView() {
  const q = $('#disp-search').value.trim().toLowerCase();
  const mkt = $('#disp-market').value;
  const rows = DISPOSITION_DATA.filter((item) => {
    if (item.category !== state.dispTab) return false;
    if (mkt !== 'all' && item.market !== mkt) return false;
    if (q && !item.code.includes(q) && !item.name.toLowerCase().includes(q)) return false;
    return true;
  });

  const grid = $('#disp-grid');
  if (!rows.length) {
    grid.innerHTML = '<div class="panel" style="grid-column:1/-1;text-align:center;color:var(--muted)">沒有符合條件的標的</div>';
    return;
  }
  // Update tab counts dynamically
  const counts = {
    risk: DISPOSITION_DATA.filter((x) => x.category === 'risk').length,
    active: DISPOSITION_DATA.filter((x) => x.category === 'active').length,
    release: DISPOSITION_DATA.filter((x) => x.category === 'release').length
  };
  $$('#disp-tabs .seg-btn').forEach((btn) => {
    const key = btn.dataset.dispTab;
    const label = key === 'risk' ? '風險股' : key === 'active' ? '處置中' : '次日出處置';
    btn.textContent = `${label} (${counts[key] || 0})`;
  });

  grid.innerHTML = rows
    .map((r) => {
      const pCls = r.changePct >= 0 ? 'up' : 'down';
      const predictTitle = r.predictTitle || (r.category === 'active' ? `處置中 · ${r.measures || '人工管制撮合'}` : r.category === 'release' ? '下一交易日出處置' : `最快還需 ${r.daysLeft} 個交易日達標`);
      const predictLines = r.category === 'risk'
        ? `<div class="disp-predict-line">${r.triggerDate || '下一交易日'} 收盤達標，才可能觸發處置</div>
           <div class="disp-predict-line">最早實施 ${r.effectiveDate || '待公告'}（以官方公告為準）</div>
           <div class="disp-predict-note">依一般交易方式試算；特殊措施以公告為準</div>`
        : `<div class="disp-predict-line">${r.period ? `處置期間：${r.period}` : (r.reason || '以官方公告為準')}</div>`;
      const priceText = r.price > 0 ? r.price.toLocaleString('en-US') : '--';
      const pctText = r.price > 0 ? `${r.changePct >= 0 ? '+' : ''}${r.changePct.toFixed(2)}%` : (r.measures || '官方公告');
      const volText = r.vol > 0 ? r.vol.toLocaleString() : '--';

      return `<div class="disp-card">
        <div class="disp-card-head">
          <div class="disp-card-title">${r.name}<span class="disp-card-code">${r.code}</span></div>
          <span class="badge badge-muted">${r.market}</span>
        </div>

        <div class="disp-price-row">
          <div>
            <div class="disp-price-main ${pCls}">${priceText}</div>
            <div class="disp-price-pct ${pCls}">${pctText}</div>
          </div>
          <div class="disp-vol-box">
            <div class="disp-vol-label">成交量（張）</div>
            <div class="disp-vol-val">${volText}</div>
          </div>
        </div>

        <div class="disp-predict-box">
          <div class="disp-predict-title">${predictTitle}</div>
          ${predictLines}
        </div>

        ${r.accumText ? `<div class="disp-accum-line">${r.accumText}</div>` : ''}

        ${
          r.nextStep
            ? `<div class="disp-next-block">
                <div class="disp-next-title">下一步：${r.nextStep}</div>
                ${r.nextPathDesc ? `<p class="disp-next-desc">${r.nextPathDesc}</p>` : ''}
                ${r.recentNotice ? `<p class="disp-next-desc">${r.recentNotice}</p>` : ''}
              </div>`
            : ''
        }

        <div>
          <div class="disp-trigger-label">${r.triggerDate ? `${r.triggerDate} 收盤觸發價 · 條件式` : '處置狀態說明'}</div>
          <div class="disp-trigger-box">
            <div class="disp-trigger-title">${r.triggerRange || (r.triggerPrice ? `參考觸發價 ${r.triggerPrice} 元` : '以官方公告為準')}</div>
            <div class="disp-trigger-sub">${r.triggerSub || '條件試算路徑'}</div>
          </div>
        </div>

        ${r.triggerNote ? `<p class="disp-footnote">${r.triggerNote}</p>` : ''}

        <div class="disp-card-footer">
          <div class="disp-footer-meta">${r.footerMeta || '官方資料 · 處置觀察'}</div>
          <button class="btn btn-sm" data-disp-code="${r.code}">條件說明 ↗</button>
        </div>
      </div>`;
    })
    .join('');

  $$('[data-disp-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = DISPOSITION_DATA.find((x) => x.code === btn.dataset.dispCode);
      if (!item) return;
      $('#generic-modal-eyebrow').textContent = `${item.name} ${item.code} · CONDITIONAL SCENARIOS`;
      $('#generic-modal-title').textContent = '進處置還差什麼？';
      $('#generic-modal-body').innerHTML = `
        <div class="disp-detail-list">
          <div class="disp-detail-section">
            <div class="disp-detail-heading">已累積</div>
            <div class="disp-detail-text">${item.accumDetail || item.accumText || `累積注意 ${item.notices} 次`}</div>
          </div>
          <div class="disp-detail-section">
            <div class="disp-detail-heading">下一交易日 ${item.triggerDate || ''}</div>
            <div class="disp-detail-text">${item.nextStep || item.reason || '依官方公告為準'}</div>
          </div>
          <div class="disp-detail-section">
            <div class="disp-detail-heading">累計路徑</div>
            <div class="disp-detail-text">${item.nextPathShort || item.nextPathDesc || '依處置規則累計'}</div>
          </div>
          <div class="disp-detail-section">
            <div class="disp-detail-heading">價格試算</div>
            <div class="disp-detail-text">${item.triggerRange || (item.triggerPrice ? `參考價 ${item.triggerPrice} 元` : '以官方公告為準')}</div>
          </div>
          <div class="disp-detail-section">
            <div class="disp-detail-heading">門檻假設</div>
            <div class="disp-detail-text">${item.assumption || '其他股票漲跌及財報採基準情境；仍須符合大盤／同業比較、適用股數與該款其他條件。'}</div>
          </div>
        </div>
      `;
      openModal('modal-generic');
    });
  });
}

function renderSelfReportsView() {
  const q = $('#sr-search').value.trim().toLowerCase();
  const type = $('#sr-type').value;
  const status = $('#sr-status').value;
  const rows = SELF_REPORTS_DATA.filter((r) => {
    if (q && !r.code.includes(q) && !r.name.toLowerCase().includes(q)) return false;
    if (type !== 'all' && r.type !== type) return false;
    if (status !== 'all' && r.status !== status) return false;
    return true;
  });

  $('#table-self-reports tbody').innerHTML = rows
    .map(
      (r) => `<tr>
        <td class="mono">${r.date}</td>
        <td><strong>${r.code}</strong> ${r.name}</td>
        <td><span class="badge ${r.type === '注意交易要求' ? 'badge-amber' : 'badge-blue'}">${r.type}</span></td>
        <td><span class="badge ${r.estPe ? 'badge-green' : 'badge-muted'}">${r.status}</span></td>
        <td class="num ${r.monthEps >= 0 ? 'up' : 'down'}">${r.monthEps.toFixed(2)}</td>
        <td class="num">${r.quarterEps.toFixed(2)}</td>
        <td class="num">${r.ttmEps.toFixed(2)}</td>
        <td class="num">${r.estFullYearEps.toFixed(2)}</td>
        <td class="num">${r.estPe ? r.estPe.toFixed(2) : '-'}</td>
        <td><button class="btn btn-xs" data-sr-code="${r.code}">公告／試算 →</button></td>
      </tr>`
    )
    .join('');

  $$('[data-sr-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = SELF_REPORTS_DATA.find((x) => x.code === btn.dataset.srCode);
      if (!item) return;
      $('#generic-modal-eyebrow').textContent = 'ANNOUNCEMENT & ESTIMATE';
      $('#generic-modal-title').textContent = `${item.code} ${item.name} · 自結公告試算`;
      $('#generic-modal-body').innerHTML = `
        <div class="info-banner"><span>公告日期 / 類型</span><strong>${item.date} · ${item.type}</strong></div>
        <div class="info-banner"><span>單月營收 / 稅前淨利</span><strong class="mono">${item.revenue} / ${item.pretax}</strong></div>
        <div class="info-banner"><span>預估全年 EPS 算式</span><strong class="mono">${item.formula}</strong></div>
        <div class="info-banner"><span>參考股價 / 預估 PE</span><strong class="mono">${item.price} 元 / ${item.estPe ? item.estPe + ' 倍' : '不適用'}</strong></div>
        <p style="font-size:13px;line-height:1.7;color:var(--text-soft);margin-bottom:0">${item.summary}</p>
        ${item.sourceUrl ? `<div style="margin-top:12px"><a href="${item.sourceUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">查看原始公告來源 ↗</a></div>` : ''}
      `;
      openModal('modal-generic');
    });
  });
}

function renderXqDefModal() {
  const openP = state.dataset ? state.dataset.openPrice : 2140;
  const activeTier = getXqTier(openP);
  $('#xq-def-note').textContent = `目前載入個股開盤價為 ${openP.toFixed(2)} 元，適用區間「${activeTier.label}」（高亮顯示）。`;
  $('#xq-def-table tbody').innerHTML = XQ_TIERS.map(
    (t) => `<tr class="${t.label === activeTier.label ? 'row-highlight' : ''}">
      <td>${t.label}</td>
      <td class="num">${t.med.toFixed(2)}</td>
      <td class="num">${t.big.toFixed(2)}</td>
      <td class="num">${t.xl.toFixed(2)}</td>
    </tr>`
  ).join('');
  openModal('modal-xq-def');
}

function renderWatchlistModal() {
  const q = $('#watchlist-search').value.trim().toLowerCase();
  const rows = WATCHLIST_SAMPLE.filter((w) => !q || w.code.includes(q) || w.name.toLowerCase().includes(q));
  $('#watchlist-table tbody').innerHTML = rows
    .map(
      (w) => `<tr>
        <td class="mono">${w.rank}</td>
        <td class="mono"><strong>${w.code}</strong></td>
        <td>${w.name}</td>
        <td><span class="badge badge-muted">${w.market}</span></td>
        <td class="num">${w.ticks.toLocaleString()}</td>
        <td><button class="btn btn-xs btn-primary" data-pick-code="${w.code}">查看</button></td>
      </tr>`
    )
    .join('');

  $$('[data-pick-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal('modal-watchlist');
      loadReplay(btn.dataset.pickCode, $('#select-live-date').value, 10 * 3600);
    });
  });
}

function switchView(targetView, subOpts = {}) {
  state.view = targetView;
  document.body.classList.toggle('theme-research', targetView === 'atm-research');

  // Update active nav item
  $$('.main-nav .nav-item').forEach((btn) => btn.classList.remove('active'));
  if (targetView === 'chips') {
    $('#nav-chips-btn').classList.add('active');
  } else {
    const activeBtn = document.getElementById(`nav-${targetView}`);
    if (activeBtn) activeBtn.classList.add('active');
  }

  // Toggle views
  $$('.app-view').forEach((sec) => sec.classList.add('hidden'));
  if (targetView === 'replay' || targetView === 'live') {
    $('#view-replay').classList.remove('hidden');
    const isLive = targetView === 'live';
    $$('.replay-only').forEach((el) => el.classList.toggle('hidden', isLive));
    $$('.live-only').forEach((el) => el.classList.toggle('hidden', !isLive));
    $('#replay-eyebrow').textContent = isLive ? 'LIVE INTRADAY MONITOR' : 'INTRADAY PLAYBACK';
    $('#replay-heading').textContent = isLive ? '實盤收盤保留 · 訂閱回放' : '看見每一次價量變化';
    $('#status-mode-label').textContent = isLive ? '實盤回放（收盤保留）' : '歷史行情';
    document.title = `${isLive ? '實盤回放' : '盤後回放'} · 市場工作台 Market Desk`;
    requestAnimationFrame(() => renderReplayFrame());
  } else {
    const sec = document.getElementById(`view-${targetView}`);
    if (sec) sec.classList.remove('hidden');
    if (targetView === 'atm') {
      document.title = '選擇權 ATM · 市場工作台 Market Desk';
      requestAnimationFrame(renderAtmView);
    } else if (targetView === 'atm-research') {
      document.title = 'ATM 波動研究 · 市場工作台 Market Desk';
      requestAnimationFrame(renderAtmResearchView);
    } else if (targetView === 'chips') {
      document.title = '盤後籌碼 · 市場工作台 Market Desk';
      if (subOpts.section) state.chipsSection = subOpts.section;
      $$('#chips-tabs .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.chipsTab === state.chipsSection));
      renderChipsView();
    } else if (targetView === 'disposition') {
      document.title = '處置預測 · 市場工作台 Market Desk';
      renderDispositionView();
    } else if (targetView === 'self-reports') {
      document.title = '自結追蹤 · 市場工作台 Market Desk';
      renderSelfReportsView();
    }
  }
  window.location.hash = `#/${targetView}`;
}

function bindEvents() {
  // Nav clicks
  $$('.main-nav .nav-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  $('#brand-link').addEventListener('click', (e) => {
    e.preventDefault();
    switchView('replay');
  });

  // Chips dropdown
  const chipsBtn = $('#nav-chips-btn');
  const chipsMenu = $('#nav-chips-menu');
  chipsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = chipsMenu.classList.toggle('hidden');
    chipsBtn.setAttribute('aria-expanded', String(!isHidden));
  });
  $$('[data-chips-section]').forEach((item) => {
    item.addEventListener('click', () => {
      chipsMenu.classList.add('hidden');
      chipsBtn.setAttribute('aria-expanded', 'false');
      switchView('chips', { section: item.dataset.chipsSection });
    });
  });
  document.addEventListener('click', () => {
    chipsMenu.classList.add('hidden');
    chipsBtn.setAttribute('aria-expanded', 'false');
  });

  // Modals
  $('#btn-xq-def').addEventListener('click', renderXqDefModal);
  $('#btn-data-status').addEventListener('click', () => openModal('modal-data-status'));
  $('#btn-data-source').addEventListener('click', () => openModal('modal-data-status'));
  $('#btn-app-install').addEventListener('click', () => openModal('modal-app-install'));
  $('#btn-watchlist-modal').addEventListener('click', () => {
    renderWatchlistModal();
    openModal('modal-watchlist');
  });
  $('#watchlist-search').addEventListener('input', renderWatchlistModal);

  $$('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  $$('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.add('hidden');
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') $$('.modal-backdrop').forEach((bd) => bd.classList.add('hidden'));
  });

  // Replay loader
  $('#btn-load-replay').addEventListener('click', () => {
    const code = $('#input-stock-code').value;
    const dateStr = state.view === 'live' ? $('#select-live-date').value : $('#select-day').value;
    loadReplay(code, dateStr, 10 * 3600);
  });

  // K-line intervals
  $$('[data-interval]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-interval]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.interval = btn.dataset.interval === 'D' ? 'D' : Number(btn.dataset.interval);
      renderReplayFrame();
    });
  });
  $('#btn-expand-chart').addEventListener('click', () => {
    state.expandedChart = !state.expandedChart;
    $('#replay-main-grid').classList.toggle('expanded', state.expandedChart);
    $('#btn-expand-chart').textContent = state.expandedChart ? '顯示全日' : '放大檢視';
    renderReplayFrame();
  });

  // Playback controls
  $('#btn-pb-open').addEventListener('click', () => {
    stopPlayback();
    const openIdx = state.dataset.events.findIndex((e) => e.timeSec >= 9 * 3600);
    state.currentIdx = Math.max(0, openIdx);
    renderReplayFrame();
  });
  $('#btn-pb-prev').addEventListener('click', () => {
    stopPlayback();
    state.currentIdx = Math.max(0, state.currentIdx - 1);
    renderReplayFrame();
  });
  $('#btn-pb-next').addEventListener('click', () => {
    stopPlayback();
    state.currentIdx = Math.min(state.dataset.events.length - 1, state.currentIdx + 1);
    renderReplayFrame();
  });
  $('#btn-pb-next-trade').addEventListener('click', () => {
    stopPlayback();
    for (let i = state.currentIdx + 1; i < state.dataset.events.length; i++) {
      if (state.dataset.events[i].kind === 'trade') {
        state.currentIdx = i;
        break;
      }
    }
    renderReplayFrame();
  });
  $('#btn-pb-play').addEventListener('click', togglePlayback);
  $('#select-speed').addEventListener('change', (e) => {
    state.speed = Number(e.target.value);
  });
  $('#timeline-slider').addEventListener('input', (e) => {
    stopPlayback();
    state.currentIdx = Number(e.target.value);
    renderReplayFrame();
  });
  $('#btn-jump-time').addEventListener('click', () => {
    const targetSec = parseTimeSec($('#input-jump-time').value);
    if (targetSec === null) return;
    stopPlayback();
    let found = state.dataset.events.length - 1;
    for (let i = 0; i < state.dataset.events.length; i++) {
      if (state.dataset.events[i].timeSec >= targetSec) {
        found = i;
        break;
      }
    }
    state.currentIdx = found;
    renderReplayFrame();
  });
  $$('[data-shift]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopPlayback();
      const delta = Number(btn.dataset.shift);
      const targetSec = state.dataset.events[state.currentIdx].timeSec + delta;
      let found = 0;
      for (let i = 0; i < state.dataset.events.length; i++) {
        if (state.dataset.events[i].timeSec >= targetSec) {
          found = i;
          break;
        }
        found = i;
      }
      state.currentIdx = found;
      renderReplayFrame();
    });
  });

  // Trades tab & filter
  $$('[data-trade-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-trade-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.tradeTab = btn.dataset.tradeTab;
      renderTradesTable();
    });
  });
  $('#select-trade-filter').addEventListener('change', (e) => {
    state.tradeFilter = e.target.value;
    renderTradesTable();
  });
  $('#btn-trades-top').addEventListener('click', () => {
    $('#trades-scroll').scrollTop = $('#trades-scroll').scrollHeight;
  });
  $('#btn-trades-bottom').addEventListener('click', () => {
    $('#trades-scroll').scrollTop = 0;
  });

  // Distribution window
  $$('[data-dist-win]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-dist-win]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.distWin = Number(btn.dataset.distWin);
      renderDistribution();
    });
  });

  // ATM toggles & Research export
  $('#atm-toggle-ma').addEventListener('change', renderAtmView);
  $('#atm-toggle-flip').addEventListener('change', renderAtmView);
  $$('[data-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.nextElementSibling.classList.toggle('hidden');
    });
  });
  $('#btn-export-research-csv').addEventListener('click', () => {
    const d = state.atmData;
    const lines = ['time,open,high,low,close,straddle,atm_iv,gex,vex,gex_plus'];
    d.bars.forEach((b, i) => {
      lines.push(`${b.label},${b.open},${b.high},${b.low},${b.close},${d.straddle[i]},${d.atmIv[i]},${d.gex[i]},${d.vex[i]},${d.gexPlus[i]}`);
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `atm-research-${d.contract}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // Chips tabs
  $$('#chips-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('#chips-tabs .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.chipsSection = btn.dataset.chipsTab;
      renderChipsView();
    });
  });

  // Disposition filters
  $('#disp-search').addEventListener('input', renderDispositionView);
  $('#disp-market').addEventListener('change', renderDispositionView);
  $$('#disp-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('#disp-tabs .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.dispTab = btn.dataset.dispTab;
      renderDispositionView();
    });
  });

  // Self-reports filters
  $('#sr-search').addEventListener('input', renderSelfReportsView);
  $('#sr-type').addEventListener('change', renderSelfReportsView);
  $('#sr-status').addEventListener('change', renderSelfReportsView);
  $('#sr-clear').addEventListener('click', () => {
    $('#sr-search').value = '';
    $('#sr-type').value = 'all';
    $('#sr-status').value = 'all';
    renderSelfReportsView();
  });

  // Redraw charts on resize
  window.addEventListener('resize', () => {
    if (state.view === 'replay' || state.view === 'live') renderReplayFrame();
    else if (state.view === 'atm') renderAtmView();
    else if (state.view === 'atm-research') renderAtmResearchView();
  });
}

function updateLiveStatusUI(snapshot, ok) {
  const badge = $('#live-source-badge');
  const statusPill = $('#btn-data-status');
  if (ok && snapshot) {
    badge.textContent = `TWSE 官方資料 · ${snapshot.marketDate || '已連線'}`;
    badge.style.background = 'rgba(61, 214, 174, 0.14)';
    badge.style.borderColor = 'rgba(61, 214, 174, 0.38)';
    badge.style.color = '#3dd6ae';
    statusPill.textContent = '資料狀態 · 官方連線正常 ▾';
    $('#status-market-date').textContent = snapshot.marketDate || '--';
    $('#status-source-mode').textContent = snapshot.source || 'TWSE 官方開放資料';
    $('#status-updated-at').textContent = snapshot.updatedAt || '--';
    const listEl = $('#status-endpoint-list');
    if (listEl && snapshot.status) {
      listEl.innerHTML = Object.entries(snapshot.status)
        .map(([k, v]) => `<div class="info-banner" style="margin:0;padding:6px 10px"><span>${k}</span><strong class="mono">${v}</strong></div>`)
        .join('');
    }
  } else {
    badge.textContent = '離線示範版';
    statusPill.textContent = '資料狀態 · 模擬備援 ▾';
    $('#status-source-mode').textContent = '前端模擬引擎（無需後端）';
  }
}

function updateChipsKpis() {
  const t = CHIPS_DATA.taiex;
  if (t && t.close) {
    const tEl = $('#chips-kpi-taiex');
    if (tEl) {
      tEl.textContent = Number(t.close).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      tEl.className = `kpi-value ${t.change >= 0 ? 'up' : 'down'}`;
    }
    const tmEl = $('#chips-kpi-taiex-meta');
    if (tmEl) {
      tmEl.textContent = `${t.change >= 0 ? '+' : ''}${t.change.toFixed(2)} (${t.pct >= 0 ? '+' : ''}${t.pct.toFixed(2)}%) · 成交 ${t.volume}`;
    }
  }
  const totalRow = CHIPS_DATA.spotInstitutional.find((r) => r.name.includes('合計'));
  const foreignRow = CHIPS_DATA.spotInstitutional.find((r) => r.name.includes('外資'));
  const trustRow = CHIPS_DATA.spotInstitutional.find((r) => r.name.includes('投信'));
  if (totalRow) {
    const el = $('#chips-kpi-inst');
    if (el) {
      el.innerHTML = `${totalRow.net >= 0 ? '+' : ''}${totalRow.net.toFixed(1)}<span class="kpi-unit">億</span>`;
      el.className = `kpi-value ${totalRow.net >= 0 ? 'up' : 'down'}`;
    }
    const mEl = $('#chips-kpi-inst-meta');
    if (mEl) {
      mEl.textContent = `外資 ${foreignRow ? (foreignRow.net >= 0 ? '+' : '') + foreignRow.net.toFixed(1) : '--'} 億 · 投信 ${trustRow ? (trustRow.net >= 0 ? '+' : '') + trustRow.net.toFixed(1) : '--'} 億`;
    }
  }
}

function renderFirecrawlNews() {
  const panelEl = $('#firecrawl-news-panel');
  const listEl = $('#firecrawl-news-list');
  const badgeEl = $('#firecrawl-status-badge');
  const subEl = $('#firecrawl-news-subtitle');
  if (!panelEl || !listEl) return;

  const fc = FIRECRAWL_SNAPSHOT;
  if (!fc || !fc.newsAndPages || !fc.newsAndPages.length) {
    panelEl.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }

  panelEl.classList.remove('hidden');

  if (badgeEl) {
    badgeEl.textContent = `Firecrawl · 已擷取 ${fc.newsAndPages.length} 則`;
    badgeEl.className = 'badge badge-green';
  }
  if (subEl && fc.updatedAt) {
    subEl.textContent = `由 Firecrawl v2 API (/scrape & /search) 自動更新 · 最後更新 ${fc.updatedAt}`;
  }

  listEl.innerHTML = fc.newsAndPages
    .map(
      (n) => `<a href="${n.url}" target="_blank" rel="noopener noreferrer" class="info-banner" style="margin:0;display:block;text-decoration:none;transition:border-color .15s">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px">
          <strong style="color:var(--text)">${n.title}</strong>
          <span class="badge ${n.category === '指定網址' ? 'badge-accent' : 'badge-blue'}">${n.category}</span>
        </div>
        <div style="color:var(--muted);font-size:12px;line-height:1.5">${n.summary || ''}</div>
      </a>`
    )
    .join('');
}

async function fetchFirecrawlSnapshot() {
  try {
    const res = await fetch(`./data/firecrawl_snapshot.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const fc = await res.json();
    applyFirecrawlSnapshot(fc);
    renderFirecrawlNews();
    return true;
  } catch (err) {
    console.warn('Firecrawl snapshot unavailable:', err);
    renderFirecrawlNews();
    return false;
  }
}

async function fetchLiveSnapshot(reloadCurrent = false) {
  try {
    const res = await fetch(`./data/live_snapshot.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const snapshot = await res.json();
    applyLiveSnapshot(snapshot);
    updateLiveStatusUI(snapshot, true);
    updateChipsKpis();
    await fetchFirecrawlSnapshot();
    if (reloadCurrent && state.dataset) {
      loadReplay(state.dataset.stock.code, snapshot.marketDate || state.dataset.date, 13 * 3600 + 30 * 60);
      renderChipsView();
      renderDispositionView();
      renderSelfReportsView();
    }
    return true;
  } catch (err) {
    console.warn('Live snapshot unavailable, using built-in demo data:', err);
    updateLiveStatusUI(null, false);
    await fetchFirecrawlSnapshot();
    return false;
  }
}

// Bootstrap
document.addEventListener('DOMContentLoaded', async () => {
  initSelectors();
  bindEvents();
  const refreshBtn = $('#btn-refresh-snapshot');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => fetchLiveSnapshot(true));
  }

  // Load real TWSE & Firecrawl snapshots first
  const ok = await fetchLiveSnapshot(false);
  const initialDate = ok && LIVE_SNAPSHOT && LIVE_SNAPSHOT.marketDate ? LIVE_SNAPSHOT.marketDate : $('#select-day').value;
  loadReplay('2330', initialDate, ok ? 13 * 3600 + 30 * 60 : 10 * 3600);
  updateChipsKpis();
  renderFirecrawlNews();

  const hashView = window.location.hash.replace(/^#\/?/, '');
  const validViews = ['replay', 'live', 'atm', 'atm-research', 'chips', 'disposition', 'self-reports'];
  if (validViews.includes(hashView)) {
    switchView(hashView);
  }
});
