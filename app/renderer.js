// Jbezols Caculator — app logic
(() => {
'use strict';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString();
const DEM = ['Terrible', 'Low', 'Normal', 'High', 'Amazing'];
const TREND = { 0: 'Lowering', 1: 'Unstable', 2: 'Stable', 3: 'Raising', 4: 'Fluctuating' };
const store = {
  get(k, d) { try { const v = localStorage.getItem('jc.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('jc.' + k, JSON.stringify(v)); } catch (_) {} },
};

const S = {
  items: {},          // id -> item
  list: [],           // array of items
  prevRap: store.get('prevRap', {}),
  changes: {},        // id -> rap change since last refresh
  updated: 0,
  thumbs: {},
  user: store.get('user', { name: 'Jbezoi', id: 995393859 }),
  inv: [],            // [{id, uaid}]
  holds: new Set(),   // uaids on trade hold
  invPrivate: false,
  tab: 'inv',
  livePage: 1,
  give: [], get: [],  // calculator: arrays of item ids (give keyed by uaid)
  nvPct: store.get('nvPct', 85),
  adTarget: store.get('adTarget', null),
  ads: new Map(),
  adMode: 'offer',
};

/* ---------------- data ---------------- */
async function api(url, opts) {
  const r = await window.jc.api(url, opts || {});
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

function showErr(msg) {
  const e = $('err');
  if (!msg) { e.hidden = true; return; }
  e.textContent = msg; e.hidden = false;
}

function parseItem(id, a) {
  const value = Number(a[3]) > 0 ? Number(a[3]) : 0;
  return {
    id: Number(id), name: String(a[0] || '').trim(), acr: a[1] || '',
    rap: Math.max(0, Number(a[2]) || 0), value,
    demand: Number.isInteger(a[5]) ? a[5] : -1,
    trend: Number.isInteger(a[6]) ? a[6] : -1,
    proj: a[7] === 1, hyped: a[8] === 1, rare: a[9] === 1,
  };
}

async function loadItems() {
  try {
    const d = await api('https://api.rolimons.com/items/v2/itemdetails', { ttl: 55000 });
    const items = {}, changes = {};
    for (const [id, a] of Object.entries(d.items || {})) {
      const it = parseItem(id, a);
      items[it.id] = it;
      const p = S.prevRap[it.id];
      if (p && p !== it.rap) changes[it.id] = it.rap - p;
    }
    // keep last change if nothing changed this round
    for (const [id, c] of Object.entries(S.changes)) if (!(id in changes) && items[id]) changes[id] = c;
    S.items = items;
    S.list = Object.values(items);
    S.changes = changes;
    const pr = {}; for (const it of S.list) pr[it.id] = it.rap;
    S.prevRap = pr; store.set('prevRap', pr);
    S.updated = Date.now();
    $('dot').className = 'dot live';
    showErr('');
    renderAll();
  } catch (err) {
    $('dot').className = 'dot bad';
    showErr("Couldn't reach Rolimons (" + err.message + '). Retrying in a minute.');
  }
}

async function loadInventory() {
  if (!S.user.id) return;
  try {
    const d = await api('https://api.rolimons.com/players/v1/playerassets/' + S.user.id, { ttl: 60000 });
    const inv = [];
    for (const [aid, uaids] of Object.entries(d.playerAssets || {})) {
      for (const u of (uaids || [])) inv.push({ id: Number(aid), uaid: String(u) });
    }
    S.inv = inv;
    S.holds = new Set((d.holds || []).map(String));
    S.give = S.give.filter((u) => !S.holds.has(u));
    S.invPrivate = !!d.playerPrivacyEnabled;
    renderInv(); renderCalc(); renderRec();
  } catch (err) {
    showErr("Couldn't load inventory (" + err.message + ').');
  }
}

async function lookupUser(name) {
  const d = await api('https://users.roblox.com/v1/usernames/users', { method: 'POST', body: { usernames: [name], excludeBannedUsers: true } });
  const u = d.data && d.data[0];
  if (!u) throw new Error('No Roblox user named ' + name);
  return { name: u.name, id: u.id };
}

async function loadAds() {
  try {
    const d = await api('https://api.rolimons.com/tradeads/v1/getrecentads', { ttl: 50000 });
    for (const raw of (d.trade_ads || d.tradeAds || [])) {
      const ad = parseAd(raw);
      if (ad && ad.id != null) S.ads.set(String(ad.id), ad);
    }
    // keep memory small
    if (S.ads.size > 3000) { const keys = [...S.ads.keys()].slice(0, S.ads.size - 3000); keys.forEach((k) => S.ads.delete(k)); }
    renderAds();
  } catch (err) {
    showErr("Couldn't load trade ads (" + err.message + ').');
  }
}

function parseAd(a) {
  if (Array.isArray(a)) return { id: a[0], t: a[1], uid: a[2], user: a[3], offer: a[4] || {}, req: a[5] || {} };
  if (a && typeof a === 'object') return { id: a.id ?? a.ad_id, t: a.created ?? a.timestamp, uid: a.user_id ?? a.userId, user: a.username ?? a.name, offer: a.offer || {}, req: a.request || a.req || {} };
  return null;
}

/* ---------------- thumbnails ---------------- */
const thumbQueue = new Set(); let thumbTimer = null;
function img(id) {
  id = Number(id);
  const src = S.thumbs[id];
  if (!src) { thumbQueue.add(id); clearTimeout(thumbTimer); thumbTimer = setTimeout(flushThumbs, 80); }
  return `<img data-tid="${id}" alt="" loading="lazy" src="${src ? esc(src) : 'logo.svg'}">`;
}
async function flushThumbs() {
  const ids = [...thumbQueue].filter((id) => !S.thumbs[id]); thumbQueue.clear();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    try {
      const d = await api('https://thumbnails.roblox.com/v1/assets?assetIds=' + chunk.join(',') + '&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false', { ttl: 3600000 });
      for (const t of (d.data || [])) {
        if (!t.imageUrl) continue;
        S.thumbs[t.targetId] = t.imageUrl;
        document.querySelectorAll(`img[data-tid="${t.targetId}"]`).forEach((el) => { el.src = t.imageUrl; });
      }
    } catch (_) { /* thumbnails are optional */ }
  }
}

/* ---------------- helpers ---------------- */
const worth = (it) => !it ? 0 : it.value > 0 ? it.value : Math.round(it.rap * S.nvPct / 100);
function tags(it) {
  if (!it) return '';
  const t = [];
  if (it.demand >= 0) t.push(`<span class="tag d${it.demand}">${DEM[it.demand]} demand</span>`); else t.push('<span class="tag nv">No demand</span>');
  if (!it.value) t.push('<span class="tag nv">No value</span>');
  if (it.proj) t.push('<span class="tag proj">Projected</span>');
  if (it.rare) t.push('<span class="tag rare">Rare</span>');
  if (it.hyped) t.push('<span class="tag proj">Hyped</span>');
  return `<div class="tags">${t.join('')}</div>`;
}
function change(id) {
  const c = S.changes[id];
  if (!c) return '<span class="mute">—</span>';
  return `<span class="${c > 0 ? 'up' : 'down'}">${c > 0 ? '▲' : '▼'} ${fmt(Math.abs(c))}</span>`;
}
function search(q, limit) {
  q = q.trim().toLowerCase(); if (!q) return [];
  const out = [];
  for (const it of S.list) {
    const n = it.name.toLowerCase(), a = String(it.acr).toLowerCase();
    let score = -1;
    if (a === q) score = 0; else if (n === q) score = 0; else if (n.startsWith(q)) score = 1; else if (a.startsWith(q)) score = 2; else if (n.includes(q)) score = 3;
    if (score >= 0) out.push([score, -worth(it), it]);
  }
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return out.slice(0, limit).map((x) => x[2]);
}

/* ---------------- inventory tab ---------------- */
function invItems() { return S.inv.map((x) => ({ ...x, it: S.items[x.id], hold: S.holds.has(x.uaid) })).filter((x) => x.it); }
function renderInv() {
  $('userName').value = $('userName').value || S.user.name;
  const rows = invItems();
  const sort = $('invSort').value;
  rows.sort((a, b) => sort === 'rap' ? b.it.rap - a.it.rap : sort === 'demand' ? b.it.demand - a.it.demand : sort === 'name' ? a.it.name.localeCompare(b.it.name) : worth(b.it) - worth(a.it));
  const tv = rows.reduce((s, r) => s + r.it.value, 0), tr = rows.reduce((s, r) => s + r.it.rap, 0), tw = rows.reduce((s, r) => s + worth(r.it), 0);
  const valued = rows.filter((r) => r.it.value > 0).length, held = rows.filter((r) => r.hold).length;
  $('invSub').textContent = S.invPrivate ? `${S.user.name}'s inventory is private on Roblox.` : `${S.user.name} · ${rows.length} limited${rows.length === 1 ? '' : 's'} · live from Rolimons`;
  $('invStats').innerHTML = [
    ['Trade worth', fmt(tw), 'hot'], ['Total value', fmt(tv)], ['Total RAP', fmt(tr)], ['Valued items', `${valued} / ${rows.length}`], ['On hold', held ? `${held} / ${rows.length}` : 'None', held ? 'holdstat' : ''],
  ].map(([k, v, c]) => `<div class="stat ${c || ''}"><small>${k}</small><b>${v}</b></div>`).join('');
  $('invGrid').innerHTML = rows.length ? rows.map((r) => card(r.it, r.hold)).join('') : `<div class="empty">${S.list.length ? 'No limiteds found for this user.' : 'Loading live data…'}</div>`;
}
function card(it, hold) {
  return `<div class="card ${hold ? 'held' : ''}" data-open="${it.id}">
    <div class="pic">${hold ? '<span class="holdbadge">🔒 On hold</span>' : ''}${img(it.id)}</div>
    <div class="nm">${esc(it.name)}</div>
    <div class="kv"><span>Value</span><b>${it.value ? fmt(it.value) : '—'}</b><span>RAP</span><b>${fmt(it.rap)}</b><span>Trend</span><b>${esc(TREND[it.trend] || '—')}</b><span>Change</span><b>${change(it.id)}</b></div>
    ${tags(it)}
  </div>`;
}

/* ---------------- live tab ---------------- */
function liveFiltered() {
  const q = $('liveSearch').value.trim().toLowerCase();
  let rows = S.list;
  if (q) rows = rows.filter((it) => it.name.toLowerCase().includes(q) || String(it.acr).toLowerCase().includes(q));
  if ($('fValued').checked) rows = rows.filter((it) => it.value > 0);
  if ($('fDemand').checked) rows = rows.filter((it) => it.demand >= 3);
  if ($('fProj').checked) rows = rows.filter((it) => !it.proj);
  const s = $('liveSort').value;
  rows = rows.slice().sort((a, b) => s === 'rap' ? b.rap - a.rap : s === 'demand' ? b.demand - a.demand || worth(b) - worth(a) : s === 'name' ? a.name.localeCompare(b.name) : s === 'change' ? Math.abs(S.changes[b.id] || 0) - Math.abs(S.changes[a.id] || 0) : worth(b) - worth(a));
  return rows;
}
function renderLive() {
  if (S.tab !== 'live') return;
  const rows = liveFiltered(), shown = rows.slice(0, S.livePage * 100);
  $('liveSub').textContent = `${fmt(rows.length)} items · updated every minute`;
  $('liveRows').innerHTML = shown.map((it) => `<div class="trow" data-open="${it.id}">
    ${img(it.id)}
    <div><div class="nm">${esc(it.name)}</div><div class="acr">${esc(it.acr)}${it.proj ? ' · Projected' : ''}${it.rare ? ' · Rare' : ''}</div></div>
    <b>${it.value ? fmt(it.value) : '<span class="mute">—</span>'}</b>
    <span>${fmt(it.rap)}</span>
    <span>${it.demand >= 0 ? `<span class="tag d${it.demand}">${DEM[it.demand]}</span>` : '<span class="mute">—</span>'}</span>
    <span>${esc(TREND[it.trend] || '—')}</span>
    <span>${change(it.id)}</span>
  </div>`).join('') || '<div class="empty">No items match.</div>';
  $('liveMore').hidden = shown.length >= rows.length;
}

/* ---------------- calculator ---------------- */
function renderCalc() {
  const inv = invItems().sort((a, b) => worth(b.it) - worth(a.it));
  const giveSet = new Set(S.give);
  $('giveInv').innerHTML = inv.length ? inv.map((r) => `<div class="mini ${giveSet.has(r.uaid) ? 'sel' : ''} ${r.hold ? 'held' : ''}" data-uaid="${esc(r.uaid)}" ${r.hold ? 'data-hold="1" title="On trade hold, can\'t be traded yet"' : ''}>${img(r.id)}<b>${esc(r.it.name)}</b><span class="mute">${r.hold ? '🔒 On hold' : fmt(worth(r.it))}</span></div>`).join('') : '<div class="empty">Load your inventory on the Inventory tab.</div>';
  const giveItems = S.give.map((u) => inv.find((r) => r.uaid === u)).filter(Boolean);
  $('givePicked').innerHTML = giveItems.map((r) => pk(r.it, 'give', r.uaid)).join('');
  $('getPicked').innerHTML = S.get.map((id, i) => pk(S.items[id], 'get', i)).join('');
  $('giveCount').textContent = giveItems.length ? `(${giveItems.length})` : '';
  $('getCount').textContent = S.get.length ? `(${S.get.length})` : '';
  verdict(giveItems.map((r) => r.it), S.get.map((id) => S.items[id]).filter(Boolean));
}
function pk(it, side, key) {
  if (!it) return '';
  return `<div class="pk">${img(it.id)}<div><b>${esc(it.name)}</b><small>${it.value ? 'Value ' + fmt(it.value) : 'No value · RAP ' + fmt(it.rap)}</small></div><button data-rm="${side}" data-key="${esc(key)}" title="Remove">×</button></div>`;
}
function verdict(give, get) {
  const gR = Number($('giveRobux').value) || 0, tR = Number($('getRobux').value) || 0;
  const g = give.reduce((s, it) => s + worth(it), 0) + gR;
  const r = get.reduce((s, it) => s + worth(it), 0) + Math.round(tR * 0.7); // Roblox takes 30% of Robux
  $('tGive').textContent = fmt(g); $('tGet').textContent = fmt(r);
  $('rGive').textContent = 'RAP ' + fmt(give.reduce((s, it) => s + it.rap, 0));
  $('rGet').textContent = 'RAP ' + fmt(get.reduce((s, it) => s + it.rap, 0));
  const v = $('verdict'), w = [];
  v.className = 'verdict';
  if ((!give.length && !gR) || (!get.length && !tR)) {
    $('vTitle').textContent = 'Build a trade'; $('vSub').textContent = 'Pick items on both sides';
    $('needle').style.left = '50%'; $('warns').innerHTML = ''; return;
  }
  const diff = (r - g) / (g || 1) * 100;
  const cls = diff >= 10 ? 'win' : diff >= -5 ? 'fair' : 'loss';
  v.classList.add(cls);
  $('vTitle').textContent = cls === 'win' ? 'WIN' : cls === 'fair' ? 'FAIR' : 'LOSS';
  $('vSub').textContent = `${r - g >= 0 ? 'You gain' : 'You lose'} ${fmt(Math.abs(r - g))} (${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%)`;
  $('needle').style.left = (50 + Math.max(-30, Math.min(30, diff)) / 30 * 50) + '%';
  const avg = (a) => a.length ? a.reduce((s, it) => s + (it.demand >= 0 ? it.demand : 1), 0) / a.length : null;
  get.forEach((it) => {
    if (it.proj) w.push(`${it.name} is projected. Its RAP is pumped and will likely drop.`);
    if (!it.value) w.push(`${it.name} has no value, so it's counted at ${S.nvPct}% of RAP.`);
    if (it.demand === -1) w.push(`${it.name} has no demand rating, so few people trade for it.`);
    else if (it.demand <= 1) w.push(`${it.name} has ${DEM[it.demand].toLowerCase()} demand and may be hard to trade later.`);
    if (it.trend === 0) w.push(`${it.name} is trending down.`);
  });
  give.forEach((it) => { if (it.rare) w.push(`You're giving away ${it.name}, which is rare. Rares often trade above value.`); });
  const dg = avg(give), dr = avg(get);
  if (dg != null && dr != null && dr < dg - 0.75) w.push('You get lower-demand items than you give. That can lose value over time.');
  if (give.length > get.length && cls !== 'loss') w.push('Upgrade (fewer, bigger items): a small overpay is normal.');
  if (get.length > give.length) w.push('Downgrade (more, smaller items): you should get extra for this.');
  $('warns').innerHTML = w.map((t) => `<li>${esc(t)}</li>`).join('');
}
function renderGetResults() {
  const res = search($('getSearch').value, 14);
  $('getResults').innerHTML = res.map((it) => `<div class="res" data-add="${it.id}">${img(it.id)}<div><div class="nm">${esc(it.name)}</div><small>${it.value ? 'Value ' + fmt(it.value) : 'No value'} · RAP ${fmt(it.rap)}${it.demand >= 0 ? ' · ' + DEM[it.demand] : ''}</small></div></div>`).join('');
}


/* ---------------- recommended ---------------- */
function combos(n, max) {
  const out = [];
  const rec = (start, cur) => { if (cur.length) out.push(cur.slice()); if (cur.length === max) return; for (let i = start; i < n; i++) { cur.push(i); rec(i + 1, cur); cur.pop(); } };
  rec(0, []); return out;
}
let recCache = [];
function renderRec() {
  if (S.tab !== 'rec') return;
  const max = Number($('recMax').value), amazing = $('recAmazing').checked, keep = $('recKeep').checked, deals = $('recDeals').checked;
  let pool = invItems().filter((r) => !r.hold);   // items on hold can't be traded
  if (keep) pool = pool.filter((r) => !r.it.value);         // offer only no-value items
  pool = pool.sort((a, b) => worth(b.it) - worth(a.it)).slice(0, 18);
  const total = pool.reduce((s, r) => s + worth(r.it), 0);
  if (!S.list.length) { $('recGrid').innerHTML = '<div class="empty">Loading live data…</div>'; return; }
  if (!pool.length) { $('recGrid').innerHTML = '<div class="empty">No items to offer. Load your inventory, or turn off "Keep my valued items".</div>'; return; }
  const owned = new Set(invItems().map((r) => r.id));
  const cands = S.list.filter((it) => it.value > 0 && it.demand >= (amazing ? 4 : 3) && !it.proj && it.trend !== 0 && it.trend !== 1 && !owned.has(it.id)
    && it.value <= total * 1.05 && (!deals || it.rap < it.value * 0.92));
  const cs = combos(pool.length, Math.min(max, pool.length)).map((gi) => ({ gi, v: gi.reduce((s, i) => s + worth(pool[i].it), 0) }));
  const res = [];
  for (const t of cands) {
    let best = null;
    for (const c of cs) {
      const ideal = c.gi.length > 1 ? 1.05 : 1.0;          // upgrades usually need a small overpay
      const ratio = c.v / t.value;
      if (ratio < ideal - 0.04 || ratio > ideal + 0.06) continue; // no lowballs, only a small overpay
      const sc = Math.abs(ratio - ideal) + 0.015 * c.gi.length;
      if (!best || sc < best.sc) best = { ...c, sc };
    }
    if (!best) continue;
    let score = 100 - best.sc * 120 + t.demand * 6 + (t.trend === 3 ? 8 : t.trend === 2 ? 4 : 0) + (t.rap < t.value * 0.92 ? 6 : 0) + (t.rare ? 3 : 0) + Math.min(10, Math.log10(t.value) * 2);
    res.push({ t, best, score });
  }
  res.sort((a, b) => b.score - a.score);
  recCache = res.slice(0, 30);
  $('recSub').textContent = `${recCache.length} picks from ${fmt(cands.length)} valued, high-demand items · offering from ${pool.length} of your items (${fmt(total)} trade worth)`;
  $('recGrid').innerHTML = recCache.length ? recCache.map(({ t, best }, k) => {
    const diff = (t.value - best.v) / best.v * 100, cls = diff >= 10 ? 'win' : diff >= -5 ? 'fair' : 'over';
    const why = [];
    why.push(`${DEM[t.demand]} demand, easy to trade later`);
    why.push(`Trend is ${TREND[t.trend].toLowerCase()}`);
    if (t.rap < t.value * 0.92) why.push('RAP is under its value, so it’s selling cheap right now');
    if (best.gi.length > 1) why.push(`Turns ${best.gi.length} of your items into 1 better item${cls === 'over' ? ' (a small overpay is normal for this)' : ''}`);
    return `<div class="card rec">
      <div class="top2"><div class="pic">${img(t.id)}</div><div><div class="rank">#${k + 1}</div><div class="nm">${esc(t.name)}</div>
      <div class="mute" style="font-size:13px">Value ${fmt(t.value)} · RAP ${fmt(t.rap)}</div></div></div>
      ${tags(t)}
      <div class="offer"><div><b>You could offer</b> · ${fmt(best.v)} <span class="pill ${cls}">${cls === 'win' ? 'WIN' : cls === 'fair' ? 'FAIR' : 'SMALL OVERPAY'} ${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%</span></div>
        <div class="its">${best.gi.map((i) => `<span class="it">${img(pool[i].id)}${esc(pool[i].it.name)}</span>`).join('')}</div></div>
      <ul class="why">${why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      <div class="acts"><button class="red" data-reccalc="${k}">Check trade</button><button class="ghost" data-act="ads" data-id="${t.id}">Find owners</button><button class="ghost" data-url="https://www.rolimons.com/item/${t.id}">Rolimons</button></div>
    </div>`;
  }).join('') : '<div class="empty">No good matches with these settings. Try giving more items, or turn off a filter.</div>';
  recCache.forEach((r) => { r.uaids = r.best.gi.map((i) => pool[i].uaid); });
}

/* ---------------- find trades ---------------- */
function renderAdResults() {
  const res = search($('adSearch').value, 10);
  $('adResults').innerHTML = res.map((it) => `<div class="res" data-target="${it.id}">${img(it.id)}<div><div class="nm">${esc(it.name)}</div><small>${it.value ? 'Value ' + fmt(it.value) : 'No value'} · RAP ${fmt(it.rap)}</small></div></div>`).join('');
}
function adItems(ids, hit) {
  return (ids || []).map((id) => {
    const it = S.items[id];
    return `<span class="it ${Number(id) === hit ? 'hit' : ''}">${img(id)}${esc(it ? it.name : 'Item ' + id)} <b>${it ? fmt(worth(it)) : ''}</b></span>`;
  }).join('');
}
function ago(t) {
  const s = Math.max(0, Math.round(Date.now() / 1000 - Number(t)));
  return s < 60 ? s + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : Math.round(s / 3600) + 'h ago';
}
function renderAds() {
  if (S.tab !== 'ads') return;
  const id = S.adTarget, it = S.items[id];
  if (!id) { $('adTarget').innerHTML = ''; $('adList').innerHTML = '<div class="empty">Search for an item above to see who is trading it.</div>'; return; }
  $('adTarget').innerHTML = `<div class="target">${img(id)}<div><b>${esc(it ? it.name : 'Item ' + id)}</b><div class="mute">${it ? (it.value ? 'Value ' + fmt(it.value) : 'No value') + ' · RAP ' + fmt(it.rap) + (it.demand >= 0 ? ' · ' + DEM[it.demand] + ' demand' : '') : ''}</div></div>
    <div class="links"><button class="ghost" data-url="https://www.rolimons.com/item/${id}">All ads on Rolimons</button><button class="ghost" data-url="https://www.roblox.com/catalog/${id}">Sellers on Roblox</button></div></div>`;
  const want = S.adMode === 'want';
  const ads = [...S.ads.values()].filter((a) => ((want ? a.req.items : a.offer.items) || []).map(Number).includes(Number(id))).sort((a, b) => b.t - a.t);
  $('adList').innerHTML = ads.length ? ads.map((a) => {
    const ov = (a.offer.items || []).reduce((s, x) => s + worth(S.items[x]), 0) + (a.offer.robux || 0);
    const rv = (a.req.items || []).reduce((s, x) => s + worth(S.items[x]), 0);
    return `<div class="ad"><div class="who"><b>${esc(a.user || 'User ' + a.uid)}</b><span class="mute">${ago(a.t)}</span>
      <div class="acts"><button class="red" data-url="https://www.roblox.com/users/${Number(a.uid)}/trade">Send trade</button><button class="ghost" data-url="https://www.rolimons.com/player/${Number(a.uid)}">Rolimons</button></div></div>
      <div class="sidesmall"><div><h4>They offer · ${fmt(ov)}</h4><div class="its">${adItems(a.offer.items, Number(id))}${a.offer.robux ? `<span class="it">+ ${fmt(a.offer.robux)} Robux</span>` : ''}</div></div>
      <div><h4>They want · ${fmt(rv)}</h4><div class="its">${adItems(a.req.items, Number(id))}${(a.req.tags || []).map((t) => `<span class="it">${esc(t)}</span>`).join('')}</div></div></div></div>`;
  }).join('') : `<div class="empty">No live ads ${want ? 'asking for' : 'offering'} this item yet. New ads are checked every minute and stay here while the app is open. You can also check <b>All ads on Rolimons</b> above.</div>`;
}

/* ---------------- modal ---------------- */
function openItem(id) {
  const it = S.items[id]; if (!it) return;
  $('mbox').innerHTML = `<div class="head">${img(id)}<div><h2>${esc(it.name)}</h2><div class="mute">${esc(it.acr)}</div>${tags(it)}</div></div>
    <div class="kv"><span>Value</span><b>${it.value ? fmt(it.value) : 'Not assigned'}</b><span>RAP</span><b>${fmt(it.rap)}</b><span>Counts as in trades</span><b>${fmt(worth(it))}</b><span>Demand</span><b>${it.demand >= 0 ? DEM[it.demand] : 'Not assigned'}</b><span>Trend</span><b>${esc(TREND[it.trend] || 'Not assigned')}</b><span>RAP change</span><b>${change(id)}</b></div>
    <div class="acts"><button class="red" data-act="get" data-id="${id}">Add to "You get"</button><button class="ghost" data-act="ads" data-id="${id}">Find trade ads</button><button class="ghost" data-url="https://www.rolimons.com/item/${id}">Rolimons</button><button class="ghost" data-url="https://www.roblox.com/catalog/${id}">Roblox</button><button class="ghost" data-act="close">Close</button></div>`;
  $('modal').hidden = false;
}

/* ---------------- nav + events ---------------- */
function setTab(t) {
  S.tab = t;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('on', s.id === 'tab-' + t));
  if (t === 'ads') loadAds();
  renderAll();
}
function renderAll() { renderInv(); renderLive(); renderCalc(); renderRec(); renderAds(); }

document.querySelector('nav').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) setTab(b.dataset.tab); });
$('refresh').addEventListener('click', () => { loadItems(); loadInventory(); if (S.tab === 'ads') loadAds(); });
$('userForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('userName').value.trim(); if (!name) return;
  try { S.user = await lookupUser(name); store.set('user', S.user); S.give = []; await loadInventory(); }
  catch (err) { showErr(err.message); }
});
$('invSort').addEventListener('change', renderInv);
['liveSearch', 'liveSort', 'fValued', 'fDemand', 'fProj'].forEach((id) => $(id).addEventListener('input', () => { S.livePage = 1; renderLive(); }));
['recMax', 'recAmazing', 'recKeep', 'recDeals'].forEach((id) => $(id).addEventListener('input', renderRec));
$('liveMore').addEventListener('click', () => { S.livePage++; renderLive(); });
$('getSearch').addEventListener('input', renderGetResults);
$('adSearch').addEventListener('input', renderAdResults);
['giveRobux', 'getRobux'].forEach((id) => $(id).addEventListener('input', renderCalc));
$('nvPct').value = S.nvPct; $('nvLabel').textContent = S.nvPct + '%';
$('nvPct').addEventListener('input', (e) => { S.nvPct = Number(e.target.value); store.set('nvPct', S.nvPct); $('nvLabel').textContent = S.nvPct + '%'; renderAll(); });
$('calcClear').addEventListener('click', () => { S.give = []; S.get = []; $('giveRobux').value = ''; $('getRobux').value = ''; renderCalc(); });
document.querySelectorAll('input[name="adMode"]').forEach((r) => r.addEventListener('change', (e) => { S.adMode = e.target.value; renderAds(); }));

