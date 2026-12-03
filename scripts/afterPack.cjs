const fs = require('fs');
const path = require('path');

// Prune 53 unused Chromium locale packs (~40 MB unpacked) while keeping zh-CN & en-US
const KEEP_LOCALES = new Set(['zh-CN.pak', 'en-US.pak']);

exports.default = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, 'locales');
  if (!fs.existsSync(localesDir)) return;

  let removedCount = 0;
  let removedBytes = 0;
  for (const file of fs.readdirSync(localesDir)) {
    if (!KEEP_LOCALES.has(file)) {
      const full = path.join(localesDir, file);
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        fs.unlinkSync(full);
        removedCount += 1;
        removedBytes += stat.size;
      }
    }
  }
  console.log(
    `[afterPack] Pruned ${removedCount} unused Chromium locales (-${(removedBytes / 1024 / 1024).toFixed(2)} MB unpacked)`,
  );
};
