const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const dir = path.join(__dirname, 'assets');
const payload = path.join(dir, '.png-export-payload.json');
if (fs.existsSync(payload)) {
  const data = JSON.parse(fs.readFileSync(payload, 'utf8'));
  fs.writeFileSync(path.join(dir, 'clash-duo-brand-preview.png'), Buffer.from(data.pngBase64, 'base64'));
  fs.unlinkSync(payload);
}
const result = [];
for (const file of fs.readdirSync(dir).filter(n => /\.(svg|png)$/.test(n))) {
  const bytes = fs.readFileSync(path.join(dir, file));
  if (file.endsWith('.svg')) {
    const svg = bytes.toString('utf8');
    if (!svg.startsWith('<svg') || !svg.includes('viewBox="0 0 256 256"')) throw new Error('Unexpected SVG canvas: ' + file);
    if (/<image\b|<text\b|https?:\/\/[^\s"]+\.(png|jpg)/i.test(svg)) throw new Error('Unexpected raster/text in SVG: ' + file);
  } else if (bytes.readUInt32BE(16) !== 512 || bytes.readUInt32BE(20) !== 512) throw new Error('Unexpected PNG dimensions');
  result.push({file, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex')});
}
fs.writeFileSync(path.join(__dirname, 'asset-checksums.json'), JSON.stringify(result, null, 2) + '\n');
process.stdout.write(JSON.stringify({verified: result.length, svgFiles: result.filter(x=>x.file.endsWith('.svg')).length, pngFiles: result.filter(x=>x.file.endsWith('.png')).length}));
