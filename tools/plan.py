import sys, re, json; sys.path.insert(0,'/home/claude/work/scripts')
from heads import year_heads
INC = {}
for y in range(2002,2006): INC[y]={4:"無機",5:"有機"}
for y in range(2006,2015): INC[y]={3:"無機",4:"有機"}
INC[2015]={3:"無機",4:"有機",5:"高分子",6:"高分子"}
for y in range(2016,2021): INC[y]={3:"無機",4:"有機",5:"高分子",6:"高分子",7:"高分子"}
for y in range(2021,2027): INC[y]={3:"無機",4:"有機",5:"有機"}
INC[2023][5]="無機"; del INC[2024][5]; INC[2026][5]="有機"
def answers():
    A={}
    for line in open('/home/claude/work/cfg/answers.txt'):
        if line.startswith('#') or not line.strip(): continue
        m=re.match(r"(\d+) D(\d)(?:@(\d+))?: (.*)",line.strip())
        y,d,st,rest=int(m[1]),int(m[2]),int(m[3] or 1),m[4]
        qs=[]; no=st
        for tok in rest.split():
            mk=[]
            for a in tok.split(','):
                if a.startswith('u'): mk.append([no, a[1:], 'u'])
                else: mk.append([no, int(a)])
                no+=1
            qs.append(mk)
        A[(y,d)]=qs
    return A
if __name__=="__main__":
    A=answers()
    for y in range(2002,2027):
        hs=year_heads(y); cur=None; D={}
        skipD = y in (2015,2016,2017,2018,2019,2020,2025)
        for h in hs:
            if h["kind"]=="D":
                if skipD and h["p"]==1: continue
                if h["n"] in D and y==2025: cur=None; continue
                cur=h["n"]; D[cur]=[]
            elif cur: D[cur].append(h["n"])
        for d in INC[y]:
            if y==2025 and d==6: continue
            n=len(A.get((y,d),[]))
            got=D.get(d,[])
            ok = got==list(range(1,n+1))
            if not ok: print(y,"D%d"%d,"ans",n,"got",got)
