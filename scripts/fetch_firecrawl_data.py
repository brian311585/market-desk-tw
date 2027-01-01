#!/usr/bin/env python3
"""Fetch MOPS self-reports, TAIFEX market stats, and Taiwan financial news/custom URLs
via Firecrawl v2 REST API (zero external dependencies).

Docs source of truth: https://docs.firecrawl.dev/agent-source-of-truth/curl

Environment variables:
  FIRECRAWL_API_KEY      Required to call Firecrawl API. If unset, writes nothing and exits 0.
  FIRECRAWL_API_URL      Optional self-hosted base URL (default: https://api.firecrawl.dev).
  FIRECRAWL_CUSTOM_URLS  Optional comma-separated URLs to scrape with /v2/scrape.
"""

from __future__ import annotations

import datetime
import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any

BASE_URL = os.environ.get("FIRECRAWL_API_URL", "https://api.firecrawl.dev").rstrip("/")
API_KEY = os.environ.get("FIRECRAWL_API_KEY", "").strip()
CUSTOM_URLS_RAW = os.environ.get("FIRECRAWL_CUSTOM_URLS", "").strip()
OUTPUT_PATH = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "firecrawl_snapshot.json")

TAIFEX_URLS = [
    "https://www.taifex.com.tw/cht/3/futContractsDate",
    "https://www.taifex.com.tw/cht/3/optContractsDate",
]


def firecrawl_post(path: str, payload: dict[str, Any], timeout: int = 60) -> dict[str, Any]:
    url = f"{BASE_URL}{path}"
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {API_KEY}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as e:
        err_text = e.read().decode("utf-8", errors="replace")[:400]
        raise RuntimeError(f"Firecrawl HTTP {e.code} on {path}: {err_text}") from e


def fetch_mops_self_reports() -> list[dict[str, Any]]:
    """Discover and extract recent Taiwan stock self-report EPS announcements via /v2/search."""
    res = firecrawl_post(
        "/v2/search",
        {
            "query": "台股 自結 EPS 注意交易資訊 site:mops.twse.com.tw OR site:twse.com.tw OR site:cnyes.com",
            "sources": [{"type": "web"}, {"type": "news"}],
            "limit": 6,
            "tbs": "qdr:w",
            "country": "TW",
            "ignoreInvalidURLs": True,
            "scrapeOptions": {
                "formats": [
                    "markdown",
                    {
                        "type": "json",
                        "prompt": (
                            "若此頁面包含台股個股自結獲利或單月 EPS 公告，請抽出 "
                            "code (4碼股票代號), name (公司名稱), date (YYYY-MM-DD), "
                            "type ('注意交易要求' 或 '公司主動公布'), monthEps (數字), "
                            "quarterEps (數字或null), revenue (字串), pretax (字串), summary (50字內摘要)。"
                            "若不是單一個股自結公告，請回傳空陣列或 null。"
                        ),
                    },
                ],
                "onlyMainContent": True,
            },
        },
    )
    data = res.get("data", {})
    raw_items = (data.get("news") or []) + (data.get("web") or [])
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw_items:
        extracted = item.get("json") or {}
        if not isinstance(extracted, dict):
            continue
        code = str(extracted.get("code") or "").strip()
        if not code or code in seen or len(code) != 4:
            continue
        seen.add(code)
        month_eps = extracted.get("monthEps")
        try:
            month_eps_num = float(month_eps) if month_eps is not None else 0.0
        except (ValueError, TypeError):
            month_eps_num = 0.0
        results.append({
            "code": code,
            "name": str(extracted.get("name") or code).strip(),
            "date": str(extracted.get("date") or datetime.date.today().isoformat()),
            "type": str(extracted.get("type") or "注意交易要求"),
            "status": "待補股價試算",
            "monthEps": month_eps_num,
            "quarterEps": extracted.get("quarterEps") or 0,
            "ttmEps": 0,
            "estFullYearEps": round(month_eps_num * 12, 2) if month_eps_num else 0,
            "price": 0,
            "estPe": None,
            "formula": "由 Firecrawl 擷取公告原文，實際全年預估請以財報基準校正",
            "revenue": str(extracted.get("revenue") or "-"),
            "pretax": str(extracted.get("pretax") or "-"),
            "summary": str(extracted.get("summary") or item.get("title") or "").strip(),
            "sourceUrl": str(item.get("url") or ""),
        })
    return results


