/* taco 試算表：不碰畫面的部分（記帳彙總、股票費用與持股、清單天數、資料分析、備份碼），網頁和測試共用。
   算法和 Excel 版「taco通用試算表.xlsx」一樣。 */
"use strict";

const DEFAULTS = {
  income: ["薪資", "獎金", "投資收入", "兼職", "其他收入"],
  expense: ["餐飲", "交通", "居住", "水電瓦斯", "電信網路", "日用品", "娛樂", "學習", "醫療", "保險", "服飾", "其他支出"],
  pay: ["現金", "信用卡", "金融卡", "行動支付", "轉帳"],
  todoCats: ["工作", "學習", "家裡", "採購", "其他"],
  // 台股：手續費上限 0.1425%（無條件捨去、有最低手續費）；證交稅賣出才收：股票 0.3%、ETF 0.1%、現股當沖 0.15%（減半到 2027/12/31）
  fees: { rate: 0.001425, disc: 1, min: 20, taxStock: 0.003, taxEtf: 0.001, taxDay: 0.0015 },
};
const TODO_STATES = ["待辦", "進行中", "完成", "暫停"];
const PRIORITIES = ["高", "中", "低"];
const clone = (o) => JSON.parse(JSON.stringify(o));

function newData() {
  return { app: "taco-sheets", v: 1, budget: [], trades: [], divs: [], prices: {}, todos: [], table: "", settings: clone(DEFAULTS), seq: 1 };
}
/* 舊資料或備份碼缺欄位時補齊 */
function normalize(d) {
  const base = newData();
  if (!d || typeof d !== "object") return base;
  const out = Object.assign(base, d);
  out.settings = Object.assign(clone(DEFAULTS), d.settings || {});
  out.settings.fees = Object.assign(clone(DEFAULTS.fees), (d.settings && d.settings.fees) || {});
  for (const k of ["income", "expense", "pay", "todoCats"])
    if (!Array.isArray(out.settings[k])) out.settings[k] = clone(DEFAULTS[k]);
  // 費率：每一項都要是 0 以上的數字，不然用預設（備份碼可能被改過）
  for (const k of Object.keys(DEFAULTS.fees)) { const v = Number(out.settings.fees[k]); out.settings.fees[k] = isFinite(v) && v >= 0 ? v : DEFAULTS.fees[k]; }
  for (const k of ["income", "expense", "pay", "todoCats"]) {
    out.settings[k] = out.settings[k].filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 40));
    if (!out.settings[k].length) out.settings[k] = clone(DEFAULTS[k]);
  }
  // 紀錄：只留物件；id 一律是正整數、不重複，seq 接在最大 id 後面（避免改過的備份碼塞奇怪的 id）
  let maxId = 0;
  const used = new Set();
  for (const k of ["budget", "trades", "divs", "todos"]) {
    out[k] = (Array.isArray(out[k]) ? out[k] : []).filter((x) => x && typeof x === "object" && !Array.isArray(x)).map((x) => Object.assign({}, x));
    for (const x of out[k]) { const id = Number(x.id); x.id = Number.isInteger(id) && id > 0 && !used.has(id) ? id : 0; if (x.id) { used.add(x.id); maxId = Math.max(maxId, x.id); } }
  }
  for (const k of ["budget", "trades", "divs", "todos"]) for (const x of out[k]) if (!x.id) { x.id = ++maxId; used.add(x.id); }
  out.seq = Math.max(Number(out.seq) || 1, maxId + 1);
  for (const t of out.trades) for (const k of ["feeFix", "taxFix"]) if (k in t) { const v = Number(t[k]); if (t[k] === null || t[k] === "" || !isFinite(v) || v < 0) delete t[k]; else t[k] = v; }
  out.divs = out.divs.filter((x) => typeof x.code === "string" && x.code.trim()).map((x) => {
    const cash = Number(x.cash), shares = Math.floor(Number(x.shares));
    return Object.assign(x, { cash: isFinite(cash) && cash > 0 ? cash : 0, shares: isFinite(shares) && shares > 0 ? shares : 0 });
  });
  const prices = {};
  if (out.prices && typeof out.prices === "object") for (const [c, v] of Object.entries(out.prices)) if (Number(v) > 0) prices[c] = Number(v);
  out.prices = prices;
  if (typeof out.table !== "string") out.table = "";
  const up = Number(d.updatedAt); out.updatedAt = isFinite(up) && up > 0 ? up : 0;   // 最後修改時間（雲端同步比新舊用）
  return out;
}

