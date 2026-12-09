import { ESCPOSBuilder } from '../utils/escposBuilder';
import { printHtmlViaHiddenIframe, type CustomerBillPrintData, type KOTPrintData } from '../utils/printReceipt';

export type ThermalPrinterConnection = 'WEB_USB' | 'WEB_SERIAL' | 'BROWSER_POPUP';

export interface ThermalPrinterConfig {
  connection: ThermalPrinterConnection;
  paperWidth: '80mm' | '58mm';
  autoCut: boolean;
  openCashDrawerOnCash: boolean;
  buzzerOnKOT: boolean;
}

export interface ReceiptTemplateSettings {
  storeName: string;
  address: string;
  phone: string;
  gstin: string;
  receiptTitle: string;
  receiptFooter: string;
  receiptLogoUrl: string;
  showLogo: boolean;
  logoWidthPx: number;
  showHsn: boolean;
  showGstBreakup: boolean;
  showMrpSavings: boolean;
  showInvoiceBarcode: boolean;
  fontStyle: 'THERMAL_MONO' | 'RETAIL_SANS';
}

const STORAGE_KEY = 'krunnex_pos_thermal_printer_config';
const RECEIPT_TEMPLATE_STORAGE_KEY = 'krunnex_pos_receipt_template_settings';

export const DEFAULT_RECEIPT_TEMPLATE_SETTINGS: ReceiptTemplateSettings = {
  storeName: 'DUPPATI (Banjara Hills)',
  address: 'Road No. 12, Banjara Hills, Hyderabad',
  phone: '',
  gstin: '',
  receiptTitle: 'TAX INVOICE',
  receiptFooter: '7 Days Return / Size Exchange with Original Bill.\nThank you for shopping at DUPPATI!',
  receiptLogoUrl: '',
  showLogo: true,
  logoWidthPx: 140,
  showHsn: true,
  showGstBreakup: true,
  showMrpSavings: true,
  showInvoiceBarcode: true,
  fontStyle: 'THERMAL_MONO',
};

export function getReceiptTemplateSettings(): ReceiptTemplateSettings {
  try {
    const raw = localStorage.getItem(RECEIPT_TEMPLATE_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {
    // fallback
  }
  return { ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS };
}

export function saveReceiptTemplateSettings(settings: ReceiptTemplateSettings): void {
  try {
    localStorage.setItem(RECEIPT_TEMPLATE_STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    console.error('Failed to save receipt template settings', err);
  }
}

export function syncReceiptTemplateFromStore(store: {
  name?: string;
  address?: string;
  phone?: string;
  gstin?: string;
  receiptTitle?: string;
  receiptFooter?: string;
  receiptLogoUrl?: string;
  receiptOptions?: Partial<ReceiptTemplateSettings>;
}): ReceiptTemplateSettings {
  const current = getReceiptTemplateSettings();
  const merged: ReceiptTemplateSettings = {
    ...current,
    ...(store.name ? { storeName: store.name } : {}),
    ...(store.address !== undefined ? { address: store.address } : {}),
    ...(store.phone !== undefined ? { phone: store.phone } : {}),
    ...(store.gstin !== undefined ? { gstin: store.gstin } : {}),
    ...(store.receiptTitle ? { receiptTitle: store.receiptTitle } : {}),
    ...(store.receiptFooter ? { receiptFooter: store.receiptFooter } : {}),
    ...(store.receiptLogoUrl !== undefined ? { receiptLogoUrl: store.receiptLogoUrl } : {}),
    ...(store.receiptOptions || {}),
  };
  saveReceiptTemplateSettings(merged);
  return merged;
}

export function getThermalPrinterConfig(): ThermalPrinterConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fallback
  }
  return {
    connection: 'BROWSER_POPUP',
    paperWidth: '80mm',
    autoCut: true,
    openCashDrawerOnCash: true,
    buzzerOnKOT: true,
  };
}

export function saveThermalPrinterConfig(config: ThermalPrinterConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (err) {
    console.error('Failed to save printer config', err);
  }
}

// Active WebUSB / WebSerial hardware references
let activeUsbDevice: any = null;
let activeSerialPort: any = null;

/**
 * Check if WebUSB is supported in the current browser
 */
export function isWebUSBSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in (navigator as any);
}

