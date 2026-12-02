import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MAX_BYTES = 300 * 1024;

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-500) || `${command} exited ${code}`));
    });
  });
}

export function jpegSize(buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new Error('not a jpeg');
  let offset = 2;
  while (offset + 8 < buffer.length) {
    if (buffer[offset] !== 0xff) break;
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  throw new Error('jpeg size was not found');
}

/**
 * Fit the picture inside 1280x720, pad to exactly that frame, and compress under 300 KB.
 * Padding keeps a centered subject instead of cropping it off.
 */
export async function toFeedJpeg(input) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mnr-img-'));
  const source = path.join(dir, 'source');
  const output = path.join(dir, 'out.jpg');
  try {
    await writeFile(source, input);
    let last = null;
    for (const quality of [5, 8, 12, 16, 22, 28]) {
      await run('ffmpeg', [
        '-y',
        '-i',
        source,
        '-vf',
        'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0xF4F1EA',
        '-frames:v',
        '1',
        '-q:v',
        String(quality),
        output,
      ]);
      last = await readFile(output);
      if (last.length <= MAX_BYTES) break;
    }
    if (!last || last.length > MAX_BYTES) throw new Error('jpeg is over 300 KB');
    const size = jpegSize(last);
    if (size.width !== 1280 || size.height !== 720) {
      throw new Error(`jpeg is ${size.width}x${size.height}`);
    }
    return last;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf',
  '/System/Library/Fonts/Supplemental/Georgia Bold.ttf',
];

async function findFont() {
  for (const file of FONT_CANDIDATES) {
    try {
      await readFile(file);
      return file;
    } catch {
      // try the next font
    }
  }
  return '';
}

/** Break a source name over at most two lines of about `width` characters. */
export function wrapSourceName(name, width = 22) {
  const words = String(name || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && `${line} ${word}`.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 2).map((text) => (text.length > width + 6 ? `${text.slice(0, width + 5)}…` : text));
}

/**
 * A plain 1280x720 card that names the story's real source. It carries no
 * Mormon News Roundup branding, so a third-party story is never labeled as ours.
 * Returns null when ffmpeg or a font is missing.
 */
export async function sourceCardJpeg(sourceName, kind = 'article') {
  const font = await findFont();
  const lines = wrapSourceName(sourceName);
  if (!font || !lines.length) return null;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mnr-card-'));
  const output = path.join(dir, 'card.jpg');
  const label = { video: 'VIDEO', podcast: 'PODCAST', reddit: 'REDDIT' }[kind] || 'ARTICLE';
  try {
    const size = lines.some((text) => text.length > 18) ? 72 : 92;
    const filters = [];
    const lineHeight = size + 18;
    const top = 360 - (lines.length * lineHeight) / 2 - 20;
    for (const [index, text] of lines.entries()) {
      const file = path.join(dir, `line${index}.txt`);
      await writeFile(file, text);
      filters.push(
        `drawtext=fontfile=${font}:textfile=${file}:fontsize=${size}:fontcolor=0x1D1838:x=(w-text_w)/2:y=${Math.round(top + index * lineHeight)}`,
      );
    }
    const labelFile = path.join(dir, 'label.txt');
    await writeFile(labelFile, label);
    filters.push(
      `drawtext=fontfile=${font}:textfile=${labelFile}:fontsize=34:fontcolor=0x8A8576:x=(w-text_w)/2:y=${Math.round(top + lines.length * lineHeight + 30)}`,
    );
    filters.push('drawbox=x=240:y=ih-110:w=iw-480:h=6:color=0x1D1838@0.35:t=fill');
    await run('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0xF4F1EA:s=1280x720:d=1',
      '-vf',
      filters.join(','),
      '-frames:v',
      '1',
      '-q:v',
      '5',
      output,
    ]);
    const jpeg = await readFile(output);
    const dims = jpegSize(jpeg);
    if (dims.width !== 1280 || dims.height !== 720 || jpeg.length > MAX_BYTES) return null;
    return jpeg;
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
