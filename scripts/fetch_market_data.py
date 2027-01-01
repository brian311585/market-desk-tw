#!/usr/bin/env python3
"""Fetch real official Taiwan market data from TWSE APIs (zero external dependencies).

Writes a compact, CORS-free JSON snapshot to data/live_snapshot.json so the static
GitHub Pages frontend can display real quotes, 5-level order books, TAIEX index,
institutional flows, margin trading stats, and official disposition announcements.
"""

from __future__ import annotations

import datetime
import json
import os
import sys
import urllib.request
from typing import Any

USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) MarketDeskTW/1.0"
WATCH_STOCKS = [
    "2330", "2317", "2454", "2382", "2603", "3231", "2881", "5388",
    "2303", "3034", "3661", "3017", "2376", "6669", "2609", "2412",
    "2891", "2882", "2886", "2308",
]

OUTPUT_PATH = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "live_snapshot.json")


def fetch_json(url: str, timeout: int = 15) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace").strip()
        return json.loads(raw)


def parse_float(val: Any) -> float | None:
    if val is None:
        return None
    s = str(val).replace(",", "").strip()
    if not s or s in ("-", "--", "N/A"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_int(val: Any) -> int:
    f = parse_float(val)
    return int(round(f)) if f is not None else 0


def parse_ob_list(raw: str, is_float: bool = False) -> list[float | int]:
    if not raw:
        return []
    out = []
    for part in raw.split("_"):
        part = part.strip()
        if not part:
            continue
        f = parse_float(part)
        if f is None:
            continue
        out.append(f if is_float else int(round(f)))
    return out


def fetch_quotes() -> tuple[dict[str, Any], str]:
    ex_ch = "|".join(f"tse_{code}.tw" for code in WATCH_STOCKS)
    url = f"https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch={ex_ch}&json=1&delay=0"
    data = fetch_json(url)
    quotes: dict[str, Any] = {}
    market_date = ""
    for item in data.get("msgArray", []):
        code = item.get("c", "").strip()
        if not code:
            continue
        d_raw = str(item.get("d", "")).strip()
        if len(d_raw) == 8:
            d_fmt = f"{d_raw[:4]}-{d_raw[4:6]}-{d_raw[6:8]}"
            market_date = max(market_date, d_fmt)
        else:
            d_fmt = d_raw

        last_price = parse_float(item.get("z")) or parse_float(item.get("pz")) or parse_float(item.get("y"))
        ref_price = parse_float(item.get("y")) or last_price
        open_price = parse_float(item.get("o")) or ref_price
        high_price = parse_float(item.get("h")) or last_price
        low_price = parse_float(item.get("l")) or last_price
        vol = parse_int(item.get("v"))

        bid_prices = parse_ob_list(item.get("b", ""), is_float=True)[:5]
        bid_vols = parse_ob_list(item.get("g", ""), is_float=False)[:5]
        ask_prices = parse_ob_list(item.get("a", ""), is_float=True)[:5]
        ask_vols = parse_ob_list(item.get("f", ""), is_float=False)[:5]

        bids = [{"price": bid_prices[i], "qty": bid_vols[i] if i < len(bid_vols) else 0} for i in range(len(bid_prices))]
        asks = [{"price": ask_prices[i], "qty": ask_vols[i] if i < len(ask_vols) else 0} for i in range(len(ask_prices))]

        quotes[code] = {
            "code": code,
            "name": item.get("n", "").strip() or code,
            "date": d_fmt,
            "time": item.get("t", "").strip(),
            "price": last_price,
            "refPrice": ref_price,
            "open": open_price,
            "high": high_price,
            "low": low_price,
            "volume": vol,
            "bids": bids,
            "asks": asks,
        }
    return quotes, market_date


def fetch_taiex() -> dict[str, Any]:
    rows = fetch_json("https://openapi.twse.com.tw/v1/exchangeReport/FMTQIK")
    if not rows:
        return {}
    latest = rows[-1]
    roc_date = str(latest.get("Date", "")).strip()
    date_fmt = roc_date
    if len(roc_date) == 7:
        yr = int(roc_date[:3]) + 1911
        date_fmt = f"{yr}-{roc_date[3:5]}-{roc_date[5:7]}"
    close = parse_float(latest.get("TAIEX")) or 0.0
    chg = parse_float(latest.get("Change")) or 0.0
    prev = close - chg
    pct = (chg / prev * 100) if prev else 0.0
    val_yi = (parse_float(latest.get("TradeValue")) or 0.0) / 1e8
    return {
        "date": date_fmt,
        "close": round(close, 2),
        "change": round(chg, 2),
        "pct": round(pct, 2),
        "tradeValueYi": round(val_yi, 2),
    }


def fetch_institutional() -> list[dict[str, Any]]:
    data = fetch_json("https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json")
    rows = []
    for r in data.get("data", []):
        if len(r) < 4:
            continue
        name = str(r[0]).strip()
        if name == "外資自營商":
            continue
        buy = round((parse_float(r[1]) or 0.0) / 1e8, 2)
        sell = round((parse_float(r[2]) or 0.0) / 1e8, 2)
        net = round((parse_float(r[3]) or 0.0) / 1e8, 2)
        if name == "合計":
            name = "三大法人合計"
        rows.append({"name": name, "buy": buy, "sell": sell, "net": net})
    return rows


def fetch_margin() -> list[dict[str, Any]]:
    data = fetch_json("https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?response=json&selectType=MS")
    tables = data.get("tables", [])
    if not tables:
        return []
    rows = []
    for r in tables[0].get("data", []):
        if len(r) < 6:
            continue
        label = str(r[0]).strip()
        prev = parse_float(r[4]) or 0.0
        curr = parse_float(r[5]) or 0.0
        diff = curr - prev
        if "融資金額" in label:
            rows.append({
                "metric": "融資餘額（億元）",
                "value": f"{curr / 1e5:,.2f}",
                "change": f"{diff / 1e5:+,.2f}",
            })
        elif "融資(交易單位)" in label:
            rows.append({
                "metric": "融資餘額（張）",
                "value": f"{int(round(curr)):,}",
                "change": f"{int(round(diff)):+,}",
            })
        elif "融券(交易單位)" in label:
            rows.append({
                "metric": "融券餘額（張）",
                "value": f"{int(round(curr)):,}",
                "change": f"{int(round(diff)):+,}",
            })
    return rows


def fetch_disposition() -> list[dict[str, Any]]:
    rows = fetch_json("https://openapi.twse.com.tw/v1/announcement/punish")
    items = []
    seen = set()
    for r in rows:
        code = str(r.get("Code", "")).strip()
        name = str(r.get("Name", "")).strip()
        # Filter to clean common-stock-like 4-digit codes first, fallback if few
        if not code or code in seen or len(code) != 4:
            continue
        seen.add(code)
        period = str(r.get("DispositionPeriod", "")).strip()
        reason = str(r.get("ReasonsOfDisposition", "")).strip()
        detail = str(r.get("Detail", "")).strip()
        measures = str(r.get("DispositionMeasures", "")).strip()
        items.append({
            "code": code,
            "name": name,
            "market": "上市",
            "category": "active",
            "price": 0,
            "changePct": 0,
            "vol": 0,
            "daysLeft": 0,
            "period": period,
            "triggerPrice": 0,
            "notices": parse_int(r.get("NumberOfAnnouncement")),
            "measures": measures,
            "reason": detail or f"{reason}｜處置期間：{period}",
        })
        if len(items) >= 24:
            break
    return items


def main() -> int:
    now_tst = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
    snapshot: dict[str, Any] = {
        "updatedAt": now_tst.strftime("%Y-%m-%d %H:%M:%S TST"),
        "source": "TWSE 官方開放資料 (MIS / OpenAPI / RWD)",
        "marketDate": "",
        "status": {},
        "quotes": {},
        "taiex": {},
        "spotInstitutional": [],
        "credit": [],
        "disposition": [],
    }

    try:
        quotes, mdate = fetch_quotes()
        snapshot["quotes"] = quotes
        snapshot["marketDate"] = mdate
        snapshot["status"]["quotes"] = f"OK ({len(quotes)} 檔)"
    except Exception as e:
        snapshot["status"]["quotes"] = f"ERROR: {e}"

    try:
        taiex = fetch_taiex()
        snapshot["taiex"] = taiex
        if not snapshot["marketDate"] and taiex.get("date"):
            snapshot["marketDate"] = taiex["date"]
        snapshot["status"]["taiex"] = "OK"
    except Exception as e:
        snapshot["status"]["taiex"] = f"ERROR: {e}"

    try:
        snapshot["spotInstitutional"] = fetch_institutional()
        snapshot["status"]["institutional"] = "OK"
    except Exception as e:
        snapshot["status"]["institutional"] = f"ERROR: {e}"

    try:
        snapshot["credit"] = fetch_margin()
        snapshot["status"]["credit"] = "OK"
    except Exception as e:
        snapshot["status"]["credit"] = f"ERROR: {e}"

    try:
        snapshot["disposition"] = fetch_disposition()
        snapshot["status"]["disposition"] = f"OK ({len(snapshot['disposition'])} 檔)"
    except Exception as e:
        snapshot["status"]["disposition"] = f"ERROR: {e}"

    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(snapshot, f, ensure_ascii=False, indent=2)

    print(f"Saved live snapshot to {OUTPUT_PATH}")
    print(json.dumps(snapshot["status"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
