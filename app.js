"use strict";
const $ = (s, el = document) => el.querySelector(s);
const state = { data: null, tab: "today", sort: { k: "str", asc: false }, mkt: ["#us", "#crypto", "#crypto4h"].includes(location.hash) ? location.hash.slice(1) : "tw", bound: false };
const compact = (x) => (x == null ? "—" : Number(x).toLocaleString("zh-TW", { notation: "compact", maximumFractionDigits: 2 }));
const MKT = {
  tw: { base: "data/", unit: "檔", volHead: "成交量(張)", volLabel: "成交量 ≥", volUnit: "張", volDefault: 3000, volScale: 1000,
    volOf: (s) => s.volume, volShow: (s) => Math.round(s.volume / 1000).toLocaleString("zh-TW"), dateNote: "", filters: true, markets: ["上市", "上櫃"], sched: { h: 8, m: 0, days: [1, 2, 3, 4, 5] },
    label: (s) => s.code, tv: (s) => (s.market === "上櫃" ? "TPEX:" : "TWSE:") + s.code },
  us: { base: "data/us/", unit: "檔", volHead: "成交額(USD)", volLabel: "成交額 ≥", volUnit: "百萬美元", volDefault: 10, volScale: 1e6,
    volOf: (s) => s.quote_vol || 0, volShow: (s) => compact(s.quote_vol), dateNote: "（美東收盤）", filters: true, markets: ["個股", "ETF"], sched: { h: 22, m: 23, days: [1, 2, 3, 4, 5] },
    label: (s) => s.code, tv: (s) => s.tv || s.code },
  crypto: { base: "data/crypto/", unit: "個", volHead: "成交額(USDT)", volLabel: "成交額 ≥", volUnit: "萬 USDT", volDefault: 100, volScale: 10000,
    volOf: (s) => s.quote_vol || 0, volShow: (s) => compact(s.quote_vol), dateNote: "（UTC 收盤＝台北 08:00）", filters: false, markets: [], sched: { h: 0, m: 13, days: [0, 1, 2, 3, 4, 5, 6] },
    label: (s) => s.code.replace(/_USDT$/, ""), tv: (s) => "GATEIO:" + s.code.replace("_", "") + ".P" },
  // 4小時K：同一套 V8.6 邏輯；時間為台北時間的K棒開始時間（08:00 那根＝08:00～12:00）
  crypto4h: { base: "data/crypto4h/", unit: "個", volHead: "4H成交額(USDT)", volLabel: "4H成交額 ≥", volUnit: "萬 USDT", volDefault: 20, volScale: 10000,
    volOf: (s) => s.quote_vol || 0, volShow: (s) => compact(s.quote_vol), dateNote: "（4小時K開始時間，台北）", filters: false, markets: [],
    sched: { h: [0, 4, 8, 12, 16, 20], m: 23, days: [0, 1, 2, 3, 4, 5, 6] }, tvInterval: "240",
    label: (s) => s.code.replace(/_USDT$/, ""), tv: (s) => "GATEIO:" + s.code.replace("_", "") + ".P" },
};
const M = () => MKT[state.mkt];

