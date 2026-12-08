import sys, re, json, os
sys.path.insert(0,'/home/claude/work/scripts')
from heads import year_heads, lines_of
from plan import INC, answers
from PIL import Image
import numpy as np
OUT = "/home/claude/work/out"
A = answers()
FIX = json.load(open('/home/claude/work/cfg/fix.json')) if os.path.exists('/home/claude/work/cfg/fix.json') else {}
OUTW = 1000

_lc = {}
def page_lines(y, p):
    k=(y,p)
    if k not in _lc: _lc[k]=lines_of(f"/home/claude/work/ocr/{y}-{p:02d}.tsv")
    return _lc[k]
def page_img(y,p): return Image.open(f"/home/claude/work/pages/{y}-{p:02d}.png").convert("L")

_bc={}
def bounds(y, p, H, X0=None, X1=None):
    k=(y,p)
    if k in _bc: return _bc[k]
    im=page_img(y,p); a=np.array(im)
    if X0 is not None: a=a[:, max(X0,0):X1]
    rows=(a<150).sum(1)>3
    bands=[]; i=0; n=len(rows)
    while i<n:
        if rows[i]:
            j=i
            while j<n and rows[j]: j+=1
            if (a[i:j]<150).sum()>=60: bands.append((i,j))   # 小さなゴミは無視
            i=j
        else: i+=1
    top, bot = int(H*0.04), int(H*0.96)
    # header: bands ending above 9.5% of page
    hb=[b for b in bands if b[1] < H*0.095 and b[0] < H*0.085]
    if hb: top=max(top, hb[-1][1]+8)
    if bands and bands[-1][0] > H*0.87 and bands[-1][1]-bands[-1][0] < H*0.03: bot=min(bot, bands[-1][0]-8)
    for l in page_lines(y,p):
        if l["y0"]>H*0.85 and re.search(r"\(\d{3,4}\s*[一ー—－\-]\s*\d+|^[一ー—－]\s*\d{1,3}\s*[一ー—－]", l["t"]): bot=min(bot, l["y0"]-12)
        if re.search(r"履修者|いずれか1問を選択|いずれか一問を選択", l["t"]):
            if l["y0"] > H*0.55: bot=min(bot, l["y0"]-75)
            elif l["y0"] < H*0.15: top=max(top, l["y1"]+12)
    _bc[k]=(top,bot)
    return top,bot

def xrange_year(y, pages):
    xs0=[];xs1=[]
    for p in pages:
        for l in page_lines(y,p):
            if len(l["t"])>=8: xs0.append(l["x0"]); xs1.append(l["x1"])
    return int(np.percentile(xs0,0.5))-45, int(np.percentile(xs1,90))+50

def detab(seg):
    from scipy import ndimage
    arr=np.array(seg); dark=arr<170
    lab,n=ndimage.label(dark)
    W=arr.shape[1]
    for i,sl in enumerate(ndimage.find_objects(lab),1):
        h=sl[0].stop-sl[0].start; w=sl[1].stop-sl[1].start
        if w>=18 and h>=60 and (sl[1].start<140 or sl[1].stop>W-140):
            fill=(lab[sl]==i).mean()
            if fill>0.6: arr[sl][lab[sl]==i]=255
    return Image.fromarray(arr)

def trim(seg, pad=14):
    seg=detab(seg)
    a=np.array(seg)<150
    cnt=a.sum(1)
    rows=cnt>4
    # bands of content
    bands=[]; i=0; n=len(rows)
    while i<n:
        if rows[i]:
            j=i
            while j<n and rows[j]: j+=1
            bands.append([i,j,int(cnt[i:j].sum())]); i=j
        else: i+=1
    # drop speck bands (tiny ink) that are isolated
    def isolated(k):
        gp = bands[k][0]-bands[k-1][1] if k>0 else 10**6
        gn = bands[k+1][0]-bands[k][1] if k+1<len(bands) else 10**6
        return min(gp,gn)>60
    bands=[b for k,b in enumerate(bands) if not (b[2]<120 and (b[1]-b[0])<14 and isolated(k))]
    def junk(b):
        rowsfill=a[b[0]:b[1]].sum(1).max()
        return (b[1]-b[0] < 25 and rowsfill > 0.8*seg.width) or (b[2]<150 and b[1]-b[0]<20)
    while bands and junk(bands[-1]): bands=bands[:-1]
    while bands and junk(bands[0]): bands=bands[1:]
    if not bands: return None
    # compress huge internal gaps
    parts=[]; prev=None
    top=max(bands[0][0]-pad,0); bot=min(bands[-1][1]+pad,seg.height)
    out_rows=[]; cur=top
    for k in range(1,len(bands)):
        g0,g1=bands[k-1][1],bands[k][0]
        if g1-g0>220:
            out_rows.append((cur,g0+60)); cur=g1-60
    out_rows.append((cur,bot))
    if len(out_rows)==1: return seg.crop((0,top,seg.width,bot))
    ims=[seg.crop((0,a_,seg.width,b_)) for a_,b_ in out_rows]
    o=Image.new("L",(seg.width,sum(i.height for i in ims)),255); yy=0
    for i in ims: o.paste(i,(0,yy)); yy+=i.height
    return o

