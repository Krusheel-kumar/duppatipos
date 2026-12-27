import { BrowserWindow } from 'electron';

export interface DesktopPrinterInfo {
  name: string;
  displayName: string;
  isDefault: boolean;
  status: number;
}

export interface PrintHtmlOptions {
  deviceName?: string;
  silent?: boolean;
}

export async function getSystemPrinters(win: BrowserWindow | null): Promise<DesktopPrinterInfo[]> {
  if (!win || win.isDestroyed()) return [];
  const printers = await win.webContents.getPrintersAsync();
  return printers.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: Boolean(p.isDefault),
    status: p.status ?? 0,
  }));
}

export function printHtmlSilent(
  htmlContent: string,
  options: PrintHtmlOptions = {}
): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const printWin = new BrowserWindow({
      show: false,
      width: 420,
      height: 820,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    let settled = false;
    const finish = (result: { success: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      if (!printWin.isDestroyed()) {
        printWin.close();
      }
      resolve(result);
    };

    printWin.webContents.once('did-finish-load', () => {
      // Allow JsBarcode / SVG / font layout to settle before spooling
      setTimeout(() => {
        if (printWin.isDestroyed()) {
          finish({ success: false, error: 'Print window closed before spooling' });
          return;
        }
        printWin.webContents.print(
          {
            silent: options.silent ?? true,
            printBackground: true,
            deviceName: options.deviceName || '',
            margins: { marginType: 'none' },
          },
          (success, failureReason) => {
            finish(success ? { success: true } : { success: false, error: failureReason || 'Print cancelled' });
          }
        );
      }, 150);
    });

    printWin.webContents.once('did-fail-load', (_event, _errorCode, errorDescription) => {
      finish({ success: false, error: errorDescription || 'Failed to load print content' });
    });

    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`;
    void printWin.loadURL(dataUrl);
  });
}