// 資料過期警示：依自動掃描排程（UTC 時間，同 daily-scan.yml）推算「最近一次應該完成的更新」，
// 排程時間過後 3 小時網站仍是更早的資料就提醒；週末本來就不排程，不會誤報。
const STALE_GRACE_H = 3;
const fmtTPE = (t) => new Date(t + 8 * 3600000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");
function lastDue(sched, now) {
  const hours = (Array.isArray(sched.h) ? sched.h : [sched.h]).slice().sort((a, b) => b - a);
  for (let k = 0; k < 8; k++) {
    const d = new Date(now - k * 86400000);
    for (const h of hours) {
      const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, sched.m);
      if (sched.days.includes(new Date(t).getUTCDay()) && t + STALE_GRACE_H * 3600000 <= now) return t;
    }
  }
  return null;
}
// 圖表時間：日K用 "YYYY-MM-DD"；4小時K "YYYY-MM-DD HH:MM"（台北）轉成時間戳，當成 UTC 顯示即為台北鐘點
const toT = (s) => (s.length > 10 ? Date.parse(s.replace(" ", "T") + ":00Z") / 1000 : s);
function staleCheck(d, m) {
  const el = $("#stale");
  const gen = Date.parse(String(d.generated).replace(" ", "T") + ":00+08:00");
  const due = lastDue(m.sched, Date.now());
  // 容許 30 分鐘誤差（排程可能提早或延後啟動）
  el.classList.remove("intra");
  if (!isFinite(gen) || due == null || gen >= due - 30 * 60000) {
    if (d.intraday) {
      el.innerHTML = `⏱ <b>盤中資料</b>（產生於 ${esc(d.generated)}）：今天的K棒尚未收盤，訊號與區域到收盤前都可能變動；台北 16:00 收盤後會更新為正式結果。`;
      el.classList.add("intra"); el.hidden = false;
    } else el.hidden = true;
    return;
  }
  const hours = (Date.now() - gen) / 3600000;
  const age = hours >= 48 ? `${Math.floor(hours / 24)} 天` : `${Math.floor(hours)} 小時`;
  el.innerHTML = `⚠ 資料可能過期：應在台北時間 <b>${fmtTPE(due)}</b> 更新，但網站上的資料停在 ${esc(d.generated)}（已 ${age}）。自動掃描可能失敗，請到 GitHub Actions 查看執行紀錄。`;
  el.hidden = false;
}
const tvUrl = (s) => "https://www.tradingview.com/chart/?symbol=" + encodeURIComponent(M().tv(s)) + (M().tvInterval ? "&interval=" + M().tvInterval : "");
const tvLink = (s) => `<a class="tv" href="${tvUrl(s)}" target="_blank" rel="noopener" title="在 TradingView 開啟 ${esc(M().tv(s))}">TV</a>`;
let shown = [];

function tvList() { return shown.map(({ s }) => M().tv(s)); }
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 2600);
}
function exportTV() {
  const list = tvList();
  if (!list.length) { toast("目前清單是空的"); return; }
  const name = `stocks_${state.mkt}_${state.tab}_${String(state.data.data_date).replace(/[ :]/g, "")}`;   // 檔名用英文，避免部分瀏覽器改成 download
  const blob = new Blob([list.join(",")], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name + ".txt";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`已下載 ${list.length} 檔，到 TradingView 自選清單選單 →「匯入清單」`);
}
async function copyTV() {
  const list = tvList();
  if (!list.length) { toast("目前清單是空的"); return; }
  try { await navigator.clipboard.writeText(list.join(",")); toast(`已複製 ${list.length} 個代號`); }
  catch (e) { toast("瀏覽器不允許複製，請改用下載"); }
}
const DIR = { 1: "▲多", "-1": "▼空" };

