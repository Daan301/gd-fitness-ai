import hashlib, hmac, os, secrets, time
from pathlib import Path
from urllib.parse import urlsplit
from cryptography.fernet import Fernet
from fastapi import HTTPException,Request
from .db import db,home

def secure_cookie(): return os.getenv("GD_HTTPS","0")=="1"
def cookie_name(): return "__Host-gd" if secure_cookie() else "gd_local"
def pw_hash(password,salt):
    return hashlib.scrypt(password.encode(),salt=salt,n=2**17,r=8,p=1,dklen=32,maxmem=240*1024**2)
def set_password(c,password):
    if not 12<=len(password)<=512: raise ValueError("Alege o parolă între 12 și 512 caractere.")
    salt=secrets.token_bytes(16)
    c.execute("INSERT OR REPLACE INTO account VALUES(1,?,?)",(salt,pw_hash(password,salt)))
    c.execute("DELETE FROM sessions")
def valid_password(c,password):
    r=c.execute("SELECT salt,password_hash FROM account WHERE id=1").fetchone()
    return bool(r and hmac.compare_digest(pw_hash(password,r[0]),r[1]))
def digest(s): return hashlib.sha256(s.encode()).hexdigest()
def vault():
    path=home()/"credential.key"
    if not path.exists():
        try:
            with path.open("xb") as f:
                os.chmod(path,0o600)
                f.write(Fernet.generate_key())
        except FileExistsError: pass
    return Fernet(path.read_bytes())
def same_origin(req):
    origin=req.headers.get("origin")
    expected=os.getenv("GD_ORIGIN","").rstrip("/") or str(req.base_url).rstrip("/")
    if origin and origin!=expected: raise HTTPException(403,"Origine neautorizată.")
    if req.headers.get("sec-fetch-site")=="cross-site": raise HTTPException(403,"Origine neautorizată.")
def owner(req:Request):
    token=req.cookies.get(cookie_name(),"")
    if not token: raise HTTPException(401,"Autentificare necesară.")
    with db() as c:
        row=c.execute("SELECT csrf FROM sessions WHERE token_hash=? AND expires>?",(digest(token),int(time.time()))).fetchone()
    if not row: raise HTTPException(401,"Sesiunea a expirat.")
    if req.method not in {"GET","HEAD","OPTIONS"}:
        same_origin(req)
        if not hmac.compare_digest(req.headers.get("x-gd-csrf",""),row[0]): raise HTTPException(403,"Sesiune nevalidă. Reîncarcă pagina.")
    return row[0]
def check_rate(c,bucket,limit=8,interval=900):
    stamp=int(time.time())
    c.execute("DELETE FROM attempts WHERE started < ?",(stamp-interval,))
    c.execute("INSERT INTO attempts VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET count=count+1",(bucket,stamp))
    return c.execute("SELECT count FROM attempts WHERE bucket=?",(bucket,)).fetchone()[0]<=limit
def local_endpoint(): return os.environ.get("GD_LOCAL_ENDPOINT","http://127.0.0.1:11434").rstrip("/")
def check_provider(p):
    if p.provider=="ollama":
        if p.endpoint and p.endpoint.rstrip("/")!=local_endpoint(): raise HTTPException(422,"Folosește adresa locală configurată de administrator.")
        p.endpoint=local_endpoint()
    elif p.provider=="openrouter":
        p.endpoint="https://openrouter.ai/api/v1"
    else:
        p.endpoint=p.endpoint.rstrip("/")
        allowed={u.strip().rstrip("/") for u in os.environ.get("GD_ALLOWED_ENDPOINTS","https://api.openai.com/v1").split(",") if u.strip()}
        u=urlsplit(p.endpoint)
        if p.endpoint not in allowed or u.scheme!="https" or not u.hostname or u.username or u.password or u.query or u.fragment:
            raise HTTPException(422,"Adresa HTTPS trebuie aprobată în GD_ALLOWED_ENDPOINTS.")
    if p.provider!="ollama" and not p.share_context: raise HTTPException(422,"Confirmă transmiterea contextului către furnizorul extern.")
    return p
