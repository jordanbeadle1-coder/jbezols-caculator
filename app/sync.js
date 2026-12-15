// Jbezols Caculator — instant inventory refresh after trades
// Watches your Roblox inventory directly. When items leave or arrive, the
// whole app (inventory, calculator, recommended, goal, progress) refreshes.
// It checks every 45s, and every 10s for 5 minutes after you send a trade
// or come back to the app.
(() => {
'use strict';

const get = (k, d) => { try { const v = localStorage.getItem('jc.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let last = null;          // uaid -> { id, name }
let boostUntil = 0, busy = false, lastRun = 0;

async function api(url, opts) { const r = await window.jc.api(url, opts || {}); if (!r.ok) throw new Error(r.error); return r.data; }

// read the inventory straight from Roblox (all pages)
async function robloxInventory(uid) {
  const out = {}; let cursor = '', pages = 0, holdField = false;
  do {
    const d = await api(`https://inventory.roblox.com/v1/users/${uid}/assets/collectibles?limit=100&sortOrder=Asc${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    for (const a of (d.data || [])) {
      if ('isOnHold' in a) holdField = true;
      out[String(a.userAssetId)] = { id: Number(a.assetId), name: a.name || 'Item ' + a.assetId, hold: !!a.isOnHold };
    }
    cursor = d.nextPageCursor || ''; pages++;
  } while (cursor && pages < 20);
  return { inv: out, holdField };
}

function toast(title, body) {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:30;display:grid;gap:10px;width:min(360px,90vw)'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast';
  t.style.cssText = 'background:#141418;border:1px solid #166534;border-left:4px solid #22c55e;border-radius:12px;padding:12px 14px;box-shadow:0 12px 30px rgba(0,0,0,.55);display:grid;gap:6px';
  t.innerHTML = `<b style="font-size:14px">${esc(title)}</b><p style="margin:0;font-size:13px;color:#cfcfd6">${body}</p>`;
  box.prepend(t);
  setTimeout(() => t.remove(), 12000);
}

async function check(force) {
  if (busy) return;
  const now = Date.now();
  const every = now < boostUntil ? 10e3 : 45e3;
  if (!force && now - lastRun < every - 500) return;
  busy = true; lastRun = now;
  const user = get('user', { name: 'Jbezoi', id: 995393859 });
  const rolUrl = 'https://api.rolimons.com/players/v1/playerassets/' + user.id;
  try {
    const { inv, holdField } = await robloxInventory(user.id);
    const keys = Object.keys(inv);
    // build the inventory in the same shape the app already uses, and hand it over on every check,
    // so a slower Rolimons scan can never bring back items you already traded away
    let holds = holdField ? keys.filter((u) => inv[u].hold) : [];
    if (!holdField) { try { const r = await api(rolUrl, { ttl: 60000 }); holds = (r.holds || []).map(String).filter((u) => u in inv); } catch (_) {} }
    const playerAssets = {};
    for (const u of keys) (playerAssets[inv[u].id] = playerAssets[inv[u].id] || []).push(Number(u));
    if (window.jc.prime) await window.jc.prime(rolUrl, { success: true, playerAssets, holds: holds.map(Number), playerPrivacyEnabled: false });
    if (last) {
      const lost = Object.keys(last).filter((u) => !(u in inv));
      const gained = keys.filter((u) => !(u in last));
      if (lost.length || gained.length) {
        document.getElementById('refresh')?.click();
        window.dispatchEvent(new CustomEvent('jc:inventory-changed'));
        const names = (arr, src) => arr.map((u) => esc(src[u].name)).join(', ');
        toast('🔄 Inventory updated', `${lost.length ? `<span style="color:#ff8a8a">Gone: ${names(lost, last)}</span><br>` : ''}${gained.length ? `<span style="color:#86efac">New: ${names(gained, inv)}</span>` : ''}`);
        boostUntil = Date.now() + 5 * 60e3;   // more trades often follow, keep checking fast
      }
    }
    last = inv;
  } catch (_) {
    // inventory private or Roblox busy: fall back to a fresh Rolimons read
    if (force) { try { await api(rolUrl); document.getElementById('refresh')?.click(); } catch (_) {} }
  }
  busy = false;
}

function boost() { boostUntil = Date.now() + 5 * 60e3; check(true); }

// sending a trade, or coming back to the app, starts fast checking
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-url]');
  if (b && /\/trade|\/trades/.test(b.dataset.url)) boostUntil = Date.now() + 5 * 60e3;
}, true);
window.addEventListener('focus', boost);
document.addEventListener('visibilitychange', () => { if (!document.hidden) boost(); });
// switching to another Roblox user starts over
document.getElementById('userForm')?.addEventListener('submit', () => { last = null; setTimeout(() => check(true), 1500); });

check(true);
setInterval(() => check(false), 5e3);
})();
