import json
from functools import lru_cache
from pyarud.core.phonetics import ArudiConverter

_conv = ArudiConverter()

# bits: 1 = moving letter, 0 = sukun. Each family: foot name, then {bits: zihaf name}
FAMILIES = {
 "kamil":  ("متفاعلن", "الكامل",  {"1110110": "سالمة", "1010110": "إضمار", "110110": "وقص", "101110": "خزل"}),
 "rajaz":  ("مستفعلن", "الرجز",   {"1010110": "سالمة", "110110": "خبن", "101110": "طي", "11110": "خبل"}),
 "raml":   ("فاعلاتن", "الرمل",   {"1011010": "سالمة", "111010": "خبن", "101101": "كف", "11101": "شكل"}),
 "hazaj":  ("مفاعيلن", "الهزج",   {"1101010": "سالمة", "110110": "قبض", "110101": "كف"}),
 "mutaqarib": ("فعولن", "المتقارب", {"11010": "سالمة", "1101": "قبض"}),
 "mutadarik": ("فاعلن", "المتدارك", {"10110": "سالمة", "1110": "خبن"}),
 "wafir":  ("مفاعلتن", "الوافر",  {"1101110": "سالمة", "1101010": "عصب", "110110": "عقل"}),
}
_mix = {}
for _k, _f in (("wafir", "مفاعلتن"), ("kamil", "متفاعلن")):
    for _b, _n in FAMILIES[_k][2].items():
        _mix[_b] = f"{_f} {_n}"
FAMILIES["mix"] = ("متفاعلن/مفاعلتن", "الكامل والوافر معًا", _mix)
# endings allowed only on the last foot of a line (cut short or ilal)
ENDINGS = {
 "kamil": {"11010": "حذذ", "1110": "حذذ", "10110": "قطع/حذف", "101": "حذف"},
 "rajaz": {"10110": "قطع", "1010": "قطع", "10101": "قطع"},
 "raml": {"10110": "حذف", "1010": "قصر", "101": "حذف", "10101": "قصر"},
 "hazaj": {"11010": "حذف", "1101": "حذف", "110": "حذف", "11011": "قبض"},
 "mutaqarib": {"110": "حذف", "11": "بتر", "1100": "قصر", "1101": "قبض"},
 "mutadarik": {"101": "حذف", "1010": "قطع", "10": "حذف"},
 "wafir": {"11010": "قطف", "11011": "قطف", "110": "حذف"},
}

ENDINGS_MIX = None
def _variants(key):
    base, fam, sound = FAMILIES[key]
    v = dict(sound)
    return v

def _line_patterns(line):
    out = []
    seen = set()
    for sat in (False, True):
        aln = _conv.align_pattern(line, saturate=sat)
        p = aln.pattern
        for q in (p, (p[:-1] + "0") if p.endswith("1") else p):
            if q and q not in seen:
                seen.add(q); out.append((aln, q))
    return out


def _edit(a, b):
    n, m = len(a), len(b)
    D = [[0]*(m+1) for _ in range(n+1)]
    for i in range(n+1): D[i][0] = i
    for j in range(m+1): D[0][j] = j
    for i in range(1, n+1):
        for j in range(1, m+1):
            D[i][j] = min(D[i-1][j]+1, D[i][j-1]+1, D[i-1][j-1] + (a[i-1] != b[j-1]))
    ops = []; i, j = n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0 and D[i][j] == D[i-1][j-1] + (a[i-1] != b[j-1]):
            if a[i-1] != b[j-1]: ops.append(("sub", i-1, b[j-1]))
            i -= 1; j -= 1
        elif i > 0 and D[i][j] == D[i-1][j] + 1:
            ops.append(("extra", i-1, None)); i -= 1
        else:
            ops.append(("miss", i, b[j-1])); j -= 1
    ops.reverse()
    return D[n][m], ops

W_EDIT = 3.0

