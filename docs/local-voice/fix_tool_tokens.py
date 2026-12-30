"""The Q3 GGUF of MiniCPM-o 5.5 has 24 tool-calling token names blank ([PAD248144]..). Same weights as Q4, so copy the names from the Q4 header into a new file.
  python fix_tool_tokens.py <q3.gguf> <first 40 MB of q4.gguf> <out.gguf>"""
import sys,struct,shutil,gg
src,ref,out=sys.argv[1:4]; a,ta,da=gg.rd(src); b,_,_=gg.rd(ref); A,B=a["tokenizer.ggml.tokens"],b["tokenizer.ggml.tokens"]
ids=[i for i,(x,y) in enumerate(zip(A,B)) if x!=y]; assert len(A)==len(B) and ids==list(range(ids[0],ids[-1]+1)) and all(A[i]==f"[PAD{i}]" for i in ids)
enc=lambda L:b"".join(struct.pack("<Q",len(s.encode()))+s.encode() for s in L)
f=open(src,"rb"); h=f.read(da); old,new=enc([A[i] for i in ids]),enc([B[i] for i in ids]); assert h.count(old)==1
ty,tn=a["tokenizer.ggml.token_type"][2],b["tokenizer.ggml.token_type"][2]; assert h.count(ty)==1
h=h.replace(ty,tn).replace(old,new)
al=a["general.alignment"]; end=len(h.rstrip(b"\0"))  # header ends with the tensor table; re-measure it instead of guessing
open(out,"wb").write(h+b"\0"*al*2); _,t2,d2=gg.rd(out); assert t2==ta
with open(out,"wb") as o: o.write((h+b"\0"*al*2)[:d2]); shutil.copyfileobj(f,o,16<<20)
c,t3,d3=gg.rd(out); assert c["tokenizer.ggml.tokens"]==B and t3==ta
import os,random; n=os.path.getsize(src)-da; assert os.path.getsize(out)-d3==n; x,y=open(src,"rb"),open(out,"rb")
for _ in range(200): p=random.randrange(n-65536); x.seek(da+p); y.seek(d3+p); assert x.read(65536)==y.read(65536)
print("ok",len(ids),"names, header",da,"->",d3,"alignment ok",d3%al==0)
