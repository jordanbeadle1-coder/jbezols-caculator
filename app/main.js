// Jbezols Caculator — main process
const { app, BrowserWindow, ipcMain, shell, nativeImage } = require('electron');
const path = require('path');

app.setName('Jbezols Caculator');
if (process.platform === 'win32') app.setAppUserModelId('com.jbezoi.caculator');

const ICON = nativeImage.createFromPath(path.join(__dirname, 'icon.png'));

// Only these hosts can be called from the app
const ALLOWED = new Set([
  'api.rolimons.com',
  'www.rolimons.com',
  'users.roblox.com',
  'thumbnails.roblox.com',
  'inventory.roblox.com',
]);

// Small cache so we don't hit rate limits
const cache = new Map();

async function request(url, opts = {}, ttlMs = 0) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !ALLOWED.has(u.hostname)) throw new Error('Blocked host: ' + u.hostname);
  const key = (opts.method || 'GET') + ' ' + url + ' ' + (opts.body || '');
  const hit = cache.get(key);
  if (ttlMs && hit && Date.now() - hit.t < ttlMs) return hit.data;
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'JbezolsCaculator/1.0' },
    body: opts.body,
  });
  if (res.status === 429) {
    if (hit) return hit.data; // rate limited: fall back to last good data
    throw new Error('Rate limited, try again in a minute');
  }
  if (!res.ok) {
    if (hit) return hit.data;
    throw new Error('HTTP ' + res.status);
  }
  const data = await res.json();
  cache.set(key, { t: Date.now(), data });   // fresh reads also refresh the cache
  return data;
}

ipcMain.handle('api', async (_e, { url, method, body, ttl }) => {
  try {
    const data = await request(url, { method, body: body ? JSON.stringify(body) : undefined }, ttl || 0);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

// the inventory watcher hands over a fresh inventory so every tab sees it at once
ipcMain.handle('prime', async (_e, { url, data }) => {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && ALLOWED.has(u.hostname)) cache.set('GET ' + url + ' ', { t: Date.now(), data });
  } catch (_) {}
});

ipcMain.handle('open', async (_e, url) => {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && (u.hostname.endsWith('roblox.com') || u.hostname.endsWith('rolimons.com'))) {
      await shell.openExternal(url);
    }
  } catch (_) {}
});

// trade-ad alerts: bring the app to the front, or flash it in the taskbar
ipcMain.on('focus', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
});
ipcMain.on('flash', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w && !w.isFocused()) w.flashFrame(true);
});

/* ---------------- auto-update ----------------
   On every launch the app checks GitHub for a newer version.json.
   If there is one, it downloads the listed files into this app folder
   and restarts once, so the new version opens. */
const fs = require('fs');
const UPDATE_BASE = 'https://raw.githubusercontent.com/jordanbeadle1-coder/jbezols-caculator/main/app/';
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

function localVersion() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'version.json'), 'utf8')).version || '0.0.0'; }
  catch (_) { return '0.0.0'; }
}
function newer(a, b) { // is a newer than b
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}
const API_BASE = 'https://api.github.com/repos/jordanbeadle1-coder/jbezols-caculator/contents/app/';
async function fetchText(url, ms, headers) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'JbezolsCaculator', ...headers } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}
// GitHub API first (always the newest file), raw link as backup
async function getText(url, ms) {
  const name = url.slice(UPDATE_BASE.length);
  try { return await fetchText(API_BASE + name + '?ref=main', ms, { Accept: 'application/vnd.github.raw' }); }
  catch (_) { return await fetchText(url + '?t=' + Date.now(), ms, {}); }
}
async function checkForUpdate(say) {
  try {
    say('Checking for updates…');
    const remote = JSON.parse(await getText(UPDATE_BASE + 'version.json', 5000));
    const mine = localVersion();
    if (!remote.version || !newer(remote.version, mine)) { say('Up to date · v' + mine); return false; }
    say('Updating to v' + remote.version + '…');
    const files = (remote.files || []).filter((f) => SAFE_NAME.test(f));
    const got = {};
    for (const f of files) got[f] = await getText(UPDATE_BASE + f, 15000); // download all first
    for (const f of files) {                                                 // then swap them in
      const dest = path.join(__dirname, f), tmp = dest + '.new';
      fs.writeFileSync(tmp, got[f]);
      fs.renameSync(tmp, dest);
    }
    fs.writeFileSync(path.join(__dirname, 'version.json'), JSON.stringify(remote, null, 2));
    say('Updated to v' + remote.version + '!');
    return true;
  } catch (err) {
    say('Update failed: ' + (err && err.code === 'EPERM' || err && err.code === 'EACCES' ? 'move the app folder out of the zip / Program Files' : String(err && err.message || err)).slice(0, 60));
    await new Promise((r) => setTimeout(r, 1500));
    return false;
  }
}

async function createWindows() {
  const splash = new BrowserWindow({
    width: 460, height: 460, frame: false, transparent: true, resizable: false,
    alwaysOnTop: true, center: true, skipTaskbar: false, icon: ICON,
    backgroundColor: '#00000000',
    webPreferences: { contextIsolation: true },
  });
  splash.loadFile(path.join(__dirname, 'splash.html'));
  const t0 = Date.now();
  const say = (msg) => { if (!splash.isDestroyed()) splash.webContents.executeJavaScript('window.setStatus && setStatus(' + JSON.stringify(msg) + ')').catch(() => {}); };
  await new Promise((r) => splash.webContents.once('did-finish-load', r));
  if (await checkForUpdate(say)) {
    setTimeout(() => { app.relaunch(); app.exit(0); }, 900);
    return;
  }

  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600, show: false,
    backgroundColor: '#0b0b0d', icon: ICON, title: 'Jbezols Caculator',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.on('focus', () => win.flashFrame(false));
  win.loadFile(path.join(__dirname, 'index.html'));

  // Links open in the real browser
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });

  let ready = false, splashDone = false;
  const tryShow = () => {
    if (!ready || !splashDone) return;
    win.show();
    win.focus();
    if (!splash.isDestroyed()) splash.close();
  };
  win.once('ready-to-show', () => { ready = true; tryShow(); });
  setTimeout(() => { splashDone = true; tryShow(); }, Math.max(0, 3200 - (Date.now() - t0)));
}

// only one copy of the app at a time
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(createWindows);
app.on('window-all-closed', () => app.quit());
