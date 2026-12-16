// Reading .mxl, the compressed MusicXML container.
//
// This matters because it is what Audiveris and MuseScore hand you by default,
// so without it the commonest file in the world for this app to open is the one
// it cannot. An .mxl is an ordinary ZIP holding the score plus a small
// META-INF/container.xml that says which entry is the score.
//
// No library: the browser already has an inflater behind DecompressionStream,
// and a ZIP's directory is a few fixed-width records. That keeps the app a set
// of plain files with nothing to build.

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const STORED = 0;
const DEFLATED = 8;

/// A ZIP written by a program that streams its output may carry a trailing
/// comment, so the end record has to be searched for rather than assumed to be
/// the last 22 bytes.
function findEndRecord(view) {
  const smallest = 22;
  const earliest = Math.max(0, view.byteLength - 0xffff - smallest);
  for (let at = view.byteLength - smallest; at >= earliest; at--) {
    if (view.getUint32(at, true) === EOCD_SIGNATURE) return at;
  }
  return -1;
}

async function inflate(bytes, method) {
  if (method === STORED) return bytes;
  if (method !== DEFLATED) {
    throw new Error(`this .mxl uses compression method ${method}, which the browser cannot read`);
  }
  // 'deflate-raw' because a ZIP entry has no zlib wrapper around it.
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/// Every file in the archive, by name. Entries are read from the central
/// directory rather than by walking local headers, because only the directory
/// is guaranteed to state the compressed size.
async function readZip(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const end = findEndRecord(view);
  if (end === -1) throw new Error('this file is not a zip archive');

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);

  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== CENTRAL_SIGNATURE) break;

    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const localAt = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));

    // The local header repeats the name and extra field, at its own lengths,
    // and only after those does the data begin.
    const localNameLength = view.getUint16(localAt + 26, true);
    const localExtraLength = view.getUint16(localAt + 28, true);
    const dataAt = localAt + 30 + localNameLength + localExtraLength;

    files.set(name, { method, bytes: bytes.subarray(dataAt, dataAt + compressedSize) });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

/// True when these bytes begin like a ZIP. Checked rather than trusting the
/// file name, because a score saved as "score.xml" from a program that
/// compresses by default is still compressed.
export function looksCompressed(buffer) {
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return head.length === 4 && head[0] === 0x50 && head[1] === 0x4b
    && (head[2] === 3 || head[2] === 5 || head[2] === 7);
}

/// The MusicXML text inside an .mxl.
export async function readMxl(buffer) {
  const files = await readZip(buffer);
  const decode = async (entry) => new TextDecoder().decode(await inflate(entry.bytes, entry.method));

  // The container names the real score, which is how a file with several
  // movements says which one to open first.
  const container = files.get('META-INF/container.xml');
  if (container) {
    const text = await decode(container);
    const path = text.match(/full-path\s*=\s*"([^"]+)"/);
    if (path && files.has(path[1])) return decode(files.get(path[1]));
  }

  // No container, or it points at something absent: take the obvious score.
  for (const [name, entry] of files) {
    if (name.startsWith('META-INF/') || name.endsWith('/')) continue;
    if (/\.(musicxml|xml)$/i.test(name)) return decode(entry);
  }

  throw new Error('no MusicXML found inside this .mxl');
}
