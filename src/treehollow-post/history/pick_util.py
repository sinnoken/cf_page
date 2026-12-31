def moves(p): return [min((p[i]-i)%6,(i-p[i])%6) for i in range(6)]
def cyc(p):
    seen=set();c=[]
    for i in range(6):
        if i in seen: continue
        n=0;j=i
        while j not in seen: seen.add(j);j=p[j];n+=1
        c.append(n)
    return tuple(sorted(c,reverse=True))
