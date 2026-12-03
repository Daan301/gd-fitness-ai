import os,secrets,sqlite3,time,zipfile
from contextlib import asynccontextmanager
from urllib.parse import urlsplit
from fastapi import FastAPI,Depends,HTTPException,Request,Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse,JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from starlette.middleware.trustedhost import TrustedHostMiddleware
from .db import ROOT,db,initialize,migrate
from .models import Login
from .security import owner,same_origin,check_rate,cookie_name,digest,secure_cookie,valid_password
from . import tracker,chat,portable,rp

@asynccontextmanager
async def lifespan(app):
    os.umask(0o077)
    initialize()
    yield
app=FastAPI(title="GD Fitness AI",docs_url=None,redoc_url=None,openapi_url=None,lifespan=lifespan)
allowed=["localhost","127.0.0.1","[::1]","testserver"]
host=urlsplit(os.getenv("GD_ORIGIN","")).hostname or os.getenv("RENDER_EXTERNAL_HOSTNAME","")
if host: allowed.append(host)
app.add_middleware(TrustedHostMiddleware,allowed_hosts=allowed)
class Bounds:
    def __init__(self,app): self.app=app
    async def __call__(self,scope,receive,send):
        if scope["type"]!="http" or scope["method"] in {"GET","HEAD"}: return await self.app(scope,receive,send)
        path=scope["path"]
        maximum=(121*1024*1024 if path=="/api/data/restore" else 61*1024*1024 if path=="/api/data/chats" else 21*1024*1024 if "/csv/" in path else 9*1024*1024 if path=="/api/documents" else 256*1024)
        headers=dict(scope["headers"])
        try: declared=int(headers.get(b"content-length",b"0"))
        except ValueError: declared=maximum+1
        if declared>maximum:
            return await JSONResponse({"detail":"Fișier prea mare."},413)(scope,receive,send)
        used=0
        async def limited():
            nonlocal used
            m=await receive()
            used+=len(m.get("body",b""))
            if used>maximum: raise HTTPException(413,"Fișier prea mare.")
            return m
        await self.app(scope,limited,send)
app.add_middleware(Bounds)
@app.middleware("http")
async def headers(req,call_next):
    resp=await call_next(req)
    resp.headers.update({"X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(), microphone=(), geolocation=()",
        "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
        "Cache-Control":"no-store" if req.url.path.startswith("/api/") else "no-cache"})
    if secure_cookie(): resp.headers["Strict-Transport-Security"]="max-age=31536000"
    return resp
@app.exception_handler(RequestValidationError)
@app.exception_handler(ValidationError)
@app.exception_handler(ValueError)
@app.exception_handler(KeyError)
@app.exception_handler(zipfile.BadZipFile)
@app.exception_handler(TypeError)
async def invalid(req,exc): return JSONResponse({"detail":"Date nevalide. Verifică valorile, câmpurile obligatorii și formatul fișierului."},422)
@app.exception_handler(sqlite3.IntegrityError)
async def conflict(req,exc): return JSONResponse({"detail":"Operația intră în conflict cu datele existente."},409)
@app.get("/health")
def health(): return {"ok":True}
@app.get("/api/session")
def session(req:Request):
    try: return {"authenticated":True,"csrf":owner(req)}
    except HTTPException: return {"authenticated":False}
@app.post("/api/login")
def login(p:Login,req:Request,res:Response):
    same_origin(req)
    with db(True) as c:
        allowed=check_rate(c,"login")
        ok=allowed and valid_password(c,p.password)
        if ok:
            token=secrets.token_urlsafe(40);csrf=secrets.token_urlsafe(32)
            c.execute("DELETE FROM attempts WHERE bucket='login'")
            c.execute("DELETE FROM sessions WHERE expires < ?",(int(time.time()),))
            c.execute("INSERT INTO sessions VALUES(?,?,?)",(digest(token),csrf,int(time.time())+7*86400))
    if not allowed: raise HTTPException(429,"Prea multe încercări. Încearcă din nou în 15 minute.")
    if not ok: raise HTTPException(401,"Autentificare nereușită.")
    res.set_cookie(cookie_name(),token,max_age=7*86400,secure=secure_cookie(),httponly=True,samesite="strict",path="/")
    return {"csrf":csrf}
@app.post("/api/logout",dependencies=[Depends(owner)])
def logout(req:Request,res:Response):
    with db(True) as c: c.execute("DELETE FROM sessions WHERE token_hash=?",(digest(req.cookies[cookie_name()]),))
    res.delete_cookie(cookie_name(),secure=secure_cookie(),httponly=True,samesite="strict",path="/")
    return {"ok":True}
@app.post("/api/delete-account",dependencies=[Depends(owner)])
def delete_account(p:Login,res:Response):
    with db(True) as c:
        if not valid_password(c,p.password): raise HTTPException(403,"Parola nu este corectă.")
        if c.execute("SELECT 1 FROM messages WHERE state='streaming'").fetchone(): raise HTTPException(409,"Oprește mai întâi generarea.")
        portable.clear_personal(c)
        for t in ["sessions","attempts","settings","account"]: c.execute(f"DELETE FROM {t}")
        c.execute("INSERT OR REPLACE INTO flags VALUES('deleted',1)")
    from .db import home
    (home()/"credential.key").unlink(missing_ok=True)
    with sqlite3.connect(home()/"fitness.sqlite3",timeout=40) as c: c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    res.delete_cookie(cookie_name(),secure=secure_cookie(),httponly=True,samesite="strict",path="/")
    return {"ok":True}
for r in (tracker.router,chat.router,portable.router,rp.router): app.include_router(r)
static=ROOT/"app"/"static"
@app.get("/")
def index(): return FileResponse(static/"index.html")
@app.get("/manifest.webmanifest")
def manifest(): return FileResponse(static/"manifest.webmanifest",media_type="application/manifest+json")
@app.get("/sw.js")
def sw(): return FileResponse(static/"sw.js",media_type="text/javascript",headers={"Service-Worker-Allowed":"/"})
app.mount("/static",StaticFiles(directory=static),name="static")
