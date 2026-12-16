// Jbezols Caculator — Discord status (Rich Presence)
// Shows "Playing Jbezols Caculator" on your Discord profile with your trade
// worth and what you're doing in the app. Turn it on/off in the sidebar.
(() => {
'use strict';

if (!window.jc || !window.jc.discord) return;
const KEY = 'jc.discord';
let on = true;
try { on = localStorage.getItem(KEY) !== 'off'; } catch (_) {}
const get = (k, d) => { try { const v = localStorage.getItem('jc.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
const started = Date.now();
let lastSent = '';

const btn = document.createElement('button');
btn.id = 'discordBtn';
const status = document.querySelector('.status');
if (status) status.insertBefore(btn, document.getElementById('refresh'));
function label() { btn.textContent = on ? '🎮 Discord status: on' : '🎮 Discord status: off'; btn.style.opacity = on ? '' : '.6'; }

const DOING = {
  inv: 'Checking inventory',
  prog: 'Checking progress',
  live: 'Watching live values',
  calc: 'Calculating a trade',
  rec: 'Finding good trades',
  goal: 'Planning an end goal',
  ads: 'Hunting trade ads',
};

function activity() {
  const tab = (document.querySelector('nav button.on') || {}).dataset?.tab || 'inv';
  const worth = (document.querySelector('#invStats .stat.hot b') || {}).textContent || '';
  let doing = DOING[tab] || 'Trading limiteds';
  if (tab === 'goal') {
    const g = document.querySelector('#goalBody .goalcard h2');
    if (g) doing = 'Going for ' + g.textContent;
  }
  const user = get('user', { id: 995393859 });
  return {
    details: worth ? `Trade worth ${worth}` : 'Trading Roblox limiteds',
    state: doing.slice(0, 120),
    timestamps: { start: started },
    assets: { large_image: 'logo', large_text: 'Jbezols Caculator' },
    buttons: [{ label: 'My Rolimons', url: `https://www.rolimons.com/player/${Number(user.id) || 995393859}` }],
  };
}

function send(force) {
  if (!on) return;
  const a = activity();
  const sig = a.details + '|' + a.state;
  if (!force && sig === lastSent) return;
  lastSent = sig;
  window.jc.discord(a);
}

btn.addEventListener('click', () => {
  on = !on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (_) {}
  label();
  if (on) send(true); else { lastSent = ''; window.jc.discord(null); }
});
document.querySelector('nav').addEventListener('click', () => setTimeout(() => send(false), 300));

label();
setTimeout(() => send(true), 4000);          // after the inventory loads
setInterval(() => send(false), 20000);       // keep it up to date
})();
