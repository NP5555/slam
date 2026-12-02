'use strict';

const { app, BrowserWindow, ipcMain, clipboard, Menu, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { scanPorts, terminateProcess, stopContainer } = require('./services/ports');
const { scanCache, cleanCache } = require('./services/cache');
const { getSystemStats } = require('./services/system');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let mainWindow = null;

function sendWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('window:state', {
    maximized: mainWindow.isMaximized(),
    fullscreen: mainWindow.isFullScreen(),
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 650,
    show: false,
    frame: false,
    backgroundColor: '#080a09',
    title: 'Slam',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged,
      backgroundThrottling: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  Menu.setApplicationMenu(null);

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    sendWindowState();
  });

  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('enter-full-screen', sendWindowState);
  mainWindow.on('leave-full-screen', sendWindowState);

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (
      !app.isPackaged &&
      input.type === 'keyDown' &&
      input.key.toLowerCase() === 'i' &&
      (input.control || input.meta) &&
      input.shift
    ) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  if (process.env.SLAM_CAPTURE) {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const image = await mainWindow.webContents.capturePage();
        await fs.writeFile(process.env.SLAM_CAPTURE, image.toPNG());
        if (process.env.SLAM_CAPTURE_EXIT === '1') app.quit();
      }, Number(process.env.SLAM_CAPTURE_DELAY || 2600));
    });
  }
}

app.setName('Slam');

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, _permission, callback) => callback(false)
  );

  ipcMain.handle('ports:scan', () => scanPorts());
  ipcMain.handle('ports:terminate', (_event, payload) =>
    terminateProcess({
      pid: Number(payload?.pid),
      signal: payload?.signal === 'SIGKILL' ? 'SIGKILL' : 'SIGTERM',
    })
  );
  ipcMain.handle('ports:stop-container', (_event, name) =>
    stopContainer({ name: typeof name === 'string' ? name : '' })
  );

  ipcMain.handle('cache:scan', () => scanCache());
  ipcMain.handle('cache:clean', (event, ids) => {
    const safeIds = Array.isArray(ids)
      ? ids.filter((id) => typeof id === 'string').slice(0, 20)
      : [];
    return cleanCache(safeIds, event.sender);
  });

  ipcMain.handle('system:stats', () => getSystemStats());

  ipcMain.handle('clipboard:write', (_event, text) => {
    if (typeof text !== 'string' || text.length > 100_000) return false;
    clipboard.writeText(text);
    return true;
  });

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:is-maximized', () => Boolean(mainWindow?.isMaximized()));
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
  }));

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
