/* ========================================================================
   NANFLIX // 35MM — INSPECTOR DE CABECERAS ISO BMFF (fMP4 / FASTSTART)
   ubicacion: nanflix-pwa/webtorrent/iso-bmff-inspector.js
   ======================================================================== */

export const MAX_HEADER_INSPECT_BYTES = 1048576; // 1 MB máximo para ftyp + moov
const ASCII_DECODER = new TextDecoder("ascii");

const CONTAINER_BOXES = new Set([
  "moov", "trak", "mdia", "minf", "stbl", "edts", "mvex", "dinf"
]);

export function concatUint8Arrays(chunks) {
  if (chunks.length === 1) return chunks[0];
  const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export function toExactArrayBuffer(u8) {
  if (u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength) {
    return u8.buffer;
  }
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

function parseMoovBoxes(bytes, view, start, end, result) {
  let pos = start;

  while (pos + 8 <= end) {
    let size = view.getUint32(pos);
    const type = ASCII_DECODER.decode(bytes.subarray(pos + 4, pos + 8));
    let hdr = 8;

    if (size === 1) {
      if (pos + 16 > end) break;
      size = Number(view.getBigUint64(pos + 8));
      hdr = 16;
    } else if (size === 0) {
      size = end - pos;
    }

    if (size < hdr || pos + size > end) break;
    const bodyStart = pos + hdr;
    const boxEnd = pos + size;

    if (type === "mvex") {
      result.isFragmented = true;
    } else if (type === "mp4a") {
      result.hasAudio = true;
    } else if (type === "stsd" && bodyStart + 8 <= boxEnd) {
      parseMoovBoxes(bytes, view, bodyStart + 8, boxEnd, result);
    } else if (type === "avc1" || type === "avc3") {
      if (bodyStart + 78 <= boxEnd) {
        parseMoovBoxes(bytes, view, bodyStart + 78, boxEnd, result);
      }
    } else if (type === "avcC" && bodyStart + 4 <= boxEnd) {
      const profile = bytes[bodyStart + 1].toString(16).padStart(2, "0");
      const compat = bytes[bodyStart + 2].toString(16).padStart(2, "0");
      const level = bytes[bodyStart + 3].toString(16).padStart(2, "0");
      result.avcCodec = `avc1.${profile}${compat}${level}`;
    } else if (CONTAINER_BOXES.has(type)) {
      parseMoovBoxes(bytes, view, bodyStart, boxEnd, result);
    }

    pos = boxEnd;
  }
}

export function inspectIsoBmffHeader(bytes) {
  if (!bytes || bytes.byteLength < 16) {
    return { ready: false };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  let moovStart = -1;
  let moovEnd = -1;
  let seenMdatBeforeMoov = false;

  while (offset + 8 <= view.byteLength) {
    let boxSize = view.getUint32(offset);
    const boxType = ASCII_DECODER.decode(bytes.subarray(offset + 4, offset + 8));
    let headerLen = 8;

    if (boxSize === 1) {
      if (offset + 16 > view.byteLength) return { ready: false };
      boxSize = Number(view.getBigUint64(offset + 8));
      headerLen = 16;
    } else if (boxSize === 0) {
      boxSize = view.byteLength - offset;
    }

    if (boxSize < headerLen) break;

    if (boxType === "moov") {
      moovStart = offset + headerLen;
      moovEnd = offset + boxSize;
      if (moovEnd > view.byteLength) {
        return { ready: false };
      }
      break;
    }

    if (boxType === "mdat") {
      seenMdatBeforeMoov = true;
      break;
    }

    if (offset + boxSize > view.byteLength) {
      return { ready: false };
    }
    offset += boxSize;
  }

  if (seenMdatBeforeMoov) {
    return {
      ready: true,
      isFragmented: false,
      hasFaststart: false,
      mimeCodec: "",
      mseCodecSupported: false
    };
  }

  if (moovStart === -1) {
    return {
      ready: bytes.byteLength >= MAX_HEADER_INSPECT_BYTES,
      isFragmented: false,
      hasFaststart: false,
      mimeCodec: "",
      mseCodecSupported: false
    };
  }

  const parsed = {
    isFragmented: false,
    avcCodec: "avc1.640028",
    hasAudio: false
  };
  parseMoovBoxes(bytes, view, moovStart, moovEnd, parsed);

  const candidates = parsed.hasAudio
    ? [
        `video/mp4; codecs="${parsed.avcCodec}, mp4a.40.2"`,
        'video/mp4; codecs="avc1.64001f, mp4a.40.2"',
        'video/mp4; codecs="avc1.4d401f, mp4a.40.2"',
        'video/mp4; codecs="avc1.42E01E, mp4a.40.2"'
      ]
    : [
        `video/mp4; codecs="${parsed.avcCodec}"`,
        'video/mp4; codecs="avc1.64001f"',
        'video/mp4; codecs="avc1.4d401f"',
        'video/mp4; codecs="avc1.42E01E"'
      ];

  const supportedMime =
    typeof window.MediaSource === "function"
      ? candidates.find(m => MediaSource.isTypeSupported(m)) || ""
      : "";

  return {
    ready: true,
    isFragmented: parsed.isFragmented,
    hasFaststart: true,
    mimeCodec: supportedMime || candidates[0],
    mseCodecSupported: Boolean(supportedMime)
  };
}