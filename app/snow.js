// Jbezols Caculator — snowy background
(() => {
'use strict';

const KEY = 'jc.snow';
let on = true;
try { on = localStorage.getItem(KEY) !== 'off'; } catch (_) {}

// styles: canvas sits behind the app, sidebar turns see-through so snow shows
const css = document.createElement('style');
css.textContent = `
#snow{position:fixed;inset:0;width:100vw;height:100vh;z-index:0;pointer-events:none;transition:opacity .6s}
#side,main{position:relative;z-index:1}
#side{background:linear-gradient(180deg,rgba(28,6,8,.82),rgba(11,11,13,.55) 45%,rgba(11,11,13,.35))}
body.snowy{background:radial-gradient(ellipse at 50% -10%,#1d1f2b 0%,#0b0b0d 55%)}
#snowBtn{display:flex;align-items:center;justify-content:center;gap:8px}
#snowBtn.off{opacity:.6}
`;
document.head.appendChild(css);

const cv = document.createElement('canvas');
cv.id = 'snow';
document.body.prepend(cv);
const ctx = cv.getContext('2d');

// toggle button above Refresh
const btn = document.createElement('button');
btn.id = 'snowBtn';
const status = document.querySelector('.status');
if (status) status.insertBefore(btn, document.getElementById('refresh'));
function label() { btn.textContent = on ? '❄ Snow: on' : '❄ Snow: off'; btn.classList.toggle('off', !on); }

const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let W = 0, H = 0, dpr = 1, flakes = [], t = 0, raf = 0;

function size() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.min(260, Math.round(W * H / 7000));
  while (flakes.length < n) flakes.push(flake(true));
  flakes.length = n;
}
function flake(anywhere) {
  const depth = Math.random();                 // 0 = far, 1 = near
  return {
    x: Math.random() * W,
    y: anywhere ? Math.random() * H : -10,
    r: 0.6 + depth * 2.4,
    vy: 0.25 + depth * 1.1,
    sway: 0.4 + Math.random() * 1.2,
    phase: Math.random() * Math.PI * 2,
    a: 0.25 + depth * 0.6,
  };
}
function drift() {
  // soft snow piling up along the bottom edge
  const g = ctx.createLinearGradient(0, H - 70, 0, H);
  g.addColorStop(0, 'rgba(235,240,255,0)');
  g.addColorStop(1, 'rgba(235,240,255,.16)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 20) ctx.lineTo(x, H - 26 - Math.sin(x / 90) * 10 - Math.sin(x / 37) * 5);
  ctx.lineTo(W, H);
  ctx.fill();
}
function frame() {
  t += 1;
  ctx.clearRect(0, 0, W, H);
  for (const f of flakes) {
    if (!still) {
      f.y += f.vy;
      f.x += Math.sin(t / 60 + f.phase) * f.sway * 0.35 + 0.15;
      if (f.y > H + 6) Object.assign(f, flake(false));
      if (f.x > W + 6) f.x = -6;
    }
    ctx.globalAlpha = f.a;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  drift();
  if (!still) raf = requestAnimationFrame(frame);
}
function start() { cancelAnimationFrame(raf); if (on && !document.hidden) frame(); }
function apply() {
  label();
  cv.style.opacity = on ? '1' : '0';
  document.body.classList.toggle('snowy', on);
  if (on) start(); else cancelAnimationFrame(raf);
}

btn.addEventListener('click', () => {
  on = !on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (_) {}
  apply();
});
window.addEventListener('resize', () => { size(); if (on) start(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(raf); else if (on) start(); });

size();
apply();
})();
