from collections import defaultdict
from datetime import date,datetime,timedelta
from statistics import mean
import numpy as np
from fastapi import APIRouter,Depends,HTTPException,Query,Response
from .db import db,load,dumps,body,bodies,require
from .models import *
from .security import owner
router=APIRouter(prefix="/api",dependencies=[Depends(owner)])
NUTRIENTS=("kcal","protein","carbs","fat","fiber","sodium","potassium")
def amounts(rows):
    result={}
    missing={}
    for key in NUTRIENTS:
        known=[r["food"][key]*r["grams"]/100 for r in rows if r["food"][key] is not None]
        result[key]=round(sum(known),2) if known or not rows else None
        missing[key]=len(rows)-len(known)
    return result,missing
def foodrows(c,start,end):
    return [dict(id=r["id"],day=r["day"],meal=r["meal"],grams=r["grams"],food=load(r["food"])) for r in c.execute("SELECT * FROM nutrition WHERE day BETWEEN ? AND ? ORDER BY rowid",(start,end))]
def wkrows(c,where="",args=()):
    rows=[]
    for w in c.execute("SELECT * FROM workouts "+where+" ORDER BY day DESC,started DESC",args):
        sets=[dict(id=r["id"],created=r["created"],**load(r["body"])) for r in c.execute("SELECT * FROM sets WHERE workout_id=? ORDER BY created,rowid",(w["id"],))]
        duration=max(0,round((datetime.fromisoformat(w["ended"] or now())-datetime.fromisoformat(w["started"])).total_seconds()/60))
        rows.append(dict(id=w["id"],title=w["title"],day=w["day"],started=w["started"],ended=w["ended"],plan=load(w["plan"]),minutes=duration,sets=sets))
    return rows
def summary(c,end,span):
    p=body(c,"profile")
    start=end-timedelta(days=span-1)
    week=end-timedelta(days=end.weekday())
    lower=min(start,week,end-timedelta(days=27))
    entries=defaultdict(list)
    for r in foodrows(c,lower,end): entries[r["day"]].append(r)
    daily={r["day"]:load(r["body"]) for r in c.execute("SELECT * FROM days WHERE day BETWEEN ? AND ?",(lower,end))}
    workouts=wkrows(c,"WHERE day BETWEEN ? AND ?",(lower,end))
    byday=defaultdict(list)
    for w in workouts: byday[w["day"]].append(w)
    series=[]
    for i in range((end-lower).days+1):
        d=(lower+timedelta(days=i)).isoformat()
        dat=daily.get(d,{})
        totals,missing=amounts(entries[d])
        logged=bool(entries[d]) or dat.get("complete",False)
        sets=[s for w in byday[d] for s in w["sets"]]
        series.append(dict(day=d,**{k:totals[k] if logged else None for k in NUTRIENTS},missing=missing,weight=dat.get("weight"),steps=dat.get("steps"),
            cardio=dat.get("cardio"),water=dat.get("water"),sleep=dat.get("sleep"),recovery=dat.get("recovery",""),symptom=dat.get("symptom",""),complete=dat.get("complete",False),
            nsets=len(sets),volume=round(sum(s["kg"]*s["reps"] for s in sets),1),sessions=sum(bool(w["ended"]) for w in byday[d])))
    last7=series[-7:]
    weights=[r["weight"] for r in last7 if r["weight"] is not None]
    current=None
    for r in c.execute("SELECT day,body FROM days WHERE day<=? ORDER BY day DESC",(end,)):
        val=load(r["body"]).get("weight")
        if val is not None:
            current={"value":val,"day":r["day"]}
            break
    recent=series[-28:]
    # Only estimate across a contiguous run of fully logged intake days ending on the selected date.
    full=[]
    for r in reversed(recent):
        if not r["complete"] or not r["kcal"]: break
        full.append(r)
    full.reverse()
    pts=[(i,r["weight"]) for i,r in enumerate(full) if r["weight"] is not None]
    maintenance=None
    if len(full)>=14 and len(pts)>=6 and pts[-1][0]-pts[0][0]>=12:
        a,b=pts[0][0],pts[-1][0]
        slope=np.polyfit([x for x,_ in pts],[y for _,y in pts],1)[0]
        approx=mean(r["kcal"] for r in full[a:b+1])-7700*slope
        if 700<=approx<=9000: maintenance=round(float(approx)/50)*50
    period=series[-span:]
    wk=[w for w in workouts if w["day"]>=week.isoformat()]
    direct=defaultdict(int); indirect=defaultdict(int)
    for w in wk:
        for s in w["sets"]:
            direct[s["muscle"]]+=1
            if s["indirect"]: indirect[s["indirect"]]+=1
    complete_days=[r for r in period if r["complete"]]
    stepvals=[r["steps"] for r in period if r["steps"] is not None]
    wts=[r["weight"] for r in period if r["weight"] is not None]
    strength=defaultdict(list)
    for w in reversed(workouts):
        if w["day"]<start.isoformat(): continue
        top={}
        for s in w["sets"]: top[s["exercise"]]=max(top.get(s["exercise"],0),s["kg"])
        for n,kg in top.items(): strength[n].append({"day":w["day"],"kg":kg})
    return dict(series=period,current=current or {"value":p["weight"],"day":None},average7=round(mean(weights),2) if weights else None,
        weight_delta=round(wts[-1]-wts[0],2) if len(wts)>=2 else None,maintenance=maintenance,full_days=len(full),
        completed=sum(bool(w["ended"]) for w in wk),goal=len(p["training_days"]),weekly_sets=dict(direct),indirect=dict(indirect),
        strength=strength,volume=round(sum(r["volume"] for r in series if r["day"]>=week.isoformat()),1),
        protein_adherence=round(100*sum((r["protein"] or 0)>=p["protein"] for r in complete_days)/len(complete_days)) if complete_days else None,
        step_average=round(mean(stepvals)) if stepvals else None,cardio=sum(r["cardio"] or 0 for r in period),
        recovery=[r for r in reversed(period) if r["recovery"] or r["symptom"]][:8])
