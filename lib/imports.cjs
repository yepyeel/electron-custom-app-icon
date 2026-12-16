'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { constants, lstat, mkdir, open, rename, unlink, writeFile } = require('node:fs/promises');
const path = require('node:path');

const maxBytes = 8 * 1024 * 1024;
const header = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const end = Buffer.from('0000000049454e44ae426082', 'hex');

function isImported(id) {
  return typeof id === 'string' && /^import:[0-9a-f]{64}$/.test(id);
}

async function readPNG(file, nativeImage) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let bytes;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 33 || stat.size > maxBytes) {
      throw new Error('Expected a regular PNG file up to 8 MiB.');
    }
    bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) throw new Error('Incomplete PNG file.');
      offset += bytesRead;
    }
  } finally {
    await handle.close();
  }
  if (!bytes.subarray(0, header.length).equals(header) || !bytes.subarray(-end.length).equals(end) ||
      ![bytes.readUInt32BE(16), bytes.readUInt32BE(20)].every(n => n > 0 && n <= 4096)) {
    throw new Error('Expected a PNG up to 4096 pixels per side.');
  }
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) throw new Error('Could not decode PNG.');
  const hash = createHash('sha256').update(bytes).digest('hex');
  return { bytes, image, hash };
}

async function checkDirectory(directory) {
  if (!(await lstat(directory)).isDirectory()) throw new Error('Invalid icon import directory.');
}

async function importPNG(file, directory, nativeImage) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new TypeError('Expected an absolute PNG path.');
  const { bytes, hash } = await readPNG(file, nativeImage);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await checkDirectory(directory);
  const temp = path.join(directory, randomUUID());
  try {
    await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
    await rename(temp, path.join(directory, hash + '.png'));
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
  return 'import:' + hash;
}

async function loadImport(id, directory, nativeImage) {
  await checkDirectory(directory);
  const file = path.join(directory, id.slice('import:'.length) + '.png');
  const { hash, image } = await readPNG(file, nativeImage);
  if ('import:' + hash !== id) throw new Error('Imported icon contents changed.');
  return image;
}

module.exports = { isImported, importPNG, loadImport };