/* ---------- 日期（一律用 "YYYY-MM-DD" 字串，避免時區問題） ---------- */
const pad = (n) => String(n).padStart(2, "0");
function todayStr(now = new Date()) { return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; }
function isDate(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z")); }
function dayNum(s) { return Math.round(Date.parse(s + "T00:00:00Z") / 86400000); }
const num = (v) => (typeof v === "number" ? v : parseFloat(String(v).replace(/,/g, "")));
const money = (v) => { const n = num(v); return isFinite(n) ? n : 0; };

/* ---------- 記帳 ---------- */
/* 一年 12 個月的收入、支出、結餘、累計結餘 */
function budgetMonthly(entries, year) {
  const rows = Array.from({ length: 12 }, (_, i) => ({ m: i + 1, income: 0, expense: 0, net: 0, cum: 0 }));
  for (const e of entries) {
    if (!isDate(e.date) || +e.date.slice(0, 4) !== +year) continue;
    const r = rows[+e.date.slice(5, 7) - 1];
    if (e.kind === "收入") r.income += money(e.amount); else if (e.kind === "支出") r.expense += money(e.amount);
  }
  let cum = 0;
  for (const r of rows) { r.net = r.income - r.expense; cum += r.net; r.cum = cum; }
  const total = rows.reduce((t, r) => ({ income: t.income + r.income, expense: t.expense + r.expense, net: t.net + r.net }), { income: 0, expense: 0, net: 0 });
  return { rows, total };
}
const OTHER_CAT = "未分類／其他";
/* 某年某月（month=0 代表全年）的支出類別；不在類別清單裡、或沒填類別的算「未分類／其他」 */
function budgetByCategory(entries, year, month, cats) {
  const map = new Map(cats.map((c) => [c, 0]));
  let other = 0, total = 0;
  for (const e of entries) {
    if (e.kind !== "支出" || !isDate(e.date) || +e.date.slice(0, 4) !== +year) continue;
    if (month && +e.date.slice(5, 7) !== +month) continue;
    const a = money(e.amount); total += a;
    if (map.has(e.cat)) map.set(e.cat, map.get(e.cat) + a); else other += a;
  }
  if (other && map.has(OTHER_CAT)) { map.set(OTHER_CAT, map.get(OTHER_CAT) + other); other = 0; }   // 設定裡剛好有這個名字：併成同一組
  const rows = [...map].map(([cat, amount]) => ({ cat, amount, share: total ? amount / total : 0 }));
  if (other) rows.push({ cat: OTHER_CAT, amount: other, share: total ? other / total : 0, other: true });
  return { rows, total };
}
/* 類別逐月：一整年每個支出類別、每個月各花多少（看某一類是不是越花越多）。分類規則和 budgetByCategory 一樣 */
function budgetCatByMonth(entries, year, cats) {
  const map = new Map(cats.map((c) => [c, Array(12).fill(0)]));
  const other = Array(12).fill(0);
  for (const e of entries) {
    if (e.kind !== "支出" || !isDate(e.date) || +e.date.slice(0, 4) !== +year) continue;
    (map.has(e.cat) ? map.get(e.cat) : other)[+e.date.slice(5, 7) - 1] += money(e.amount);
  }
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  if (map.has(OTHER_CAT)) { const o = map.get(OTHER_CAT); other.forEach((v, i) => { o[i] += v; other[i] = 0; }); }   // 同上，併成同一組
  const rows = [...map].map(([cat, months]) => ({ cat, months, total: sum(months) }));
  if (other.some(Boolean)) rows.push({ cat: OTHER_CAT, months: other, total: sum(other), other: true });
  return rows;
}
/* 和上一期比：選某個月就跟上個月比（1 月跟去年 12 月比）；month=0（全年）就跟去年全年比。
   差額＝這期－上期，正數是多花；多花最多的排最前面 */
function budgetCompare(entries, year, month, cats) {
  year = +year; month = +month || 0;
  const prevYear = month === 1 || !month ? year - 1 : year, prevMonth = !month ? 0 : month === 1 ? 12 : month - 1;
  const cur = budgetByCategory(entries, year, month, cats), prev = budgetByCategory(entries, prevYear, prevMonth, cats);
  const amt = (C, cat) => { const r = C.rows.find((x) => x.cat === cat); return r ? r.amount : 0; };
  const names = [...new Set([...cur.rows, ...prev.rows].map((r) => r.cat))];
  const rows = names.map((cat) => { const a = amt(cur, cat), b = amt(prev, cat); return { cat, cur: a, prev: b, diff: a - b, other: cat === OTHER_CAT }; })
    .filter((r) => r.cur || r.prev).sort((x, y) => y.diff - x.diff);
  return { prevYear, prevMonth, rows, total: { cur: cur.total, prev: prev.total, diff: cur.total - prev.total } };
}
/* 記帳資料變成「資料分析」用的表格（和 parseTable 回傳的格式一樣），只讀、不改記帳。
   kind 是 "支出" 或 "收入"；類別放第一欄，分組彙總一打開就是「依類別」 */
const WEEKDAYS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
function budgetTable(entries, kind) {
  const headers = ["類別", "年月", "星期", "付款方式", "項目", "日期", "金額"];
  const rows = entries.filter((e) => e && e.kind === kind && isDate(e.date))
    .sort((a, b) => a.date.localeCompare(b.date) || (Number(a.id) || 0) - (Number(b.id) || 0))
    .map((e) => {
      const wd = new Date(Date.parse(e.date + "T00:00:00Z")).getUTCDay();
      const s = (v) => String(v ?? "").trim();
      const n = num(e.amount);
      return [s(e.cat), e.date.slice(0, 7), WEEKDAYS[wd], s(e.pay), s(e.item), e.date, isFinite(n) ? String(n) : ""];
    });
  return { headers, rows, numeric: [6] };   // 數字欄固定只有「金額」：項目剛好寫「711」也不會被當成數字欄
}

/* 首頁摘要：這個月收支、支出前三名、最近三筆；和上月比的是「同期」（1 號到今天的日數），月初才不會看起來省很多 */
function homeSummary(entries, today, cats) {
  const y = +today.slice(0, 4), m = +today.slice(5, 7), d = +today.slice(8);
  const month = budgetMonthly(entries, y).rows[m - 1];
  const prevYm = `${m === 1 ? y - 1 : y}-${pad(m === 1 ? 12 : m - 1)}`;
  const last = d === new Date(Date.UTC(y, m, 0)).getUTCDate() ? 31 : d;   // 今天是月底：上月整個月都算
  const same = (ym) => entries.reduce((a, e) => (e.kind === "支出" && isDate(e.date) && e.date.slice(0, 7) === ym && +e.date.slice(8) <= last ? a + money(e.amount) : a), 0);
  const curSame = same(today.slice(0, 7)), prevSame = same(prevYm);
  const top = budgetByCategory(entries, y, m, cats).rows.filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 3);
  const recent = entries.filter((e) => (e.kind === "收入" || e.kind === "支出") && isDate(e.date) && e.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date) || (Number(b.id) || 0) - (Number(a.id) || 0)).slice(0, 3);
  return { income: month.income, expense: month.expense, net: month.net, curSame, prevSame, diff: curSame - prevSame, top, recent };
}

