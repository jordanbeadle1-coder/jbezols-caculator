// Jbezols Caculator — Progress tracker
// Saves a snapshot of your inventory's worth over time, spots trades you
// made, and shows whether you're actually growing: from trades vs the market.
(() => {
'use strict';

const ITEMS = 'https://api.rolimons.com/items/v2/itemdetails';
const get = (k, d) => { try { const v = localStorage.getItem('jc.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
const set = (k, v) => { try { localStorage.setItem('jc.' + k, JSON.stringify(v)); } catch (_) {} };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString();
const sign = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
const HOUR = 3600e3, DAY = 24 * HOUR;

const P = { items: {}, user: null, data: null, range: get('progRange', '30d'), metric: get('progMetric', 'w') };

/* ---------- page parts ---------- */
const css = document.createElement('style');
css.textContent = `
.phead{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,2fr);gap:16px;margin-bottom:16px}
.pbig{background:linear-gradient(135deg,#3a0507,#141418 65%);border:1px solid #4a1013;border-radius:18px;padding:18px 20px}
.pbig small{color:var(--mute);font-weight:700;letter-spacing:.08em;font-size:12px}
.pbig b{display:block;font-size:40px;font-weight:900;line-height:1.1}
.pbig .chg{font-size:17px;font-weight:800}
.pcards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.pcard{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 14px}
.pcard small{display:block;color:var(--mute);font-size:12px}
.pcard b{font-size:20px;font-weight:800}
.up{color:var(--win)}.down{color:var(--loss)}.flat{color:var(--mute)}
.pchart{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:14px 16px;margin-bottom:16px}
.pchart .bar{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;margin-bottom:8px}
.seg{display:inline-flex;background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:3px;gap:2px}
.seg button{padding:6px 12px;background:transparent;font-size:13px;border-radius:8px}
.seg button.on{background:linear-gradient(180deg,var(--red),var(--red2));color:#fff;font-weight:700}
#pSvg{width:100%;height:260px;display:block}
#pTip{position:fixed;pointer-events:none;background:#0b0b0d;border:1px solid #4a1013;border-radius:8px;padding:6px 10px;font-size:13px;z-index:40;display:none}
.psplit{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:14px 16px;margin-bottom:16px;display:grid;gap:10px}
.psplit .row2{display:grid;grid-template-columns:150px minmax(0,1fr) 110px;gap:10px;align-items:center;font-size:14px}
.psplit .track2{height:12px;border-radius:6px;background:#1d1d23;position:relative;overflow:hidden}
.psplit .track2 i{position:absolute;top:0;bottom:0;border-radius:6px}
.psplit .track2 .mid{position:absolute;left:50%;top:-2px;bottom:-2px;width:2px;background:#444}
.plog{display:grid;gap:8px}
.pev{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:10px 12px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;font-size:14px}
.pev .its{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.pev .it{background:var(--panel2);border-radius:8px;padding:3px 8px;font-size:13px}
.pev .lost{text-decoration:line-through;opacity:.7}
@media (max-width:1000px){.phead{grid-template-columns:1fr}}
`;
document.head.appendChild(css);

const nav = document.querySelector('nav');
const navBtn = document.createElement('button');
navBtn.dataset.tab = 'prog';
navBtn.innerHTML = '<i>📈</i>Progress';
nav.insertBefore(navBtn, nav.querySelector('[data-tab="live"]'));

const sec = document.createElement('section');
sec.id = 'tab-prog'; sec.className = 'tab';
sec.innerHTML = `<header class="top"><div><h1>Progress</h1><p class="mute" id="pSub">Your inventory's worth over time, saved every time the app checks.</p></div></header><div id="pBody"></div>`;
document.querySelector('main').appendChild(sec);
const tip = document.createElement('div'); tip.id = 'pTip'; document.body.appendChild(tip);

/* ---------- data ---------- */
async function api(url, opts) { const r = await window.jc.api(url, opts || {}); if (!r.ok) throw new Error(r.error); return r.data; }
const worthOf = (it) => !it ? 0 : it.value > 0 ? it.value : Math.round(it.rap * get('nvPct', 85) / 100);
function store(uid) { return get('progress.' + uid, { snaps: [], events: [], inv: null }); }

async function snapshot() {
  try {
    const d = await api(ITEMS, { ttl: 55000 });
    const items = {};
    for (const [id, a] of Object.entries(d.items || {})) items[id] = { name: String(a[0] || '').trim(), rap: Math.max(0, Number(a[2]) || 0), value: Number(a[3]) > 0 ? Number(a[3]) : 0 };
    P.items = items;
    const user = get('user', { name: 'Jbezoi', id: 995393859 });
    P.user = user;
    const p = await api('https://api.rolimons.com/players/v1/playerassets/' + user.id, { ttl: 60000 });
    const inv = {};
    for (const [aid, uaids] of Object.entries(p.playerAssets || {})) for (const u of (uaids || [])) inv[String(u)] = Number(aid);
    const S = store(user.id);
    if (!get('progFix1', false)) {            // undo the back-and-forth from v1.7.0 (fake trades + jumpy points)
      const cut = Date.parse('2026-12-15T23:00:00Z');
      S.events = S.events.filter((e) => e.t < cut);
      const keep = S.snaps.filter((x) => x.t < cut);
      S.snaps = keep.length ? keep : [];
      S.inv = null;
      set('progFix1', true);
    }
    const now = Date.now();
    let w = 0, v = 0, r = 0, n = 0;
    for (const aid of Object.values(inv)) { const it = items[aid]; if (!it) continue; w += worthOf(it); v += it.value; r += it.rap; n++; }

    // spot trades: items that left and items that arrived since last check
    let changed = false;
    if (S.inv) {
      const lost = Object.keys(S.inv).filter((u) => !(u in inv)).map((u) => S.inv[u]);
      const gained = Object.keys(inv).filter((u) => !(u in S.inv)).map((u) => inv[u]);
      if (lost.length || gained.length) {
        changed = true;
        const delta = gained.reduce((s, id) => s + worthOf(items[id]), 0) - lost.reduce((s, id) => s + worthOf(items[id]), 0);
        S.events.push({ t: now, lost, gained, delta });
        if (S.events.length > 300) S.events.splice(0, S.events.length - 300);
      }
    }
    S.inv = inv;
    const last = S.snaps[S.snaps.length - 1];
    if (!last || changed || now - last.t >= 30 * 60e3) {
      S.snaps.push({ t: now, w, v, r, n });
      if (S.snaps.length > 3000) S.snaps = S.snaps.filter((_, i) => i % 2 === 0 || i > 1500); // thin out old points
    } else {
      Object.assign(last, { w, v, r, n });  // keep the newest point current
    }
    set('progress.' + user.id, S);
    P.data = S;
  } catch (_) {
    if (P.user) P.data = store(P.user.id);
  }
  render();
}

/* ---------- helpers ---------- */
function at(snaps, t) {            // value at or just before time t
  let best = null;
  for (const s of snaps) { if (s.t <= t) best = s; else break; }
  return best;
}
function chg(now, then, key) {
  if (!then) return '<span class="flat">not enough history yet</span>';
  const d = now[key] - then[key], pct = then[key] ? d / then[key] * 100 : 0;
  return `<span class="${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}">${d > 0 ? '▲' : d < 0 ? '▼' : '•'} ${sign(d)} (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)</span>`;
}
const nm = (id) => (P.items[id] && P.items[id].name) || 'Item ' + id;
const dstr = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const tstr = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ---------- render ---------- */
function render() {
  if (!document.getElementById('tab-prog').classList.contains('on')) return;
  const body = document.getElementById('pBody');
  const S = P.data;
  if (!S || !S.snaps.length) { body.innerHTML = '<div class="empty">Taking your first snapshot…</div>'; return; }
  const snaps = S.snaps, now = snaps[snaps.length - 1], first = snaps[0];
  const key = P.metric, label = { w: 'Trade worth', v: 'Total value', r: 'Total RAP' }[key];
  const ago = (ms) => { const t = now.t - ms; return first.t <= t ? at(snaps, t) : null; };
  const best = snaps.reduce((m, s) => (s[key] > m[key] ? s : m), snaps[0]);
  document.getElementById('pSub').textContent = `${P.user ? P.user.name : ''} · tracking since ${dstr(first.t)} · ${snaps.length} snapshot${snaps.length > 1 ? 's' : ''}`;

  const tradeGain = S.events.reduce((s, e) => s + e.delta, 0);
  const total = now.w - first.w, market = total - tradeGain;

  let html = `<div class="phead">
    <div class="pbig"><small>${label.toUpperCase()} NOW</small><b>${fmt(now[key])}</b><div class="chg">${snaps.length > 1 ? chg(now, first, key) + ` <span class="mute" style="font-size:13px;font-weight:600">since ${dstr(first.t)}</span>` : '<span class="flat">Tracking started. Check back tomorrow.</span>'}</div></div>
    <div class="pcards">
      <div class="pcard"><small>Last 24 hours</small><b>${chg(now, ago(DAY), key)}</b></div>
      <div class="pcard"><small>Last 7 days</small><b>${chg(now, ago(7 * DAY), key)}</b></div>
      <div class="pcard"><small>Last 30 days</small><b>${chg(now, ago(30 * DAY), key)}</b></div>
      <div class="pcard"><small>All-time high</small><b>${fmt(best[key])}</b> <span class="mute" style="font-size:12px">${dstr(best.t)}</span></div>
    </div></div>`;

  html += `<div class="pchart"><div class="bar">
      <div class="seg" id="pMetric">${[['w', 'Trade worth'], ['v', 'Value'], ['r', 'RAP']].map(([k, l]) => `<button data-m="${k}" class="${k === key ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg" id="pRange">${['24h', '7d', '30d', 'all'].map((r) => `<button data-r="${r}" class="${r === P.range ? 'on' : ''}">${r === 'all' ? 'All' : r}</button>`).join('')}</div>
    </div><svg id="pSvg"></svg></div>`;

  // where the growth came from
  if (snaps.length > 1) {
    const span = Math.max(Math.abs(tradeGain), Math.abs(market), 1);
    const barOf = (x) => { const w = Math.abs(x) / span * 50; return x >= 0 ? `left:50%;width:${w}%;background:var(--win)` : `left:${50 - w}%;width:${w}%;background:var(--loss)`; };
    html += `<div class="psplit"><b>Where your change in trade worth came from</b>
      <div class="row2"><span>Your trades</span><div class="track2"><i style="${barOf(tradeGain)}"></i><span class="mid"></span></div><b class="${tradeGain >= 0 ? 'up' : 'down'}">${sign(tradeGain)}</b></div>
      <div class="row2"><span>Market moves</span><div class="track2"><i style="${barOf(market)}"></i><span class="mid"></span></div><b class="${market >= 0 ? 'up' : 'down'}">${sign(market)}</b></div>
      <div class="mute" style="font-size:13px">"Your trades" is how much value you gained or lost in the trades the app spotted. "Market moves" is your items' values going up or down on their own.</div></div>`;
  }

  // trade log
  html += `<h2 style="margin:6px 0 10px">Trades spotted</h2>`;
  html += S.events.length ? '<div class="plog">' + S.events.slice().reverse().slice(0, 40).map((e) =>
    `<div class="pev"><div><div class="mute" style="font-size:12px">${tstr(e.t)}</div><div class="its">${e.lost.map((id) => `<span class="it lost">${esc(nm(id))}</span>`).join('')}${e.lost.length && e.gained.length ? ' → ' : ''}${e.gained.map((id) => `<span class="it">${esc(nm(id))}</span>`).join('')}</div></div>
      <b class="${e.delta > 0 ? 'up' : e.delta < 0 ? 'down' : 'flat'}">${e.delta > 0 ? 'WIN ' : e.delta < 0 ? 'LOSS ' : ''}${sign(e.delta)}</b></div>`).join('') + '</div>'
    : '<div class="empty">No trades spotted yet. When items leave or join your inventory, they show up here with how much you won or lost.</div>';

  body.innerHTML = html;
  drawChart();
}

function drawChart() {
  const svg = document.getElementById('pSvg'); if (!svg || !P.data) return;
  const key = P.metric, snaps = P.data.snaps;
  const W = svg.clientWidth || 800, H = 260, padL = 64, padR = 14, padT = 14, padB = 28;
  const now = snaps[snaps.length - 1].t;
  const span = { '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY, all: Infinity }[P.range];
  let pts = snaps.filter((s) => s.t >= now - span);
  const before = at(snaps, now - span);
  if (before && pts[0] !== before && span !== Infinity) pts = [before, ...pts];
  if (pts.length < 2) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#9a9aa3" font-size="14">The line appears after the next snapshot (about 30 minutes, or right after a trade).</text>`;
    return;
  }
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  let lo = Math.min(...pts.map((p) => p[key])), hi = Math.max(...pts.map((p) => p[key]));
  if (hi === lo) { hi += 1; lo -= 1; }
  const padV = (hi - lo) * 0.12; lo -= padV; hi += padV;
  const x = (t) => padL + (t - t0) / Math.max(1, t1 - t0) * (W - padL - padR);
  const y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
  const up = pts[pts.length - 1][key] >= pts[0][key];
  const col = up ? '#22c55e' : '#ff3b3b';
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => { const v = lo + (hi - lo) * f; return `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" stroke="#26262c"/><text x="${padL - 8}" y="${y(v) + 4}" text-anchor="end" fill="#9a9aa3" font-size="11">${fmt(v)}</text>`; }).join('');
  const xl = [t0, (t0 + t1) / 2, t1].map((t, i) => `<text x="${x(t)}" y="${H - 8}" text-anchor="${['start', 'middle', 'end'][i]}" fill="#9a9aa3" font-size="11">${t1 - t0 < 2 * DAY ? new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : dstr(t)}</text>`).join('');
  const evs = P.data.events.filter((e) => e.t >= t0).map((e) => { const s = at(pts, e.t) || pts[0]; return `<circle cx="${x(e.t)}" cy="${y(s[key])}" r="5" fill="${e.delta >= 0 ? '#22c55e' : '#ff3b3b'}" stroke="#0b0b0d" stroke-width="2"/>`; }).join('');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    ${grid}${xl}<path d="${line}L${x(t1)},${H - padB}L${x(t0)},${H - padB}Z" fill="url(#pg)"/><path d="${line}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>${evs}
    <line id="pCross" y1="${padT}" y2="${H - padB}" stroke="#fff" stroke-opacity=".3" style="display:none"/>`;
  svg.onmousemove = (e) => {
    const r = svg.getBoundingClientRect(), mx = (e.clientX - r.left) * (W / r.width);
    let nearest = pts[0]; for (const p of pts) if (Math.abs(x(p.t) - mx) < Math.abs(x(nearest.t) - mx)) nearest = p;
    const c = svg.querySelector('#pCross'); c.setAttribute('x1', x(nearest.t)); c.setAttribute('x2', x(nearest.t)); c.style.display = '';
    tip.style.display = 'block'; tip.style.left = (e.clientX + 14) + 'px'; tip.style.top = (e.clientY - 10) + 'px';
    tip.innerHTML = `<b>${fmt(nearest[key])}</b><br><span class="mute">${tstr(nearest.t)} · ${nearest.n} items</span>`;
  };
  svg.onmouseleave = () => { tip.style.display = 'none'; const c = svg.querySelector('#pCross'); if (c) c.style.display = 'none'; };
}

/* ---------- events ---------- */
sec.addEventListener('click', (e) => {
  const m = e.target.closest('[data-m]'); if (m) { P.metric = m.dataset.m; set('progMetric', P.metric); render(); return; }
  const r = e.target.closest('[data-r]'); if (r) { P.range = r.dataset.r; set('progRange', P.range); render(); }
});
nav.addEventListener('click', (e) => { if (e.target.closest('button[data-tab="prog"]')) setTimeout(render, 0); });
window.addEventListener('resize', () => { if (document.getElementById('tab-prog').classList.contains('on')) drawChart(); });

snapshot();
setInterval(snapshot, 5 * 60e3);   // checks every 5 minutes, saves a point every 30 minutes or after a trade
})();
