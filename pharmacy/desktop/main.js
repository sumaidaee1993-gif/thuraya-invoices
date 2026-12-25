const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');

if (!app.requestSingleInstanceLock()) app.quit();
let win;
function create() {
  win = new BrowserWindow({ width: 1280, height: 800, title: 'صيدليتي', icon: path.join(__dirname, 'web/icon-512.png'), webPreferences: { spellcheck: false } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https:')) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, app.isPackaged ? 'web/index.html' : '../web/index.html'));
  win.maximize();
}
app.whenReady().then(() => { Menu.setApplicationMenu(null); create(); });
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