def public_settings(c):
    p=body(c,"settings")
    from .security import local_endpoint
    if p["provider"]=="ollama": p["endpoint"]=local_endpoint()
    return dict(**p,has_key=bool(c.execute("SELECT secret FROM settings").fetchone()[0]))
@router.get("/state")
def state(day:date,span:int=Query(28,ge=7,le=90)):
    with db() as c:
        hist=wkrows(c,"WHERE id IN (SELECT id FROM workouts ORDER BY day DESC,started DESC LIMIT 60) OR day=? OR ended IS NULL",(day,))
        recs={}
        for r in c.execute("SELECT body,created FROM sets ORDER BY created"):
            s=load(r["body"]); n=s["exercise"]
            record=recs.setdefault(n,{"kg":0,"reps":0,"last":None})
            if (s["kg"],s["reps"])>(record["kg"],record["reps"]): record.update(kg=s["kg"],reps=s["reps"])
            record["last"]=s
        meals=bodies(c,"meals")
        dayrow=c.execute("SELECT body FROM days WHERE day=?",(day,)).fetchone()
        foods=foodrows(c,day,day)
        return dict(profile=body(c,"profile"),plans=[dict(id=r["id"],meal_id=r["meal_id"],**load(r["body"])) for r in c.execute("SELECT * FROM meal_plans WHERE day>=? ORDER BY day LIMIT 120",(day,))],programs=bodies(c,"programs"),foods=bodies(c,"foods"),meals=meals,nutrition=foods,
            totals=amounts(foods)[0],missing=amounts(foods)[1],daily=load(dayrow[0]) if dayrow else asjson(Daily()),
            workouts=hist,records=recs,summary=summary(c,day,span),settings=public_settings(c))
@router.put("/profile")
def edit_profile(p:Profile):
    with db(True) as c: c.execute("UPDATE profile SET body=? WHERE id=1",(dumps(asjson(p)),))
    return {"ok":True}
@router.put("/days/{day}")
def edit_day(day:date,p:Daily):
    with db(True) as c: c.execute("INSERT INTO days VALUES(?,?) ON CONFLICT(day) DO UPDATE SET body=excluded.body",(day,dumps(asjson(p))))
    return {"ok":True}
@router.get("/memories")
def memories():
    with db() as c: return [dict(r) for r in c.execute("SELECT * FROM memories ORDER BY created DESC")]
@router.post("/memories")
def new_memory(p:Memory):
    with db(True) as c:
        if c.execute("SELECT count(*) FROM memories").fetchone()[0]>=100: raise HTTPException(422,"Maximum 100 memorii.")
        id=uid()
        c.execute("INSERT INTO memories VALUES(?,?,?)",(id,p.text,now()))
    return {"id":id}
@router.put("/memories/{id}")
def change_memory(id:ID,p:Memory):
    with db(True) as c:
        if not c.execute("UPDATE memories SET text=? WHERE id=?",(p.text,id)).rowcount: raise HTTPException(404,"Memoria lipsește.")
    return {"ok":True}
def save_item(table,obj,id=None):
    with db(True) as c:
        if id:
            if not c.execute(f"UPDATE {table} SET body=? WHERE id=?",(dumps(asjson(obj)),id)).rowcount: raise HTTPException(404,"Înregistrarea lipsește.")
        else:
            id=uid()
            c.execute(f"INSERT INTO {table} VALUES(?,?)",(id,dumps(asjson(obj))))
    return {"id":id}
