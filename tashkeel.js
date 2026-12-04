// Arabic auto-diacritization in the browser.
// Port of the pre/post-processing of libtashkeel (MIT, Musharraf Omer) around its ONNX model.
// Runs entirely on the user's device with onnxruntime-web.
const DIAC = new Set([0x652, 0x651, 0x64e, 0x64f, 0x650, 0x64b, 0x64c, 0x64d].map(c => String.fromCharCode(c)));
const NUMERALS = new Set('0123456789٠١٢٣٤٥٦٧٨٩'.split(''));
let session = null, INPUT = null, HINT = null, TARGET = null;

export async function loadTashkeel(base = 'data/') {
  if (session) return;
  const [i, h, t] = await Promise.all(['input_id_map', 'hint_id_map', 'target_id_map'].map(n => fetch(base + n + '.json').then(r => r.json())));
  INPUT = i; HINT = h;
  TARGET = {}; for (const [k, v] of Object.entries(t)) TARGET[v] = k;
  ort.env.wasm.wasmPaths = new URL('vendor/ort/', location.href).href;
  ort.env.wasm.numThreads = 1;
  session = await ort.InferenceSession.create(base + 'model.onnx', { executionProviders: ['wasm'] });
}

function normDiac(d) {
  if (d in HINT) return d;
  if (d.length === 2) {
    const r = d[1] + d[0];            // shadda must come first
    if (r in HINT) return r;
  }
  return '';
}

async function tashkeelLine(text) {
  text = text.trim();
  const removed = new Set();
  let valid = '';
  for (const c of text) {
    if (c in INPUT || DIAC.has(c)) valid += c;
    else if (NUMERALS.has(c)) valid += '#';
    else removed.add(c);
  }
  const chars = [], diacs = [];
  for (const c of valid) {
    if (DIAC.has(c)) { if (diacs.length) diacs[diacs.length - 1] += c; }
    else { chars.push(c); diacs.push(''); }
  }
  if (!chars.length) return text;
  const nd = diacs.map(normDiac);
  const ids = BigInt64Array.from(chars.map(c => BigInt(INPUT[c])));
  const hints = BigInt64Array.from(nd.map(d => BigInt(HINT[d])));
  const out = await session.run({
    char_inputs: new ort.Tensor('int64', ids, [1, ids.length]),
    diac_inputs: new ort.Tensor('int64', hints, [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
  });
  const pred = Array.from(out.predictions.data).filter(x => x !== 0).map(x => TARGET[x]);
  let res = '', k = 0;
  for (const c of text) {
    if (DIAC.has(c)) continue;
    res += c;
    if (!removed.has(c)) res += pred[k++] ?? '';
  }
  return res;
}

export async function tashkeel(text) {
  const lines = text.split('\n');
  const out = [];
  for (const l of lines) out.push(l.trim() ? await tashkeelLine(l) : l);
  return out.join('\n');
}
