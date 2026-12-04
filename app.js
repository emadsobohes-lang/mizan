import { loadTashkeel, tashkeel } from './tashkeel.js';
const $ = id => document.getElementById(id);
const inp = $('inp'), btnT = $('btnTash'), btnS = $('btnScan'), statusEl = $('status'), out = $('out');
let py = null, analyze = null, analyzeTaf = null, tashReady = false;
const setStatus = (t, err = false) => { statusEl.textContent = t; statusEl.className = 'status' + (err ? ' err' : ''); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const METERS = [['taweel','الطويل'],['madeed','المديد'],['baseet','البسيط'],['wafer','الوافر'],['kamel','الكامل'],['hazaj','الهزج'],['rajaz','الرجز'],['ramal','الرمل'],['saree','السريع'],['munsareh','المنسرح'],['khafeef','الخفيف'],['mudhare','المضارع'],['muqtadheb','المقتضب'],['mujtath','المجتث'],['mutakareb','المتقارب'],['mutadarak','المتدارك']];
const meterSel = $('meter');
METERS.forEach(([k, n]) => { const o = document.createElement('option'); o.value = k; o.textContent = 'بحر ' + n; meterSel.appendChild(o); });
const FAMS = [['kamil','الكامل: متفاعلن'],['rajaz','الرجز: مستفعلن'],['raml','الرمل: فاعلاتن'],['hazaj','الهزج: مفاعيلن'],['mutaqarib','المتقارب: فعولن'],['mutadarik','المتدارك: فاعلن'],['wafir','الوافر: مفاعلتن']];
const famSel = $('family'), modeSel = $('mode'), tafBox = $('tafBox');
FAMS.forEach(([k, n]) => { const o = document.createElement('option'); o.value = k; o.textContent = n; famSel.appendChild(o); });
modeSel.onchange = () => { const t = modeSel.value === 'tafila'; tafBox.hidden = !t; meterSel.parentElement && ($('meter').hidden = t); document.querySelectorAll('label[for=meter],label[for=meter]+select,label[for=meter]+select+p').forEach(e => e.hidden = t); };
const HARAKA = { damma: 'ضمة', kasra: 'كسرة', fatha: 'فتحة', sukun: 'سكون' };
const TYPE = { tam: 'تام', majzoo: 'مجزوء', mashtoor: 'مشطور', manhook: 'منهوك', mukhalla: 'مخلّع' };
const STATUS = { ok: 'سالمة', broken: 'مكسورة', missing: 'ناقصة', extra_bits: 'زائدة' };

async function init() {
  try {
    py = await loadPyodide({ indexURL: 'vendor/pyodide/' });
    const buf = await (await fetch('pyarud.zip')).arrayBuffer();
    py.unpackArchive(buf, 'zip');
    py.runPython(await (await fetch('glue.py')).text());
    analyze = py.globals.get('analyze');
    py.runPython(await (await fetch('tafila.py')).text());
    analyzeTaf = py.globals.get('analyze_tafila');
    btnS.disabled = false;
    setStatus('جاهز. جارٍ تحميل نموذج التشكيل…');
  } catch (e) { setStatus('تعذّر تحميل المحرك: ' + e, true); console.error(e); return; }
  try {
    await loadTashkeel();
    tashReady = true; btnT.disabled = false;
    setStatus('جاهز.');
  } catch (e) { setStatus('المحرك جاهز، لكن التشكيل التلقائي لم يُحمَّل. اكتب البيت مشكولًا.', true); console.error(e); }
  window.__ready = true;
}

function parseVerses(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const pairs = [];
  let pend = null;
  for (const l of lines) {
    if (/[*|]/.test(l)) { const [a, b] = l.split(/\s*[*|]\s*/); pairs.push([a.trim(), (b || '').trim()]); pend = null; }
    else if (pend === null) pend = l;
    else { pairs.push([pend, l]); pend = null; }
  }
  if (pend !== null) pairs.push([pend, '']);
  return pairs;
}

const hasTashkeel = s => (s.match(/[\u064B-\u0652]/g) || []).length >= (s.match(/[\u0621-\u064A]/g) || []).length * 0.4;

function trErr(e) {
  let m;
  if ((m = e.match(/^(Sadr|Ajuz) Foot (\d+) is broken: expected (\d+), got (\d+)/))) return `تفعيلة ${m[1] === 'Sadr' ? 'الصدر' : 'العجز'} رقم ${m[2]} مكسورة: المتوقع ${m[3]} والفعلي ${m[4]}`;
  if ((m = e.match(/^Low metric similarity score: ([\d.]+)/))) return `توافق الوزن منخفض (${Math.round(parseFloat(m[1]) * 100)}%)`;
  if (/Could not determine/.test(e)) return 'تعذّر تحديد البحر. تأكد من التشكيل الكامل ومن أن النص بيت شعر.';
  return e;
}

// Align expected vs actual 1/0 patterns; return edits located on the actual letters.
function diffPattern(E, A) {
  const n = E.length, m = A.length, D = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) D[i][0] = i;
  for (let j = 0; j <= m; j++) D[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (E[i - 1] === A[j - 1] ? 0 : 1));
  const ops = []; let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (E[i - 1] === A[j - 1] ? 0 : 1)) {
      if (E[i - 1] !== A[j - 1]) ops.push({ t: 'sub', at: j - 1, want: E[i - 1] });
      i--; j--;
    } else if (j > 0 && D[i][j] === D[i][j - 1] + 1) { ops.push({ t: 'extra', at: j - 1 }); j--; }
    else { ops.push({ t: 'miss', at: j, want: E[i - 1] }); i--; }
  }
  return ops.reverse();
}
const ordinal = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة'];
function footFixes(f, side) {
  const letters = [...f.arudi_text.replace(/\s/g, '')];
  if (f.status === 'ok' || letters.length !== f.actual_segment.length) return null;
  const ops = diffPattern(f.expected_pattern, f.actual_segment);
  const hl = new Set(), msgs = [];
  for (const o of ops) {
    const L = letters[o.at];
    if (o.t === 'sub') {
      hl.add(o.at);
      msgs.push(o.want === '0' ? `الحرف «${L}» يُقرأ متحركًا والمطلوب أن يكون ساكنًا: أسكِنه، أو اجعله حرف مدّ، أو غيّر الكلمة` : `الحرف «${L}» يُقرأ ساكنًا والمطلوب أن يكون متحركًا: حرّكه بفتحة أو ضمة أو كسرة`);
    } else if (o.t === 'extra') { hl.add(o.at); msgs.push(`الحرف «${L}» زائد على الوزن: احذفه أو أدغمه، أو اختصر الكلمة`); }
    else { const p = letters[o.at - 1] || ''; if (o.at - 1 >= 0) hl.add(o.at - 1); msgs.push(`ينقص حرف ${o.want === '1' ? 'متحرك' : 'ساكن'}${p ? ` بعد «${p}»` : ' في أول المقطع'}: أضف كلمة أو حرفًا أو مدًّا`); }
  }
  return { hl, msgs, title: `${side}، التفعيلة ${ordinal[f.foot_index] || f.foot_index + 1} (${f.base_tafeela}): المتوقع ${f.expected_pattern} والفعلي ${f.actual_segment}` };
}

