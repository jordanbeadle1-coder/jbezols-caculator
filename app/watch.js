// Jbezols Caculator — trade ad alerts
// Watch items, and get a Windows notification when someone posts a new
// trade ad offering one of them. Checks every minute while the app is open.
(() => {
'use strict';

const KEY = 'jc.watch';
const ADS = 'https://api.rolimons.com/tradeads/v1/getrecentads';
const ITEMS = 'https://api.rolimons.com/items/v2/itemdetails';
let watch = [];
try { watch = JSON.parse(localStorage.getItem(KEY) || '[]').map(Number).filter(Boolean); } catch (_) {}
const names = {};            // id -> { name, worth }
const seen = new Set();      // ad ids already looked at
let primed = false, unread = 0;

const css = document.createElement('style');
css.textContent = `
#watchRow{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px}
#watchRow:empty{display:none}
#watchRow .lbl{font-weight:700;color:#ffd9a8}
#watchRow .w{display:flex;align-items:center;gap:4px;background:#2a1a05;border:1px solid #5c3b00;border-radius:99px;padding:4px 6px 4px 12px;font-size:13px}
#watchRow .w span{cursor:pointer}
#watchRow .w button{padding:0 8px;background:transparent;color:#ffd9a8;font-size:15px}
#watchRow small{color:var(--mute)}
.watchBtn.on{background:linear-gradient(180deg,#f5b301,#b37f00);color:#1a1300;border:0;font-weight:800}
.nbadge{margin-left:auto;min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--red);color:#fff;font-size:12px;font-weight:800;display:inline-grid;place-items:center;animation:pop .3s ease}
#toasts{position:fixed;right:18px;bottom:18px;z-index:30;display:grid;gap:10px;width:min(360px,90vw)}
.toast{background:#141418;border:1px solid #5c3b00;border-left:4px solid #f5b301;border-radius:12px;padding:12px 14px;box-shadow:0 12px 30px rgba(0,0,0,.55);display:grid;gap:6px;animation:pop .3s ease}
.toast b{font-size:14px}.toast p{margin:0;font-size:13px;color:#cfcfd6}
.toast .acts{display:flex;gap:8px}.toast button{padding:6px 12px;font-size:13px}
`;
document.head.appendChild(css);

const toasts = document.createElement('div');
toasts.id = 'toasts';
document.body.appendChild(toasts);

const row = document.createElement('div');
row.id = 'watchRow';
const target = document.getElementById('adTarget');
target.parentNode.insertBefore(row, target);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString();
const nm = (id) => (names[id] && names[id].name) || 'Item ' + id;
function save() { try { localStorage.setItem(KEY, JSON.stringify(watch)); } catch (_) {} }

async function api(url, opts) {
  const r = await window.jc.api(url, opts || {});
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
async function loadNames() {
  try {
    const d = await api(ITEMS, { ttl: 55000 });
    for (const [id, a] of Object.entries(d.items || {})) {
      const v = Number(a[3]) > 0 ? Number(a[3]) : Math.round((Number(a[2]) || 0) * 0.85);
      names[id] = { name: String(a[0] || '').trim(), worth: v };
    }
  } catch (_) {}
}
function parseAd(a) {
  if (Array.isArray(a)) return { id: a[0], t: a[1], uid: a[2], user: a[3], offer: a[4] || {}, req: a[5] || {} };
  if (a && typeof a === 'object') return { id: a.id ?? a.ad_id, t: a.created ?? a.timestamp, uid: a.user_id ?? a.userId, user: a.username ?? a.name, offer: a.offer || {}, req: a.request || a.req || {} };
  return null;
}

/* ---------- jump to an item's ads ---------- */
function openAds(id) {
  const nav = document.querySelector('nav button[data-tab="ads"]');
  if (nav) nav.click();
  const el = document.createElement('div');
  el.dataset.target = id; el.hidden = true;
  document.body.appendChild(el); el.click(); el.remove();
}

/* ---------- unread badge on the nav button ---------- */
function badge() {
  const nav = document.querySelector('nav button[data-tab="ads"]');
  if (!nav) return;
  let b = nav.querySelector('.nbadge');
  if (!unread) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'nbadge'; nav.appendChild(b); }
  b.textContent = unread > 99 ? '99+' : unread;
}
document.querySelector('nav').addEventListener('click', (e) => {
  if (e.target.closest('button[data-tab="ads"]')) { unread = 0; badge(); }
});

/* ---------- alerts ---------- */
function alertAd(a, hits) {
  const item = nm(hits[0]);
  const others = (a.offer.items || []).filter((x) => Number(x) !== hits[0]).length;
  const want = (a.req.items || []).map(nm);
  const tags = (a.req.tags || []);
  const wantText = want.length ? want.slice(0, 2).join(', ') + (want.length > 2 ? ` +${want.length - 2}` : '') : tags.length ? tags.join(', ') : 'offers';
  const title = `New trade ad: ${item}`;
  const body = `${a.user || 'Someone'} is offering ${item}${others ? ` + ${others} more` : ''}${a.offer.robux ? ` + ${fmt(a.offer.robux)} Robux` : ''}. Wants: ${wantText}`;

  // Windows notification
  try {
    const n = new Notification(title, { body, icon: 'logo.svg' });
    n.onclick = () => { if (window.jc.focus) window.jc.focus(); openAds(hits[0]); };
  } catch (_) {}
  if (window.jc.flash) window.jc.flash();

  // in-app pop-up
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<b>🔔 ${esc(title)}</b><p>${esc(body)}</p><div class="acts"><button class="red">View ad</button><button class="ghost">Dismiss</button></div>`;
  const [view, close] = t.querySelectorAll('button');
  view.onclick = () => { openAds(hits[0]); t.remove(); };
  close.onclick = () => t.remove();
  toasts.prepend(t);
  while (toasts.children.length > 4) toasts.lastChild.remove();
  setTimeout(() => t.remove(), 20000);

  const onAds = document.querySelector('nav button[data-tab="ads"].on');
  if (!onAds || !document.hasFocus()) { unread++; badge(); }
}

async function poll() {
  if (!watch.length) return;
  try {
    if (!Object.keys(names).length) await loadNames();
    const d = await api(ADS, { ttl: 50000 });
    for (const raw of (d.trade_ads || d.tradeAds || [])) {
      const a = parseAd(raw);
      if (!a || a.id == null) continue;
      const k = String(a.id);
      if (seen.has(k)) continue;
      seen.add(k);
      if (!primed) continue;                    // first check: don't alert for old ads
      const hits = (a.offer.items || []).map(Number).filter((i) => watch.includes(i));
      if (hits.length) alertAd(a, hits);
    }
    primed = true;
  } catch (_) {}
}

/* ---------- watch list UI ---------- */
function renderRow() {
  if (!watch.length) { row.innerHTML = ''; return; }
  row.innerHTML = `<span class="lbl">🔔 Alerts on:</span>` +
    watch.map((id) => `<span class="w"><span data-wopen="${id}">${esc(nm(id))}</span><button data-wdel="${id}" title="Stop alerts">×</button></span>`).join('') +
    `<small>Checks every minute while the app is open</small>`;
}
row.addEventListener('click', (e) => {
  const o = e.target.closest('[data-wopen]'); if (o) { openAds(Number(o.dataset.wopen)); return; }
  const d = e.target.closest('[data-wdel]'); if (d) { toggle(Number(d.dataset.wdel)); }
});
function toggle(id) {
  watch = watch.includes(id) ? watch.filter((x) => x !== id) : [...watch, id];
  save(); renderRow(); addButton();
  if (watch.length && !primed) poll();
}

// add a "Notify me" button to the item card on the Find me trades tab
function currentTarget() {
  const link = target.querySelector('[data-url*="rolimons.com/item/"]');
  const m = link && link.dataset.url.match(/item\/(\d+)/);
  return m ? Number(m[1]) : 0;
}
function addButton() {
  const id = currentTarget();
  const links = target.querySelector('.links');
  if (!id || !links) return;
  let b = links.querySelector('.watchBtn');
  if (!b) {
    b = document.createElement('button');
    b.className = 'ghost watchBtn';
    b.addEventListener('click', (e) => { e.stopPropagation(); toggle(currentTarget()); });
    links.prepend(b);
  }
  const on = watch.includes(id);
  const label = on ? '🔔 Alerts on' : '🔔 Notify me';
  if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
  if (b.textContent !== label) b.textContent = label;   // only touch the page when something changed
}
new MutationObserver(addButton).observe(target, { childList: true, subtree: true });

/* ---------- start ---------- */
try { if (Notification.permission === 'default') Notification.requestPermission(); } catch (_) {}
(async () => { if (watch.length) { await loadNames(); renderRow(); } poll(); })();
setInterval(poll, 60000);
})();
