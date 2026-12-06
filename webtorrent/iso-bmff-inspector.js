/* ========================================================================
   NANFLIX // 35MM — INSPECTOR DE CABECERAS ISO BMFF (fMP4 / FASTSTART)
   ubicacion: nanflix-pwa/webtorrent/iso-bmff-inspector.js
   ======================================================================== */

export const MAX_HEADER_INSPECT_BYTES = 8 * 1024 * 1024; // 8 MB máximo para ftyp + moov
const ASCII_DECODER = new TextDecoder("ascii");

const CONTAINER_BOXES = new Set([
  "moov", "trak", "mdia", "minf", "stbl", "edts", "mvex", "dinf"
]);

export function concatUint8Arrays(chunks) {
  if (!Array.isArray(chunks) || chunks.length === 0) return new Uint8Array(0);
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

function readBoxSize(view, offset, limit) {
  if (offset + 8 > limit) return { size: -1, headerLen: 8 };
  const size32 = view.getUint32(offset);
  if (size32 === 1) {
    if (offset + 16 > limit) return { size: -1, headerLen: 16 };
    const size64 = view.getBigUint64(offset + 8);
    if (size64 > BigInt(Number.MAX_SAFE_INTEGER)) {
      return { size: -2, headerLen: 16 };
    }
    return { size: Number(size64), headerLen: 16 };
  }
  if (size32 === 0) {
    return { size: limit - offset, headerLen: 8 };
  }
  return { size: size32, headerLen: 8 };
}

function parseMoovBoxes(bytes, view, start, end, result) {
  let pos = start;

  while (pos + 8 <= end) {
    const { size, headerLen } = readBoxSize(view, pos, end);
    if (size < headerLen || pos + size > end) break;

    const type = ASCII_DECODER.decode(bytes.subarray(pos + 4, pos + 8));
    const bodyStart = pos + headerLen;
    const boxEnd = pos + size;

    if (type === "mvex") {
      result.isFragmented = true;
    } else if (type === "mp4a") {
      result.hasAudio = true;
      result.audioCodec = "mp4a.40.2";
    } else if (type === "Opus") {
      result.hasAudio = true;
      result.audioCodec = "opus";
    } else if (type === "stsd" && bodyStart + 8 <= boxEnd) {
      parseMoovBoxes(bytes, view, bodyStart + 8, boxEnd, result);
    } else if (type === "avc1" || type === "avc3") {
      result.videoTrackType = "avc";
      if (bodyStart + 78 <= boxEnd) {
        parseMoovBoxes(bytes, view, bodyStart + 78, boxEnd, result);
      }
    } else if (type === "hvc1" || type === "hev1") {
      result.videoTrackType = "hevc";
      result.videoCodec = `${type}.1.6.L93.B0`;
    } else if (type === "av01") {
      result.videoTrackType = "av1";
      result.videoCodec = "av01.0.05M.08";
    } else if (type === "avcC" && bodyStart + 4 <= boxEnd) {
      const profile = bytes[bodyStart + 1].toString(16).padStart(2, "0");
      const compat = bytes[bodyStart + 2].toString(16).padStart(2, "0");
      const level = bytes[bodyStart + 3].toString(16).padStart(2, "0");
      result.videoCodec = `avc1.${profile}${compat}${level}`;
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
    const { size: boxSize, headerLen } = readBoxSize(view, offset, view.byteLength);
    if (boxSize === -1) return { ready: false };
    if (boxSize < headerLen) break;

    const boxType = ASCII_DECODER.decode(bytes.subarray(offset + 4, offset + 8));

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
    videoTrackType: "avc",
    videoCodec: "avc1.640028",
    hasAudio: false,
    audioCodec: "mp4a.40.2"
  };
  parseMoovBoxes(bytes, view, moovStart, moovEnd, parsed);

  const candidates =
    parsed.videoTrackType === "avc"
      ? parsed.hasAudio
        ? [
            `video/mp4; codecs="${parsed.videoCodec}, ${parsed.audioCodec}"`,
            'video/mp4; codecs="avc1.64001f, mp4a.40.2"',
            'video/mp4; codecs="avc1.4d401f, mp4a.40.2"',
            'video/mp4; codecs="avc1.42E01E, mp4a.40.2"'
          ]
        : [
            `video/mp4; codecs="${parsed.videoCodec}"`,
            'video/mp4; codecs="avc1.64001f"',
            'video/mp4; codecs="avc1.4d401f"',
            'video/mp4; codecs="avc1.42E01E"'
          ]
      : parsed.hasAudio
        ? [`video/mp4; codecs="${parsed.videoCodec}, ${parsed.audioCodec}"`]
        : [`video/mp4; codecs="${parsed.videoCodec}"`];

  const supportedMime =
    typeof MediaSource !== "undefined" && typeof MediaSource.isTypeSupported === "function"
      ? candidates.find((m) => MediaSource.isTypeSupported(m)) || ""
      : "";

  return {
    ready: true,
    isFragmented: parsed.isFragmented,
    hasFaststart: true,
    mimeCodec: supportedMime || candidates[0],
    mseCodecSupported: Boolean(supportedMime)
  };
}