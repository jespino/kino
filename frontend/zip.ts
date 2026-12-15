// A small zip writer for exports: deflate through the browser's
// CompressionStream when it has one (stored otherwise, and for files that
// don't shrink, like fonts and pictures that are compressed already).

export interface ZipEntry {
  /** path inside the archive, with forward slashes */
  path: string;
  data: Uint8Array | string;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null; // no deflate-raw here
  }
}

/** MS-DOS date and time, as zip headers keep them. */
function dosTime(d: Date): [time: number, date: number] {
  return [(d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()];
}

/** The entries as a zip archive. */
export async function zip(entries: ZipEntry[], when = new Date()): Promise<Blob> {
  const enc = new TextEncoder();
  const [time, date] = dosTime(when);
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const name = enc.encode(e.path);
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const crc = crc32(raw);
    const packed = await deflate(raw);
    const deflated = !!packed && packed.length < raw.length;
    const body = deflated ? packed! : raw;

    // local file header
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed: 2.0
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, deflated ? 8 : 0, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer, name as BlobPart, body as BlobPart);

    // its central directory record
    const rec = new DataView(new ArrayBuffer(46 + name.length));
    rec.setUint32(0, 0x02014b50, true);
    rec.setUint16(4, 0x0314, true); // made by: Unix, 2.0
    rec.setUint16(6, 20, true);
    rec.setUint16(8, 0x0800, true);
    rec.setUint16(10, deflated ? 8 : 0, true);
    rec.setUint16(12, time, true);
    rec.setUint16(14, date, true);
    rec.setUint32(16, crc, true);
    rec.setUint32(20, body.length, true);
    rec.setUint32(24, raw.length, true);
    rec.setUint16(28, name.length, true);
    rec.setUint32(38, (0o100644 << 16) >>> 0, true); // a regular file, rw-r--r--
    rec.setUint32(42, offset, true);
    new Uint8Array(rec.buffer).set(name, 46);
    central.push(new Uint8Array(rec.buffer));

    offset += 30 + name.length + body.length;
  }

  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...(central as BlobPart[]), end.buffer], { type: 'application/zip' });
}
