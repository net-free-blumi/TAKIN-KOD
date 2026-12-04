// אריזה מחדש של הקלטת Ogg/Opus מהטלפון, כמו הודעה קולית של וואטסאפ.
//
// אנדרואיד (MediaRecorder OGG) כותב כל חבילת קול בעמוד Ogg נפרד (מאות עמודים), ומסמן בכל עמוד את זמן
// ההתחלה במקום זמן הסוף (העמוד הראשון = 0). וואטסאפ אצל המקבל לא מצליח לנגן את זה.
// כאן: אותן חבילות קול בדיוק (בלי קידוד מחדש), בעמודים גדולים, עם זמן נכון בכל עמוד ו-EOS בסוף.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    table[i] = r >>> 0;
  }
  return table;
})();

function crc(buffer) {
  let c = 0;
  for (const byte of buffer) c = ((c << 8) ^ CRC_TABLE[((c >>> 24) ^ byte) & 0xff]) >>> 0;
  return c;
}

/** כל החבילות בקובץ, לפי הסדר (חבילה יכולה לעבור בין עמודים) */
function readPackets(buffer) {
  const packets = [];
  let serial = null;
  let current = [];
  let offset = 0;
  while (offset + 27 <= buffer.length) {
    if (buffer.toString("latin1", offset, offset + 4) !== "OggS") throw new Error("not ogg");
    const segments = buffer[offset + 26];
    if (serial === null) serial = buffer.readUInt32LE(offset + 14);
    let at = offset + 27 + segments;
    for (let i = 0; i < segments; i++) {
      const size = buffer[offset + 27 + i];
      if (at + size > buffer.length) throw new Error("cut ogg");
      current.push(buffer.subarray(at, at + size));
      at += size;
      if (size < 255) {
        packets.push(Buffer.concat(current));
        current = [];
      }
    }
    offset = at;
  }
  if (current.length) packets.push(Buffer.concat(current));
  return { packets, serial: serial ?? 1 };
}

/** כמה דגימות (48kHz) יש בחבילת Opus, לפי ה-TOC (RFC 6716) */
export function opusSamples(packet) {
  if (!packet?.length) return 0;
  const toc = packet[0];
  const config = toc >> 3;
  const ms = config < 12 ? [10, 20, 40, 60][config % 4] : config < 16 ? [10, 20][config % 2] : [2.5, 5, 10, 20][config % 4];
  const code = toc & 3;
  const frames = code === 0 ? 1 : code < 3 ? 2 : (packet[1] || 0) & 0x3f;
  return Math.round(frames * ms * 48);
}

function page({ serial, sequence, granule, flags, packets }) {
  const lacing = [];
  for (const p of packets) {
    for (let left = p.length; ; left -= 255) {
      lacing.push(Math.min(left, 255));
      if (left < 255) break;
    }
  }
  const head = Buffer.alloc(27);
  head.write("OggS", 0, "latin1");
  head[4] = 0;
  head[5] = flags;
  head.writeBigInt64LE(BigInt(granule), 6);
  head.writeUInt32LE(serial, 14);
  head.writeUInt32LE(sequence, 18);
  head[26] = lacing.length;
  const out = Buffer.concat([head, Buffer.from(lacing), ...packets]);
  out.writeUInt32LE(crc(out), 22);
  return out;
}

const MAX_SEGMENTS = 255;
const MAX_PAGE_SAMPLES = 48000; // עד שנייה בעמוד

/**
 * מקבל Ogg/Opus ומחזיר { buffer, seconds } באריזה תקינה.
 * זורק שגיאה אם זה לא Ogg/Opus (ואז שולחים את המקור כמו שהוא).
 */
export function repackOpus(input) {
  const { packets, serial } = readPackets(Buffer.from(input));
  const [opusHead, opusTags, ...audio] = packets;
  if (!opusHead || opusHead.toString("latin1", 0, 8) !== "OpusHead") throw new Error("not opus");
  if (!opusTags || opusTags.toString("latin1", 0, 8) !== "OpusTags") throw new Error("no opus tags");
  const preSkip = opusHead.readUInt16LE(10);
  const sound = audio.filter((p) => p.length > 0);
  if (!sound.length) throw new Error("no audio");

  const pages = [
    page({ serial, sequence: 0, granule: 0, flags: 0x02, packets: [opusHead] }),
    page({ serial, sequence: 1, granule: 0, flags: 0, packets: [opusTags] }),
  ];
  let granule = 0;
  let group = [];
  let segments = 0;
  let groupSamples = 0;
  const flush = (last) => {
    pages.push(page({ serial, sequence: pages.length, granule, flags: last ? 0x04 : 0, packets: group }));
    group = [];
    segments = 0;
    groupSamples = 0;
  };
  for (const p of sound) {
    const need = Math.floor(p.length / 255) + 1;
    if (group.length && (segments + need > MAX_SEGMENTS || groupSamples >= MAX_PAGE_SAMPLES)) flush(false);
    group.push(p);
    segments += need;
    const samples = opusSamples(p);
    groupSamples += samples;
    granule += samples;
  }
  flush(true);
  const seconds = Math.max(1, Math.round(Math.max(0, granule - preSkip) / 48000));
  return { buffer: Buffer.concat(pages), seconds };
}
