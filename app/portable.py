"""Versioned portable data. Archives contain no SQL, model keys, login hashes or sessions."""
import csv,io,json,re,zipfile
from datetime import date,datetime
from fastapi import APIRouter,Depends,File,Form,HTTPException,UploadFile
from fastapi.responses import Response
from pydantic import TypeAdapter,ValidationError
from .db import db,body,load,dumps,require
from .models import *
from .security import owner,valid_password
from .knowledge import parse,ingest,reindex
from .tracker import foodrows,wkrows
router=APIRouter(prefix="/api/data",dependencies=[Depends(owner)])
TABLES={"memories":"id text created","programs":"id body","foods":"id body","meals":"id body","meal_plans":"id day meal_id body",
 "workouts":"id day title plan started ended","sets":"id workout_id body created","days":"day body",
 "nutrition":"id day meal grams food","conversations":"id title created updated external_id",
 "messages":"id chat_id role content state created refs attachments"}
MODELS={"programs":Program,"foods":Food,"meals":SavedMeal,"meal_plans":LogMeal,"sets":SetEntry,"days":Daily}
def bad(): raise ValueError("Structura fișierului nu este validă.")
def ident(s): return TypeAdapter(ID).validate_python(s)
def timeval(s):
    d=datetime.fromisoformat(s)
    if not d.tzinfo: bad()
    return d
def take(file,limit):
    b=file.file.read(limit+1)
    if not b or len(b)>limit: raise HTTPException(422,"Fișier gol sau prea mare.")
    return b
def output(data,name,mime):
    return Response(data,media_type=mime,headers={"Content-Disposition":f'attachment; filename="{name}"'})
def rows(c,tab):
    return [dict(r) for r in c.execute(f"SELECT {','.join(TABLES[tab].split())} FROM {tab} ORDER BY rowid")]
def checkedrow(t,r):
    cols=TABLES[t].split()
    if set(r)!=set(cols): bad()
    if "id" in r: ident(r["id"])
    if "day" in r: date.fromisoformat(r["day"])
    for key in ("created","updated","started","ended"):
        if r.get(key): timeval(r[key])
    if t in MODELS: r["body"]=dumps(asjson(MODELS[t](**load(r["body"]))))
    if t=="memories": Memory(text=r["text"])
    if t=="workouts":
        Title(title=r["title"]); TypeAdapter(list[Exercise]).validate_python(load(r["plan"]))
        if r["ended"] and timeval(r["ended"])<timeval(r["started"]): bad()
    if t=="nutrition":
        LogMeal(meal=r["meal"],day=r["day"])
        r["food"]=dumps(asjson(Food(**load(r["food"]))))
        Ingredient(food_id="snapshot",grams=r["grams"])
    if t=="conversations":
        Title(title=r["title"])
        if r["external_id"] is not None and (not isinstance(r["external_id"],str) or len(r["external_id"])>160): bad()
    if t=="messages":
        if r["role"] not in {"user","assistant"} or r["state"] not in {"done","stopped","error","streaming"}: bad()
        if not isinstance(r["content"],str) or len(r["content"])>70000: bad()
        if r["state"]=="streaming": r["state"]="stopped"
        ids=load(r["attachments"]);refs=load(r["refs"])
        if not isinstance(ids,list) or len(ids)>4 or not isinstance(refs,list) or len(refs)>8: bad()
        for d in ids: ident(d)
        for ref in refs:
            if not isinstance(ref,dict) or not all(isinstance(ref.get(k),str) for k in ("label","id","name","locator","text","kind")): bad()
            ident(ref["id"])
    return [r[k] for k in cols]
def insert(c,table,r,skip=False):
    vals=checkedrow(table,r)
    cols=TABLES[table].split()
    if skip:
        pk="day" if table=="days" else "id"
        if c.execute(f"SELECT 1 FROM {table} WHERE {pk}=?",(r[pk],)).fetchone(): return False
    c.execute(f"INSERT INTO {table}({','.join(cols)}) VALUES({','.join('?' for _ in cols)})",vals)
    return True
