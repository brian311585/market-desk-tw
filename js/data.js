// Deterministic seeded PRNG (Mulberry32) so every stock/date produces consistent, reproducible data.
function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedStr) {
  let a = hashString(seedStr);
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// TWSE tick size rule
function getTickSize(price) {
  if (price < 10) return 0.01;
  if (price < 50) return 0.05;
  if (price < 100) return 0.1;
  if (price < 500) return 0.5;
  if (price < 1000) return 1;
  return 5;
}

function roundToTick(price) {
  const tick = getTickSize(price);
  return Number((Math.round(price / tick) * tick).toFixed(2));
}

function formatTimeSec(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseTimeSec(str) {
  const parts = String(str || '').trim().split(':').map(Number);
  if (parts.length < 2 || parts.some(Number.isNaN)) return null;
  const h = parts[0];
  const m = parts[1];
  const s = parts[2] || 0;
  if (h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

// XQ trade-size classification table (unit: 萬 TWD)
const XQ_TIERS = [
  { label: '低於 10', min: 0, max: 10, med: 5, big: 10, xl: 20 },
  { label: '10 ~ 20', min: 10, max: 20, med: 10, big: 20, xl: 35 },
  { label: '20 ~ 50', min: 20, max: 50, med: 20, big: 35, xl: 60 },
  { label: '50 ~ 100', min: 50, max: 100, med: 35, big: 60, xl: 100 },
  { label: '100 ~ 200', min: 100, max: 200, med: 50, big: 100, xl: 160 },
  { label: '200 ~ 500', min: 200, max: 500, med: 80, big: 150, xl: 250 },
  { label: '500 ~ 1,000', min: 500, max: 1000, med: 120, big: 200, xl: 320 },
  { label: '1,000 以上', min: 1000, max: Infinity, med: 200, big: 250, xl: 400 }
];

function getXqTier(openPrice) {
  return XQ_TIERS.find((t) => openPrice >= t.min && openPrice < t.max) || XQ_TIERS[XQ_TIERS.length - 1];
}

function classifyTradeSize(amountWan, tier) {
  if (amountWan >= tier.xl) return '特大單';
  if (amountWan >= tier.big) return '大單';
  if (amountWan >= tier.med) return '中單';
  return '小單';
}

const STOCK_CATALOG = {
  '2330': { code: '2330', name: '台積電', market: '上市', basePrice: 2175, volatility: 0.0014, baseVol: 16, sector: '半導體' },
  '2317': { code: '2317', name: '鴻海', market: '上市', basePrice: 212.5, volatility: 0.0019, baseVol: 28, sector: '電子代工' },
  '2454': { code: '2454', name: '聯發科', market: '上市', basePrice: 1485, volatility: 0.0018, baseVol: 8, sector: 'IC設計' },
  '2382': { code: '2382', name: '廣達', market: '上市', basePrice: 318, volatility: 0.0021, baseVol: 22, sector: 'AI伺服器' },
  '2603': { code: '2603', name: '長榮', market: '上市', basePrice: 224.5, volatility: 0.0023, baseVol: 25, sector: '航運' },
  '3231': { code: '3231', name: '緯創', market: '上市', basePrice: 121.5, volatility: 0.0024, baseVol: 34, sector: 'AI伺服器' },
  '2881': { code: '2881', name: '富邦金', market: '上市', basePrice: 92.8, volatility: 0.0012, baseVol: 30, sector: '金融' },
  '5388': { code: '5388', name: '中磊', market: '上市', basePrice: 118.5, volatility: 0.002, baseVol: 14, sector: '網通' }
};

function generateTradingDays(year, month) {
  const days = [];
  const lastDay = new Date(year, month, 0).getDate();
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  for (let d = lastDay; d >= 1; d--) {
    const dt = new Date(year, month - 1, d);
    const wd = dt.getDay();
    if (wd === 0 || wd === 6) continue;
    days.push({
      day: d,
      date: `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      label: `${String(d).padStart(2, '0')} 日（${weekdays[wd]}）`
    });
  }
  return days;
}

function buildOrderBook(midPrice, rng, prevBook) {
  const tick = getTickSize(midPrice);
  const bids = [];
  const asks = [];
  let bidSum = 0;
  let askSum = 0;
  for (let i = 0; i < 5; i++) {
    const bPrice = roundToTick(midPrice - tick * (i + 1));
    const aPrice = roundToTick(midPrice + tick * (i));
    const bBase = Math.max(15, Math.round((80 + rng() * 680) * (1 - i * 0.08)));
    const aBase = Math.max(15, Math.round((70 + rng() * 600) * (1 - i * 0.08)));
    const bDiff = prevBook ? bBase - prevBook.bids[i].qty : Math.round((rng() - 0.5) * 40);
    const aDiff = prevBook ? aBase - prevBook.asks[i].qty : Math.round((rng() - 0.5) * 40);
    bids.push({ price: bPrice, qty: bBase, diff: bDiff });
    asks.push({ price: aPrice, qty: aBase, diff: aDiff });
    bidSum += bBase;
    askSum += aBase;
  }
  return { bids, asks, bidSum, askSum };
}

let LIVE_SNAPSHOT = null;

function applyLiveSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  LIVE_SNAPSHOT = snapshot;

  // Merge real TWSE quotes into STOCK_CATALOG
  if (snapshot.quotes) {
    Object.values(snapshot.quotes).forEach((q) => {
      if (!q || !q.code) return;
      const existing = STOCK_CATALOG[q.code] || {};
      STOCK_CATALOG[q.code] = {
        ...existing,
        code: q.code,
        name: q.name || existing.name || `台股 ${q.code}`,
        market: existing.market || '上市',
        basePrice: q.price || q.refPrice || existing.basePrice || 100,
        volatility: existing.volatility || 0.0016,
        baseVol: existing.baseVol || 16,
        sector: existing.sector || '上市'
      };
    });
  }

  // Merge real TWSE TAIEX, institutional flows, and credit into CHIPS_DATA
  if (snapshot.marketDate) CHIPS_DATA.date = snapshot.marketDate;
  if (snapshot.taiex && snapshot.taiex.close) {
    CHIPS_DATA.taiex = {
      close: snapshot.taiex.close,
      change: snapshot.taiex.change,
      pct: snapshot.taiex.pct,
      volume: `${Number(snapshot.taiex.tradeValueYi || 0).toLocaleString()} 億`
    };
  }
  if (Array.isArray(snapshot.spotInstitutional) && snapshot.spotInstitutional.length) {
    CHIPS_DATA.spotInstitutional = snapshot.spotInstitutional;
  }
  if (Array.isArray(snapshot.credit) && snapshot.credit.length) {
    CHIPS_DATA.credit = snapshot.credit;
  }

  // Replace active disposition stocks with real official TWSE announcements when available
  if (Array.isArray(snapshot.disposition) && snapshot.disposition.length) {
    const nonActive = DISPOSITION_DATA.filter((x) => x.category !== 'active');
    DISPOSITION_DATA.length = 0;
    DISPOSITION_DATA.push(...nonActive, ...snapshot.disposition);
  }
  return true;
}

let FIRECRAWL_SNAPSHOT = null;

function applyFirecrawlSnapshot(fc) {
  if (!fc || typeof fc !== 'object') return false;
  FIRECRAWL_SNAPSHOT = fc;

  if (Array.isArray(fc.mopsSelfReports) && fc.mopsSelfReports.length) {
    const existingCodes = new Set(fc.mopsSelfReports.map((x) => x.code));
    const kept = SELF_REPORTS_DATA.filter((x) => !existingCodes.has(x.code));
    SELF_REPORTS_DATA.length = 0;
    SELF_REPORTS_DATA.push(...fc.mopsSelfReports, ...kept);
  }

  if (fc.taifex && Array.isArray(fc.taifex.futuresOi) && fc.taifex.futuresOi.length) {
    CHIPS_DATA.futuresOi = fc.taifex.futuresOi;
  }

  return true;
}

function generateReplayDataset(code, dateStr) {
  const realQuote = LIVE_SNAPSHOT && LIVE_SNAPSHOT.quotes ? LIVE_SNAPSHOT.quotes[code] : null;
  const info = STOCK_CATALOG[code] || {
    code,
    name: `台股 ${code}`,
    market: '上市',
    basePrice: 120 + (hashString(code) % 380),
    volatility: 0.0018,
    baseVol: 18,
    sector: '綜合'
  };
  const rng = createRng(`${code}-${dateStr}-replay`);
  const useReal = Boolean(realQuote && realQuote.refPrice);
  const refPrice = useReal ? realQuote.refPrice : roundToTick(info.basePrice * (0.97 + rng() * 0.06));
  const openPrice = useReal && realQuote.open ? realQuote.open : roundToTick(refPrice * (1 + (rng() - 0.48) * 0.018));
  const targetClose = useReal && realQuote.price ? realQuote.price : openPrice;
  const realLow = useReal && realQuote.low ? realQuote.low : refPrice * 0.905;
  const realHigh = useReal && realQuote.high ? realQuote.high : refPrice * 1.095;
  const tier = getXqTier(openPrice);

  const events = [];
  let prevBook = null;
  let price = openPrice;
  let cumVol = 0;
  let cumTurnover = 0; // TWD
  let tradeSeq = 0;

  // 1) Pre-market trial match (08:30:00 ~ 08:59:55)
  for (let sec = 8 * 3600 + 30 * 60; sec < 9 * 3600; sec += 15) {
    const jitter = (rng() - 0.5) * 2 * getTickSize(refPrice);
    const trialPrice = roundToTick(refPrice + jitter * (rng() < 0.7 ? 1 : 2));
    const estVol = Math.round(180 + rng() * 900);
    const ob = buildOrderBook(trialPrice, rng, prevBook);
    prevBook = ob;
    events.push({
      idx: events.length,
      timeSec: sec,
      time: formatTimeSec(sec),
      kind: 'trial',
      price: trialPrice,
      qty: estVol,
      cumVol: 0,
      vwap: openPrice,
      orderBook: ob,
      status: '試撮'
    });
  }

  // 2) Intraday trading (09:00:00 ~ 13:30:00)
  // Sample every 10s for compact yet smooth replay (1,620 frames + trades)
  const totalSecSpan = 4.5 * 3600;
  for (let sec = 9 * 3600; sec <= 13 * 3600 + 30 * 60; sec += 10) {
    const isTrade = sec === 9 * 3600 || rng() < 0.58;
    const progress = (sec - 9 * 3600) / totalSecSpan;
    const pull = useReal ? (targetClose - price) * (0.004 + progress * 0.03) : Math.sin((sec - 9 * 3600) / 3600) * 0.00018 * price;
    const step = (rng() - 0.502) * info.volatility * price + pull;
    const minBound = useReal ? realLow : refPrice * 0.905;
    const maxBound = useReal ? realHigh : refPrice * 1.095;
    price = roundToTick(Math.max(minBound, Math.min(maxBound, price + step)));
    const ob = buildOrderBook(price, rng, prevBook);
    prevBook = ob;

    if (isTrade) {
      tradeSeq++;
      const r = rng();
      let qty;
      if (sec === 9 * 3600) {
        qty = Math.round(info.baseVol * (8 + rng() * 14));
      } else if (r > 0.94) {
        qty = Math.max(1, Math.round(info.baseVol * (1.8 + rng() * 3.5)));
      } else if (r > 0.72) {
        qty = Math.max(1, Math.round(info.baseVol * (0.4 + rng() * 1.1)));
      } else if (price >= 1000 && r < 0.42) {
        // High-priced stocks naturally have single-lot and odd-lot trades
        qty = r < 0.25 ? Number((0.1 + rng() * 0.75).toFixed(2)) : 1;
      } else {
        qty = Math.max(1, Math.round(info.baseVol * (0.08 + rng() * 0.55)));
      }
      const amountWan = (price * qty * 1000) / 10000;
      const sizeClass = classifyTradeSize(amountWan, tier);
      const side = rng() > 0.49 ? '外盤' : rng() > 0.1 ? '內盤' : '平盤';
      const mergedCount = r > 0.9 ? Math.floor(2 + rng() * 5) : 1;
      cumVol += qty;
      cumTurnover += price * qty * 1000;
      events.push({
        idx: events.length,
        tradeSeq,
        timeSec: sec,
        time: formatTimeSec(sec),
        kind: 'trade',
        price,
        qty,
        amountWan,
        sizeClass,
        side,
        mergedCount,
        cumVol,
        vwap: cumVol > 0 ? cumTurnover / (cumVol * 1000) : openPrice,
        orderBook: ob,
        status: '盤中'
      });
    } else {
      events.push({
        idx: events.length,
        timeSec: sec,
        time: formatTimeSec(sec),
        kind: 'quote',
        price,
        qty: 0,
        cumVol,
        vwap: cumVol > 0 ? cumTurnover / (cumVol * 1000) : openPrice,
        orderBook: ob,
        status: '盤中'
      });
    }
  }

  // Anchor final frame to real TWSE official quote & 5-level order book when available
  if (useReal && events.length) {
    const lastEv = events[events.length - 1];
    lastEv.price = targetClose;
    if (realQuote.volume > 0) lastEv.cumVol = realQuote.volume;
    if (Array.isArray(realQuote.bids) && realQuote.bids.length === 5 && Array.isArray(realQuote.asks) && realQuote.asks.length === 5) {
      const bids = realQuote.bids.map((b, i) => ({
        price: b.price,
        qty: b.qty,
        diff: lastEv.orderBook.bids[i] ? b.qty - lastEv.orderBook.bids[i].qty : 0
      }));
      const asks = realQuote.asks.map((a, i) => ({
        price: a.price,
        qty: a.qty,
        diff: lastEv.orderBook.asks[i] ? a.qty - lastEv.orderBook.asks[i].qty : 0
      }));
      lastEv.orderBook = {
        bids,
        asks,
        bidSum: bids.reduce((s, x) => s + x.qty, 0),
        askSum: asks.reduce((s, x) => s + x.qty, 0)
      };
    }
  }

  // Generate 3 previous session dates for K-line context
  const baseDate = new Date(`${dateStr}T00:00:00`);
  const prevDates = [];
  const cursor = new Date(baseDate);
  while (prevDates.length < 3) {
    cursor.setDate(cursor.getDate() - 1);
    if (cursor.getDay() !== 0 && cursor.getDay() !== 6) {
      prevDates.unshift(cursor.toISOString().slice(0, 10));
    }
  }
  const historyBars = [];
  let hPrice = roundToTick(refPrice * 0.985);
  prevDates.forEach((pd) => {
    for (let m = 0; m < 18; m++) {
      const sec = 9 * 3600 + m * 15 * 60;
      const o = hPrice;
      const c = roundToTick(o * (1 + (rng() - 0.49) * 0.008));
      const h = roundToTick(Math.max(o, c) * (1 + rng() * 0.004));
      const l = roundToTick(Math.min(o, c) * (1 - rng() * 0.004));
      const v = Math.round(info.baseVol * (8 + rng() * 20));
      historyBars.push({
        date: pd,
        timeSec: sec,
        label: `${pd.slice(5)} ${formatTimeSec(sec).slice(0, 5)}`,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: v,
        vwap: (o + h + l + c) / 4
      });
      hPrice = c;
    }
  });

  return {
    stock: info,
    date: dateStr,
    refPrice,
    openPrice,
    tier,
    events,
    totalTrades: tradeSeq,
    sessionDates: [...prevDates, dateStr],
    historyBars
  };
}

function aggregateBars(dataset, currentEventIdx, intervalMin, expandedDayOnly) {
  const stepSec = intervalMin === 'D' ? 86400 : intervalMin * 60;
  const currentSec = dataset.events[currentEventIdx].timeSec;
  const buckets = new Map();
  let cumAmt = 0;
  let cumVol = 0;

  for (let i = 0; i <= currentEventIdx; i++) {
    const ev = dataset.events[i];
    if (ev.kind === 'trial') continue;
    const bucketSec = intervalMin === 'D' ? 9 * 3600 : Math.floor(ev.timeSec / stepSec) * stepSec;
    const key = `${dataset.date}-${bucketSec}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        date: dataset.date,
        timeSec: bucketSec,
        label: intervalMin === 'D' ? dataset.date.slice(5) : formatTimeSec(bucketSec).slice(0, 5),
        open: ev.price,
        high: ev.price,
        low: ev.price,
        close: ev.price,
        volume: 0,
        vwap: ev.vwap
      });
    }
    const b = buckets.get(key);
    b.high = Math.max(b.high, ev.price);
    b.low = Math.min(b.low, ev.price);
    b.close = ev.price;
    if (ev.kind === 'trade') {
      b.volume += ev.qty;
      cumAmt += ev.price * ev.qty;
      cumVol += ev.qty;
    }
    b.vwap = cumVol > 0 ? cumAmt / cumVol : ev.price;
  }

  const todayBars = Array.from(buckets.values());
  if (expandedDayOnly || currentSec < 9 * 3600) {
    return todayBars.length ? todayBars : dataset.historyBars.slice(-24);
  }
  const histSlice = dataset.historyBars.slice(-20);
  return [...histSlice, ...todayBars];
}

// Compute rolling/cumulative XQ trade size distribution
function computeDistribution(events, currentIdx, windowMinutes) {
  const curSec = events[currentIdx].timeSec;
  const winStart = curSec - windowMinutes * 60;
  const emptyBucket = () => ({
    特大單: { buy: 0, sell: 0 },
    大單: { buy: 0, sell: 0 },
    中單: { buy: 0, sell: 0 },
    小單: { buy: 0, sell: 0 }
  });
  const total = emptyBucket();
  const recent = emptyBucket();
  let totalBuy = 0;
  let totalSell = 0;
  let recentBuy = 0;
  let recentSell = 0;

  for (let i = 0; i <= currentIdx; i++) {
    const ev = events[i];
    if (ev.kind !== 'trade') continue;
    const isBuy = ev.side === '外盤';
    if (isBuy) {
      total[ev.sizeClass].buy += ev.amountWan;
      totalBuy += ev.amountWan;
      if (ev.timeSec >= winStart) {
        recent[ev.sizeClass].buy += ev.amountWan;
        recentBuy += ev.amountWan;
      }
    } else {
      total[ev.sizeClass].sell += ev.amountWan;
      totalSell += ev.amountWan;
      if (ev.timeSec >= winStart) {
        recent[ev.sizeClass].sell += ev.amountWan;
        recentSell += ev.amountWan;
      }
    }
  }
  return { total, recent, totalBuy, totalSell, recentBuy, recentSell };
}

// Watchlist generator for Live Replay modal
const WATCHLIST_SAMPLE = [
  { rank: 1, code: '2330', name: '台積電', market: '上市', ticks: 50799 },
  { rank: 2, code: '2317', name: '鴻海', market: '上市', ticks: 42180 },
  { rank: 3, code: '3231', name: '緯創', market: '上市', ticks: 38912 },
  { rank: 4, code: '2382', name: '廣達', market: '上市', ticks: 34510 },
  { rank: 5, code: '2603', name: '長榮', market: '上市', ticks: 31205 },
  { rank: 6, code: '2454', name: '聯發科', market: '上市', ticks: 29840 },
  { rank: 7, code: '2881', name: '富邦金', market: '上市', ticks: 24120 },
  { rank: 8, code: '5388', name: '中磊', market: '上市', ticks: 16480 },
  { rank: 9, code: '2303', name: '聯電', market: '上市', ticks: 35600 },
  { rank: 10, code: '3034', name: '聯詠', market: '上市', ticks: 14210 },
  { rank: 11, code: '3661', name: '世芯-KY', market: '上市', ticks: 19330 },
  { rank: 12, code: '3017', name: '奇鋐', market: '上市', ticks: 21540 },
  { rank: 13, code: '2376', name: '技嘉', market: '上市', ticks: 18290 },
  { rank: 14, code: '6669', name: '緯穎', market: '上市', ticks: 15810 },
  { rank: 15, code: '2609', name: '陽明', market: '上市', ticks: 27400 },
  { rank: 16, code: '8069', name: '元太', market: '上櫃', ticks: 13920 },
  { rank: 17, code: '3293', name: '鈊象', market: '上櫃', ticks: 12840 },
  { rank: 18, code: '5274', name: '信驊', market: '上櫃', ticks: 9840 },
  { rank: 19, code: '6488', name: '環球晶', market: '上櫃', ticks: 11260 },
  { rank: 20, code: '3105', name: '穩懋', market: '上櫃', ticks: 14770 }
];

// Options ATM / TXF & Research data
function generateAtmData(seedKey = 'TXF202701') {
  const rng = createRng(seedKey);
  const bars = [];
  let p = 38320;
  const labels = [];
  const straddle = [];
  const timeVal = [];
  const atmIv = [];
  const gex = [];
  const vex = [];
  const gexPlus = [];
  for (let i = 0; i < 60; i++) {
    const h = Math.floor((9 * 60 + i * 5) / 60);
    const m = (9 * 60 + i * 5) % 60;
    const lbl = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const o = p;
    const c = Math.round(o + (rng() - 0.49) * 65);
    const hi = Math.round(Math.max(o, c) + rng() * 35);
    const lo = Math.round(Math.min(o, c) - rng() * 35);
    bars.push({ label: lbl, open: o, high: hi, low: lo, close: c, volume: Math.round(450 + rng() * 900), vwap: Math.round((o + c + hi + lo) / 4) });
    labels.push(lbl);
    straddle.push(Number((595 - i * 0.35 + (rng() - 0.5) * 14).toFixed(1)));
    timeVal.push(Number((4080 - i * 0.8 + (rng() - 0.5) * 30).toFixed(1)));
    atmIv.push(Number((19.8 - i * 0.008 + (rng() - 0.5) * 0.45).toFixed(2)));
    const gv = Number((22 + Math.sin(i / 8) * 28 + (rng() - 0.5) * 8).toFixed(2));
    const vv = Number((-1.2 + Math.cos(i / 10) * 1.4 + (rng() - 0.5) * 0.4).toFixed(2));
    gex.push(gv);
    vex.push(vv);
    gexPlus.push(Number((gv + vv * 0.85).toFixed(2)));
    p = c;
  }

  // Strike exposure profile
  const strikes = [];
  const strikeGex = [];
  const strikeVex = [];
  for (let k = 37400; k <= 39400; k += 100) {
    strikes.push(String(k));
    const dist = (k - 38366) / 450;
    strikeGex.push(Number((Math.exp(-dist * dist * 1.2) * (dist >= 0 ? 48 : -32) + (rng() - 0.5) * 14).toFixed(2)));
    strikeVex.push(Number((Math.exp(-dist * dist * 0.9) * (Math.sin(dist * 2.2) * 1.8) + (rng() - 0.5) * 0.5).toFixed(2)));
  }

  return {
    contract: 'TXF202701',
    expiry: '2027-01-20',
    lastPrice: bars[bars.length - 1].close,
    taiex: 38835.27,
    tpex: 302.22,
    bars,
    labels,
    straddle,
    timeVal,
    atmIv,
    gex,
    vex,
    gexPlus,
    gammaFlip: 38180,
    gexPlusFlip: 38245,
    strikes,
    strikeGex,
    strikeVex
  };
}

// Post-market Chips data
const CHIPS_DATA = {
  date: '2026-12-31',
  taiex: { close: 38835.27, change: +182.45, pct: +0.47, volume: '4,682.5 億' },
  tpex: { close: 302.22, change: -1.14, pct: -0.38, volume: '1,128.4 億' },
  spotInstitutional: [
    { name: '外資及陸資', buy: 1624.8, sell: 1412.3, net: +212.5 },
    { name: '投信', buy: 186.2, sell: 142.8, net: +43.4 },
    { name: '自營商（自行買賣）', buy: 64.5, sell: 58.1, net: +6.4 },
    { name: '自營商（避險）', buy: 128.4, sell: 146.9, net: -18.5 },
    { name: '三大法人合計', buy: 2003.9, sell: 1760.1, net: +243.8 }
  ],
  futuresOi: [
    { name: '外資台指期未平倉', long: 42180, short: 74910, net: -32730, delta: +1840 },
    { name: '投信台指期未平倉', long: 38420, short: 6210, net: +32210, delta: +420 },
    { name: '自營商台指期未平倉', long: 15840, short: 18120, net: -2280, delta: -610 },
    { name: '散戶小台未平倉比', long: 0, short: 0, net: -4120, delta: -1280 }
  ],
  credit: [
    { metric: '融資餘額（億元）', value: '3,248.6', change: '+18.4' },
    { metric: '融券餘額（張）', value: '294,120', change: '-4,210' },
    { metric: '大盤融資維持率', value: '168.4%', change: '+0.9%' },
    { metric: '借券賣出餘額（萬張）', value: '1,042.3', change: '-2.1' }
  ],
  macroCalendar: [
    { date: '2027-01-06', time: '21:15', country: 'US', event: 'ADP 就業人數變動', forecast: '165K', prev: '146K', impact: '中' },
    { date: '2027-01-08', time: '21:30', country: 'US', event: '非農就業報告 (NFP)', forecast: '180K', prev: '212K', impact: '高' },
    { date: '2027-01-13', time: '21:30', country: 'US', event: '消費者物價指數 (CPI YoY)', forecast: '2.7%', prev: '2.7%', impact: '高' },
    { date: '2027-01-14', time: '21:30', country: 'US', event: '生產者物價指數 (PPI MoM)', forecast: '0.3%', prev: '0.4%', impact: '高' },
    { date: '2027-01-29', time: '21:30', country: 'US', event: '核心 PCE 物價指數 YoY', forecast: '2.8%', prev: '2.8%', impact: '高' }
  ]
};

// Disposition Watch data
const DISPOSITION_DATA = [
  { code: '3324', name: '雙鴻', market: '上櫃', category: 'risk', price: 698, changePct: +4.8, vol: 14280, daysLeft: 1, triggerPrice: 712, notices: 4, reason: '近六個營業日累積漲幅達 28.4%，再收 1 次注意交易資訊即達處置門檻。' },
  { code: '3017', name: '奇鋐', market: '上市', category: 'risk', price: 652, changePct: +3.1, vol: 21540, daysLeft: 2, triggerPrice: 678, notices: 3, reason: '近十個營業日有 4 次注意資訊，若連續漲幅或週轉率超標將進入 5 分鐘撮合。' },
  { code: '6669', name: '緯穎', market: '上市', category: 'risk', price: 2480, changePct: +2.6, vol: 4120, daysLeft: 2, triggerPrice: 2565, notices: 3, reason: '股價波動劇烈且高價差，觸及漲幅標準將列入處置觀察。' },
  { code: '3661', name: '世芯-KY', market: '上市', category: 'risk', price: 3290, changePct: -1.4, vol: 2890, daysLeft: 3, triggerPrice: 3450, notices: 2, reason: '本益比與當沖比率偏高，需留意量能放大。' },
  { code: '8069', name: '元太', market: '上櫃', category: 'risk', price: 289.5, changePct: +1.9, vol: 13920, daysLeft: 3, triggerPrice: 304, notices: 2, reason: '近六日累積週轉率偏高，屬中度風險。' },
  { code: '3583', name: '辛耘', market: '上市', category: 'active', price: 428, changePct: -0.9, vol: 3120, daysLeft: 4, triggerPrice: 0, notices: 5, reason: '目前已進入第一階段處置（5 分鐘撮合一次），預計 4 個交易日後出關。' },
  { code: '3131', name: '弘塑', market: '上櫃', category: 'active', price: 1560, changePct: +1.2, vol: 1120, daysLeft: 2, triggerPrice: 0, notices: 6, reason: '第二階段處置（20 分鐘撮合一次），預估 2 個交易日後解除。' },
  { code: '6187', name: '萬潤', market: '上櫃', category: 'release', price: 412, changePct: +2.1, vol: 6840, daysLeft: 0, triggerPrice: 0, notices: 5, reason: '處置期間屆滿，下一交易日恢復正常交易撮合。' }
];

// Self-Reports data
const SELF_REPORTS_DATA = [
  {
    code: '5388', name: '中磊', date: '2026-12-31', type: '注意交易要求', status: '可計算 PE',
    monthEps: 0.56, quarterEps: 1.75, ttmEps: 5.84, estFullYearEps: 6.02, price: 118.5, estPe: 19.68,
    formula: '前三季累計 EPS 4.90 + 自結單月 0.56 × 2 = 6.02 元',
    revenue: '54.28 億元', pretax: '2.84 億元',
    summary: '公司依證交所要求公布最近一月自結財務資訊，單月營收年增 11.4%，稅前淨利年增 14.2%。'
  },
  {
    code: '3324', name: '雙鴻', date: '2026-12-30', type: '注意交易要求', status: '可計算 PE',
    monthEps: 2.38, quarterEps: 6.42, ttmEps: 22.1, estFullYearEps: 24.5, price: 698, estPe: 28.49,
    formula: '前三季累計 EPS 17.36 + 自結單月 2.38 × 3 = 24.50 元',
    revenue: '18.64 億元', pretax: '2.65 億元',
    summary: '水冷散熱模組出貨放量，單月獲利顯著高於去年同期。'
  },
  {
    code: '3017', name: '奇鋐', date: '2026-12-29', type: '公司主動公布', status: '可計算 PE',
    monthEps: 2.15, quarterEps: 6.08, ttmEps: 21.4, estFullYearEps: 23.1, price: 652, estPe: 28.23,
    formula: '前三季累計 EPS 16.65 + 自結單月 2.15 × 3 = 23.10 元',
    revenue: '76.12 億元', pretax: '10.82 億元',
    summary: '受惠 AI 伺服器機櫃散熱需求持續升溫，毛利率穩健上揚。'
  },
  {
    code: '6187', name: '萬潤', date: '2026-12-28', type: '注意交易要求', status: '可計算 PE',
    monthEps: 1.84, quarterEps: 4.92, ttmEps: 16.8, estFullYearEps: 18.2, price: 412, estPe: 22.64,
    formula: '前三季累計 EPS 12.68 + 自結單月 1.84 × 3 = 18.20 元',
    revenue: '6.14 億元', pretax: '1.98 億元',
    summary: '先進封裝設備交機順利，單月 EPS 較去年同期倍增。'
  },
  {
    code: '3105', name: '穩懋', date: '2026-12-27', type: '公司主動公布', status: '預估 EPS 非正數',
    monthEps: -0.18, quarterEps: 0.42, ttmEps: -0.65, estFullYearEps: -0.4, price: 112, estPe: null,
    formula: '單月虧損且 TTM 為負，暫不計算預估本益比',
    revenue: '12.45 億元', pretax: '-0.86 億元',
    summary: '產能利用率仍處調整階段，公司持續控管營運費用。'
  },
  {
    code: '2376', name: '技嘉', date: '2026-12-26', type: '公司主動公布', status: '可計算 PE',
    monthEps: 1.62, quarterEps: 4.45, ttmEps: 15.9, estFullYearEps: 16.8, price: 278.5, estPe: 16.58,
    formula: '前三季累計 EPS 11.94 + 自結單月 1.62 × 3 = 16.80 元',
    revenue: '264.3 億元', pretax: '13.2 億元',
    summary: 'AI 伺服器與板卡旺季出貨穩定，營收維持高檔。'
  },
  {
    code: '8069', name: '元太', date: '2026-12-25', type: '注意交易要求', status: '可計算 PE',
    monthEps: 0.89, quarterEps: 2.31, ttmEps: 8.12, estFullYearEps: 8.65, price: 289.5, estPe: 33.47,
    formula: '前三季累計 EPS 5.98 + 自結單月 0.89 × 3 = 8.65 元',
    revenue: '31.42 億元', pretax: '12.05 億元',
    summary: '電子紙標籤尺寸升級趨勢帶動 ASP 提升。'
  }
];