function half(label, h, fixes) {
  if (!h) return '';
  const feet = h.feet.map(f => {
    const fx = footFixes(f, label);
    if (fx) fixes.push(fx);
    const changed = f.actual_tafeela !== f.base_tafeela;
    const letters = [...f.arudi_text];
    let li = -1;
    const ar = fx ? letters.map(ch => { if (/\s/.test(ch)) return ch; li++; return fx.hl.has(li) ? `<mark>${esc(ch)}</mark>` : esc(ch); }).join('') : esc(f.arudi_text);
    return `<div class="foot ${esc(f.status)}"><div class="n">${esc(f.actual_tafeela)}</div>` +
      (changed ? `<div class="o">الأصل: ${esc(f.base_tafeela)}</div>` : '') +
      `<div class="z">${esc(f.zihaf_name_ar)}</div>` +
      `<div class="o">${ar}</div></div>`;
  }).join('');
  return `<div class="half"><h3>${label}</h3><div class="text">${esc(h.text)}</div>
    <div class="arudi">الكتابة العروضية: ${esc(h.arudi_text)}</div>
    <div class="pat">${esc(h.pattern)}</div><div class="feet">${feet}</div></div>`;
}

function verseCard(r, i, forced) {
  const fixes = [];
  if (r.error) return `<section class="card verse"><h2>البيت ${i + 1}</h2><p class="errs">${esc(r.error)}</p></section>`;
  const ok = r.is_valid, pct = Math.round(r.score * 100);
  const chips = [
    `<span class="chip ${ok ? 'ok' : 'bad'}">${ok ? 'موزون' : 'فيه كسر'}</span>`,
    `<span class="chip">${esc(TYPE[r.bahr_type] || r.bahr_type)}</span>`,
    `<span class="chip">توافق ${pct}%</span>`,
    forced ? '<span class="chip forced">بحر محدد بيدك</span>' : '',
    r.is_tasri ? '<span class="chip warn">تصريع</span>' : ''].join('');
  const q = r.qafiyah;
  const qrows = q ? `<table>
    <tr><td>الروي</td><td>${esc(q.rawi)} (${esc(HARAKA[q.rawi_haraka] || q.rawi_haraka || 'ساكن')})</td></tr>
    ${q.wasl ? `<tr><td>الوصل</td><td>${esc(q.wasl)}</td></tr>` : ''}
    ${q.tasees ? `<tr><td>التأسيس</td><td>${esc(q.tasees)} (الدخيل: ${esc(q.dakhil)})</td></tr>` : ''}
    <tr><td>النوع</td><td>${esc(q.structural_type_ar)}</td></tr>
    <tr><td>القافية</td><td>${esc(q.qafiyah_text)}</td></tr></table>` : '';
  const alts = (r.alternatives || []).slice(0, 3).map(a => `<li>${esc(a.meter_name_ar)} (${Math.round(a.score * 100)}%)</li>`).join('');
  return `<section class="card verse"><h2>البيت ${i + 1}: ${esc(r.meter_name_ar)}</h2><div class="meta">${chips}</div>
    ${r.standard_pattern ? `<div class="arudi">الوزن القياسي: <span class="pat">${esc(r.standard_pattern)}</span></div>` : ''}
    ${(() => { const hs = half('الصدر', r.sadr, fixes) + half('العجز', r.ajuz, fixes); const fx = fixes.length ? `<div class="fix"><b>ما الذي تغيّره ليصح على ${esc(r.meter_name_ar)}:</b><ul>${fixes.map(x => `<li>${esc(x.title)}<ul>${x.msgs.map(m => `<li>${esc(m)}</li>`).join('')}</ul></li>`).join('')}</ul></div>` : ''; return hs + fx; })()}
    ${(r.errors || []).length && !fixes.length ? `<ul class="errs">${r.errors.map(e => `<li>${esc(trErr(e))}</li>`).join('')}</ul>` : ''}
    ${q ? `<details><summary>القافية</summary>${qrows}</details>` : ''}
    ${alts ? `<details><summary>بحور أخرى محتملة</summary><ul>${alts}</ul></details>` : ''}</section>`;
}