def fetch_taifex_summary() -> dict[str, Any]:
    """Scrape TAIFEX institutional futures/options positioning via /v2/scrape."""
    extracted_futures: list[dict[str, Any]] = []
    source_url = TAIFEX_URLS[0]
    res = firecrawl_post(
        "/v2/scrape",
        {
            "url": source_url,
            "formats": [
                "markdown",
                {
                    "type": "json",
                    "prompt": (
                        "Extract the latest Taiwan futures institutional net open interest table "
                        "for 臺股期貨 (TX). Return JSON object with keys: "
                        "date (YYYY-MM-DD), rows (array of {name, long, short, net, delta}). "
                        "Include 外資, 投信, 自營商 if present."
                    ),
                },
            ],
            "onlyMainContent": True,
            "waitFor": 1000,
            "maxAge": 3600000,
        },
    )
    data = res.get("data", {})
    payload = data.get("json") or {}
    if isinstance(payload, dict) and isinstance(payload.get("rows"), list):
        for r in payload["rows"]:
            if not isinstance(r, dict):
                continue
            extracted_futures.append({
                "name": str(r.get("name") or "").strip(),
                "long": int(r.get("long") or 0),
                "short": int(r.get("short") or 0),
                "net": int(r.get("net") or 0),
                "delta": int(r.get("delta") or 0),
            })
    meta = data.get("metadata") or {}
    return {
        "sourceUrl": source_url,
        "date": str(payload.get("date") or ""),
        "cacheState": meta.get("cacheState", ""),
        "futuresOi": extracted_futures,
    }


def fetch_news_and_custom_urls() -> list[dict[str, Any]]:
    """Scrape user-supplied URLs via /v2/scrape and discover latest Taiwan market news via /v2/search."""
    items: list[dict[str, Any]] = []

    custom_urls = [u.strip() for u in CUSTOM_URLS_RAW.split(",") if u.strip().startswith(("http://", "https://"))]
    for target in custom_urls[:5]:
        try:
            res = firecrawl_post(
                "/v2/scrape",
                {
                    "url": target,
                    "formats": ["markdown", "summary"],
                    "onlyMainContent": True,
                    "maxAge": 1800000,
                },
            )
            data = res.get("data", {})
            meta = data.get("metadata") or {}
            summary = str(data.get("summary") or (data.get("markdown") or "")[:240]).strip()
            items.append({
                "title": str(meta.get("title") or target),
                "url": target,
                "category": "指定網址",
                "summary": summary.replace("\n", " ")[:220],
                "fetchedAt": datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime("%Y-%m-%d %H:%M"),
            })
        except Exception as e:
            items.append({
                "title": target,
                "url": target,
                "category": "指定網址（失敗）",
                "summary": str(e)[:180],
                "fetchedAt": datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime("%Y-%m-%d %H:%M"),
            })

    # Latest Taiwan market news discovery
    res = firecrawl_post(
        "/v2/search",
        {
            "query": "台股 盤後 外資 台積電 選擇權",
            "sources": [{"type": "news"}],
            "limit": 5,
            "tbs": "qdr:d",
            "country": "TW",
            "ignoreInvalidURLs": True,
            "scrapeOptions": {
                "formats": ["summary"],
                "onlyMainContent": True,
            },
        },
    )
    news_rows = (res.get("data") or {}).get("news") or []
    for n in news_rows:
        url = str(n.get("url") or "").strip()
        if not url:
            continue
        summary = str(n.get("summary") or n.get("description") or "").strip()
        items.append({
            "title": str(n.get("title") or url),
            "url": url,
            "category": "財經新聞",
            "summary": summary.replace("\n", " ")[:200],
            "fetchedAt": str(n.get("date") or datetime.date.today().isoformat()),
        })
    return items


def main() -> int:
    if not API_KEY:
        print("FIRECRAWL_API_KEY is not set; skipping Firecrawl enrichment.")
        return 0

    now_tst = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
    snapshot: dict[str, Any] = {
        "updatedAt": now_tst.strftime("%Y-%m-%d %H:%M:%S TST"),
        "source": "Firecrawl v2 API (/scrape & /search)",
        "status": {},
        "mopsSelfReports": [],
        "taifex": {"futuresOi": []},
        "newsAndPages": [],
    }

    try:
        mops = fetch_mops_self_reports()
        snapshot["mopsSelfReports"] = mops
        snapshot["status"]["mops"] = f"OK ({len(mops)} 則)"
    except Exception as e:
        snapshot["status"]["mops"] = f"ERROR: {e}"

    try:
        taifex = fetch_taifex_summary()
        snapshot["taifex"] = taifex
        snapshot["status"]["taifex"] = f"OK ({len(taifex.get('futuresOi', []))} 筆)"
    except Exception as e:
        snapshot["status"]["taifex"] = f"ERROR: {e}"

    try:
        news = fetch_news_and_custom_urls()
        snapshot["newsAndPages"] = news
        snapshot["status"]["news"] = f"OK ({len(news)} 則)"
    except Exception as e:
        snapshot["status"]["news"] = f"ERROR: {e}"

    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(snapshot, f, ensure_ascii=False, indent=2)

    print(f"Saved Firecrawl snapshot to {OUTPUT_PATH}")
    print(json.dumps(snapshot["status"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