/**
 * Check if Web Serial is supported in current browser
 */
export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in (navigator as any);
}

/**
 * Request user to pick and pair a USB thermal printer
 */
export async function pairWebUsbPrinter(): Promise<string> {
  if (!isWebUSBSupported()) {
    throw new Error('WebUSB is not supported in this browser. Please use Chrome or Edge.');
  }

  // Request any USB device
  const navUsb = (navigator as any).usb;
  const device = await navUsb.requestDevice({ filters: [] });
  
  try {
    await device.open();
    if (device.configuration === null) {
      try {
        await device.selectConfiguration(1);
      } catch (e) {
        console.warn('Could not select configuration 1, proceeding:', e);
      }
    }

    // Try claiming interface (may fail on Windows if usbprint.sys has locked it)
    const iface = device.configuration?.interfaces?.[0];
    if (iface) {
      try {
        await device.claimInterface(iface.interfaceNumber);
      } catch (e) {
        console.warn('Interface claim restricted by OS driver:', e);
      }
    }
  } catch (err: any) {
    if (err.name === 'SecurityError' || err.message?.includes('access') || err.message?.includes('claim')) {
      throw new Error(
        `Windows is holding this printer via 'usbprint' driver. You can switch to 'Browser Dialog' mode to print immediately, or connect via Serial/COM mode.`
      );
    }
    throw err;
  }

  activeUsbDevice = device;
  return device.productName || `USB Device (${device.vendorId}:${device.productId})`;
}

/**
 * Request user to pick and pair a Serial/COM thermal printer
 */
export async function pairWebSerialPrinter(): Promise<string> {
  if (!isWebSerialSupported()) {
    throw new Error('Web Serial is not supported in this browser. Please use Chrome or Edge.');
  }

  const port = await (navigator as any).serial.requestPort();
  await port.open({ baudRate: 9600 });
  activeSerialPort = port;
  return 'Serial Thermal Printer (Connected)';
}

/**
 * Send raw binary bytes to the paired physical thermal printer
 */
export async function sendRawToPrinter(bytes: Uint8Array): Promise<boolean> {
  const config = getThermalPrinterConfig();

  // 1. WebUSB
  if (config.connection === 'WEB_USB') {
    if (!activeUsbDevice) {
      if (isWebUSBSupported()) {
        const paired = await (navigator as any).usb.getDevices();
        if (paired.length > 0) {
          activeUsbDevice = paired[0];
          await activeUsbDevice.open();
          if (activeUsbDevice.configuration === null) {
            await activeUsbDevice.selectConfiguration(1);
          }
          const iface = activeUsbDevice.configuration?.interfaces?.[0];
          if (iface) {
            await activeUsbDevice.claimInterface(iface.interfaceNumber);
          }
        }
      }
    }

    if (activeUsbDevice && activeUsbDevice.opened) {
      try {
        const iface = activeUsbDevice.configuration?.interfaces?.[0];
        const alternate = iface?.alternates?.[0];
        const outEndpoint = alternate?.endpoints?.find((ep: any) => ep.direction === 'out');
        const endpointNumber = outEndpoint ? outEndpoint.endpointNumber : 1;

        await activeUsbDevice.transferOut(endpointNumber, bytes);
        return true;
      } catch (err) {
        console.warn('WebUSB transferOut failed, possibly locked by Windows usbprint:', err);
        return false;
      }
    }
  }

  // 2. WebSerial
  if (config.connection === 'WEB_SERIAL' && activeSerialPort) {
    const writer = activeSerialPort.writable.getWriter();
    await writer.write(bytes);
    writer.releaseLock();
    return true;
  }

  return false;
}

/**
 * Build ESC/POS bytes for Customer Bill
 */