def build(y):
    hs = year_heads(y)
    fx = FIX.get(str(y), {})
    for a in fx.get("add", []): hs.append(dict(kind="Q", p=a["p"], y0=a["y"], y1=a["y"]+40, x0=400, n=a["n"], s=str(a["n"]), t="(added)", d=a["d"]))
    # assign to daimon
    seq=[]; curD=None; seen=set()
    for h in sorted(hs, key=lambda h:(h["p"],h["y0"])):
        if h["kind"]=="D":
            if h["p"]==1 and y in (2015,2016,2017,2018,2019,2020,2025): continue
            if h["n"] in seen: curD=None; continue
            seen.add(h["n"]); curD=h["n"]; seq.append(dict(h, d=curD)); continue
        if curD is None: continue
        if any(i["p"]==h["p"] and abs(i["y"]-h["y0"])<30 for i in fx.get("ignore",[])): continue
        seq.append(dict(h, d=h.get("d",curD)))
    seq.sort(key=lambda h:(h["p"],h["y0"]))
    # pick wanted
    items=[]; lastpage = max(int(f[5:7]) for f in os.listdir('/home/claude/work/pages') if f.startswith(str(y)))
    for d,cat in INC[y].items():
        if y==2025 and d==6: continue
        ans = A.get((y,d)); 
        if not ans: continue
        dh=[h for h in seq if h["kind"]=="D" and h["d"]==d][0]
        qs=[]; exp=1
        for h in seq:
            if h["kind"]!="Q" or h["d"]!=d: continue
            if h["s"]==str(exp) or (h["s"].startswith(str(exp)) and len(h["s"])>len(str(exp))):
                qs.append(h); exp+=1
        if len(qs)!=len(ans): print("!!", y, d, "headings", len(qs), "answers", len(ans)); continue
        # end of daimon = next D header (any) after dh, or last page end
        nxt=[h for h in seq if h["kind"]=="D" and (h["p"],h["y0"])>(dh["p"],dh["y0"])]
        dend=(nxt[0]["p"], nxt[0]["y0"]) if nxt else (lastpage, 10**6)
        for qi,h in enumerate(qs):
            st=(dh["p"],dh["y0"]) if qi==0 else (h["p"],h["y0"])
            en=(qs[qi+1]["p"],qs[qi+1]["y0"]) if qi+1<len(qs) else dend
            if fx.get("end",{}).get(f"{d}-{qi+1}"): en=tuple(fx["end"][f"{d}-{qi+1}"])
            items.append(dict(d=d,q=qi+1,cat=cat,st=st,en=en,marks=ans[qi]))
    pages=sorted({p for it in items for p in range(it["st"][0], it["en"][0]+1)})
    X0,X1 = xrange_year(y, pages)
    dx=[h["x0"] for h in seq if h["kind"]=="D"]
    if dx: X0=min(X0, min(dx)-40)
    os.makedirs(f"{OUT}/img/{y}", exist_ok=True)
    meta=[]
    for no,it in enumerate(items,1):
        segs=[]; text=[]
        for p in range(it["st"][0], it["en"][0]+1):
            if p in fx.get("skip_pages",[]): continue
            im=page_img(y,p); W,H=im.size
            top,bot=bounds(y,p,H,X0,X1)
            a = it["st"][1]-12 if p==it["st"][0] else top
            b = it["en"][1]-12 if p==it["en"][0] else bot
            a=max(a,top); b=min(b,bot)
            if b-a<40: continue
            seg=trim(im.crop((max(X0,0),a,min(X1,W),b)))
            if seg is None: continue
            segs.append(seg)
            text += [l["t"] for l in page_lines(y,p) if a<=l["y0"]<b]
        w=max(s.width for s in segs); gap=30
        out=Image.new("L",(w, sum(s.height for s in segs)+gap*(len(segs)-1)),255)
        yy=0
        for s in segs: out.paste(s,(0,yy)); yy+=s.height+gap
        r=OUTW/out.width
        out=out.resize((OUTW, int(out.height*r)), Image.LANCZOS)
        out.save(f"{OUT}/img/{y}/{no:02d}.jpg", quality=72, optimize=True)
        meta.append(dict(no=no,d=it["d"],q=it["q"],cat=it["cat"],marks=it["marks"],pages=[it["st"][0],it["en"][0]],h=out.height,text="\n".join(text)))
    json.dump(meta, open(f"{OUT}/meta_{y}.json","w"), ensure_ascii=False, indent=0)
    print(y, len(meta), "questions", sum(os.path.getsize(f"{OUT}/img/{y}/{m['no']:02d}.jpg") for m in meta)//1024, "KB")
if __name__=="__main__":
    for y in sys.argv[1:]: build(int(y))