@router.get("/backup")
def backup():
    buf=io.BytesIO()
    with db() as c,zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as z:
        obj={"format":"gd-fitness-1","profile":body(c,"profile"),"memory_enabled":body(c,"settings")["memory"],"tables":{t:rows(c,t) for t in TABLES},"documents":[]}
        for r in c.execute("SELECT * FROM documents"):
            obj["documents"].append({k:r[k] for k in ("id","name","kind","chat_id","created")})
            z.writestr("files/"+r["id"],r["data"])
        z.writestr("data.json",dumps(obj))
    return output(buf.getvalue(),"GD-Fitness-Backup.zip","application/zip")
def clear_personal(c):
    for t in ["passages","documents","embedding_model",*reversed(TABLES),"profile"]: c.execute(f"DELETE FROM {t}")
@router.post("/restore")
def restore(file:UploadFile=File(),password:str=Form(max_length=512)):
    raw=take(file,120*1024*1024)
    with db(True) as c:
        if not valid_password(c,password): raise HTTPException(403,"Parola nu este corectă.")
        if c.execute("SELECT 1 FROM messages WHERE state='streaming'").fetchone(): raise HTTPException(409,"Oprește generarea înainte de restaurare.")
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            infos=z.infolist()
            if len(infos)>101 or len(set(z.namelist()))!=len(infos) or sum(i.file_size for i in infos)>120*1024*1024: bad()
            obj=json.loads(z.read("data.json"))
            if obj.get("format")!="gd-fitness-1" or set(obj.get("tables",{}))!=set(TABLES): bad()
            profile=asjson(Profile(**obj["profile"]))
            clear_personal(c)
            c.execute("INSERT INTO profile VALUES(1,?)",(dumps(profile),))
            prefs=body(c,"settings")
            prefs["memory"]=obj.get("memory_enabled") is True
            c.execute("UPDATE settings SET body=? WHERE id=1",(dumps(prefs),))
            for t in TABLES:
                for r in obj["tables"][t]: insert(c,t,r)
            for d in obj["documents"]:
                did=ident(d["id"])
                if d["kind"] not in {"image","evidence","document"}: bad()
                b=z.read("files/"+did)
                ingest(c,d["name"],b,kind=d["kind"],chat_id=d["chat_id"],rebuild=False,forced_id=did)
                timeval(d["created"])
                c.execute("UPDATE documents SET created=? WHERE id=?",(d["created"],did))
            reindex(c)
    return {"ok":True}
@router.get("/profile")
def profile_file():
    with db() as c: return output(dumps(body(c,"profile")),"GD-Fitness-Profil.json","application/json")
@router.post("/profile")
def import_profile(file:UploadFile=File()):
    p=Profile.model_validate_json(take(file,64000))
    with db(True) as c: c.execute("UPDATE profile SET body=? WHERE id=1",(dumps(asjson(p)),))
    return {"ok":True}
@router.get("/chats")
def chat_archive():
    with db() as c: return output(dumps({"format":"gd-chats-1","conversations":rows(c,"conversations"),"messages":rows(c,"messages")}),"GD-Conversatii.json","application/json")
