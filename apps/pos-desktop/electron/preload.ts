import { contextBridge, ipcRenderer } from 'electron';

export interface DesktopSyncStatus {
  state: 'IDLE' | 'SYNCING' | 'OFFLINE';
  pendingCount: number;
  conflictCount: number;
  lastSyncAt: string | null;
}

contextBridge.exposeInMainWorld('desktopPos', {
  isDesktop: true,
  platform: process.platform,
  checkHealth: (baseUrl?: string) => ipcRenderer.invoke('desktop:check-health', baseUrl),
  apiLogin: (payload: { baseUrl?: string; email: string; password: string; rememberMe?: boolean }) =>
    ipcRenderer.invoke('desktop:api-login', payload),
  getPrinters: () => ipcRenderer.invoke('desktop:get-printers'),
  printHtml: (htmlContent: string, options?: { deviceName?: string; silent?: boolean }) =>
    ipcRenderer.invoke('desktop:print-html', htmlContent, options),
  configureSync: (config: { apiBaseUrl?: string; token?: string }) =>
    ipcRenderer.invoke('desktop:configure-sync', config),
  triggerSync: () => ipcRenderer.invoke('desktop:trigger-sync'),
  getSyncStats: () => ipcRenderer.invoke('desktop:get-sync-stats'),
  localGetCategories: () => ipcRenderer.invoke('desktop:local-categories'),
  localGetProducts: () => ipcRenderer.invoke('desktop:local-products'),
  localGetStore: () => ipcRenderer.invoke('desktop:local-store'),
  localScanBarcode: (barcode: string) => ipcRenderer.invoke('desktop:local-scan-barcode', barcode),
  localCreateInvoice: (payload: unknown) => ipcRenderer.invoke('desktop:local-create-invoice', payload),
  onSyncStatus: (callback: (status: DesktopSyncStatus) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: DesktopSyncStatus) => callback(status);
    ipcRenderer.on('desktop:sync-status', handler);
    return () => ipcRenderer.removeListener('desktop:sync-status', handler);
  },
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-updates'),
  installUpdate: () => ipcRenderer.invoke('desktop:install-update'),
  onUpdateStatus: (callback: (status: { status: string; percent?: number; version?: string }) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      status: { status: string; percent?: number; version?: string }
    ) => callback(status);
    ipcRenderer.on('desktop:update-status', handler);
    return () => ipcRenderer.removeListener('desktop:update-status', handler);
  },
});