const fmt = (x, d = 2) => (x == null ? "—" : Number(x).toLocaleString("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d }));
const fmtP = (x) => (x == null ? "—" : Number(x).toLocaleString("zh-TW", { maximumFractionDigits: 8 }));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function load() {
  const m = M();
  closeDrawer();
  document.querySelectorAll("#mkts button").forEach((b) => b.classList.toggle("on", b.dataset.m === state.mkt));
  $("#industry").hidden = !m.filters;
  $("#market").hidden = m.markets.length < 2;
  $("#market").innerHTML = '<option value="">全部市場</option>' + m.markets.map((x) => `<option>${x}</option>`).join("");
  $("#industry").value = "";
  $("#industry").innerHTML = '<option value="">全部產業</option>';
  $("#vol-label").textContent = m.volLabel;
  $("#vol-unit").textContent = m.volUnit;
  $("#vol-head").textContent = m.volHead;
  let v = null;
  try { v = localStorage.getItem("minvol-" + state.mkt); } catch (e) {}
  $("#minvol").value = v ?? m.volDefault;
  for (const id of ["pmin", "pmax"]) { let x = null; try { x = localStorage.getItem(id + "-" + state.mkt); } catch (e) {} $("#" + id).value = x ?? ""; }
  if (!state.bound) { bind(); state.bound = true; }
  state.data = { stocks: [] };
  $("#stale").hidden = true;
  $("#meta").textContent = "載入中…";
  const r = await fetch(m.base + "results.json", { cache: "no-store" }).catch(() => null);
  if (!r || !r.ok) { $("#meta").textContent = "尚無掃描結果，等下一次自動掃描完成後就會出現"; render(); return; }
  state.data = await r.json();
  const d = state.data;
  for (const s of d.stocks) s.signals = s.signals.filter((x) => x.kind !== "REV-S");
  $("#meta").textContent = `資料日期 ${d.data_date}${m.dateNote}｜掃描 ${d.universe} ${m.unit}｜產生於 ${d.generated}`;
  staleCheck(d, m);
  const inds = [...new Set(d.stocks.map((s) => s.industry).filter(Boolean))].sort();
  $("#industry").insertAdjacentHTML("beforeend", inds.map((i) => `<option>${esc(i)}</option>`).join(""));
  const recentBtn = $('[data-tab="recent"]');
  const h4 = String(d.data_date).length > 10;
  recentBtn.textContent = h4 ? `近 ${d.recent_bars} 根訊號` : `近 ${d.recent_bars} 日訊號`;
  $('[data-tab="today"]').textContent = h4 ? "最新K訊號" : "今日訊號";
  $('[data-tab="nearflip"]').textContent = `接近 FLIP 區（≤${d.near_atr} ATR）`;
  render();
}

function sigOk(s, f) {
  return f.kinds.has(s.kind) && (f.dir === 0 || s.dir === f.dir) && (!f.cfonly || s.cf.length > 0) && (!f.maonly || s.ma);
}

function filters() {
  return {
    q: $("#q").value.trim().toLowerCase(),
    dir: Number($("#dir").value),
    market: $("#market").value,
    industry: $("#industry").value,
    kinds: new Set([...document.querySelectorAll("#kinds input:checked")].map((x) => x.value)),
    cfonly: $("#cfonly").checked,
    maonly: $("#maonly").checked,
    minvol: Math.max(0, Number($("#minvol").value) || 0) * M().volScale,
    pmin: $("#pmin").value === "" ? null : Number($("#pmin").value),
    pmax: $("#pmax").value === "" ? null : Number($("#pmax").value),
  };
}

function rowsFor(tab, f) {
  const out = [];
  for (const s of state.data.stocks) {
    if (f.q && !(s.code.toLowerCase().includes(f.q) || s.name.toLowerCase().includes(f.q))) continue;
    if (f.market && s.market !== f.market) continue;
    if (f.industry && s.industry !== f.industry) continue;
    if (M().volOf(s) < f.minvol) continue;
    if (f.pmin != null && !(s.close >= f.pmin)) continue;
    if (f.pmax != null && !(s.close <= f.pmax)) continue;
    let sigs = [], zones = [];
    if (tab === "today" || tab === "recent") {
      sigs = s.signals.filter((x) => (tab === "recent" || x.ago === 0) && sigOk(x, f));
      if (!sigs.length) continue;
      zones = s.in_flip;
    } else {
      const src = tab === "inflip" ? s.in_flip : tab === "nearflip" ? s.near_flip : s.in_prime;
      zones = src.filter((z) => (f.dir === 0 || z.dir === f.dir) && (!f.maonly || z.ma.length));
      if (!zones.length) continue;
      sigs = s.signals.filter((x) => f.kinds.has(x.kind));
    }
    // 訊號強度：PRIME 優先，再比 Q、I（取清單中最強的一個訊號）
    let best = null, str = -1;
    for (const x of sigs) {
      const v = (x.kind === "PRIME" ? 1000 : x.kind === "E" ? 500 : x.kind === "P" ? 300 : 0) + (x.q || 0) * 10 + (x.i || 0);
      if (v > str) { str = v; best = x; }
    }
    // 區域分頁沒有訊號時，改用今日在區域方向上的 Q／I（排在有訊號的後面）
    if (!best && zones.length) {
      const d = zones[0].dir, q = d === 1 ? s.q_long : s.q_short, i = d === 1 ? s.i_long : s.i_short;
      if (q != null) { best = { q, i, kind: "NOW" }; str = q * 10 + (i || 0) - 500; }
    }
    out.push({ s, sigs, zones, str, best });
  }
  const { k, asc } = state.sort;
  out.sort((a, b) => {
    const val = (r) => (k === "str" ? r.str : k === "volume" ? M().volOf(r.s) : r.s[k]);
    const x = val(a), y = val(b);
    const c = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "zh-Hant");
    if (c) return asc ? c : -c;
    return b.str - a.str || a.s.code.localeCompare(b.s.code);   // 同值時：強度高者在前
  });
  return out;
}

function badge(x) {
  const cls = `${x.dir === 1 ? "l" : "s"} ${x.kind}${x.ago ? " old" : ""}`;
  const extra = [x.kind === "PRIME" && x.delayed ? `延${x.delayed}` : "", x.ago ? `${x.ago}日前` : ""].filter(Boolean).join(" ");
  const tip = `${x.date} ${x.kind} ${DIR[x.dir]}${x.q ? `｜Q ${x.q}｜I ${x.i}` : ""}${x.sl != null ? `｜SL ${x.sl}` : ""}${x.cf.length ? "｜" + x.cf.join("、") : ""}${x.ma ? "｜MA " + x.ma : ""}`;
  return `<span class="badge ${cls}" title="${esc(tip)}">${x.kind} ${x.dir === 1 ? "▲" : "▼"}${extra ? `<small>${extra}</small>` : ""}</span>`;
}

function zoneCell(z) {
  if (!z) return "";
  const dist = z.inside ? "區內" : `距 ${fmt(z.dist_atr)} ATR`;
  return `<span class="zone"><span class="${z.dir === 1 ? "up" : "dn"}">${z.dir === 1 ? "支撐" : "壓力"}</span> <span class="r">${fmtP(z.bottom)}～${fmtP(z.top)}</span> <span class="sub">${dist}・翻${z.flips}</span></span>`;
}

function render() {
  const f = filters();
  const tab = state.tab;
  // 分頁數量
  for (const b of document.querySelectorAll("#tabs button")) {
    const n = rowsFor(b.dataset.tab, f).length;
    b.querySelector(".n")?.remove();
    b.insertAdjacentHTML("beforeend", `<span class="n">${n}</span>`);
  }
  const rows = rowsFor(tab, f);
  shown = rows;
  $("#count").textContent = `${rows.length} ${M().unit}`;
  summary(tab, rows);
  $("#empty").hidden = rows.length > 0;
  document.querySelectorAll("th[data-k]").forEach((th) => {
    th.classList.toggle("sorted", th.dataset.k === state.sort.k);
    th.classList.toggle("asc", th.dataset.k === state.sort.k && state.sort.asc);
  });
  $("#tbl tbody").innerHTML = rows.map(({ s, sigs, zones, best }) => {
    const z = zones[0] || s.in_flip[0] || s.near_flip[0];
    const cf = [...new Set(sigs.flatMap((x) => x.cf))].map((t) => `<span class="tag${t.startsWith("FLIP") ? " flip" : ""}">${esc(t.replace("共振", ""))}</span>`).join("");
    const ma = [...new Set([...(z ? z.ma : []), ...sigs.map((x) => x.ma).filter(Boolean)])];
    const str = best && best.q ? `<span class="str${best.kind === "PRIME" ? " p" : best.kind === "NOW" ? " now" : ""}" title="${best.kind === "NOW" ? "今日區域方向的 Q／I（無訊號）" : best.kind + " 訊號的 Q／I"}">Q${best.q}<i>｜</i>I${best.i}</span>` : '<span class="sub">—</span>';
    return `<tr data-code="${s.code}">
      <td class="code">${esc(M().label(s))} ${tvLink(s)}</td>
      <td class="nm">${esc(s.name)}<span class="sub">${esc(s.market)}</span></td>
      <td class="ind">${esc(s.industry)}</td>
      <td class="n px" data-l="收盤">${fmtP(s.close)}</td>
      <td class="n chg ${s.chg > 0 ? "up" : s.chg < 0 ? "dn" : ""}">${s.chg > 0 ? "+" : ""}${fmt(s.chg)}%</td>
      <td class="n vol" data-l="${esc(M().volHead.replace(/\(.*\)/, ""))}">${M().volShow(s)}</td>
      <td class="n vr" data-l="量比">${fmt(s.vol_ratio)}</td>
      <td class="n st" data-l="強度">${str}</td>
      <td class="sig">${sigs.map(badge).join("") || '<span class="sub">—</span>'}</td>
      <td class="zn">${zoneCell(z)}${zones.length > 1 ? `<span class="sub">+${zones.length - 1}</span>` : ""}</td>
      <td class="cf">${cf}${ma.length ? `<span class="tag ma">MA ${esc(ma.join(" "))}</span>` : ""}</td>
    </tr>`;
  }).join("");
}

// 首屏：結論標題＋各訊號種類的多空分布長條
const TAB_NAME = { today: "今日", recent: "近期", inflip: "位於 FLIP 區", nearflip: "接近 FLIP 區", inprime: "位於 PRIME 區" };
function summary(tab, rows) {
  const u = M().unit, h4 = String(state.data.data_date || "").length > 10;
  const dirOf = (r) => (r.sigs[0] ? r.sigs[0].dir : r.zones[0] ? r.zones[0].dir : 0);
  const L = rows.filter((r) => dirOf(r) === 1).length, S = rows.filter((r) => dirOf(r) === -1).length;
  const name = tab === "today" && h4 ? "最新K" : TAB_NAME[tab];
  const lead = !rows.length ? `${name}沒有符合條件的${u === "檔" ? "個股" : "標的"}` :
    `${name} ${rows.length} ${u}，${L === S ? "多空各半" : L > S ? `<span class="up">多方 ${L}</span> 較多` : `<span class="dn">空方 ${S}</span> 較多`}`;
  $("#headline").innerHTML = lead;
  const kinds = ["PRIME", "E", "P", "EARLY"], nm = { PRIME: "PRIME", E: "E 極值", P: "P 順勢", EARLY: "EARLY" };
  const cnt = kinds.map((k) => {
    let l = 0, s = 0;
    for (const r of rows) for (const x of r.sigs) if (x.kind === k) x.dir === 1 ? l++ : s++;
    return { k, l, s };
  });
  const max = Math.max(1, ...cnt.map((c) => c.l + c.s));
  $("#tiles").innerHTML = cnt.map((c) => `<div class="row"><span class="k">${nm[c.k]}</span>
    <span class="bar"><i class="l" style="width:${(c.l / max) * 100}%"></i><i class="s" style="width:${(c.s / max) * 100}%"></i></span>
    <span class="v"><b>${c.l}</b>／<b>${c.s}</b></span></div>`).join("") +
    `<div class="cap"><span>做多訊號</span><span>做空訊號</span></div>`;
}

function bind() {
  $("#tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    state.tab = b.dataset.tab;
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
    render();
  });
  $("#minvol").addEventListener("input", () => { try { localStorage.setItem("minvol-" + state.mkt, $("#minvol").value); } catch (e) {} });
  for (const id of ["pmin", "pmax"]) $("#" + id).addEventListener("input", () => { try { localStorage.setItem(id + "-" + state.mkt, $("#" + id).value); } catch (e) {} render(); });
  $("#mkts").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b || b.dataset.m === state.mkt) return;
    state.mkt = b.dataset.m;
    history.replaceState(null, "", state.mkt === "tw" ? location.pathname : "#" + state.mkt);
    load();
  });
  ["#q", "#dir", "#market", "#industry", "#cfonly", "#maonly", "#minvol"].forEach((s) => $(s).addEventListener("input", render));
  $("#kinds").addEventListener("change", render);
  document.querySelectorAll("th[data-k]").forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.k;
    state.sort = { k, asc: state.sort.k === k ? !state.sort.asc : true };
    render();
  }));
  $("#tbl tbody").addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    const tr = e.target.closest("tr"); if (tr) openStock(tr.dataset.code);
  });
  $("#d-close").addEventListener("click", closeDrawer);
  $("#tv-export").addEventListener("click", exportTV);
  $("#tv-copy").addEventListener("click", copyTV);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
}

