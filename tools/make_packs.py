import json, os, shutil, re, datetime
W="/home/claude/work"; APP=f"{W}/app"
L={}
for line in open(f'{W}/cfg/levels.txt'):
    y,v=line.split(':'); L[int(y)]=list(map(int,v.split()))
def label(y):
    return "化学IB" if y<=2005 else "化学I" if y<=2014 else "化学"
TITLE={"無機":"無機物質","有機":"有機化合物","高分子":"高分子化合物"}
DT={}
for y in range(2015,2021):
    if y==2015: DT[(y,5)]="合成高分子化合物（選択）"; DT[(y,6)]="天然高分子化合物（選択）"
    else: DT[(y,5)]="高分子化合物"; DT[(y,6)]="合成高分子化合物（選択）"; DT[(y,7)]="天然高分子化合物（選択）"
for y in range(2021,2027): DT[(y,4)]="有機化合物・高分子"
DT[(2021,5)]="グルコース（総合問題）"; DT[(2022,5)]="アルケンとオゾン（総合問題）"; DT[(2023,5)]="硫黄の化合物（総合問題）"
DT[(2025,5)]="原油（石油）（総合問題）"; DT[(2026,5)]="身のまわりの化学物質（総合問題）"
# per-question category overrides: (year,no) -> cat
CO={(2008,7):"高分子",(2009,8):"高分子",(2013,11):"高分子",(2016,13):"高分子",
    (2021,7):"高分子",(2021,8):"高分子",(2022,6):"高分子",(2023,6):"高分子",(2024,6):"高分子",(2024,7):"高分子",
    (2025,7):"高分子",(2025,11):"無機",(2026,9):"高分子",(2026,10):"高分子",(2026,11):"無機",(2026,12):"高分子",(2026,13):"有機"}
DIG={(2022,9),(2023,7),(2025,4),(2026,8)}
packs=[]
for y in range(2002,2027):
    meta=json.load(open(f'{W}/out/meta_{y}.json'))
    lv=L[y]; assert len(lv)==len(meta)
    dmax=max(m['d'] for m in meta)
    daimon=[]
    for d in range(1,dmax+1):
        ms=[m for m in meta if m['d']==d]
        if not ms: daimon.append({"title":"（この道場には未収録）","cat":"","explain":""}); continue
        cat=ms[0]['cat']
        daimon.append({"title":DT.get((y,d),TITLE[cat]),"cat":cat,"explain":""})
    qs=[]
    nmarks=0
    for m,l in zip(meta,lv):
        marks=[]
        for mk in m['marks']:
            if len(mk)==3:
                pass
            marks.append(mk)
        # 順不同: [no,"1|3","u"] -> 個別の値に展開
        u=[k for k,mk in enumerate(marks) if len(mk)==3]
        if u:
            vals=[int(v) for v in marks[u[0]][1].split('|')]
            for k,v in zip(u,vals): marks[k]=[marks[k][0],v,"u"]
        nmarks+=len(marks)
        q={"no":m['no'],"d":m['d'],"q":m['q'],"lv":l,"marks":marks}
        if (y,m['no']) in CO and CO[(y,m['no'])]!=daimon[m['d']-1]['cat']: q["cat"]=CO[(y,m['no'])]
        if (y,m['no']) in DIG: q["dg"]=1
        qs.append(q)
    minutes=max(10, -(-nmarks*2//5)*5)
    pk={"id":str(y),"img":f"img/{y}/","short":str(y),"label":label(y),"exam":"本試験","minutes":minutes,
        "note":"正解の出典: 大学入試センター公表の正解","daimon":daimon,"questions":qs}
    def dumpq(q): return "    "+json.dumps(q,ensure_ascii=False)
    body=("/* =====================================================================\n"
          f" * 共テ化学 無機・有機道場 ― 問題パック\n * {y}年 {label(y)} 本試験（無機・有機・高分子の大問のみ）\n"
          f" * 作成: tools/make_packs.py  ({datetime.date.today()})\n *\n"
          " *   daimon[n]  … 第(n+1)問の {title: タイトル, cat: 分野, explain: 解説URL}（未収録の大問は空欄）\n"
          " *   questions  … no: 通し番号 / d: 大問 / q: 問 / marks: [[解答番号, 正解], ...]\n"
          " *                lv: 0=知識（ぱっと見で解ける） 1=考察（計算なし） 2=計算あり\n"
          " *                cat: その問だけ分野が違うとき / dg: 1 なら解答に 0 の選択肢がある（数値をマークする問題）\n"
          " *                marks の3つ目が \"u\" … その解答番号どうしは順不同\n"
          " * ・問題画像は questions/img/<年>/<番号2桁>.jpg（1問1枚）\n"
          " * ===================================================================== */\n"
          "QPACK({\n"
          + ",\n".join(f'  {json.dumps(k,ensure_ascii=False)}: {json.dumps(pk[k],ensure_ascii=False)}' for k in ["id","img","short","label","exam","minutes","note"])
          + ',\n  "daimon": [\n' + ",\n".join("    "+json.dumps(d,ensure_ascii=False) for d in daimon) + "\n  ],\n"
          + '  "questions": [\n' + ",\n".join(dumpq(q) for q in qs) + "\n  ]\n});\n")
    open(f"{APP}/questions/{y}.js","w").write(body)
    dst=f"{APP}/questions/img/{y}"; shutil.rmtree(dst,ignore_errors=True); shutil.copytree(f"{W}/out/img/{y}",dst)
    packs.append(f"{y}.js")
print(len(packs), "packs")
