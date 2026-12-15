// Jbezols Caculator — Refresh button pulls brand-new data
// Normally the app reuses data for up to a minute so it doesn't hit rate
// limits. Clicking Refresh skips that and asks Rolimons again right away.
(() => {
'use strict';

const btn = document.getElementById('refresh');
if (!btn) return;
const get = (k, d) => { try { const v = localStorage.getItem('jc.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
let passing = false, busy = false;

btn.addEventListener('click', async (e) => {
  if (passing) return;                 // let the app's own refresh run on the second click
  e.stopImmediatePropagation();
  if (busy) return;
  busy = true;
  const label = btn.textContent;
  btn.textContent = 'Refreshing…';
  btn.style.opacity = '.7';
  const user = get('user', { id: 995393859 });
  // no "ttl" = always a fresh read, which also replaces the saved copy every tab uses
  const jobs = [
    window.jc.api('https://api.rolimons.com/players/v1/playerassets/' + user.id),
    window.jc.api('https://api.rolimons.com/items/v2/itemdetails'),
  ];
  const res = await Promise.allSettled(jobs);
  const ok = res.every((r) => r.status === 'fulfilled' && r.value && r.value.ok);
  passing = true; btn.click(); passing = false;   // now redraw everything with the fresh data
  btn.textContent = ok ? 'Refreshed ✓' : 'Rolimons busy, try again';
  btn.style.opacity = '';
  setTimeout(() => { btn.textContent = label; busy = false; }, ok ? 1500 : 3000);
}, true);
})();
