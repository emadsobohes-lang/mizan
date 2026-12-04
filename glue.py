import json
from pyarud import ArudhProcessor
_p = ArudhProcessor()

def analyze(pairs_json, forced=None):
    out = []
    for i, (s, a) in enumerate(json.loads(pairs_json)):
        try:
            r = _p.analyze_verse(s, a or None, verse_index=i, forced_meter=(forced or None)).to_dict()
        except Exception as e:
            r = {"error": str(e), "sadr_text": s, "ajuz_text": a}
        out.append(r)
    return json.dumps(out, ensure_ascii=False)