@router.post("/programs")
def add_program(p:Program): return save_item("programs",p)
@router.put("/programs/{id}")
def edit_program(id:ID,p:Program): return save_item("programs",p,id)
@router.post("/foods")
def add_food(p:Food): return save_item("foods",p)
@router.put("/foods/{id}")
def edit_food(id:ID,p:Food): return save_item("foods",p,id)
@router.post("/meals")
def save_meal(p:SavedMeal):
    with db(True) as c:
        for i in p.items: require(c.execute("SELECT 1 FROM foods WHERE id=?",(i.food_id,)).fetchone())
        id=uid(); c.execute("INSERT INTO meals VALUES(?,?)",(id,dumps(asjson(p))))
    return {"id":id}
def append_food(c,item,day,meal,mult=1):
    raw=require(c.execute("SELECT body FROM foods WHERE id=?",(item.food_id,)).fetchone())[0]
    grams=item.grams*mult
    if grams>20000: raise HTTPException(422,"Cantitate prea mare.")
    id=uid()
    c.execute("INSERT INTO nutrition VALUES(?,?,?,?,?)",(id,day,meal,grams,raw))
    return id
@router.post("/nutrition")
def log_food(p:FoodLog):
    with db(True) as c: return {"id":append_food(c,p,p.day,p.meal)}
@router.post("/meals/{id}/log")
def log_meal(id:ID,p:LogMeal):
    with db(True) as c:
        meal=SavedMeal(**load(require(c.execute("SELECT body FROM meals WHERE id=?",(id,)).fetchone())[0]))
        for item in meal.items: append_food(c,item,p.day,p.meal,p.portions)
    return {"ok":True}
@router.post("/workouts")
def start(p:Start):
    with db(True) as c:
        if c.execute("SELECT 1 FROM workouts WHERE ended IS NULL").fetchone(): raise HTTPException(409,"Există deja o sesiune activă.")
        program=load(require(c.execute("SELECT body FROM programs WHERE id=?",(p.program_id,)).fetchone())[0]) if p.program_id else None
        id=uid()
        c.execute("INSERT INTO workouts VALUES(?,?,?,?,?,NULL)",(id,p.day,program["title"] if program else p.title,dumps(program["exercises"] if program else []),now()))
    return {"id":id}
@router.post("/workouts/{id}/finish")
def finish(id:ID):
    with db(True) as c:
        w=require(c.execute("SELECT * FROM workouts WHERE id=?",(id,)).fetchone())
        if not w["ended"]:
            if not c.execute("SELECT 1 FROM sets WHERE workout_id=?",(id,)).fetchone(): raise HTTPException(422,"Înregistrează cel puțin o serie.")
            c.execute("UPDATE workouts SET ended=? WHERE id=?",(now(),id))
    return {"ok":True}
@router.put("/workouts/{id}/sets/{sid}")
def save_set(id:ID,sid:ID,p:SetEntry):
    with db(True) as c:
        w=require(c.execute("SELECT * FROM workouts WHERE id=?",(id,)).fetchone())
        old=c.execute("SELECT workout_id FROM sets WHERE id=?",(sid,)).fetchone()
        if old and old[0]!=id: raise HTTPException(409,"Identificator duplicat.")
        c.execute("INSERT INTO sets VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",(sid,id,dumps(asjson(p)),now()))
    return {"id":sid}
@router.delete("/records/{table}/{id}")
def remove(table:Literal["programs","memories","sets","workouts","foods","nutrition","meals","meal_plans"],id:ID):
    with db(True) as c:
        if table=="foods" and any(i["food_id"]==id for m in bodies(c,"meals") for i in m["items"]): raise HTTPException(409,"Aliment folosit într-o masă salvată.")
        if not c.execute(f"DELETE FROM {table} WHERE id=?",(id,)).rowcount: raise HTTPException(404,"Înregistrarea lipsește.")
    return {"ok":True}

@router.post("/meals/{id}/plan")
def plan_meal(id:ID,p:LogMeal):
    with db(True) as c:
        require(c.execute("SELECT 1 FROM meals WHERE id=?",(id,)).fetchone())
        pid=uid()
        c.execute("INSERT INTO meal_plans VALUES(?,?,?,?)",(pid,p.day,id,dumps(asjson(p))))
    return {"id":pid}
@router.post("/plans/{id}/consume")
def consume(id:ID):
    with db(True) as c:
        row=require(c.execute("SELECT * FROM meal_plans WHERE id=?",(id,)).fetchone())
        m=SavedMeal(**load(require(c.execute("SELECT body FROM meals WHERE id=?",(row["meal_id"],)).fetchone())[0]))
        p=LogMeal(**load(row["body"]))
        for item in m.items: append_food(c,item,p.day,p.meal,p.portions)
        c.execute("DELETE FROM meal_plans WHERE id=?",(id,))
    return {"ok":True}
