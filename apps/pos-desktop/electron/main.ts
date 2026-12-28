import fs from 'node:fs';
import https from 'node:https';
import http from 'node:http';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, net } from 'electron';
import { autoUpdater } from 'electron-updater';
import { getSystemPrinters, printHtmlSilent, type PrintHtmlOptions } from './printerBridge';
import { initLocalDb } from './sqliteDb';
import {
  createOfflineInvoice,
  getLocalCategories,
  getLocalProducts,
  getLocalStore,
  getSyncStats,
  scanLocalBarcode,
  type OfflineInvoiceRequest,
} from './localService';
import { runSyncCycle, startSyncWorker, stopSyncWorker, updateSyncConfig } from './syncWorker';

let mainWindow: BrowserWindow | null = null;

function resolveRendererUrl(): string | null {
  const devUrl = process.env.POS_DEV_URL;
  if (devUrl) return devUrl;
  return null;
}

function resolveRendererHtml(): string {
  const packagedPath = path.join(process.resourcesPath, 'app.asar', 'renderer', 'index.html');
  if (fs.existsSync(packagedPath)) return packagedPath;
  const localBuildPath = path.join(__dirname, '..', '..', 'pos-cashier', 'dist', 'index.html');
  if (fs.existsSync(localBuildPath)) return localBuildPath;
  return path.join(__dirname, '..', 'renderer', 'index.html');
}

function resolveAppIcon(): string | undefined {
  const packagedIcon = path.join(process.resourcesPath, 'app.asar', 'build', 'icon.png');
  if (fs.existsSync(packagedIcon)) return packagedIcon;
  const localIcon = path.join(__dirname, '..', 'build', 'icon.png');
  if (fs.existsSync(localIcon)) return localIcon;
  return undefined;
}

async function createMainWindow(): Promise<void> {
  await initLocalDb();

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: 'Duppati POS — Desktop Counter',
    icon: resolveAppIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.maximize();

  const devUrl = resolveRendererUrl();
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadFile(resolveRendererHtml());
  }

  startSyncWorker(mainWindow);

  if (app.isPackaged) {
    try {
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on('checking-for-update', () => {
        mainWindow?.webContents.send('desktop:update-status', { status: 'checking' });
      });
      autoUpdater.on('update-available', (info) => {
        mainWindow?.webContents.send('desktop:update-status', { status: 'available', version: info.version });
      });
      autoUpdater.on('download-progress', (progress) => {
        mainWindow?.webContents.send('desktop:update-status', {
          status: 'downloading',
          percent: Math.round(progress.percent || 0),
        });
      });
      autoUpdater.on('update-downloaded', (info) => {
        mainWindow?.webContents.send('desktop:update-status', { status: 'ready', version: info.version });
      });
      autoUpdater.on('update-not-available', () => {
        mainWindow?.webContents.send('desktop:update-status', { status: 'up-to-date' });
      });
      autoUpdater.on('error', () => {
        mainWindow?.webContents.send('desktop:update-status', { status: 'idle' });
      });
      void autoUpdater.checkForUpdatesAndNotify();
    } catch {
      // Ignore update errors when offline
    }
  }

  mainWindow.on('closed', () => {
    stopSyncWorker();
    mainWindow = null;
  });
}