// ---------------------------------------------------------------- 個股圖
let chart = null, overlay = null;
const EMA_SET = [[20, "#ab47bc"], [50, "#ff9800"], [100, "#26a69a"], [200, "#f23645"], [240, "#2196f3"]];
const shardCache = {};
// 圖表配色跟著網頁的淺色／深色模式
function theme() {
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  return dark
    ? { bg: "#10191e", dim: "#9aa8b0", grid: "#1c2a31", rule: "#26343c", up: "#ff5a4f", dn: "#3fc47f", upRGB: "255,90,79", dnRGB: "63,196,127", upA: "rgba(255,90,79,.45)", dnA: "rgba(63,196,127,.42)", vw: "rgba(111,179,210,.75)" }
    : { bg: "#ffffff", dim: "#5d6870", grid: "#edf1f3", rule: "#d4dde2", up: "#d0100a", dn: "#0f7b45", upRGB: "208,16,10", dnRGB: "15,123,69", upA: "rgba(208,16,10,.35)", dnA: "rgba(15,123,69,.35)", vw: "rgba(46,111,142,.7)" };
}
function closeDrawer() { $("#drawer").hidden = true; if (chart) { chart.remove(); chart = null; } }

async function openStock(code) {
  const s = state.data.stocks.find((x) => x.code === code);
  const key = state.mkt + ":" + code[0];
  if (!shardCache[key]) {
    const r = await fetch(`${M().base}charts/${code[0]}.json`, { cache: "no-store" });
    if (!r.ok) return;
    shardCache[key] = await r.json();
  }
  const c = shardCache[key][code];
  if (!c || state.data.stocks.indexOf(s) < 0) return;
  c.signals = c.signals.filter((x) => x.kind !== "REV-S");
  $("#drawer").hidden = false;
  $("#d-title").innerHTML = `<b>${esc(M().label(s))} ${esc(s.name)}</b> ${tvLink(s)} <span class="sub">${esc(s.market)}${s.industry ? "・" + esc(s.industry) : ""}</span>
    <span style="margin-left:10px">${fmtP(s.close)}</span> <span class="${s.chg > 0 ? "up" : "dn"}">${s.chg > 0 ? "+" : ""}${fmt(s.chg)}%</span>`;
  if (chart) chart.remove();
  const el = $("#chart");
  el.innerHTML = "";
  const T = theme();
  chart = LightweightCharts.createChart(el, {
    autoSize: true,
    layout: { background: { color: T.bg }, textColor: T.dim, fontFamily: "Inter, system-ui, sans-serif" },
    grid: { vertLines: { color: T.grid }, horzLines: { color: T.grid } },
    rightPriceScale: { borderColor: T.rule },
    timeScale: { borderColor: T.rule, timeVisible: String(c.bars[0][0]).length > 10 },
    crosshair: { mode: 0 },
  });
  const candles = chart.addCandlestickSeries({
    upColor: T.up, downColor: T.dn, borderUpColor: T.up, borderDownColor: T.dn,
    wickUpColor: T.up, wickDownColor: T.dn,
    priceFormat: { type: "price", precision: c.prec ?? 2, minMove: 10 ** -(c.prec ?? 2) },
  });
  candles.setData(c.bars.map((b) => ({ time: toT(b[0]), open: b[1], high: b[2], low: b[3], close: b[4] })));
  candles.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.24 } });
  // 成交量（圖的下方 20%）
  const vol = chart.addHistogramSeries({ priceScaleId: "vol", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false });
  chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  vol.setData(c.bars.map((b) => ({ time: toT(b[0]), value: b[5] ?? 0, color: b[4] >= b[1] ? T.upA : T.dnA })));
  const line = (arr, color, lineWidth = 2, lineStyle = 0) => {
    const sr = chart.addLineSeries({ priceFormat: { type: "price", precision: c.prec ?? 2, minMove: 10 ** -(c.prec ?? 2) }, color, lineWidth, lineStyle, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    sr.setData(c.bars.map((b, k) => (arr[k] == null ? { time: toT(b[0]) } : { time: toT(b[0]), value: arr[k] })));
    return sr;
  };
  // EMA × 5（樣式同 TradingView「EMA × 5」：20 紫、50 橘、100 青、200 紅、240 藍）
  const emas = c.emas || { 20: c.ema20, 200: c.ema200 };   // 舊資料只有 EMA20／200
  const lines = EMA_SET.filter(([L]) => emas[L]).map(([L, color]) => ({ L, color, arr: emas[L], sr: line(emas[L], color) }));
  line(c.vwma20, T.vw, 1, 2);
  const lg = document.createElement("div");
  lg.className = "ema-lg";
  el.appendChild(lg);
  const showLg = (k) => {
    if (k == null || k < 0 || k >= c.bars.length) k = c.bars.length - 1;
    lg.innerHTML = `<span class="t">EMA × ${lines.length} close ${lines.map((x) => x.L).join(" ")}</span>` +
      lines.map((x) => `<b style="color:${x.color}">${x.arr[k] == null ? "—" : fmtP(x.arr[k])}</b>`).join("");
  };
  showLg();
  chart.subscribeCrosshairMove((p) => showLg(p.logical == null ? null : Math.round(p.logical)));
  candles.setMarkers(c.signals.map((x) => ({
    time: toT(x.date),
    position: x.dir === 1 ? "belowBar" : "aboveBar",
    color: x.kind === "E" ? (x.dir === 1 ? "#d9661c" : "#0e8fa3") : x.kind === "P" ? (x.dir === 1 ? "#c98a00" : "#2e6f8e") : x.kind === "EARLY" ? (x.dir === 1 ? T.upA : T.dnA) : x.dir === 1 ? T.up : T.dn,
    shape: x.kind === "E" ? "circle" : x.kind === "P" ? "square" : x.dir === 1 ? "arrowUp" : "arrowDown",
    text: x.kind === "E" ? "E" : x.kind === "P" ? "P" : x.kind + (x.cf.some((t) => t.startsWith("FLIP")) ? "+FLIP" : ""),
  })));
  chart.timeScale().setVisibleLogicalRange({ from: c.bars.length - 140, to: c.bars.length + 5 });
  drawZones(el, c, candles);
  renderDetail(s, c);
}

function drawZones(el, c, series) {
  const T = theme();
  overlay = document.createElement("canvas");
  Object.assign(overlay.style, { position: "absolute", inset: "0", pointerEvents: "none", zIndex: 2 });
  el.appendChild(overlay);
  const dates = c.bars.map((b) => b[0]);
  const idx = (d) => {
    if (!d) return dates.length + 2;
    let lo = 0, hi = dates.length - 1;
    if (d < dates[0]) return -1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (dates[m] <= d) lo = m; else hi = m - 1; }
    return lo;
  };
  const ts = chart.timeScale();
  const paint = () => {
    if (!chart) return;
    const dpr = window.devicePixelRatio || 1;
    const w = el.clientWidth, h = el.clientHeight;
    overlay.width = w * dpr; overlay.height = h * dpr;
    overlay.style.width = w + "px"; overlay.style.height = h + "px";
    const g = overlay.getContext("2d");
    g.scale(dpr, dpr);
    const plotW = w - chart.priceScale("right").width();
    g.save(); g.beginPath(); g.rect(0, 0, plotW, (h - ts.height()) * 0.77); g.clip();   // 不蓋到下方成交量
    for (const z of c.zones) {
      const x0 = ts.logicalToCoordinate(idx(z.start));
      const x1 = z.active ? plotW : ts.logicalToCoordinate(idx(z.end));
      const y0 = series.priceToCoordinate(z.top), y1 = series.priceToCoordinate(z.bottom);
      if (x0 == null || x1 == null || y0 == null || y1 == null) continue;
      const col = !z.active ? "128,140,150" : z.kind === "E" ? (z.dir === 1 ? "217,102,28" : "14,143,163") : z.dir === 1 ? T.upRGB : T.dnRGB;
      g.fillStyle = `rgba(${col},${z.active ? (z.kind === "FLIP" ? 0.18 : 0.1) : 0.06})`;
      g.strokeStyle = `rgba(${col},${z.active ? 0.8 : 0.35})`;
      g.lineWidth = z.kind === "FLIP" && z.active ? 1.5 : 1;
      g.setLineDash(z.kind === "EARLY" ? [2, 3] : z.kind === "E" ? [1, 2] : z.active ? [] : [5, 4]);
      const xa = Math.max(Math.min(x0, x1), -10);
      g.fillRect(xa, y0, x1 - xa, y1 - y0);
      g.strokeRect(xa, y0, x1 - xa, y1 - y0);
      if (z.active) {
        g.fillStyle = `rgb(${col})`;
        g.font = "11px sans-serif";
        g.textAlign = "right";
        g.fillText(`${z.kind}${z.kind === "FLIP" ? "×" + z.flips : ""} ${z.dir === 1 ? "支撐" : "壓力"}`, plotW - 6, Math.min(y0, y1) - 3);
      }
    }
    g.restore();
  };
  ts.subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(paint));
  new ResizeObserver(() => requestAnimationFrame(paint)).observe(el);
  setTimeout(paint, 50);
}

