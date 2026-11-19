"""Provider transport adapters. No credentials or coaching data reach the client logs."""
import base64,json
import httpx
from fastapi import HTTPException
from .db import body,load
from .security import check_provider,vault
from .models import Provider
class ModelUnavailable(Exception): pass
def config(c):
    p=check_provider(Provider(**body(c,"settings")))
    secret=c.execute("SELECT secret FROM settings").fetchone()[0]
    return p,vault().decrypt(secret).decode() if secret else ""
def hdr(key): return {"Authorization":"Bearer "+key} if key else {}
def failure(status):
    return {400:"Modelul a respins cererea sau un tip de atașament.",401:"Furnizorul a respins cheia.",403:"Acces refuzat de furnizor.",404:"Modelul sau endpointul nu există.",429:"Limita furnizorului a fost atinsă."}.get(status,"Serviciul AI a returnat o eroare.")
def client(): return httpx.AsyncClient(timeout=httpx.Timeout(150,connect=7),follow_redirects=False,trust_env=False)
async def probe(p,key):
    try:
        async with client() as h:
            if p.provider=="ollama":
                r=await h.post(p.endpoint+"/api/show",json={"model":p.model},timeout=12)
                if not r.is_success: raise ModelUnavailable(failure(r.status_code))
                caps=r.json().get("capabilities",[])
                return {"model":p.model,"vision":"vision" in caps,"verified":True}
            r=await h.get(p.endpoint+"/models",headers=hdr(key),timeout=12)
            if not r.is_success: raise ModelUnavailable(failure(r.status_code))
            match=next((m for m in r.json().get("data",[]) if m.get("id")==p.model),None)
            if not match: raise ModelUnavailable("Modelul ales nu apare în lista furnizorului.")
            modalities=match.get("architecture",{}).get("input_modalities")
            return {"model":p.model,"vision":"image" in modalities if isinstance(modalities,list) else None,"verified":True}
    except (httpx.HTTPError,ValueError,KeyError): raise ModelUnavailable("Conexiunea la serviciul AI nu a reușit.") from None
def wire_messages(messages,native):
    result=[]
    for m in messages:
        new={"role":m["role"],"content":m["content"]}
        imgs=m.get("images",[])
        if imgs and native: new["images"]=imgs
        if imgs and not native:
            new["content"]=[{"type":"text","text":m["content"]}]+[{"type":"image_url","image_url":{"url":"data:image/jpeg;base64,"+s}} for s in imgs]
        result.append(new)
    return result
async def generate(p,key,messages):
    native=p.provider=="ollama"
    url=p.endpoint+("/api/chat" if native else "/chat/completions")
    payload={"model":p.model,"messages":wire_messages(messages,native),"stream":True}
    if native: payload["options"]={"num_ctx":8192,"num_predict":1200}
    try:
        async with client() as h:
            async with h.stream("POST",url,json=payload,headers=hdr(key)) as response:
                if not response.is_success: raise ModelUnavailable(failure(response.status_code))
                finished=False
                async for line in response.aiter_lines():
                    if not line or line.startswith(":"): continue
                    if not native:
                        if not line.startswith("data:"): continue
                        line=line[5:].strip()
                        if line=="[DONE]": finished=True;break
                    block=json.loads(line)
                    if block.get("error"): raise ModelUnavailable("Furnizorul a întrerupt generarea.")
                    if native:
                        token=block.get("message",{}).get("content") or ""
                        finished=bool(block.get("done"))
                    else:
                        choices=block.get("choices") or []
                        if not choices: continue
                        token=choices[0].get("delta",{}).get("content") or ""
                        finished=bool(choices[0].get("finish_reason")) or finished
                    if isinstance(token,str) and token: yield token
                    if finished: break
                if not finished: raise ModelUnavailable("Fluxul modelului s-a întrerupt înainte de final.")
    except (httpx.HTTPError,ValueError,KeyError,TypeError): raise ModelUnavailable("Model indisponibil. Verifică serviciul, modelul și conexiunea în Setări.") from None