def _scan(bits, key):
    """Best tolerant segmentation. Returns (cost, feet) feet: (start,end,name,sound_bits,ops)"""
    base, fam, sound = FAMILIES[key]
    var = _variants(key)
    ends = ({**ENDINGS["wafir"], **ENDINGS["kamil"]} if key == "mix" else ENDINGS.get(key, {}))
    n = len(bits)
    INF = 10**9
    best = [(INF, None)] * (n + 1)
    best[0] = (0.0, [])
    for i in range(n):
        c, feet = best[i]
        if feet is None:
            continue
        for b, nm in var.items():
            for L in range(max(2, len(b) - 1), len(b) + 2):
                j = i + L
                if j > n:
                    continue
                d, ops = _edit(bits[i:j], b)
                if d > 2:
                    continue
                cost = c + d * W_EDIT + (0 if nm.endswith("سالمة") else 0.5)
                if cost < best[j][0]:
                    best[j] = (cost, feet + [(i, j, nm, b, ops)])
    cands = []
    if best[n][1] is not None:
        cands.append(best[n])
    for i in range(n):
        c, feet = best[i]
        if feet is None:
            continue
        rest = bits[i:]
        if not rest:
            continue
        if rest in ends:
            cands.append((c + 0.5, feet + [(i, n, ends[rest], rest, [])]))
        else:
            for b, nm in var.items():
                if len(rest) < len(b) and b.startswith(rest) and len(rest) >= 2:
                    cands.append((c + 0.5, feet + [(i, n, "ناقصة (نهاية سطر)", rest, [])]))
                    break
    if not cands:
        return None
    return min(cands, key=lambda x: x[0])

def _fix_msgs(aln, start, ops):
    out = []
    for t, at, want in ops:
        pos = start + at
        ch = aln.slice_arudi(pos, pos + 1) or ""
        if t == "sub":
            out.append({"at": pos, "ch": ch, "msg": (f"الحرف «{ch}» يُقرأ متحركًا والمطلوب ساكنًا: أسكِنه أو اجعله مدًّا أو غيّر الكلمة" if want == "0" else f"الحرف «{ch}» يُقرأ ساكنًا والمطلوب متحركًا: حرّكه")})
        elif t == "extra":
            out.append({"at": pos, "ch": ch, "msg": f"الحرف «{ch}» زائد على التفعيلة: احذفه أو أدغمه أو اختصر الكلمة"})
        else:
            prev = aln.slice_arudi(pos - 1, pos) if pos > 0 else ""
            out.append({"at": pos, "ch": prev, "msg": f"ينقص حرف {'متحرك' if want == '1' else 'ساكن'}{' بعد «' + prev + '»' if prev else ''}: أضف حرفًا أو مدًّا"})
    return out

def scan_line(line, key):
    best = None
    for aln, bits in _line_patterns(line):
        r = _scan(bits, key)
        if r and (best is None or r[0] < best[0]):
            best = (r[0], r[1], aln, bits)
    if not best:
        aln, bits = _line_patterns(line)[0]
        return {"ok": False, "cost": 99, "bits": bits, "arudi": aln.arudi_text, "feet": []}
    cost, feet, aln, bits = best
    outf = []
    nfix = 0
    for a, b, nm, sb, ops in feet:
        fx = _fix_msgs(aln, a, ops)
        nfix += len(fx)
        outf.append({"text": aln.slice_arudi(a, b), "words": aln.slice_words(a, b), "bits": bits[a:b], "want": sb, "kind": nm, "fixes": fx})
    return {"ok": nfix == 0, "cost": cost, "bits": bits, "arudi": aln.arudi_text, "feet": outf, "nfix": nfix}

def analyze_tafila(lines_json, family=None):
    lines = [l for l in json.loads(lines_json) if l.strip()]
    results = {}
    keys = [family] if family else [k for k in FAMILIES if k != "mix"]
    if "mix" not in keys and not family:
        keys_extra = ["mix"]
    else:
        keys_extra = []
    summary = []
    for k in keys:
        rs = [scan_line(l, k) for l in lines]
        ok = sum(r["ok"] for r in rs)
        cost = sum(r["cost"] for r in rs)
        summary.append((-cost, ok, k))
        results[k] = rs
    summary.sort(reverse=True)
    chosen = summary[0][2]
    for k in keys_extra:
        results[k] = [scan_line(l, k) for l in lines]
    for i, r in enumerate(results[chosen]):
        r["alt"] = None
        if not r["ok"]:
            alts = [(results[k][i]["cost"], k) for k in results if k != chosen and results[k][i]["ok"] and (k in ("mix", "wafir", "kamil", "rajaz"))]
            if alts:
                k = min(alts)[1]
                r["alt"] = {"key": k, "foot": FAMILIES[k][0], "name": FAMILIES[k][1], "r": results[k][i]}
    return json.dumps({"lines": lines, "family": chosen, "foot": FAMILIES[chosen][0], "name": FAMILIES[chosen][1],
                       "ranking": [{"key": k, "foot": FAMILIES[k][0], "name": FAMILIES[k][1], "ok": ok, "cost": -c} for c, ok, k in summary],
                       "results": results[chosen]}, ensure_ascii=False)