document.addEventListener('click', (e) => {
  const t = e.target;
  const url = t.closest('[data-url]'); if (url) { window.jc.open(url.dataset.url); return; }
  const mini = t.closest('.mini[data-uaid]');
  if (mini) { if (mini.dataset.hold) return; const u = mini.dataset.uaid; S.give = S.give.includes(u) ? S.give.filter((x) => x !== u) : [...S.give, u]; renderCalc(); return; }
  const rc = t.closest('[data-reccalc]');
  if (rc) { const r = recCache[Number(rc.dataset.reccalc)]; if (r) { S.give = r.uaids.slice(); S.get = [r.t.id]; $('giveRobux').value = ''; $('getRobux').value = ''; setTab('calc'); } return; }
  const add = t.closest('[data-add]');
  if (add) { S.get.push(Number(add.dataset.add)); $('getSearch').value = ''; $('getResults').innerHTML = ''; renderCalc(); return; }
  const rm = t.closest('[data-rm]');
  if (rm) { if (rm.dataset.rm === 'give') S.give = S.give.filter((x) => x !== rm.dataset.key); else S.get.splice(Number(rm.dataset.key), 1); renderCalc(); return; }
  const tg = t.closest('[data-target]');
  if (tg) { S.adTarget = Number(tg.dataset.target); store.set('adTarget', S.adTarget); $('adSearch').value = ''; $('adResults').innerHTML = ''; loadAds(); renderAds(); return; }
  const act = t.closest('[data-act]');
  if (act) {
    $('modal').hidden = true;
    if (act.dataset.act === 'get') { S.get.push(Number(act.dataset.id)); setTab('calc'); }
    if (act.dataset.act === 'ads') { S.adTarget = Number(act.dataset.id); store.set('adTarget', S.adTarget); setTab('ads'); }
    return;
  }
  const open = t.closest('[data-open]'); if (open) { openItem(Number(open.dataset.open)); return; }
  if (t.id === 'modal') $('modal').hidden = true;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('modal').hidden = true; });

// status ticker
setInterval(() => {
  if (!S.updated) return;
  const s = Math.round((Date.now() - S.updated) / 1000);
  $('statusText').textContent = `Live · updated ${s < 60 ? s + 's' : Math.round(s / 60) + 'm'} ago`;
}, 1000);

// start + auto refresh
$('userName').value = S.user.name;
renderAll();
loadItems().then(loadInventory);
setInterval(loadItems, 60000);
setInterval(loadInventory, 120000);
setInterval(() => { if (S.tab === 'ads') loadAds(); }, 60000);
})();
