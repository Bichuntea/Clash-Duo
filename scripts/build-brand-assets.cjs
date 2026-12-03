const { mkdir, readdir, readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { createRequire } = require('node:module');

const designDir = join(__dirname, '..', 'design', 'logo');
const nativeDir = join(__dirname, '..', 'native');
const sourceDir = join(designDir, 'assets');
const outputDir = join(nativeDir, 'assets', 'logo');
const canvasBackground = /<rect width="256" height="256" fill="#F5F5F5"\s*\/>/;
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];

async function build() {
  const sharp = createRequire(join(designDir, 'package.json'))('sharp');
  const brandName = 'clash-duo-brand.svg';
  const preview = join(sourceDir, 'clash-duo-brand-preview.png');
  const fromSvg = process.argv.includes('--brand-from-svg');

  await mkdir(outputDir, { recursive: true });
  const files = (await readdir(sourceDir)).filter(file => file.endsWith('.svg')).sort();
  for (const file of files) {
    const source = await readFile(join(sourceDir, file), 'utf8');
    const svg = source.replace(canvasBackground, '');
    await writeFile(join(outputDir, file), svg);
    if (file === brandName) {
      if (fromSvg) await sharp(Buffer.from(svg), { density: 144 }).resize(512, 512).png().toFile(preview);
      continue;
    }
    await sharp(Buffer.from(svg)).resize(256, 256).png().toFile(join(outputDir, file.replace(/\.svg$/, '.png')));
  }

  const images = await Promise.all(sizes.map(size => sharp(preview).resize(size, size).png().toBuffer()));
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  let offset = header.length;
  for (const [index, image] of images.entries()) {
    const entry = 6 + 16 * index;
    header[entry] = sizes[index] % 256;
    header[entry + 1] = header[entry];
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  }

  await writeFile(join(nativeDir, 'ClashDuo.ico'), Buffer.concat([header, ...images]));
  await writeFile(join(outputDir, 'clash-duo-brand.png'), images.at(-1));
  console.log('Generated Windows ICO and transparent runtime logo assets.');
}

build().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
