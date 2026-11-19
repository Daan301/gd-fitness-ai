import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from fastapi import HTTPException

sqlite3.register_adapter(date, lambda value: value.isoformat())

ROOT=Path(__file__).resolve().parents[1]
def home():
    p=Path(os.environ.get("GD_DATA_DIR",str(ROOT/"data"))).resolve()
    p.mkdir(mode=0o700,parents=True,exist_ok=True)
    return p
def dumps(o): return json.dumps(o,ensure_ascii=False,allow_nan=False,separators=(",",":"))
def load(s): return json.loads(s)
@contextmanager
def db(write=False):
    con=sqlite3.connect(home()/"fitness.sqlite3",timeout=40,isolation_level=None)
    con.row_factory=sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA secure_delete=ON")
    try:
        con.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield con
        con.commit()
    except BaseException:
        con.rollback()
        raise
    finally: con.close()
def require(row,message="Înregistrarea nu există."):
    if row is None: raise HTTPException(404,message)
    return row
def body(c,table):
    return load(c.execute(f"SELECT body FROM {table} WHERE id=1").fetchone()[0])
def bodies(c,table):
    return [dict(id=r["id"],**load(r["body"])) for r in c.execute(f"SELECT id,body FROM {table} ORDER BY rowid")]
def migrate():
    with sqlite3.connect(home()/"fitness.sqlite3") as c:
        c.execute("PRAGMA journal_mode=WAL")
        ver=c.execute("PRAGMA user_version").fetchone()[0]
        for f in sorted((ROOT/"app"/"migrations").glob("*.sql")):
            if int(f.name[:3])>ver: c.executescript("BEGIN IMMEDIATE;\n"+f.read_text()+"\nCOMMIT;")
def initialize():
    from .models import Profile,Provider,asjson
    from .seeds import foods,starter_program
    from .knowledge import ingest,reindex
    migrate()
    with db(True) as c:
        c.execute("UPDATE messages SET state='stopped' WHERE state='streaming'")
        if c.execute("SELECT 1 FROM profile").fetchone(): return
        if c.execute("SELECT 1 FROM flags WHERE name='deleted'").fetchone() and not c.execute("SELECT 1 FROM account").fetchone(): return
        c.execute("DELETE FROM flags WHERE name='deleted'")
        c.execute("INSERT INTO profile VALUES(1,?)",(dumps(asjson(Profile())),))
        c.execute("INSERT INTO settings VALUES(1,?,NULL)",(dumps(asjson(Provider())),))
        for fid,food in foods(): c.execute("INSERT INTO foods VALUES(?,?)",(fid,dumps(food)))
        c.execute("INSERT INTO programs VALUES(?,?)",("full-body",dumps(starter_program())))
        for path in sorted((ROOT/"knowledge").glob("*")):
            if path.suffix.lower() in {".txt",".pdf"}:
                ingest(c,path.name,path.read_bytes(),kind="evidence" if path.name.startswith("Evidence_") else "document",rebuild=False)
        reindex(c)