def import_chatgpt(c,obj):
    if not isinstance(obj,list) or len(obj)>15000: bad()
    imported=0
    for chat in obj:
        if not isinstance(chat,dict) or not isinstance(chat.get("mapping"),dict): bad()
        external=str(chat.get("id") or chat.get("conversation_id") or "")[:150]
        if not external: bad()
        if c.execute("SELECT 1 FROM conversations WHERE external_id=?",("gpt:"+external,)).fetchone(): continue
        mapping=chat["mapping"];node=chat.get("current_node");seen=set();chain=[]
        if mapping and node not in mapping: bad()
        while node:
            if node not in mapping or node in seen: bad()
            seen.add(node); item=mapping[node];msg=item.get("message") or {}
            who=(msg.get("author") or {}).get("role")
            if who in {"user","assistant"}:
                content=msg.get("content") or {}
                parts=content.get("parts",[])
                if not isinstance(parts,list): bad()
                txt="\n".join(p if isinstance(p,str) else p.get("text","") for p in parts if isinstance(p,(str,dict)))
                if txt.strip(): chain.append((who,txt))
            node=item.get("parent")
        cid=uid();stamp=now();title=str(chat.get("title") or "Import ChatGPT")[:140]
        c.execute("INSERT INTO conversations VALUES(?,?,?,?,?)",(cid,title,stamp,stamp,"gpt:"+external))
        for role,txt in reversed(chain):
            if len(txt)>70000: bad()
            c.execute("INSERT INTO messages VALUES(?,?,?,?,?,?,?,?)",(uid(),cid,role,txt,"done",now(),"[]","[]"))
        imported+=1
    return imported
@router.post("/chats")
def import_chats(file:UploadFile=File()):
    obj=json.loads(take(file,60*1024*1024))
    with db(True) as c:
        if isinstance(obj,dict) and obj.get("format")=="gd-chats-1":
            count=sum(insert(c,"conversations",r,True) for r in obj["conversations"])
            for r in obj["messages"]: insert(c,"messages",r,True)
        else: count=import_chatgpt(c,obj)
    return {"imported":count}
WCOLS=["workout_id","day","title","plan","started","ended","set_id","created",*SetEntry.model_fields]
NCOLS=["id","day","meal","grams",*Food.model_fields]
@router.get("/csv/{kind}")
def export_csv(kind:Literal["workouts","nutrition"]):
    buf=io.StringIO(newline="")
    writer=csv.DictWriter(buf,fieldnames=WCOLS if kind=="workouts" else NCOLS)
    writer.writeheader()
    with db() as c:
        if kind=="workouts":
            for w in wkrows(c):
                base={k:w[k] for k in ("day","title","started","ended")}
                base.update(workout_id=w["id"],plan=dumps(w["plan"]))
                if not w["sets"]: writer.writerow(base)
                for s in w["sets"]:
                    s["set_id"]=s.pop("id");writer.writerow({**base,**s})
        else:
            for r in c.execute("SELECT * FROM nutrition"):
                writer.writerow({k:r[k] for k in ("id","day","meal","grams")}|load(r["food"]))
    return output(buf.getvalue().encode("utf-8-sig"),f"GD-{kind}.csv","text/csv")
@router.post("/csv/{kind}")
def import_csv(kind:Literal["workouts","nutrition"],file:UploadFile=File()):
    reader=csv.DictReader(io.StringIO(take(file,20*1024*1024).decode("utf-8-sig"),newline=""))
    if set(reader.fieldnames or [])!=set(WCOLS if kind=="workouts" else NCOLS): bad()
    n=0
    with db(True) as c:
        for idx,r in enumerate(reader):
            if idx>100000: bad()
            if kind=="workouts":
                w={k:r[k] for k in ["day","title","plan","started","ended"]};w.update(id=r["workout_id"],ended=r["ended"] or None)
                insert(c,"workouts",w,True)
                if r["set_id"]:
                    vals=asjson(SetEntry(**{k:(None if k.startswith("target_") and r[k]=="" else r[k]) for k in SetEntry.model_fields}))
                    n+=insert(c,"sets",dict(id=r["set_id"],workout_id=w["id"],body=dumps(vals),created=r["created"]),True)
            else:
                vals=asjson(Food(**{k:r[k] if r[k]!="" else None for k in Food.model_fields}))
                row={k:r[k] for k in ["id","day","meal","grams"]};row["food"]=dumps(vals)
                n+=insert(c,"nutrition",row,True)
    return {"imported":n}
