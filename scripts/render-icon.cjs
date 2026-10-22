// Renders build/icon.svg → build/icon.png (1024×1024) with Electron's Chromium, so no image
// tooling is needed. electron-builder derives .icns/.ico from build/icon.png.
// Usage: npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'build/icon.svg'), 'utf8');
const SIZE = 1024;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: SIZE, height: SIZE, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const img = `<img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${SIZE}" height="${SIZE}">`;
  await win.loadURL(`data:text/html;base64,${Buffer.from(`<body style="margin:0;background:transparent">${img}</body>`).toString('base64')}`);
  await new Promise((r) => setTimeout(r, 300));
  const shot = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
  fs.writeFileSync(path.join(root, 'build/icon.png'), shot.resize({ width: SIZE, height: SIZE }).toPNG());
  app.quit();
});