export function buildCustomerBillESCPOS(data: CustomerBillPrintData, config = getThermalPrinterConfig()): Uint8Array {
  const builder = new ESCPOSBuilder({ paperWidth: config.paperWidth });

  const hasCash = data.payments.some((p: any) => p.method.toUpperCase().includes('CASH'));
  if (config.openCashDrawerOnCash && hasCash) {
    builder.cashDrawerPulse();
  }

  const isPaid = data.balanceDue <= 0.01;

  // Header
  builder
    .align('center')
    .size(true, true)
    .bold(true)
    .textLine(data.outletName || "DUPPATI")
    .size(false, false)
    .bold(false)
    .textLine(data.outletAddress || 'Textiles & Boutiques - Flagship Store')
    .textLine('GSTIN: 36AABCU9603R1ZM')
    .feed(1)
    .bold(true)
    .textLine(isPaid ? '*** TAX INVOICE & RECEIPT ***' : '*** BILL ESTIMATE (UNPAID) ***')
    .bold(false)
    .feed(1);

  // Metadata
  builder
    .align('left')
    .twoColumns(`Order: #${data.orderNumber}`, `Inv: #${data.invoiceNumber || data.orderNumber}`)
    .twoColumns(`Type: ${data.orderType.replace('_', ' ')}`, data.tableNumber ? `Table: ${data.tableNumber}` : '')
    .twoColumns(
      `Date: ${new Date(data.createdAt).toLocaleDateString()}`,
      `Time: ${new Date(data.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    )
    .divider('=');

  // Items Header
  builder.bold(true).twoColumns('QTY ITEM', 'AMOUNT').bold(false).divider('-');

  // Items
  for (const item of data.items) {
    const itemTitle = `${item.quantity}x ${item.name}${item.variantName ? ` (${item.variantName})` : ''}`;
    builder.twoColumns(itemTitle, `Rs.${item.lineTotal.toFixed(2)}`);
  }

  builder.divider('-');

  // Totals
  builder.twoColumns('Subtotal:', `Rs.${data.subtotal.toFixed(2)}`);
  if (data.discountAmount > 0) {
    builder.twoColumns('Discount:', `-Rs.${data.discountAmount.toFixed(2)}`);
  }
  builder.twoColumns('CGST (2.5%):', `Rs.${(data.taxAmount / 2).toFixed(2)}`);
  builder.twoColumns('SGST (2.5%):', `Rs.${(data.taxAmount / 2).toFixed(2)}`);
  builder.divider('=');

  // Grand Total
  builder
    .size(false, true)
    .bold(true)
    .twoColumns('TOTAL BILL:', `Rs.${data.totalAmount.toFixed(2)}`)
    .size(false, false)
    .bold(false)
    .divider('=');

  // Payments
  for (const p of data.payments) {
    builder.twoColumns(`Paid (${p.method}):`, `Rs.${p.amount.toFixed(2)}`);
  }
  builder.twoColumns('Balance Due:', `Rs.${data.balanceDue.toFixed(2)}`).feed(1);

  // Status Stamp & Footer
  builder
    .align('center')
    .bold(true)
    .textLine(isPaid ? '[ PAID IN FULL ]' : '[ PAYMENT PENDING ]')
    .bold(false)
    .feed(1)
    .textLine('Thank you for shopping at DUPPATI!')
    .textLine('7 Days Exchange with this bill.')
    .feed(1);

  if (config.autoCut) {
    builder.cut();
  }

  return builder.getBytes();
}

/**
 * Build ESC/POS bytes for Kitchen Order Ticket (KOT)
 */
export function buildKOTESCPOS(data: KOTPrintData, config = getThermalPrinterConfig()): Uint8Array {
  const builder = new ESCPOSBuilder({ paperWidth: config.paperWidth });

  if (config.buzzerOnKOT) {
    builder.beep(2, 2);
  }

  const timeStr = data.createdAt
    ? new Date(data.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  builder
    .align('center')
    .size(true, true)
    .bold(true)
    .textLine('*** KITCHEN ORDER ***')
    .size(false, false)
    .bold(false)
    .feed(1)
    .align('left')
    .twoColumns(`ORDER: #${data.orderNumber}`, `TYPE: ${data.orderType.replace('_', ' ')}`)
    .twoColumns(data.tableNumber ? `TABLE: ${data.tableNumber}` : 'Takeaway / Counter', `TIME: ${timeStr}`)
    .twoColumns(`SERVER: ${data.serverName || 'Staff'}`, `DATE: ${new Date().toLocaleDateString()}`)
    .divider('=')
    .bold(true)
    .textLine('QTY  ITEM & SPECIFICATIONS')
    .bold(false)
    .divider('-');

  for (const item of data.items) {
    builder
      .bold(true)
      .size(false, true)
      .textLine(`${item.quantity}x  ${item.name}`)
      .size(false, false)
      .bold(false);

    if (item.variantName) {
      builder.textLine(`    Size: ${item.variantName}`);
    }
    if (item.addOns && item.addOns.length > 0) {
      builder.textLine(`    + ${item.addOns.join(', ')}`);
    }
    if (item.notes) {
      builder.bold(true).textLine(`    * NOTE: ${item.notes}`).bold(false);
    }
    builder.divider('.');
  }

  if (data.customerNotes) {
    builder
      .feed(1)
      .bold(true)
      .textLine('INSTRUCTIONS:')
      .textLine(data.customerNotes)
      .bold(false);
  }

  builder
    .feed(1)
    .align('center')
    .textLine('Printed for Kitchen Display - Krunnex POS');

  if (config.autoCut) {
    builder.cut();
  }

  return builder.getBytes();
}

/**
 * Print a test slip on the thermal printer
 */
export async function printTestReceipt(): Promise<boolean> {
  const config = getThermalPrinterConfig();
  if (config.connection === 'BROWSER_POPUP') {
    const pageW = config.paperWidth === '58mm' ? '58mm' : '80mm';
    const bodyW = config.paperWidth === '58mm' ? '50mm' : '72mm';
    printHtmlViaHiddenIframe(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Duppati POS - 80mm Test Receipt</title>
          <style>
            @page { size: ${pageW} 210mm; margin: 0; }
            html, body { margin: 0 auto; padding: 3mm 2mm 6mm 2mm; width: ${bodyW}; font-family: Arial, sans-serif; color: #000; font-size: 13px; }
            .center { text-align: center; }
            .line { border-top: 1.5px dashed #000; margin: 6px 0; }
            .row { display: flex; justify-content: space-between; font-weight: 700; margin: 3px 0; }
          </style>
        </head>
        <body>
          <div class="center">
            <div style="font-size: 20px; font-weight: 900;">DUPPATI (Banjara Hills)</div>
            <div style="font-size: 12px; font-weight: 700;">${pageW} Thermal Printer Test</div>
          </div>
          <div class="line"></div>
          <div class="row"><span>Status:</span><span>CONNECTED [OK]</span></div>
          <div class="row"><span>Paper Width:</span><span>${pageW}</span></div>
          <div class="row"><span>Date:</span><span>${new Date().toLocaleDateString('en-IN')}</span></div>
          <div class="row"><span>Time:</span><span>${new Date().toLocaleTimeString()}</span></div>
          <div class="line"></div>
          <div class="center" style="font-weight: 700;">If this prints cleanly, your 80mm printer is ready!</div>
        </body>
      </html>
    `);
    return true;
  }

  const builder = new ESCPOSBuilder({ paperWidth: config.paperWidth });

  builder
    .align('center')
    .size(true, true)
    .bold(true)
    .textLine('KRUNNEX POS')
    .size(false, false)
    .bold(false)
    .textLine('Thermal Printer Test Page')
    .feed(1)
    .divider('=')
    .align('left')
    .twoColumns('Status:', 'CONNECTED [OK]')
    .twoColumns('Width:', config.paperWidth)
    .twoColumns('Date:', new Date().toLocaleDateString())
    .twoColumns('Time:', new Date().toLocaleTimeString())
    .divider('-')
    .align('center')
    .textLine('1234567890 ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    .textLine('Auto-Cut Test & Feed Test Successful!')
    .feed(1);

  if (config.autoCut) {
    builder.cut();
  }

  return await sendRawToPrinter(builder.getBytes());
}

/**
 * Print customer bill directly to paired thermal printer via ESC/POS (Zero OS Dialogs)
 */
export async function printCustomerBillESCPOS(data: CustomerBillPrintData): Promise<boolean> {
  const config = getThermalPrinterConfig();
  const bytes = buildCustomerBillESCPOS(data, config);
  return await sendRawToPrinter(bytes);
}

