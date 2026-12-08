import csv, glob, os, re, sys, json
from collections import defaultdict
csv.field_size_limit(10**9)
Z2H = str.maketrans("０１２３４５６７８９", "0123456789")
def lines_of(tsv):
    L = defaultdict(list)
    with open(tsv, encoding="utf-8") as f:
        r = csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE)
        for w in r:
            if w["level"] != "5" or not w["text"].strip(): continue
            k = (w["block_num"], w["par_num"], w["line_num"])
            L[k].append(w)
    out = []
    for k, ws in L.items():
        x0 = min(int(w["left"]) for w in ws); y0 = min(int(w["top"]) for w in ws)
        x1 = max(int(w["left"])+int(w["width"]) for w in ws); y1 = max(int(w["top"])+int(w["height"]) for w in ws)
        t = "".join(w["text"] for w in sorted(ws, key=lambda w:int(w["left"])))
        out.append(dict(t=t.translate(Z2H), x0=x0, y0=y0, x1=x1, y1=y1))
    out.sort(key=lambda l:(l["y0"], l["x0"]))
    return out
def year_heads(y):
    res = []
    for tsv in sorted(glob.glob(f"/home/claude/work/ocr/{y}-*.tsv")):
        p = int(re.search(r"-(\d+)\.tsv", tsv).group(1))
        for l in lines_of(tsv):
            t = l["t"]
            m = re.match(r"^第\s*([1-8])\s*[問間閣聞開]", t)
            if m: res.append(dict(p=p, kind="D", n=int(m.group(1)), **l)); continue
            m = re.match(r"^[(（]?[問間閣聞開]\s*([1-9]\d*)", t)
            if m and l["x0"] < 700: res.append(dict(p=p, kind="Q", n=int(m.group(1)), s=m.group(1), **l))
    return res

def summary(y, W=24, onlyD=False):
    hs = year_heads(y)
    out=[]
    for h in hs:
        if onlyD and h["kind"]!="D": continue
        out.append(f'{h["kind"]}{h["n"]} p{h["p"]} x{h["x0"]} y{h["y0"]} {h["t"][:W]}')
    return out

if __name__ == "__main__":
    W=int(os.environ.get("W","24"))
    for y in sys.argv[1:]:
        print("=====", y)
        print("\n".join(summary(y,W)))
