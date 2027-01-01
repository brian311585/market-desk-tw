# 市場工作台 Market Desk（台股盤後回放與多維度研究工作台）

這是一個純前端（HTML / Vanilla CSS / JavaScript + Canvas 圖表引擎）打造的台股盤後回放與市場研究工作台，完整拆解並重現「市場工作台 Market Desk」的核心介面與互動體驗。

專案 **無需後端伺服器**，可直接部署於 **GitHub Pages** 分享給任何人開啟使用！

## 核心功能模組

1. **盤後回放（Intraday Playback）**
   - 支援個股切換（內建 `2330 台積電`、`2317 鴻海`、`2454 聯發科`、`2382 廣達`、`2603 長榮`、`3231 緯創`、`2881 富邦金`、`5388 中磊` 及任意代碼模擬）
   - 年 / 月 / 交易日選擇與載入
   - 即時同步 4 張 KPI 卡片（最新成交價、累積成交量、五檔委買/委賣、回放時間與進度）
   - 互動式 K 線圖（`1K` / `5K` / `15K`、當日 VWAP 均價、放大檢視、滑鼠十字線 OHLCV 提示）
   - 完整播放控制（回到開盤、上一筆/下一筆行情、下一筆成交、播放/暫停、`1×`–`60×` 速度、指定時間跳轉、`±5s/±15s/±60s` 快轉、時間軸拖曳）
   - **五檔掛量**：含增減量、視覺化比例條與委買賣占比
   - **成交與試撮明細**：支援 `成交明細`（可篩選全部 / 大單及特大單 / 僅特大單）與 `試撮明細`（08:30–09:00 盤前揭示）
   - **成交分佈（XQ 大小單）**：開盤迄今與近期 `5/10/15/30 分鐘` 視窗分析、大戶/散戶多空長條圖、圓餅圖與 XQ 分級定義彈窗

2. **實盤回放（Live Monitor）**
   - 支援 `60K` / `日K` 週期
   - 內建「今日訂閱清單」搜尋與快速切換彈窗

3. **選擇權 ATM（Options ATM）**
   - 台指期（`TXF202701`）K 線圖，可開關 `MA5 均線` 與 `Gamma Flip / GEX+ Flip` 參考線
   - 同步繪製 `價平和 (Straddle)`、`ATM IV`、`GEX / GEX+`、`VEX` 副圖

4. **ATM 波動研究（Volatility & Exposure Lab）**
   - 各履約價 `GEX` / `VEX` 曝險分佈圖
   - 指標公式與判讀手風琴說明
   - 一鍵下載盤中研究數據 CSV

5. **盤後籌碼（After Hours Positioning）**
   - 三大法人現貨買賣超、台指期貨未平倉、信用交易指標與美國重要總經行事曆

6. **處置預測（Disposition Watch）**
   - 風險股 / 處置中 / 次日出處置分類頁籤、搜尋與市場篩選
   - 每檔個股提供「條件說明」互動視窗

7. **自結追蹤（Self-Reports）**
   - 公告類型與資料狀態篩選
   - EPS 與預估 PE 試算表及「公告／試算」明細視窗

## 專案結構

```text
.
├── index.html                  # 主應用程式結構與所有視圖/彈窗
├── manifest.webmanifest        # PWA 清單
├── styles/
│   ├── base.css                # 設計系統色彩變數、導覽列、按鈕、表格、彈窗
│   └── modules.css             # 各模組專屬排版與響應式樣式
├── js/
│   ├── data.js                 # 擬真台股 Tick/五檔/XQ分級/期權/籌碼/處置/自結資料引擎
│   ├── charts.js               # HiDPI Canvas K線、折線、長條、圓餅圖表引擎
│   └── app.js                  # SPA 路由、回放計時器、互動事件與 DOM 更新控制器
└── .github/workflows/
    └── pages.yml               # GitHub Pages 自動部署工作流
```

## 本地預覽

```bash
python3 -m http.server 8080
```
接著於瀏覽器開啟 `http://localhost:8080`。

## 即時與外部資料整合（TWSE + Firecrawl v2）

- **TWSE 官方開放資料（免金鑰）**：`scripts/fetch_market_data.py` 會定時抓取加權指數、三大法人買賣超、融資融券、處置股與 20 檔指標股報價/五檔，輸出至 `data/live_snapshot.json`。
- **Firecrawl v2 API（需設定金鑰）**：`scripts/fetch_firecrawl_data.py` 會呼叫 Firecrawl `/v2/scrape` 與 `/v2/search`，自動整合：
  1. **MOPS 自結公告**：擷取最新台股自結 EPS 公告並合併至「自結追蹤」頁籤（附原始來源連結）。
  2. **TAIFEX 期權統計**：擷取三大法人台指期未平倉結構並更新至「盤後籌碼」。
  3. **財經新聞與指定網頁摘要**：擷取當日台股財經新聞，並支援透過 `custom_urls` 參數抓取任意指定網址。

### 啟用 Firecrawl 自動更新步驟
1. 前往本 repo 的 **Settings → Secrets and variables → Actions**。
2. 新增 Repository secret：名稱 `FIRECRAWL_API_KEY`，值為你的 Firecrawl API Key。
3. 前往 **Actions → Update TWSE Market Data → Run workflow**（可選填逗號分隔的 `custom_urls`），執行完成後即會更新 `data/firecrawl_snapshot.json` 並自動重新部署 GitHub Pages。

## 聲明

本專案為純前端靜態示範版，頁面顯示之行情、Tick、選擇權曝險、籌碼、處置與自結資料均為前端確定性模擬與範例快照，僅供介面架構學習、功能展示與研究參考，不構成任何投資建議。