function nodeHttpRequest(
  targetUrl: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; statusText: string; text: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const lib = parsed.protocol === 'http:' ? http : https;
    const req = lib.request(
      parsed,
      {
        method: opts.method || 'GET',
        headers: opts.headers || {},
        timeout: opts.timeoutMs ?? 15000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const status = res.statusCode || 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            statusText: res.statusMessage || '',
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', (err) => reject(err));
    if (opts.body) {
      req.write(opts.body);
    }
    req.end();
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('desktop:check-health', async (_event, baseUrl?: string) => {
    const raw = (baseUrl || '').trim();
    const target = (
      !raw || raw.includes('localhost') || raw.includes('up.railway.app')
        ? 'https://duppatipos.krunnex.in'
        : raw
    ).replace(/\/+$/, '');
    const healthUrl = `${target}/api/v1/health`;
    try {
      const res = await Promise.race([
        net.fetch(healthUrl, { method: 'GET' }),
        new Promise<Response>((_, reject) => setTimeout(() => reject(new Error('Timeout')), 10000)),
      ]);
      if (res.ok) return true;
    } catch {
      // Fallback to Node https below
    }
    try {
      const res = await nodeHttpRequest(healthUrl, { method: 'GET', timeoutMs: 10000 });
      return res.ok;
    } catch {
      return false;
    }
  });

  ipcMain.handle(
    'desktop:api-login',
    async (_event, payload: { baseUrl?: string; email: string; password: string; rememberMe?: boolean }) => {
      const raw = (payload.baseUrl || '').trim();
      const target = (
        !raw || raw.includes('localhost') || raw.includes('up.railway.app')
          ? 'https://duppatipos.krunnex.in'
          : raw
      ).replace(/\/+$/, '');
      const url = `${target}/api/v1/auth/login`;
      const body = JSON.stringify({
        email: payload.email,
        password: payload.password,
        rememberMe: payload.rememberMe ?? true,
      });
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      try {
        const res = await Promise.race([
          net.fetch(url, { method: 'POST', headers, body }),
          new Promise<Response>((_, reject) => setTimeout(() => reject(new Error('Timeout')), 15000)),
        ]);
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        return { ok: res.ok, status: res.status, data };
      } catch (err1) {
        try {
          const res = await nodeHttpRequest(url, {
            method: 'POST',
            headers: { ...headers, 'Content-Length': String(Buffer.byteLength(body)) },
            body,
            timeoutMs: 15000,
          });
          let data: Record<string, unknown> = {};
          try {
            data = JSON.parse(res.text) as Record<string, unknown>;
          } catch {
            data = {};
          }
          return { ok: res.ok, status: res.status, data };
        } catch (err2) {
          return {
            ok: false,
            status: 0,
            data: {
              error: `Desktop network error (${err2 instanceof Error ? err2.message : err1 instanceof Error ? err1.message : 'unreachable'})`,
            },
          };
        }
      }
    }
  );

  ipcMain.handle('desktop:get-printers', async () => getSystemPrinters(mainWindow));

  ipcMain.handle('desktop:print-html', async (_event, htmlContent: string, options?: PrintHtmlOptions) =>
    printHtmlSilent(htmlContent, options)
  );

  ipcMain.handle('desktop:configure-sync', async (_event, config: { apiBaseUrl?: string; token?: string }) => {
    updateSyncConfig(config);
    if (config.token) {
      void runSyncCycle(mainWindow);
    }
    return { ok: true };
  });

  ipcMain.handle('desktop:trigger-sync', async () => runSyncCycle(mainWindow));
  ipcMain.handle('desktop:get-sync-stats', async () => getSyncStats());
  ipcMain.handle('desktop:check-updates', async () => {
    if (!app.isPackaged) {
      mainWindow?.webContents.send('desktop:update-status', { status: 'up-to-date' });
      return { ok: true, status: 'up-to-date' };
    }
    try {
      mainWindow?.webContents.send('desktop:update-status', { status: 'checking' });
      await autoUpdater.checkForUpdatesAndNotify();
      return { ok: true };
    } catch {
      mainWindow?.webContents.send('desktop:update-status', { status: 'idle' });
      return { ok: false };
    }
  });
  ipcMain.handle('desktop:install-update', () => {
    autoUpdater.quitAndInstall();
  });
  ipcMain.handle('desktop:local-categories', async () => getLocalCategories());
  ipcMain.handle('desktop:local-products', async () => getLocalProducts());
  ipcMain.handle('desktop:local-store', async () => getLocalStore());
  ipcMain.handle('desktop:local-scan-barcode', async (_event, barcode: string) => scanLocalBarcode(barcode));
  ipcMain.handle('desktop:local-create-invoice', async (_event, payload: OfflineInvoiceRequest) =>
    createOfflineInvoice(payload)
  );
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(async () => {
    registerIpcHandlers();
    await createMainWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
}
