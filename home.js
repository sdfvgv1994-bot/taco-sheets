/* 積木：首頁（這個月的狀況）。只讀記帳／股票／清單資料，不改任何資料。
   算法在 core.js 的 homeSummary；GitHub 卡片在 github.js。用到的 D、ui、fmt、esc 來自 app.js。 */
"use strict";
function vHome() {
  const t = today(), m = +t.slice(5, 7);
  const S = homeSummary(D.budget, t, D.settings.expense);
  const H = holdings(D.trades, D.settings.fees, D.prices, D.divs);
  const real = H.reduce((a, h) => a + h.realized, 0);
  const s = todoStats(D.todos, t);
  const max = Math.max(1, ...S.top.map((r) => r.amount));
  const money$ = (n) => `${Math.round(n) < 0 ? "−" : ""}$${fmt(Math.abs(n))}`;
  const compare = !S.prevSame ? "上月同期沒有支出紀錄，無法比較"
    : Math.round(S.diff) === 0 ? "支出和上月同期一樣"
    : `支出比上月同期${S.diff > 0 ? "多" : "少"} ${money$(Math.abs(S.diff))}`;
  const day = (d) => (d === t ? "今天" : dayNum(t) - dayNum(d) === 1 ? "昨天" : d.slice(0, 4) === t.slice(0, 4) ? `${+d.slice(5, 7)}/${+d.slice(8)}` : d);
  const week = "日一二三四五六"[new Date(Date.parse(t + "T00:00:00Z")).getUTCDay()];
  return `<div class="home">
  <p class="note" style="margin:0">${m} 月 ${+t.slice(8)} 日 週${week}</p>
  <h2 style="margin:0">這個月的狀況</h2>
  <section class="card">
    <small class="lbl">${m} 月結餘</small>
    <div class="big ${Math.round(S.net) < 0 ? "neg" : ""}">${money$(S.net)}</div>
    <div class="stats"><div><small>收入</small><strong class="pos">${money$(S.income)}</strong></div>
      <div><small>支出</small><strong class="neg">${money$(S.expense)}</strong></div></div>
    <p class="note">${compare}</p>
  </section>
  <a class="cta" id="quickAdd" href="#budget">＋ 記一筆</a>
  <section class="card"><h3>錢花去哪（前三名）</h3>
    ${S.top.length ? `<div class="bars">${S.top.map((r) => `<div class="bar"><span>${esc(r.cat)}</span><div class="track"><div class="fill" style="width:${(r.amount / max) * 100}%"></div></div><span class="v">${money$(r.amount)}</span></div>`).join("")}</div>`
      : `<div class="empty">這個月還沒有支出</div>`}
  </section>
  <section class="card"><h3>最近紀錄</h3>
    ${S.recent.length ? S.recent.map((e) => `<div class="rec"><div><div>${esc(e.item || e.cat || "（沒寫項目）")}</div><small>${day(e.date)}・${esc(e.cat || OTHER_CAT)}</small></div>
      <strong class="${e.kind === "收入" ? "pos" : "neg"}">${e.kind === "收入" ? "+" : "−"}$${fmt(money(e.amount))}</strong></div>`).join("")
      : `<div class="empty">到今天還沒有紀錄，按上面的「記一筆」開始</div>`}
  </section>
  <div class="duo">
    <a class="card" href="#stock"><small class="lbl">股票已實現損益</small><strong class="${sign(real)}">${money$(real)}</strong></a>
    <a class="card" href="#todo"><small class="lbl">清單未完成</small><strong>${s.open} 項</strong>${s.overdue ? `<small class="neg">逾期 ${s.overdue} 項</small>` : ""}</a>
  </div>
  <section class="card" id="ghCard"></section>
  <p class="note">資料存在這台裝置；到「⚙️ 設定」登入 Google 帳號，雲端也會同步一份。股票頁只做計算，不是投資建議。</p>
</div>`;
}
function bindHome() {
  // 「記一筆」：跳到記帳頁時，切回這個月、預設支出
  $("quickAdd").onclick = () => { ui.year = +today().slice(0, 4); ui.month = +today().slice(5, 7); ui.kind = "支出"; };
  GitHubBlock.paint();
  GitHubBlock.refresh();
}
