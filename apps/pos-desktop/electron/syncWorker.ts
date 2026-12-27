import type { BrowserWindow } from 'electron';
import {
  applySyncSnapshot,
  bumpOutboxAttempt,
  getPendingOutboxItems,
  getSyncStats,
  markOutboxConflict,
  markOutboxSynced,
  type SyncSnapshotPayload,
} from './localService';

export interface DesktopSyncConfig {
  apiBaseUrl: string;
  token: string;
}

let syncConfig: DesktopSyncConfig = {
  apiBaseUrl: 'https://krunnex-pos-api-production.up.railway.app',
  token: '',
};

let syncTimer: NodeJS.Timeout | null = null;
let isSyncRunning = false;

export function updateSyncConfig(next: Partial<DesktopSyncConfig>): void {
  if (typeof next.apiBaseUrl === 'string' && next.apiBaseUrl.trim()) {
    syncConfig.apiBaseUrl = next.apiBaseUrl.trim().replace(/\/+$/, '');
  }
  if (typeof next.token === 'string') {
    syncConfig.token = next.token.trim();
  }
}

function broadcastSyncStatus(win: BrowserWindow | null, state: 'IDLE' | 'SYNCING' | 'OFFLINE'): void {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('desktop:sync-status', {
    state,
    ...getSyncStats(),
  });
}

export async function runSyncCycle(win: BrowserWindow | null): Promise<{
  ok: boolean;
  pendingCount: number;
  conflictCount: number;
  lastSyncAt: string | null;
}> {
  if (isSyncRunning || !syncConfig.token) {
    return { ok: false, ...getSyncStats() };
  }

  isSyncRunning = true;
  broadcastSyncStatus(win, 'SYNCING');

  try {
    const healthRes = await fetch(`${syncConfig.apiBaseUrl}/api/v1/health`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!healthRes.ok) {
      broadcastSyncStatus(win, 'OFFLINE');
      return { ok: false, ...getSyncStats() };
    }

    // 1. FIFO replay of any offline bills in sync_outbox
    const pending = getPendingOutboxItems();
    for (const entry of pending) {
      try {
        const res = await fetch(`${syncConfig.apiBaseUrl}/api/v1/invoices`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${syncConfig.token}`,
          },
          body: entry.payload_json,
          signal: AbortSignal.timeout(10000),
        });

        const data = (await res.json().catch(() => ({}))) as {
          invoice?: { invoiceNumber?: string };
          error?: string;
        };

        if (res.ok) {
          markOutboxSynced(entry.request_id, data.invoice?.invoiceNumber || 'SYNCED');
        } else if (res.status === 409 || res.status === 400) {
          markOutboxConflict(entry.request_id, data.error || `HTTP ${res.status}`);
        } else {
          bumpOutboxAttempt(entry.request_id, data.error || `HTTP ${res.status}`);
        }
      } catch (err) {
        bumpOutboxAttempt(entry.request_id, err instanceof Error ? err.message : 'Network error');
      }
    }

    // 2. Pull fresh catalog + barcode_units snapshot into SQLite
    const pullRes = await fetch(`${syncConfig.apiBaseUrl}/api/v1/sync/pull`, {
      headers: {
        Authorization: `Bearer ${syncConfig.token}`,
      },
      signal: AbortSignal.timeout(15000),
    });

    if (pullRes.ok) {
      const snapshot = (await pullRes.json()) as SyncSnapshotPayload;
      applySyncSnapshot(snapshot);
    }

    broadcastSyncStatus(win, 'IDLE');
    return { ok: true, ...getSyncStats() };
  } catch {
    broadcastSyncStatus(win, 'OFFLINE');
    return { ok: false, ...getSyncStats() };
  } finally {
    isSyncRunning = false;
  }
}

export function startSyncWorker(win: BrowserWindow | null): void {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    void runSyncCycle(win);
  }, 60000);
}

export function stopSyncWorker(): void {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}
