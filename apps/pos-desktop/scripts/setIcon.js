const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function findRcedit(cacheRoot) {
  if (!fs.existsSync(cacheRoot)) return null;
  for (const entry of fs.readdirSync(cacheRoot)) {
    const candidate = path.join(cacheRoot, entry, 'rcedit-x64.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const icoPath = path.join(__dirname, '..', 'build', 'icon.ico');
  const cacheRoot = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'winCodeSign');
  const rceditPath = findRcedit(cacheRoot);

  if (rceditPath && fs.existsSync(exePath) && fs.existsSync(icoPath)) {
    execFileSync(rceditPath, [exePath, '--set-icon', icoPath], { stdio: 'inherit' });
    console.log('Embedded custom icon.ico into', exePath);
  } else {
    console.warn('Skipped rcedit icon embedding:', { rceditPath, exePath, icoPath });
  }
};
