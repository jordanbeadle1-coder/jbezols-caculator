// Jbezols Caculator — End goal planner
// Pick the limited you want, and it maps out a path of trades from your
// current inventory: combine small items, win a little value each trade,
// then make the final trade for the goal.
(() => {
'use strict';

const ITEMS = 'https://api.rolimons.com/items/v2/itemdetails';
const DEM = ['Terrible', 'Low', 'Normal', 'High', 'Amazing'];
const TREND = { 0: 'Lowering', 1: 'Unstable', 2: 'Stable', 3: 'Raising', 4: 'Fluctuating' };
const get = (k, d) => { try { const v = localStorage.getItem('jc.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
const set = (k, v) => { try { localStorage.setItem('jc.' + k, JSON.stringify(v)); } catch (_) {} };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString();

const G = { items: {}, list: [], inv: [], holds: new Set(), goal: get('goal', null), useValued: get('goalValued', true), win: get('goalWin', 8), thumbs: {}, showAll: false };

/* ---------- page parts ---------- */
const css = document.createElement('style');
css.textContent = `
.goalcard{display:grid;grid-template-columns:96px minmax(0,1fr);gap:16px;align-items:center;background:linear-gradient(135deg,#3a0507,#141418 65%);border:1px solid #4a1013;border-radius:18px;padding:16px 18px;margin-bottom:16px}
.goalcard img{width:96px;height:96px;object-fit:contain;background:#1d1d23;border-radius:14px}
.goalcard h2{margin:0;font-size:24px}
.gprog{height:14px;border-radius:7px;background:#26090b;overflow:hidden;margin:10px 0 4px}
.gprog i{display:block;height:100%;background:linear-gradient(90deg,#b30000,#ff3b3b);border-radius:7px;transition:width .8s ease}
.gprog.done i{background:linear-gradient(90deg,#15803d,#22c55e)}
.gopts{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 16px}
.steps{list-style:none;margin:0;padding:0;display:grid;gap:0}
.step{display:grid;grid-template-columns:44px minmax(0,1fr);gap:14px;position:relative;padding-bottom:16px}
.step::before{content:"";position:absolute;left:21px;top:44px;bottom:0;width:2px;background:#33333b}
.step:last-child::before{display:none}
.step .num{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font-weight:900;font-size:17px;background:#26090b;border:2px solid var(--red);color:#fff}
.step.final .num{background:linear-gradient(180deg,#f5b301,#b37f00);border-color:#f5b301;color:#1a1300}
.step.win .num{border-color:#22c55e}
.step .box{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px;display:grid;gap:10px}
.step h3{margin:0;font-size:16px;color:var(--ink)}
.step .kind{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--mute)}
.flow{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:10px;align-items:center}
.flow .arrow{font-size:22px;color:var(--red);font-weight:900}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.gi{display:flex;gap:6px;align-items:center;background:var(--panel2);border-radius:8px;padding:4px 8px 4px 4px;font-size:13px}
.gi img{width:30px;height:30px;object-fit:contain}
.gi.alt{opacity:.75}
.step .acts{display:flex;gap:8px;flex-wrap:wrap}
.step .acts button{padding:7px 12px;font-size:13px}
.gnote{background:#1b1508;border:1px solid #5c3b00;color:#ffe1a3;border-radius:12px;padding:12px 14px;font-size:14px;margin-bottom:14px}
@media (max-width:900px){.flow{grid-template-columns:1fr}.flow .arrow{transform:rotate(90deg);justify-self:start}}
`;
document.head.appendChild(css);

const nav = document.querySelector('nav');
const navBtn = document.createElement('button');
navBtn.dataset.tab = 'goal';
navBtn.innerHTML = '<i>◎</i>End goal';
nav.insertBefore(navBtn, nav.querySelector('[data-tab="ads"]'));

const sec = document.createElement('section');
sec.id = 'tab-goal'; sec.className = 'tab';
sec.innerHTML = `
  <header class="top"><div><h1>End goal</h1><p class="mute">Pick the limited you want most. You'll get a step-by-step trade path from what you own now.</p></div></header>
  <div class="row tools"><div class="searchwrap"><input id="goalSearch" placeholder="Search your dream limited" autocomplete="off" spellcheck="false"><div class="results floating" id="goalResults"></div></div></div>
  <div id="goalBody"></div>`;
document.querySelector('main').appendChild(sec);

/* ---------- data ---------- */
async function api(url, opts) { const r = await window.jc.api(url, opts || {}); if (!r.ok) throw new Error(r.error); return r.data; }
const worth = (it) => !it ? 0 : it.value > 0 ? it.value : Math.round(it.rap * get('nvPct', 85) / 100);
async function load() {
  try {
    const d = await api(ITEMS, { ttl: 55000 });
    const items = {};
    for (const [id, a] of Object.entries(d.items || {})) {
      items[id] = { id: Number(id), name: String(a[0] || '').trim(), acr: a[1] || '', rap: Math.max(0, Number(a[2]) || 0), value: Number(a[3]) > 0 ? Number(a[3]) : 0,
        demand: Number.isInteger(a[5]) ? a[5] : -1, trend: Number.isInteger(a[6]) ? a[6] : -1, proj: a[7] === 1 };
    }
    G.items = items; G.list = Object.values(items);
    const user = get('user', { id: 995393859 });
    const p = await api('https://api.rolimons.com/players/v1/playerassets/' + user.id, { ttl: 60000 });
    G.inv = [];
    for (const [aid, uaids] of Object.entries(p.playerAssets || {})) for (const u of (uaids || [])) G.inv.push({ id: Number(aid), uaid: String(u) });
    G.holds = new Set((p.holds || []).map(String));
  } catch (_) {}
  render();
}

/* ---------- thumbnails ---------- */
const q = new Set(); let qt = null;
function img(id) {
  const src = G.thumbs[id];
  if (!src) { q.add(Number(id)); clearTimeout(qt); qt = setTimeout(flush, 80); }
  return `<img data-gt="${id}" alt="" src="${src ? esc(src) : 'logo.svg'}">`;
}
async function flush() {
  const ids = [...q]; q.clear();
  for (let i = 0; i < ids.length; i += 100) {
    try {
      const d = await api('https://thumbnails.roblox.com/v1/assets?assetIds=' + ids.slice(i, i + 100).join(',') + '&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false', { ttl: 3600000 });
      for (const t of (d.data || [])) if (t.imageUrl) { G.thumbs[t.targetId] = t.imageUrl; document.querySelectorAll(`img[data-gt="${t.targetId}"]`).forEach((e) => { e.src = t.imageUrl; }); }
    } catch (_) {}
  }
}

/* ---------- planning ---------- */
// good stepping stones: valued, high demand, not projected, not falling
function stones(exclude) {
  return G.list.filter((it) => it.value > 0 && it.demand >= 3 && !it.proj && it.trend !== 0 && it.trend !== 1 && !exclude.has(it.id));
}
function near(target, exclude, n = 3, lo = 0, hi = Infinity) {
  return stones(exclude)
    .filter((it) => it.value >= lo && it.value <= hi)
    .map((it) => ({ it, off: Math.abs(it.value - target) / target - (it.demand === 4 ? 0.02 : 0) - (it.trend === 3 ? 0.01 : 0) }))
    .filter((x) => x.off < 0.12)
    .sort((a, b) => a.off - b.off)
    .slice(0, n).map((x) => x.it);
}
function plan(goal) {
  const pool = G.inv.map((x) => ({ ...x, it: G.items[x.id] }))
    .filter((x) => x.it && !G.holds.has(x.uaid) && x.id !== goal.id && (G.useValued || !x.it.value))
    .sort((a, b) => worth(b.it) - worth(a.it));
  const W = pool.reduce((s, x) => s + worth(x.it), 0);
  const need = goal.value || Math.round(goal.rap * 0.95);
  const used = new Set([goal.id]);
  const steps = [];
  if (!pool.length) return { pool, W, need, steps };

  // 1) enough already: the smallest set of your items that covers the goal
  if (W >= need) {
    let best = null;
    const combos = (n, max) => { const out = []; const r = (s, c) => { if (c.length) out.push(c.slice()); if (c.length === max) return; for (let i = s; i < n; i++) { c.push(i); r(i + 1, c); c.pop(); } }; r(0, []); return out; };
    for (const c of combos(Math.min(pool.length, 14), 4)) {
      const v = c.reduce((s, i) => s + worth(pool[i].it), 0);
      if (v < need) continue;
      const sc = (v - need) / need + c.length * 0.02;
      if (!best || sc < best.sc) best = { c, sc, v };
    }
    if (best) {
      const over = best.v / need - 1;
      steps.push({ kind: 'final', give: best.c.map((i) => pool[i]), getItem: goal, value: need, over: over > 0.15 ? Math.round(best.v - need) : 0 });
      return { pool, W, need, steps };
    }
  }

  // 2) combine items into stepping stones (groups of up to 3)
  let holding = []; // [{label, it, value}]
  const groups = [];
  for (let i = 0; i < pool.length; i += 3) groups.push(pool.slice(i, i + 3));
  for (const g of groups) {
    const v = g.reduce((s, x) => s + worth(x.it), 0);
    if (g.length === 1 && g[0].it.value > 0 && g[0].it.demand >= 3) { holding.push({ it: g[0].it, value: worth(g[0].it), uaid: g[0].uaid }); continue; }
    const opts = near(v / (g.length > 1 ? 1.05 : 1), used);
    const pick = opts[0];
    steps.push({ kind: 'combine', give: g, opts, value: v / (g.length > 1 ? 1.05 : 1) });
    if (pick) used.add(pick.id);
    holding.push({ it: pick || null, value: Math.round(pick ? worth(pick) : v / (g.length > 1 ? 1.05 : 1)) });
  }
  // merge stepping stones until there's one (or two that cover the goal)
  while (holding.length > 1) {
    const total = holding.reduce((s, h) => s + h.value, 0);
    if (total >= need * 1.05 && holding.length <= 4) break;
    const chunk = holding.splice(0, Math.min(4, holding.length));
    const v = chunk.reduce((s, h) => s + h.value, 0) / 1.05;
    const opts = near(v, used); if (opts[0]) used.add(opts[0].id);
    steps.push({ kind: 'combine', giveStones: chunk, opts, value: v });
    holding.unshift({ it: opts[0] || null, value: Math.round(opts[0] ? worth(opts[0]) : v) });
  }

  // 3) win a little value each trade until it covers the goal
  let v = holding.reduce((s, h) => s + h.value, 0);
  const rate = 1 + G.win / 100;
  let guard = 0;
  while (v * (holding.length > 1 ? 1 / 1.05 : 1) < need && guard < 150) {
    if (v * rate >= need * 0.97) break;                  // close enough: go for the goal with a small add
    guard++;
    const from = holding;
    const nv = v * rate;
    const opts = near(nv, used, 3, v * 1.02, nv * 1.04); // only realistic wins, no giant jumps
    if (opts[0]) used.add(opts[0].id);
    const got = opts[0] ? worth(opts[0]) : nv;           // use the real item's value
    steps.push({ kind: 'win', giveStones: from, opts, value: got, from: v });
    holding = [{ it: opts[0] || null, value: Math.round(got) }];
    v = got;
  }
  steps.push({ kind: 'final', giveStones: holding, getItem: goal, value: need, short: Math.max(0, need - v) });
  return { pool, W, need, steps, capped: guard >= 150 && v < need };
}

/* ---------- render ---------- */
function chip(it, alt) { return it ? `<span class="gi ${alt ? 'alt' : ''}">${img(it.id)}${esc(it.name)} <b>${fmt(worth(it))}</b></span>` : ''; }
function stoneChip(h) { return h.it ? chip(h.it) : `<span class="gi">Item worth ~${fmt(h.value)}</span>`; }
function render() {
  if (!document.getElementById('tab-goal').classList.contains('on')) return;
  const body = document.getElementById('goalBody');
  const goal = G.items[G.goal];
  if (!G.list.length) { body.innerHTML = '<div class="empty">Loading live data…</div>'; return; }
  if (!goal) { body.innerHTML = '<div class="empty">Search above and pick the limited you want to end up with.</div>'; return; }
  if (G.inv.some((x) => x.id === goal.id)) {
    body.innerHTML = goalCard(goal, 1, 0, 0) + '<div class="empty">🎉 You already own this one! Pick a new goal.</div>'; return;
  }
  const P = plan(goal);
  const pct = Math.min(1, P.W / P.need);
  let html = goalCard(goal, pct, P.W, P.need);
  html += `<div class="gopts">
    <label class="chip"><input type="checkbox" id="gValued" ${G.useValued ? 'checked' : ''}> Use my valued items too</label>
    <select id="gWin"><option value="5" ${G.win === 5 ? 'selected' : ''}>Win +5% per trade (safe)</option><option value="8" ${G.win === 8 ? 'selected' : ''}>Win +8% per trade (normal)</option><option value="12" ${G.win === 12 ? 'selected' : ''}>Win +12% per trade (hard)</option></select>
  </div>`;
  if (!P.pool.length) { body.innerHTML = html + '<div class="empty">No tradable items. Items on hold or your inventory may be empty.</div>'; return; }
  const wins = P.steps.filter((s) => s.kind === 'win').length;
  const gap = Math.max(0, Math.round(P.need * 1.05 - P.W));
  html += `<div class="gnote"><b>${P.steps.length} step${P.steps.length > 1 ? 's' : ''}</b>${wins ? ` · ${wins} of them need small wins (+${G.win}% each)` : ''}${gap ? ` · or skip ahead by adding about <b>${fmt(gap)} Robux</b> to your trades` : ''}. Values change, so check each trade in the calculator before sending.${P.capped ? ' This goal is very far away, so the plan shows the first 150 wins.' : ''}${wins > 25 ? ` <br>Heads up: ${wins} win trades in a row is a long grind. Most traders get there faster by adding Robux, or by picking a closer goal first.` : ''}</div>`;
  const all = P.steps.map((s, i) => step(s, i, goal));
  if (all.length > 12 && !G.showAll) {
    const hidden = all.length - 9;
    const mid = P.steps.slice(6, all.length - 3).filter((s) => s.kind === 'win');
    const lo = mid.length ? fmt(mid[0].value) : '', hi = mid.length ? fmt(mid[mid.length - 1].value) : '';
    html += '<ol class="steps">' + all.slice(0, 6).join('') +
      `<li class="step"><div class="num">⋯</div><div class="box"><div><div class="kind">${hidden} more steps</div><h3>Keep winning about +${G.win}% each trade${lo ? `, climbing from ~${lo} to ~${hi}` : ''}</h3></div><div class="acts"><button class="ghost" data-gall="1">Show all ${all.length} steps</button></div></div></li>` +
      all.slice(-3).join('') + '</ol>';
  } else {
    html += '<ol class="steps">' + all.join('') + '</ol>' + (all.length > 12 ? '<div class="acts"><button class="ghost" data-gall="0">Show fewer steps</button></div>' : '');
  }
  body.innerHTML = html;
  G.lastPlan = P;
}
function goalCard(goal, pct, W, need) {
  return `<div class="goalcard">${img(goal.id)}<div><div class="mute" style="font-size:12px;font-weight:800;letter-spacing:.1em">END GOAL</div><h2>${esc(goal.name)}</h2>
    <div class="mute">Value ${goal.value ? fmt(goal.value) : 'none'} · RAP ${fmt(goal.rap)} · ${goal.demand >= 0 ? DEM[goal.demand] + ' demand' : 'no demand rating'}${TREND[goal.trend] ? ' · ' + TREND[goal.trend] : ''}</div>
    ${need ? `<div class="gprog ${pct >= 1 ? 'done' : ''}"><i style="width:${Math.round(pct * 100)}%"></i></div><div class="mute" style="font-size:13px">Your tradable items: <b style="color:var(--ink)">${fmt(W)}</b> of ${fmt(need)} needed (${Math.round(W / need * 100)}%)</div>` : ''}</div></div>`;
}
function step(s, i, goal) {
  const giveHtml = s.give ? s.give.map((x) => chip(x.it)).join('') : s.giveStones.map(stoneChip).join('');
  let title, kind, getHtml, acts = '';
  if (s.kind === 'final') {
    kind = 'Final trade'; title = `Trade for ${goal.name}`;
    getHtml = chip(goal);
    if (s.short > 0) getHtml += `<span class="gi">You may need ~${fmt(s.short)} Robux add</span>`;
    if (s.over) getHtml += `<span class="gi">You overpay ~${fmt(s.over)}: ask them to add a small item or Robux</span>`;
    acts = `<button class="red" data-gcalc="${i}">Check in calculator</button><button class="ghost" data-act="ads" data-id="${goal.id}">Find people trading it</button>`;
  } else {
    const first = s.opts && s.opts[0];
    kind = s.kind === 'win' ? `Win trade · aim for +${G.win}%` : 'Combine into one better item';
    title = s.kind === 'win' ? `Trade up to an item worth ~${fmt(s.value)}` : `Turn these into one item worth ~${fmt(s.value)}`;
    getHtml = s.opts && s.opts.length ? s.opts.map((it, k) => chip(it, k > 0)).join('') : `<span class="gi">Any high-demand item worth ~${fmt(s.value)}</span>`;
    if (first) acts = `${s.give ? `<button class="red" data-gcalc="${i}">Check in calculator</button>` : ''}<button class="ghost" data-act="ads" data-id="${first.id}">Find people trading ${esc(first.name)}</button>`;
  }
  return `<li class="step ${s.kind}"><div class="num">${s.kind === 'final' ? '★' : i + 1}</div><div class="box">
    <div><div class="kind">${kind}</div><h3>${esc(title)}</h3></div>
    <div class="flow"><div class="chips">${giveHtml}</div><div class="arrow">→</div><div class="chips">${getHtml}</div></div>
    ${s.opts && s.opts.length > 1 ? '<div class="mute" style="font-size:12px">First pick is best. The faded ones are other good options.</div>' : ''}
    ${acts ? `<div class="acts">${acts}</div>` : ''}</div></li>`;
}

/* ---------- events ---------- */
function search(qs) {
  qs = qs.trim().toLowerCase(); if (!qs) return [];
  return G.list.filter((it) => it.name.toLowerCase().includes(qs) || String(it.acr).toLowerCase() === qs)
    .sort((a, b) => (b.name.toLowerCase().startsWith(qs) - a.name.toLowerCase().startsWith(qs)) || worth(b) - worth(a)).slice(0, 10);
}
document.getElementById('goalSearch').addEventListener('input', (e) => {
  document.getElementById('goalResults').innerHTML = search(e.target.value).map((it) => `<div class="res" data-goal="${it.id}">${img(it.id)}<div><div class="nm">${esc(it.name)}</div><small>${it.value ? 'Value ' + fmt(it.value) : 'No value'} · RAP ${fmt(it.rap)}</small></div></div>`).join('');
});
sec.addEventListener('click', (e) => {
  const ga = e.target.closest('[data-gall]');
  if (ga) { G.showAll = ga.dataset.gall === '1'; render(); return; }
  const g = e.target.closest('[data-goal]');
  if (g) { G.goal = Number(g.dataset.goal); set('goal', G.goal); document.getElementById('goalSearch').value = ''; document.getElementById('goalResults').innerHTML = ''; render(); return; }
  const c = e.target.closest('[data-gcalc]');
  if (c && G.lastPlan) {
    const s = G.lastPlan.steps[Number(c.dataset.gcalc)];
    const target = s.kind === 'final' ? G.items[G.goal] : s.opts && s.opts[0];
    if (!target) return;
    document.getElementById('calcClear').click();
    const el = document.createElement('div'); el.dataset.act = 'get'; el.dataset.id = target.id; el.hidden = true;
    document.body.appendChild(el); el.click(); el.remove();        // adds their item and opens the calculator
    const uaids = s.give ? s.give.map((x) => x.uaid) : (s.giveStones || []).map((h) => h.uaid).filter(Boolean);
    uaids.forEach((u) => { const m = document.querySelector(`.mini[data-uaid="${CSS.escape(u)}"]`); if (m) m.click(); });
  }
});
sec.addEventListener('change', (e) => {
  if (e.target.id === 'gValued') { G.useValued = e.target.checked; set('goalValued', G.useValued); render(); }
  if (e.target.id === 'gWin') { G.win = Number(e.target.value); set('goalWin', G.win); render(); }
});
nav.addEventListener('click', (e) => { if (e.target.closest('button[data-tab="goal"]')) setTimeout(() => { if (G.list.length) render(); else load(); }, 0); });

load();
setInterval(load, 120000);
})();
