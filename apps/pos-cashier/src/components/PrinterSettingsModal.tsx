import React, { useState, useEffect } from 'react';
import {
  getThermalPrinterConfig,
  saveThermalPrinterConfig,
  getReceiptTemplateSettings,
  saveReceiptTemplateSettings,
  syncReceiptTemplateFromStore,
  pairWebUsbPrinter,
  pairWebSerialPrinter,
  printTestReceipt,
  isWebUSBSupported,
  isWebSerialSupported,
  type ThermalPrinterConfig,
  type ReceiptTemplateSettings,
} from '../services/thermalPrinterService';
import { posApiClient } from '../api/posApiClient';

interface PrinterSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Convert an uploaded store logo into a crisp high-contrast monochrome PNG
 * sized for 203 DPI thermal receipt heads (max width 280px).
 */
async function convertLogoForThermalPrint(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unsupported image format'));
    image.src = dataUrl;
  });

  const maxW = 280;
  const maxH = 120;
  const scale = Math.min(1, maxW / img.width, maxH / img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  // Convert to high-contrast grayscale for clean thermal head printing
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const contrast = lum > 175 ? 255 : lum < 90 ? 0 : Math.round(lum * 0.85);
    d[i] = contrast;
    d[i + 1] = contrast;
    d[i + 2] = contrast;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

export const PrinterSettingsModal: React.FC<PrinterSettingsModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'PRINTER' | 'RECEIPT'>('PRINTER');
  const [config, setConfig] = useState<ThermalPrinterConfig>(getThermalPrinterConfig());
  const [receipt, setReceipt] = useState<ReceiptTemplateSettings>(getReceiptTemplateSettings());
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [connectedDeviceName, setConnectedDeviceName] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setConfig(getThermalPrinterConfig());
    setReceipt(getReceiptTemplateSettings());
    setStatusMsg(null);
    if (posApiClient.getToken()) {
      posApiClient
        .getStore()
        .then((store) => {
          if (store) {
            setReceipt(syncReceiptTemplateFromStore(store));
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async () => {
    setIsBusy(true);
    setStatusMsg(null);
    saveThermalPrinterConfig(config);
    saveReceiptTemplateSettings(receipt);

    if (posApiClient.getToken()) {
      try {
        await posApiClient.updateStore({
          name: receipt.storeName.trim() || 'DUPPATI',
          address: receipt.address.trim(),
          phone: receipt.phone.trim(),
          gstin: receipt.gstin.trim().toUpperCase(),
          receiptTitle: receipt.receiptTitle.trim() || 'TAX INVOICE',
          receiptFooter: receipt.receiptFooter,
          receiptLogoUrl: receipt.receiptLogoUrl,
          receiptOptions: {
            showLogo: receipt.showLogo,
            logoWidthPx: receipt.logoWidthPx,
            showHsn: receipt.showHsn,
            showGstBreakup: receipt.showGstBreakup,
            showMrpSavings: receipt.showMrpSavings,
            showInvoiceBarcode: receipt.showInvoiceBarcode,
            fontStyle: receipt.fontStyle,
          },
        });
        setStatusMsg({ type: 'success', text: 'Printer & Receipt Branding saved to Neon DB!' });
      } catch (err: any) {
        setStatusMsg({
          type: 'error',
          text: `Saved locally, but DB sync failed: ${err?.message || 'Unknown error'}`,
        });
        setIsBusy(false);
        return;
      }
    } else {
      setStatusMsg({
        type: 'success',
        text: 'Printer & Receipt settings saved for this terminal.',
      });
    }

    setIsBusy(false);
    setTimeout(() => onClose(), 750);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await convertLogoForThermalPrint(file);
      setReceipt((prev) => ({ ...prev, receiptLogoUrl: processed, showLogo: true }));
      setStatusMsg({ type: 'success', text: 'Logo converted to crisp 203 DPI monochrome for thermal printing!' });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Could not process logo image.' });
    } finally {
      e.target.value = '';
    }
  };

  const handlePairUSB = async () => {
    setIsBusy(true);
    setStatusMsg(null);
    try {
      const name = await pairWebUsbPrinter();
      setConnectedDeviceName(name);
      const next = { ...config, connection: 'WEB_USB' as const };
      setConfig(next);
      saveThermalPrinterConfig(next);
      setStatusMsg({ type: 'success', text: `Connected to ${name} via WebUSB!` });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Failed to pair USB printer.' });
    } finally {
      setIsBusy(false);
    }
  };

  const handlePairSerial = async () => {
    setIsBusy(true);
    setStatusMsg(null);
    try {
      const name = await pairWebSerialPrinter();
      setConnectedDeviceName(name);
      const next = { ...config, connection: 'WEB_SERIAL' as const };
      setConfig(next);
      saveThermalPrinterConfig(next);
      setStatusMsg({ type: 'success', text: `Connected to ${name}!` });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Failed to open Serial port.' });
    } finally {
      setIsBusy(false);
    }
  };

  const handleTestPrint = async () => {
    setIsBusy(true);
    setStatusMsg(null);
    saveThermalPrinterConfig(config);
    saveReceiptTemplateSettings(receipt);
    try {
      const success = await printTestReceipt();
      if (success) {
        setStatusMsg({ type: 'success', text: 'Test slip sent to thermal printer!' });
      } else {
        setStatusMsg({
          type: 'error',
          text: 'No active device responded. Pair your device or use "System / USB Printer".',
        });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Error executing test print.' });
    } finally {
      setIsBusy(false);
    }
  };

  const previewFont =
    receipt.fontStyle === 'THERMAL_MONO'
      ? '"Cascadia Mono", Consolas, "Courier New", monospace'
      : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="printer-modal-title">
      <div
        className="modal-container"
        style={{
          maxWidth: activeTab === 'RECEIPT' ? '920px' : '580px',
          width: '94%',
          maxHeight: '92vh',
          overflowY: 'auto',
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          padding: '22px',
          boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.6rem' }}>🖨️</span>
            <div>
              <h3 id="printer-modal-title" style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                Printer &amp; Receipt Studio
              </h3>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                Configure 80mm USB hardware, store logo, GSTIN, address &amp; thermal receipt layout
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ border: 'none', background: 'transparent', fontSize: '1.2rem', cursor: 'pointer', color: '#64748b' }}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* Studio Tabs */}
        <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #e2e8f0', paddingBottom: '10px', marginBottom: '16px' }}>
          <button
            type="button"
            onClick={() => setActiveTab('PRINTER')}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: 'none',
              background: activeTab === 'PRINTER' ? '#0f172a' : '#f1f5f9',
              color: activeTab === 'PRINTER' ? '#ffffff' : '#334155',
              fontWeight: 700,
              fontSize: '0.83rem',
              cursor: 'pointer',
            }}
          >
            🔌 Printer &amp; Paper ({config.paperWidth})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('RECEIPT')}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: 'none',
              background: activeTab === 'RECEIPT' ? '#0f172a' : '#f1f5f9',
              color: activeTab === 'RECEIPT' ? '#ffffff' : '#334155',
              fontWeight: 700,
              fontSize: '0.83rem',
              cursor: 'pointer',
            }}
          >
            🧾 Receipt Branding &amp; Logo
          </button>
        </div>

        {statusMsg && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              fontSize: '0.83rem',
              fontWeight: 600,
              marginBottom: '14px',
              backgroundColor: statusMsg.type === 'success' ? '#f0fdf4' : '#fef2f2',
              color: statusMsg.type === 'success' ? '#15803d' : '#b91c1c',
              border: `1px solid ${statusMsg.type === 'success' ? '#bbf7d0' : '#fecaca'}`,
            }}
          >
            {statusMsg.text}
          </div>
        )}

        {activeTab === 'PRINTER' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Hardware Connection Mode */}
            <div>
              <label style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Printing Connection Mode
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, connection: 'BROWSER_POPUP' })}
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    border: config.connection === 'BROWSER_POPUP' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    backgroundColor: config.connection === 'BROWSER_POPUP' ? '#eff6ff' : '#f8fafc',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    color: config.connection === 'BROWSER_POPUP' ? '#1d4ed8' : '#334155',
                  }}
                >
                  System / USB Printer
                </button>
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, connection: 'WEB_SERIAL' })}
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    border: config.connection === 'WEB_SERIAL' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    backgroundColor: config.connection === 'WEB_SERIAL' ? '#eff6ff' : '#f8fafc',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    color: config.connection === 'WEB_SERIAL' ? '#1d4ed8' : '#334155',
                  }}
                >
                  Serial / COM Port
                </button>
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, connection: 'WEB_USB' })}
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    border: config.connection === 'WEB_USB' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    backgroundColor: config.connection === 'WEB_USB' ? '#eff6ff' : '#f8fafc',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    color: config.connection === 'WEB_USB' ? '#1d4ed8' : '#334155',
                  }}
                >
                  Raw WebUSB
                </button>
              </div>
            </div>

            {config.connection === 'BROWSER_POPUP' ? (
              <div style={{ background: '#f0fdf4', padding: '12px', borderRadius: '10px', border: '1px solid #bbf7d0', fontSize: '0.82rem', color: '#166534' }}>
                <strong>Recommended for 80mm USB Printers on Windows/Mac:</strong> Uses your installed OS printer driver directly. Click <strong>Test Print Slip</strong> below and pick your 80mm printer (Margins: <em>None</em>, Scale: <em>100%</em>).
                <div style={{ marginTop: '8px' }}>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleTestPrint}
                    style={{
                      padding: '7px 14px',
                      background: '#047857',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '8px',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                    }}
                  >
                    📄 Test Print Slip
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.82rem', color: '#475569', marginBottom: '8px' }}>
                  {config.connection === 'WEB_USB'
                    ? 'Direct Raw USB (driverless). If Windows uses usbprint.sys, switch to "System / USB Printer".'
                    : 'Connect thermal printer via RS-232 / USB-to-Serial virtual COM port.'}
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  {config.connection === 'WEB_USB' && (
                    <button
                      type="button"
                      disabled={isBusy || !isWebUSBSupported()}
                      onClick={handlePairUSB}
                      style={{
                        padding: '8px 14px',
                        background: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '8px',
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                      }}
                    >
                      {isBusy ? 'Pairing...' : '🔌 Pair USB Printer'}
                    </button>
                  )}
                  {config.connection === 'WEB_SERIAL' && (
                    <button
                      type="button"
                      disabled={isBusy || !isWebSerialSupported()}
                      onClick={handlePairSerial}
                      style={{
                        padding: '8px 14px',
                        background: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '8px',
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                      }}
                    >
                      {isBusy ? 'Pairing...' : '🔌 Select Serial Port'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleTestPrint}
                    style={{
                      padding: '8px 14px',
                      background: '#f1f5f9',
                      color: '#0f172a',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                    }}
                  >
                    📄 Test Print Slip
                  </button>
                </div>
                {connectedDeviceName && (
                  <div style={{ marginTop: '8px', fontSize: '0.8rem', color: '#16a34a', fontWeight: 600 }}>
                    Active Device: {connectedDeviceName}
                  </div>
                )}
              </div>
            )}

            {/* Paper Width */}
            <div>
              <label style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Paper Roll Width
              </label>
              <div style={{ display: 'flex', gap: '12px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="paperWidth"
                    checked={config.paperWidth === '80mm'}
                    onChange={() => setConfig({ ...config, paperWidth: '80mm' })}
                  />
                  80mm (Standard Retail - 48 columns)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="paperWidth"
                    checked={config.paperWidth === '58mm'}
                    onChange={() => setConfig({ ...config, paperWidth: '58mm' })}
                  />
                  58mm (Compact - 32 columns)
                </label>
              </div>
            </div>

            {/* Hardware Toggles */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={config.autoCut}
                  onChange={(e) => setConfig({ ...config, autoCut: e.target.checked })}
                />
                Automatic Paper Cut at end of receipt
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={config.openCashDrawerOnCash}
                  onChange={(e) => setConfig({ ...config, openCashDrawerOnCash: e.target.checked })}
                />
                Kick open cash drawer (RJ11 pulse) on Cash settlement
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={config.buzzerOnKOT}
                  onChange={(e) => setConfig({ ...config, buzzerOnKOT: e.target.checked })}
                />
                Sound internal alarm buzzer on slip print
              </label>
            </div>
          </div>
        ) : (
          /* RECEIPT BRANDING & LOGO STUDIO */
          <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 0.85fr', gap: '18px', alignItems: 'start' }}>
            {/* Left: Editable Store & Logo Controls */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Logo Upload Card */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '0.83rem', fontWeight: 700, color: '#0f172a' }}>Store Logo (203 DPI Monochrome)</span>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={receipt.showLogo}
                      onChange={(e) => setReceipt({ ...receipt, showLogo: e.target.checked })}
                    />
                    Show on Receipt
                  </label>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <label
                    style={{
                      padding: '6px 12px',
                      background: '#2563eb',
                      color: '#fff',
                      borderRadius: '6px',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Upload Logo Image
                    <input type="file" accept="image/*" onChange={handleLogoUpload} style={{ display: 'none' }} />
                  </label>
                  {receipt.receiptLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setReceipt({ ...receipt, receiptLogoUrl: '' })}
                      style={{
                        padding: '6px 10px',
                        background: '#fee2e2',
                        color: '#b91c1c',
                        border: 'none',
                        borderRadius: '6px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Remove Logo
                    </button>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: '#475569' }}>
                    <span>Size:</span>
                    <input
                      type="range"
                      min={70}
                      max={220}
                      value={receipt.logoWidthPx}
                      onChange={(e) => setReceipt({ ...receipt, logoWidthPx: Number(e.target.value) })}
                    />
                    <span>{receipt.logoWidthPx}px</span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                    Store / Brand Name
                  </label>
                  <input
                    type="text"
                    value={receipt.storeName}
                    onChange={(e) => setReceipt({ ...receipt, storeName: e.target.value })}
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                    Receipt Title
                  </label>
                  <input
                    type="text"
                    value={receipt.receiptTitle}
                    onChange={(e) => setReceipt({ ...receipt, receiptTitle: e.target.value })}
                    placeholder="TAX INVOICE"
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                  Store Address
                </label>
                <input
                  type="text"
                  value={receipt.address}
                  onChange={(e) => setReceipt({ ...receipt, address: e.target.value })}
                  placeholder="Road No. 12, Banjara Hills, Hyderabad"
                  style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                    GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    value={receipt.gstin}
                    onChange={(e) => setReceipt({ ...receipt, gstin: e.target.value.toUpperCase() })}
                    placeholder="36AABCU9603R1ZM"
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', fontFamily: 'monospace' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                    Store Phone
                  </label>
                  <input
                    type="text"
                    value={receipt.phone}
                    onChange={(e) => setReceipt({ ...receipt, phone: e.target.value })}
                    placeholder="+91 98765 43210"
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                  Editable Footer &amp; Exchange Policy
                </label>
                <textarea
                  rows={2}
                  value={receipt.receiptFooter}
                  onChange={(e) => setReceipt({ ...receipt, receiptFooter: e.target.value })}
                  style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.82rem', resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '0.79rem', color: '#334155' }}>
                <div>
                  <label style={{ fontWeight: 700, display: 'block', marginBottom: '4px' }}>Font Style</label>
                  <select
                    value={receipt.fontStyle}
                    onChange={(e) => setReceipt({ ...receipt, fontStyle: e.target.value as 'THERMAL_MONO' | 'RETAIL_SANS' })}
                    style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                  >
                    <option value="THERMAL_MONO">Thermal Monospace (Industry Standard)</option>
                    <option value="RETAIL_SANS">Clean Retail Sans</option>
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', justifyContent: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={receipt.showHsn} onChange={(e) => setReceipt({ ...receipt, showHsn: e.target.checked })} />
                    Show HSN Codes
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={receipt.showGstBreakup} onChange={(e) => setReceipt({ ...receipt, showGstBreakup: e.target.checked })} />
                    Show GST Slab Summary
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={receipt.showInvoiceBarcode} onChange={(e) => setReceipt({ ...receipt, showInvoiceBarcode: e.target.checked })} />
                    Show Invoice Barcode
                  </label>
                </div>
              </div>
            </div>

            {/* Right: Live 80mm Retail Receipt Preview */}
            <div style={{ background: '#e2e8f0', padding: '12px', borderRadius: '10px', display: 'flex', justifyContent: 'center' }}>
              <div
                style={{
                  width: '280px',
                  background: '#ffffff',
                  padding: '12px 10px',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.12)',
                  fontFamily: previewFont,
                  fontSize: '11px',
                  lineHeight: 1.35,
                  color: '#000000',
                }}
              >
                {receipt.showLogo && receipt.receiptLogoUrl && (
                  <div style={{ textAlign: 'center', marginBottom: '6px' }}>
                    <img
                      src={receipt.receiptLogoUrl}
                      alt="Store Logo"
                      style={{ maxWidth: `${Math.min(220, receipt.logoWidthPx)}px`, maxHeight: '72px', objectFit: 'contain' }}
                    />
                  </div>
                )}
                <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '13px', letterSpacing: '0.04em' }}>
                  {receipt.storeName || 'DUPPATI'}
                </div>
                {receipt.address && (
                  <div style={{ textAlign: 'center', fontSize: '10px' }}>{receipt.address}</div>
                )}
                {receipt.phone && (
                  <div style={{ textAlign: 'center', fontSize: '10px' }}>Ph: {receipt.phone}</div>
                )}
                {receipt.gstin && (
                  <div style={{ textAlign: 'center', fontSize: '10px', fontWeight: 700 }}>GSTIN: {receipt.gstin}</div>
                )}
                <div style={{ borderTop: '1px dashed #000', borderBottom: '1px dashed #000', textAlign: 'center', padding: '3px 0', margin: '6px 0', fontWeight: 700 }}>
                  {receipt.receiptTitle || 'TAX INVOICE'}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }}>
                  <span>Bill: #INV-2026-0007</span>
                  <span>09 Dec 2026</span>
                </div>
                <div style={{ borderTop: '1px dashed #000', margin: '5px 0' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '10px' }}>
                  <span>ITEM</span>
                  <span>QTY  RATE   AMT</span>
                </div>
                <div style={{ borderTop: '1px dashed #000', margin: '3px 0' }} />
                <div style={{ fontSize: '10.5px' }}>
                  <div>Pure Silk Bedsheet</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#222' }}>
                    <span>{receipt.showHsn ? 'HSN:6302' : 'King'}</span>
                    <span>1  2699  2699.00</span>
                  </div>
                </div>
                <div style={{ borderTop: '1px dashed #000', margin: '5px 0' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px' }}>
                  <span>Taxable Value</span>
                  <span>2699.00</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px' }}>
                  <span>CGST (2.5%) + SGST (2.5%)</span>
                  <span>134.95</span>
                </div>
                <div style={{ borderTop: '1px dashed #000', margin: '4px 0' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '13px' }}>
                  <span>NET PAYABLE</span>
                  <span>₹2,833.95</span>
                </div>
                {receipt.showGstBreakup && (
                  <div style={{ marginTop: '6px', paddingTop: '4px', borderTop: '1px dashed #000', fontSize: '9.5px' }}>
                    <div style={{ fontWeight: 700 }}>GST SUMMARY</div>
                    <div>5% | Tax:2699.00 | C:67.48 | S:67.47</div>
                  </div>
                )}
                <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
                <div style={{ textAlign: 'center', fontSize: '9.5px', whiteSpace: 'pre-line' }}>
                  {receipt.receiptFooter}
                </div>
                {receipt.showInvoiceBarcode && (
                  <div style={{ textAlign: 'center', marginTop: '6px', fontSize: '9px', letterSpacing: '2px', borderTop: '1px dotted #94a3b8', paddingTop: '4px' }}>
                    ||| |||| || ||| INV-2026-0007
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              fontWeight: 700,
              fontSize: '0.85rem',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleSave}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              background: '#0f172a',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.85rem',
              cursor: 'pointer',
            }}
          >
            {isBusy ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};