/* ---------- 股票 ---------- */
const floor = (v) => Math.floor(v + 1e-9);   // 0.1425% 這種費率乘出來會有 70.99999999，先補一點再捨去
/* 一筆交易的成交金額、手續費、交易稅、收付金額（買進是負數） */
function tradeCalc(t, fees) {
  const qty = num(t.qty), price = num(t.price);
  if (!(qty > 0) || !(price > 0) || (t.side !== "買進" && t.side !== "賣出")) return null;
  const amount = floor(qty * price);   // 券商成交單的「成交金額」會把小數捨去（1 股 × 27.85 ＝ 27）
  // 單筆可以直接填券商成交單上的實收手續費、交易稅（feeFix／taxFix）；沒填就照費率算
  const fix = (v) => (v === undefined || v === null || v === "" ? null : (num(v) >= 0 ? num(v) : null));
  const feeFix = fix(t.feeFix), taxFix = fix(t.taxFix);
  const fee = feeFix !== null ? feeFix : Math.max(fees.min, floor(amount * fees.rate * fees.disc));
  const taxRate = t.type === "ETF" ? fees.taxEtf : t.type === "當沖" ? fees.taxDay : fees.taxStock;
  const tax = t.side === "賣出" ? (taxFix !== null ? taxFix : floor(amount * taxRate)) : 0;
  const net = t.side === "買進" ? -(amount + fee) : amount - fee - tax;
  return { amount, fee, tax, net };
}
/* 持股彙總（平均成本法）：代號照字面比對，006208 和 6208 是不同檔 */
function holdings(trades, fees, prices = {}, divs = []) {
  const map = new Map();
  for (const t of trades) {
    const c = tradeCalc(t, fees); if (!c) continue;
    const code = String(t.code || "").trim(); if (!code) continue;
    if (!map.has(code)) map.set(code, { code, name: t.name || "", buyQty: 0, buyCost: 0, sellQty: 0, sellNet: 0 });
    const h = map.get(code); if (!h.name && t.name) h.name = t.name;
    h.type = t.type;   // 預估賣出稅率用最後一筆的類型（股票／ETF／當沖）
    if (t.side === "買進") { h.buyQty += num(t.qty); h.buyCost += -c.net; } else { h.sellQty += num(t.qty); h.sellNet += c.net; }
  }
  // 股息：現金股利是直接收到的錢；股票股利（配股）多出股數、成本不變，所以平均成本會變低
  for (const d of divs) {
    const code = String(d.code || "").trim(); if (!code) continue;
    if (!map.has(code)) map.set(code, { code, name: d.name || "", buyQty: 0, buyCost: 0, sellQty: 0, sellNet: 0 });
    const h = map.get(code); h.divCash = (h.divCash || 0) + (num(d.cash) > 0 ? num(d.cash) : 0); h.divShares = (h.divShares || 0) + (num(d.shares) > 0 ? Math.floor(num(d.shares)) : 0);
  }
  return [...map.values()].map((h) => {
    h.divCash = h.divCash || 0; h.divShares = h.divShares || 0;
    const avg = h.buyQty + h.divShares ? h.buyCost / (h.buyQty + h.divShares) : 0;
    const qty = h.buyQty + h.divShares - h.sellQty;
    const realized = h.sellNet - avg * h.sellQty;
    const cost = avg * Math.max(qty, 0);
    const p = num(prices[h.code]);
    const mv = p > 0 ? p * Math.max(qty, 0) : null;
    const unreal = mv === null ? null : mv - cost;
    const ret = unreal === null || !cost ? null : unreal / cost;
    // 假設現在就全部賣掉：再扣掉賣出的手續費和證交稅（跟多數券商 App 的「預估損益」同算法）
    const est = mv !== null && qty > 0 ? tradeCalc({ side: "賣出", type: h.type, qty, price: p }, fees) : null;
    const sellCost = est ? est.fee + est.tax : null;
    const unrealNet = sellCost === null ? null : mv - sellCost - cost;
    const retNet = unrealNet === null || !cost ? null : unrealNet / cost;
    const unrealDiv = unreal === null ? null : unreal + h.divCash;          // 含息：價差加上領到的現金股利
    const retDiv = unrealDiv === null || !cost ? null : unrealDiv / cost;
    const warn = qty < 0 ? "賣出比買進多" : "";
    return Object.assign(h, { avg, qty, realized, cost, price: p > 0 ? p : null, mv, unreal, ret, sellCost, unrealNet, retNet, unrealDiv, retDiv, warn });
  });
}

