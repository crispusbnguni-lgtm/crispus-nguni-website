const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "application/pdf": "pdf",
};

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

async function bytes(file: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

async function hasJpegStructure(file: Blob): Promise<boolean> {
  if (file.size < 5) return false;
  const [head, tail] = await Promise.all([bytes(file, 0, 3), bytes(file, Math.max(0, file.size - 2), file.size)]);
  return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff && tail[0] === 0xff && tail[1] === 0xd9;
}

async function hasPngStructure(file: Blob): Promise<boolean> {
  if (file.size < 45) return false;
  const [head, tail] = await Promise.all([bytes(file, 0, 29), bytes(file, file.size - 12, file.size)]);
  const width = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(16, false);
  const height = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(20, false);
  return ascii(head, 0, 8) === "\x89PNG\r\n\x1a\n" && ascii(head, 12, 4) === "IHDR" && width > 0 && height > 0 && tail[0] === 0 && tail[1] === 0 && tail[2] === 0 && tail[3] === 0 && ascii(tail, 4, 4) === "IEND";
}

async function hasWebpStructure(file: Blob): Promise<boolean> {
  if (file.size < 21) return false;
  const head = await bytes(file, 0, 20);
  const riffSize = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(4, true);
  const chunkSize = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(16, true);
  const chunkType = ascii(head, 12, 4);
  return ascii(head, 0, 4) === "RIFF" && riffSize + 8 === file.size && ascii(head, 8, 4) === "WEBP" && ["VP8 ", "VP8L", "VP8X"].includes(chunkType) && chunkSize > 0 && chunkSize <= file.size - 20;
}

async function hasGifStructure(file: Blob): Promise<boolean> {
  if (file.size < 14) return false;
  const [head, tail] = await Promise.all([bytes(file, 0, 10), bytes(file, file.size - 1, file.size)]);
  const width = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint16(6, true);
  const height = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint16(8, true);
  return ["GIF87a", "GIF89a"].includes(ascii(head, 0, 6)) && width > 0 && height > 0 && tail[0] === 0x3b;
}

async function hasPdfStructure(file: Blob): Promise<boolean> {
  if (file.size < 12) return false;
  const [head, tail] = await Promise.all([bytes(file, 0, 8), bytes(file, Math.max(0, file.size - 1024), file.size)]);
  return ascii(head, 0, 5) === "%PDF-" && ascii(tail, 0, tail.length).includes("%%EOF");
}

async function hasIsoBmffStructure(file: Blob, mimeType: string): Promise<boolean> {
  if (file.size < 24) return false;
  const ftyp = await bytes(file, 0, Math.min(file.size, 4096));
  if (ascii(ftyp, 4, 4) !== "ftyp") return false;
  const ftypSize = new DataView(ftyp.buffer, ftyp.byteOffset, ftyp.byteLength).getUint32(0, false);
  if (ftypSize < 16 || ftypSize > ftyp.length || ftypSize > file.size) return false;
  const brands: string[] = [];
  for (let offset = 8; offset + 4 <= ftypSize; offset += 4) brands.push(ascii(ftyp, offset, 4));
  const isQuickTime = brands.includes("qt  ");
  const isAvif = brands.some((brand) => brand === "avif" || brand === "avis");
  if (mimeType === "video/quicktime" ? !isQuickTime : mimeType === "image/avif" ? !isAvif : false) return false;
  if (mimeType === "video/mp4" && !brands.some((brand) => /^[\x20-\x7e]{4}$/.test(brand))) return false;

  let offset = ftypSize;
  let hasMediaData = false;
  let hasIndex = false;
  for (let boxes = 0; offset + 8 <= file.size && boxes < 256; boxes += 1) {
    const header = await bytes(file, offset, Math.min(file.size, offset + 16));
    let boxSize = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(0, false);
    const kind = ascii(header, 4, 4);
    let headerSize = 8;
    if (boxSize === 1) {
      if (header.length < 16) return false;
      const extended = new DataView(header.buffer, header.byteOffset, header.byteLength).getBigUint64(8, false);
      if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return false;
      boxSize = Number(extended);
      headerSize = 16;
    } else if (boxSize === 0) {
      boxSize = file.size - offset;
    }
    if (boxSize < headerSize || boxSize > file.size - offset) return false;
    if (kind === "mdat") hasMediaData = true;
    if (kind === "moov" || kind === "moof") hasIndex = true;
    offset += boxSize;
  }
  return offset === file.size && hasMediaData && hasIndex;
}

async function hasWebmStructure(file: Blob): Promise<boolean> {
  if (file.size < 16) return false;
  const header = await bytes(file, 0, Math.min(file.size, 64 * 1024));
  const hasEbml = header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
  const hasSegment = header.some((byte, index) => byte === 0x18 && header[index + 1] === 0x53 && header[index + 2] === 0x80 && header[index + 3] === 0x67);
  return hasEbml && hasSegment && file.size > 8;
}

/** Returns the canonical storage suffix for a supported client-declared MIME type. */
export function portfolioMediaExtension(mimeType: string): string | null {
  return EXTENSIONS[mimeType] ?? null;
}

/** Checks a bounded format signature and basic container structure without decoding the media. */
export async function hasPortfolioMediaStructure(file: File): Promise<boolean> {
  try {
    switch (file.type) {
      case "image/jpeg": return await hasJpegStructure(file);
      case "image/png": return await hasPngStructure(file);
      case "image/webp": return await hasWebpStructure(file);
      case "image/gif": return await hasGifStructure(file);
      case "application/pdf": return await hasPdfStructure(file);
      case "video/mp4":
      case "video/quicktime": return await hasIsoBmffStructure(file, file.type);
      case "video/webm": return await hasWebmStructure(file);
      default: return false;
    }
  } catch {
    return false;
  }
}
