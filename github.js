/* 積木：首頁的 GitHub 專案卡片。只讀公開資料、不用任何金鑰（私人倉庫看不到）。
   結果另外暫存在 taco-sheets-github，不放進記帳資料、也不上傳雲端。 */
"use strict";
const GH_USER = "sdfvgv1994-bot";

/* GitHub 回來的資料整理成卡片清單：有開著的 PR 排前面，再來照最近更新。prs 為 null 代表 PR 數查不到 */
function ghSummary(repos, issues) {
  const count = new Map();
  for (const i of issues || []) {
    const name = String((i && i.repository_url) || "").split("/").pop();
    count.set(name, (count.get(name) || 0) + 1);
  }
  return (Array.isArray(repos) ? repos : []).filter((r) => r && r.name && !r.archived && !r.fork)
    .map((r) => ({ name: String(r.name), pushed: String(r.pushed_at || ""), prs: issues ? count.get(r.name) || 0 : null }))
    .sort((a, b) => (b.prs || 0) - (a.prs || 0) || b.pushed.localeCompare(a.pushed));
}

const GitHubBlock = (() => {
  const KEY_GH = "taco-sheets-github", FRESH = 10 * 60 * 1000, RETRY = 60 * 1000;
  let data, busy = false, err = "", tried = 0, all = false;
  function cached() {
    if (data !== undefined) return data;
    data = null;
    try { const c = JSON.parse(localStorage.getItem(KEY_GH)); if (c && Array.isArray(c.list)) data = c; } catch (e) { /* 沒暫存 */ }
    return data;
  }
  async function get(url) {
    const res = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? "GitHub 暫時限制查詢次數，晚點再試" : `GitHub 回應 ${res.status}`);
    return res.json();
  }
  async function refresh(force) {
    const c = cached(), now = Date.now();
    if (busy || (!force && ((c && now - c.at < FRESH) || now - tried < RETRY))) return;
    busy = true; tried = now; err = ""; paint();
    try {
      const [repos, prs] = await Promise.all([
        get(`https://api.github.com/users/${GH_USER}/repos?per_page=100&sort=pushed`),
        get(`https://api.github.com/search/issues?q=is:pr+is:open+user:${GH_USER}&per_page=100`).catch(() => null),
      ]);
      data = { at: now, list: ghSummary(repos, prs && prs.items) };
      try { localStorage.setItem(KEY_GH, JSON.stringify(data)); } catch (e) { /* 存不下就只留在畫面上 */ }
    } catch (e) { err = e instanceof TypeError ? "連不到 GitHub（沒網路？）" : e instanceof SyntaxError ? "GitHub 回應看不懂（網路要先登入？）" : e.message; }
    busy = false; paint();
  }
  function paint() {
    const el = $("ghCard"); if (!el) return;
    const c = cached(), list = c ? c.list : [];
    const day = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${d.getMonth() + 1}/${d.getDate()} 更新`; };
    const when = c ? `查詢時間 ${new Date(c.at).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : "";
    const status = busy ? "更新中…" : [err, when].filter(Boolean).join("・");
    el.innerHTML = `<div class="row" style="justify-content:space-between"><h3 style="margin:0">GitHub 專案</h3><button class="sm" id="ghRefresh"${busy ? " disabled" : ""}>重新整理</button></div>
      <p class="note" role="status">${esc(status)}</p>
      ${(all ? list : list.slice(0, 4)).map((r) => `<a class="rec" href="https://github.com/${GH_USER}/${encodeURIComponent(r.name)}${r.prs ? "/pulls" : ""}" target="_blank" rel="noopener">
        <div><div>${esc(r.name)}</div><small>${day(r.pushed)}</small></div>
        ${r.prs ? `<span class="badge hi">${r.prs} 個 PR 開著</span>` : `<span class="badge">${r.prs === null ? "PR 數查不到" : "沒有開著的 PR"}</span>`}</a>`).join("")}
      ${c && !list.length ? `<div class="empty">目前沒有公開倉庫</div>` : ""}
      ${list.length > 4 ? `<button class="sm" id="ghAll" style="margin-top:8px">${all ? "收合" : `看全部 ${list.length} 個`}</button>` : ""}
      <p class="note">只顯示公開倉庫。</p>`;
    $("ghRefresh").onclick = () => refresh(true);
    if ($("ghAll")) $("ghAll").onclick = () => { all = !all; paint(); };
  }
  return { refresh, paint };
})();

if (typeof module !== "undefined") module.exports = { ghSummary };