function renderDetail(s, c) {
  $("#d-body").innerHTML = `
    <div>EMA20 ${fmtP(s.ema20)}｜VWMA20 ${fmtP(s.vwma20)}｜EMA200 ${fmtP(s.ema200)}｜ATR ${fmtP(s.atr)}｜量比 ${fmt(s.vol_ratio)}｜
      ${String(s.date).length > 10 ? "最新K" : "今日"} Q 多 ${s.q_long}／空 ${s.q_short}｜I 多 ${s.i_long}／空 ${s.i_short}</div>`;
}

load();

// ---------------------------------------------------------------- App（PWA）安裝
(function setupApp() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone) return;   // 已經是 App 開啟
  const btn = $("#install");
  let deferred = null;
  // Android／電腦 Chrome、Edge：瀏覽器提供安裝視窗
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; btn.hidden = false; });
  window.addEventListener("appinstalled", () => { btn.hidden = true; toast("已安裝，可從主畫面開啟「鍵盤選股」"); });
  // iPhone／iPad Safari 沒有安裝視窗，改顯示操作說明
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) btn.hidden = false;
  btn.addEventListener("click", async () => {
    if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; btn.hidden = true; return; }
    if (ios) {
      let tip = $("#ios-tip");
      if (!tip) {
        document.body.insertAdjacentHTML("beforeend", `<div class="ios-tip" id="ios-tip"><button aria-label="關閉">✕</button>
          安裝到主畫面：<br>1. 點 Safari 下方的 <b>分享</b> 按鈕（方框加向上箭頭）<br>2. 往下滑，點 <b>加入主畫面</b><br>3. 點右上角 <b>新增</b></div>`);
        tip = $("#ios-tip");
        tip.querySelector("button").addEventListener("click", () => (tip.hidden = true));
      }
      tip.hidden = false;
      return;
    }
    toast("請用瀏覽器選單中的「安裝應用程式」或「加到主畫面」");
  });
})();