/* ---------- 萬用清單 ---------- */
/* 到期還剩幾天（負數＝逾期）；沒到期日、日期錯、已完成回 null */
function daysLeft(item, today) {
  if (!item || item.state === "完成" || !isDate(item.due) || !isDate(today)) return null;
  return dayNum(item.due) - dayNum(today);
}
function todoStats(todos, today) {
  const s = { todo: 0, doing: 0, done: 0, paused: 0, open: 0, overdue: 0, soon: 0 };
  for (const t of todos) {
    if (t.state === "完成") s.done++; else { s.open++; if (t.state === "進行中") s.doing++; else if (t.state === "暫停") s.paused++; else s.todo++; }
    const d = daysLeft(t, today);
    if (d !== null) { if (d < 0) s.overdue++; else if (d <= 3) s.soon++; }
  }
  return s;
}

/* ---------- 資料分析 ---------- */
/* 貼上的表格（Excel 複製來的是 Tab 分隔，CSV 是逗號）；第一列是欄名 */
function parseTable(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
  if (!lines.length) return { headers: [], rows: [] };
  const sep = lines[0].includes("\t") ? "\t" : lines[0].includes(",") ? "," : /\s{2,}|\s/.test(lines[0].trim()) ? /\s+/ : "\t";
  const csv = (l) => {   // 逗號分隔，支援 "台北, 大安"、"1,234" 這種有引號的欄位
    const out = []; let cur = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
    }
    out.push(cur); return out;
  };
  const split = (l) => (sep instanceof RegExp ? l.trim().split(sep) : sep === "," ? csv(l) : l.split(sep)).map((c) => c.trim());
  const headers = split(lines[0]).map((h, i) => h || `欄${i + 1}`);
  const rows = lines.slice(1).map(split).map((r) => headers.map((_, i) => (r[i] === undefined ? "" : r[i])));
  return { headers, rows };
}
const NUM_RE = /^[-+]?(\d{1,3}(,\d{3})+|\d*)(\.\d+)?([eE][-+]?\d+)?$/;
const isNum = (s) => { const t = String(s).trim(); return t !== "" && t !== "-" && t !== "+" && t !== "." && NUM_RE.test(t) && isFinite(num(t)); };
/* 一半以上是數字的欄才算數字欄 */
function numericCols(tbl) {
  return tbl.headers.map((_, i) => i).filter((i) => {
    const vals = tbl.rows.map((r) => r[i]).filter((v) => v !== "");
    return vals.length > 0 && vals.filter(isNum).length / vals.length >= 0.5;
  });
}
const colNums = (tbl, i) => tbl.rows.map((r) => r[i]).filter(isNum).map(num);
/* 四分位數：和 Excel QUARTILE、pandas quantile 一樣的線性內插 */
function quantile(sorted, p) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
function describe(nums) {
  const n = nums.length;
  if (!n) return { count: 0 };
  const s = nums.slice().sort((a, b) => a - b), sum = nums.reduce((a, b) => a + b, 0), mean = sum / n;
  const v = n > 1 ? nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : null;
  // 眾數：出現最多次、而且至少 2 次；多個時取最先出現的（和 Excel MODE 一樣）
  const cnt = new Map(); for (const x of nums) cnt.set(x, (cnt.get(x) || 0) + 1);
  const best = Math.max(...cnt.values()), mode = best >= 2 ? nums.find((x) => cnt.get(x) === best) : null;
  return { count: n, mean, median: quantile(s, 0.5), mode, std: v === null ? null : Math.sqrt(v), var: v,
           min: s[0], q1: quantile(s, 0.25), q3: quantile(s, 0.75), max: s[n - 1], range: s[n - 1] - s[0], sum };
}
/* 相關係數：只用兩欄都有數字的列 */
function correl(tbl, i, j) {
  const pairs = tbl.rows.filter((r) => isNum(r[i]) && isNum(r[j])).map((r) => [num(r[i]), num(r[j])]);
  const n = pairs.length; if (n < 2) return null;
  const mx = pairs.reduce((a, p) => a + p[0], 0) / n, my = pairs.reduce((a, p) => a + p[1], 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
/* 次數分配：最小到最大切成 bins 組，最後一組包含最大值 */
function histogram(nums, bins = 10) {
  if (!nums.length) return [];
  const min = Math.min(...nums), max = Math.max(...nums), w = (max - min) / bins;
  const out = Array.from({ length: bins }, (_, k) => ({ lo: min + k * w, hi: min + (k + 1) * w, count: 0 }));
  for (const x of nums) { let k = w ? Math.floor((x - min) / w) : bins - 1; if (k >= bins) k = bins - 1; out[k].count++; }
  return out;
}
/* 分組彙總（像 pandas groupby）：組別照第一次出現的順序 */
function groupBy(tbl, gi, vi) {
  const map = new Map();
  for (const r of tbl.rows) {
    const g = r[gi] === "" ? "（空白）" : r[gi];
    if (!map.has(g)) map.set(g, []);
    if (isNum(r[vi])) map.get(g).push(num(r[vi]));
  }
  return [...map].map(([group, xs]) => ({ group, count: xs.length, mean: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null,
    min: xs.length ? Math.min(...xs) : null, max: xs.length ? Math.max(...xs) : null, sum: xs.reduce((a, b) => a + b, 0) }));
}

/* ---------- 備份碼：把全部資料搬到另一台裝置 ---------- */
function exportCode(d) { return JSON.stringify(Object.assign({}, d, { app: "taco-sheets" })); }
function importCode(text) {
  let d; try { d = JSON.parse(String(text || "").trim()); } catch (e) { return null; }
  if (!d || d.app !== "taco-sheets") return null;
  return normalize(d);
}

/* ---------- 雲端同步：這台和雲端，哪一份比較新 ---------- */
const countRecords = (d) => (d ? ["budget", "trades", "divs", "todos"].reduce((n, k) => n + (Array.isArray(d[k]) ? d[k].length : 0), 0) + (d.table ? 1 : 0) : 0);
/* 回傳 "push"（這台上傳）、"pull"（拿雲端的）、"same"（一樣，不用動）。
   新裝置（這台沒資料）一律拿雲端的，免得空資料蓋掉雲端。 */
function syncPick(local, cloud) {
  const lt = (local && Number(local.updatedAt)) || 0, ct = (cloud && Number(cloud.updatedAt)) || 0;
  if (!cloud) return countRecords(local) || lt ? "push" : "same";
  if (!countRecords(local) && countRecords(cloud)) return "pull";
  if (ct > lt) return "pull";
  if (lt > ct) return "push";
  return "same";
}

if (typeof module !== "undefined") module.exports = { DEFAULTS, TODO_STATES, PRIORITIES, newData, normalize, todayStr, isDate, budgetMonthly, budgetByCategory,
  OTHER_CAT, homeSummary, budgetCatByMonth, budgetCompare, budgetTable,
  tradeCalc, holdings, daysLeft, todoStats, parseTable, numericCols, colNums, quantile, describe, correl, histogram, groupBy, exportCode, importCode, countRecords, syncPick };
