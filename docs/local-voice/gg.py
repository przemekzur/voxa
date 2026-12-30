import sys,struct
def rd(p,size=40_000_000):
    b=open(p,"rb").read(size); o=8; nt,nk=struct.unpack_from("<QQ",b,o); o+=16; sz={0:1,1:1,2:2,3:2,4:4,5:4,6:4,7:1,10:8,11:8,12:8}; kv={}
    def s():
        nonlocal o; n,=struct.unpack_from("<Q",b,o); o+=8+n; return b[o-n:o].decode("utf-8","replace")
    def v(t):
        nonlocal o
        if t==8: return s()
        if t==9:
            e,n=struct.unpack_from("<IQ",b,o); o+=12
            if e==8: return [s() for _ in range(n)]
            r=b[o:o+n*sz[e]]; o+=n*sz[e]; return (e,n,r)
        r=b[o:o+sz[t]]; o+=sz[t]; return int.from_bytes(r,"little") if t!=6 else struct.unpack("<f",r)[0]
    for _ in range(nk): k=s(); t,=struct.unpack_from("<I",b,o); o+=4; kv[k]=v(t)
    T={}
    for _ in range(nt):
        n=s(); d,=struct.unpack_from("<I",b,o); o+=4; ne=struct.unpack_from(f"<{d}Q",b,o); o+=8*d; ty,off=struct.unpack_from("<IQ",b,o); o+=12; T[n]=(ne,ty,off)
    al=kv.get("general.alignment",32); return kv,T,(o+al-1)//al*al
if __name__=="__main__":
    a,ta,da=rd(sys.argv[1]); b,tb,db=rd(sys.argv[2]); A,B=a["tokenizer.ggml.tokens"],b["tokenizer.ggml.tokens"]; print("vocab",len(A),len(B)); d=[(i,x,y) for i,(x,y) in enumerate(zip(A,B)) if x!=y]; print("differ",len(d)); [print(*r) for r in d[:60]]
    for k in sorted(set(a)|set(b)):
        if not k.startswith("tokenizer.ggml.") and k!="les.moe.layout" and a.get(k)!=b.get(k): print(k,str(a.get(k))[:80],"|",str(b.get(k))[:80])
    x,y=a["tokenizer.ggml.token_type"][2],b["tokenizer.ggml.token_type"][2]; print("type diffs",[(i,struct.unpack_from("<i",x,4*i)[0],struct.unpack_from("<i",y,4*i)[0]) for i in range(len(A)) if x[4*i:4*i+4]!=y[4*i:4*i+4]][:60])