btnT.onclick = async () => {
  btnT.disabled = true; setStatus('جارٍ التشكيل…');
  try { inp.value = await tashkeel(inp.value); setStatus('تمّ التشكيل. راجعه وصحّح أي حركة خاطئة ثم اضغط «قطّع».'); }
  catch (e) { setStatus('فشل التشكيل: ' + e, true); console.error(e); }
  btnT.disabled = false;
};

function tafLine(r0, line, i) {
  const alt = (!r0.ok && r0.alt) ? r0.alt : null;
  const r = alt ? alt.r : r0;
  const bad = r.feet.filter(f => f.fixes.length);
  const ok = r.ok;
  const feet = r.feet.map(f => {
    const hl = new Set(f.fixes.map(x => x.at));
    const base = r.feet[0] ? 0 : 0;
    return `<div class="foot ${f.fixes.length ? 'broken' : 'ok'}"><div class="n">${esc(f.kind)}</div><div class="o">${esc(f.words)}</div><div class="o">${esc(f.bits)}${f.fixes.length ? ' ← المطلوب ' + esc(f.want) : ''}</div></div>`;
  }).join('');
  const fx = bad.length ? `<div class="fix"><ul>${bad.map(f => f.fixes.map(x => `<li>${esc(x.msg)} (في «${esc(f.words)}»)</li>`).join('')).join('')}</ul></div>` : '';
  return `<section class="card verse"><h2>السطر ${i + 1} <span class="chip ${ok ? 'ok' : 'bad'}">${ok ? (alt ? 'يصح على ' + esc(alt.name) : 'على الوزن') : 'يكسر الوزن'}</span></h2><div class="text">${esc(line)}</div><div class="feet">${feet}</div>${fx}</section>`;
}
function scanTafila() {
  const lines = inp.value.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) { setStatus('اكتب سطرًا أولًا.', true); return; }
  const poor = lines.some(l => !hasTashkeel(l));
  let res;
  try { res = JSON.parse(analyzeTaf(JSON.stringify(lines), famSel.value || undefined)); }
  catch (e) { setStatus('خطأ في التقطيع: ' + e, true); console.error(e); return; }
  const okc = res.results.filter(r => r.ok).length, altc = res.results.filter(r => !r.ok && r.alt).length;
  let html = `<section class="card summary"><b>${res.lines.length} سطرًا</b>، التفعيلة ${famSel.value ? 'المختارة' : 'الأرجح'}: <b>${esc(res.foot)}</b> (${esc(res.name)})، السليمة على هذه التفعيلة ${okc}${altc ? '، وتصح على الكامل أو الوافر أو مزيج منهما ' + altc : ''}، والتي تكسر الوزن ${res.lines.length - okc - altc}.</section>`;
  html += res.results.map((r, i) => tafLine(r, res.lines[i], i)).join('');
  out.innerHTML = html;
  setStatus(poor ? 'تنبيه: التشكيل ناقص، والنتيجة قد تكون خاطئة. استخدم «تشكيل تلقائي» وراجعه.' : 'تمّ التقطيع. أغلب الكسور سببها حركة خاطئة في التشكيل، فراجع السطر قبل أن تعدّه كسرًا.', poor);
  window.__lastResult = res;
}
btnS.onclick = () => {
  if (modeSel.value === 'tafila') return scanTafila();
  const pairs = parseVerses(inp.value);
  if (!pairs.length) { setStatus('اكتب بيتًا أولًا.', true); return; }
  const poor = pairs.some(([a, b]) => !hasTashkeel(a) || (b && !hasTashkeel(b)));
  let res;
  try { res = JSON.parse(analyze(JSON.stringify(pairs), meterSel.value || undefined)); }
  catch (e) { setStatus('خطأ في التقطيع: ' + e, true); console.error(e); return; }
  let html = '';
  if (res.length > 1) {
    const cnt = {}; res.forEach(r => { if (r.meter_key && r.meter_key !== 'unknown') cnt[r.meter_name_ar] = (cnt[r.meter_name_ar] || 0) + 1; });
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    const okc = res.filter(r => r.is_valid).length;
    html += `<section class="card summary"><b>${res.length} أبيات</b>${top ? `، الأغلب على ${esc(top[0])} (${top[1]} من ${res.length})` : ''}، الموزون منها ${okc}.</section>`;
  }
  html += res.map((r, i) => verseCard(r, i, !!meterSel.value)).join('');
  out.innerHTML = html;
  setStatus(poor ? 'تنبيه: التشكيل ناقص في النص، والنتيجة قد تكون خاطئة. استخدم «تشكيل تلقائي» وراجعه.' : 'تمّ التقطيع.', poor);
  window.__lastResult = res;
};
init();
