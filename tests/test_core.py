import asyncio,io,json,os,secrets,sqlite3,tempfile,unittest,zipfile
from datetime import date,timedelta
from pathlib import Path
from unittest.mock import patch
import httpx
from fastapi.testclient import TestClient
from PIL import Image
from app import ai
from app.db import db,initialize,body,dumps,load
from app.main import app
from app.security import set_password
from app.models import Provider
from app.knowledge import retrieve
from app.tracker import summary
DAY="2026-11-19"
class Core(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        cls.env=patch.dict(os.environ,{"GD_DATA_DIR":cls.tmp.name,"GD_HTTPS":"0","GD_ORIGIN":"","GD_LOCAL_ENDPOINT":"http://127.0.0.1:11434"})
        cls.env.start();initialize()
        cls.pw=secrets.token_urlsafe(24)
        with db(True) as c: set_password(c,cls.pw)
        with sqlite3.connect(Path(cls.tmp.name)/"fitness.sqlite3") as c:
            seed=sqlite3.connect(Path(cls.tmp.name)/"seed");c.backup(seed);seed.close()
    @classmethod
    def tearDownClass(cls): cls.env.stop();cls.tmp.cleanup()
    def setUp(self):
        with sqlite3.connect(Path(self.tmp.name)/"seed") as original,sqlite3.connect(Path(self.tmp.name)/"fitness.sqlite3") as fresh: original.backup(fresh)
        self.client=TestClient(app)
        res=self.client.post("/api/login",json={"password":self.pw})
        self.assertEqual(res.status_code,200,res.text)
        self.client.headers["X-GD-CSRF"]=res.json()["csrf"]
    def tearDown(self): self.client.close()
    def api(self,method,path,payload=None):
        r=self.client.request(method,"/api"+path,json=payload);self.assertEqual(r.status_code,200,r.text[:300]);return r.json()
    def state(self): return self.api("GET","/state?day="+DAY)
    def doc(self,name,raw,**data):
        r=self.client.post("/api/documents",files={"file":(name,raw)},data=data);self.assertEqual(r.status_code,200,r.text);return r.json()["id"]
    def chat(self): return self.api("POST","/chats",{"title":"Conversație nouă"})["id"]
    def stream(self,id,msg,mode="reader",**kw):
        return [json.loads(s[6:]) for s in self.client.post(f"/api/chats/{id}/turn?mode={mode}",json={"content":msg,"day":DAY,**kw}).text.splitlines() if s.startswith("data: ")]
    def test_authentication_and_logout(self):
        anon=TestClient(app);self.assertEqual(anon.get("/api/state?day="+DAY).status_code,401);anon.close()
        self.assertEqual(self.client.post("/api/memories",json={"text":"x"},headers={"X-GD-CSRF":"invalid"}).status_code,403)
        self.assertEqual(self.client.post("/api/memories",json={"text":"x"},headers={"Origin":"https://example.org"}).status_code,403)
        self.assertIn("no-store",self.client.get("/api/session").headers["cache-control"])
        self.api("POST","/logout");self.assertFalse(self.api("GET","/session")["authenticated"])
    def test_database_restart_and_approved_memory(self):
        self.api("POST","/memories",{"text":"Prefer gantere"})
        p=self.state()["profile"];p["carbs"]=250;self.api("PUT","/profile",p)
        initialize()
        self.assertEqual(self.api("GET","/memories")[0]["text"],"Prefer gantere")
        self.assertEqual(self.state()["profile"]["carbs"],250)
        from app.chat import coaching_context
        with db() as c:
            self.assertEqual(coaching_context(c,date.fromisoformat(DAY),Provider(memory=False))["approved_memory"],[])
            self.assertEqual(coaching_context(c,date.fromisoformat(DAY),Provider(memory=True))["approved_memory"],["Prefer gantere"])
    def test_workout_idempotency_records_and_indirect_sets(self):
        w=self.api("POST","/workouts",{"day":DAY,"program_id":"full-body"})["id"]
        self.assertEqual(self.client.post("/api/workouts",json={"day":DAY}).status_code,409)
        s={"exercise":"Împins","muscle":"Piept","indirect":"Triceps","kg":30,"reps":10,"rir":2,"pain":0}
        for _ in range(2): self.api("PUT",f"/workouts/{w}/sets/unique",s)
        s.update(kg=32.5,reps=8,limitation="Mișcare limitată la oboseală.")
        self.api("PUT",f"/workouts/{w}/sets/s2",s);self.api("POST",f"/workouts/{w}/finish")
        d=self.state();self.assertEqual(d["summary"]["volume"],560);self.assertEqual(d["summary"]["indirect"],{"Triceps":2});self.assertEqual(d["summary"]["completed"],1)
        self.assertEqual(d["records"]["Împins"]["kg"],32.5)
        self.api("DELETE","/records/programs/full-body");self.assertEqual(len(self.state()["workouts"][0]["plan"]),6)
    def test_food_snapshots_unknown_minerals_and_saved_plans(self):
        self.api("POST","/nutrition",{"day":DAY,"food_id":"oats","grams":50})
        t=self.state()["totals"];self.assertEqual(t["kcal"],194.5);self.assertAlmostEqual(t["protein"],8.45,places=2)
        f=next(f for f in self.state()["foods"] if f["id"]=="oats");f.pop("id");f["kcal"]=400;self.api("PUT","/foods/oats",f)
        self.assertEqual(self.state()["totals"]["kcal"],194.5)
        meal=self.api("POST","/meals",{"name":"Orez cu pui","items":[{"food_id":"chicken-cooked","grams":100},{"food_id":"rice-cooked","grams":100}]})["id"]
        pid=self.api("POST",f"/meals/{meal}/plan",{"day":DAY,"meal":"Prânz","portions":1})["id"]
        self.assertEqual(len(self.state()["nutrition"]),1);self.api("POST","/plans/"+pid+"/consume")
        d=self.state();self.assertEqual(d["totals"]["kcal"],503.5);self.assertEqual(d["missing"]["sodium"],1);self.assertEqual(len(d["plans"]),0)
    def test_local_pdf_semantic_search_and_citation(self):
        docs=self.api("GET","/documents")
        if any(x["name"]=="GYM_GPT_Extracted_Knowledge.pdf" for x in docs):
            refs=self.api("GET","/documents/search?q=T-Bar%20row%20horizontal%20pull")
            self.assertTrue(any(r["name"].endswith(".pdf") and r["locator"].startswith("p. ") for r in refs))
        cid=self.chat();refs=self.stream(cid,"Ce spune sinteza despre proteine și suplimentare?")
        self.assertEqual(refs[-1]["state"],"done");self.assertIn("[S1]",refs[1]["text"]);self.assertEqual(self.api("GET","/chats/"+cid)["messages"][-1]["state"],"done")
    def test_ingest_office_pdf_replace_and_reindex(self):
        from docx import Document
        from openpyxl import Workbook
        from pypdf import PdfWriter
        doc=Document();doc.add_heading("Test",1);doc.add_paragraph("Un registru unic numit granulofit.");b=io.BytesIO();doc.save(b)
        did=self.doc("notes.docx",b.getvalue())
        book=Workbook();book.active.append(["Greutate","Unitate"]);book.active.append([95,"kg"]);b=io.BytesIO();book.save(b);self.doc("tabel.xlsx",b.getvalue())
        self.doc("nou.txt",b"Intake marker: fasolapurna.",replace=did);self.api("POST","/documents/reindex")
        r=self.api("GET","/documents/search?q=fasolapurna");self.assertEqual(r[0]["id"],did)
        self.assertEqual(self.client.get("/api/documents/"+did+"/file").content,b"Intake marker: fasolapurna.")
        w=PdfWriter();w.add_blank_page(100,100);b=io.BytesIO();w.write(b)
        self.assertEqual(self.client.post("/api/documents",files={"file":("scan.pdf",b.getvalue())}).status_code,422)
    def test_scoped_attachments_and_vision_capability(self):
        a,b=self.chat(),self.chat();doc=self.doc("privat.txt",b"Private marker nebulofitness",chat_id=a)
        with db() as c:
            self.assertFalse(any(r["id"]==doc for r in retrieve(c,"nebulofitness",b)))
            self.assertTrue(any(r["id"]==doc for r in retrieve(c,"nebulofitness",a)))
        buf=io.BytesIO();Image.new("RGB",(24,24)).save(buf,"PNG")
        self.assertEqual(self.client.post("/api/documents",files={"file":("photo.png",buf.getvalue(),"image/png")},data={"chat_id":a}).status_code,422)
        self.api("PUT","/settings",{"provider":"ollama","model":"vision-test","vision":True});did=self.doc("photo.png",buf.getvalue(),chat_id=a)
        self.assertTrue(self.client.get("/api/documents/"+did+"/file").content.startswith(bytes([255,216])))
    def test_context_stream_stop_errors_and_regenerate(self):
        seen=[]
        async def stream(p,key,msgs):
            seen.append(msgs)
            for part in ["Unit ","transport"]: yield part
        cid=self.chat()
        with patch("app.ai.generate",stream):
            self.stream(cid,"Mesajul 1","coach");self.stream(cid,"Detaliază","coach");self.stream(cid,"","coach",regenerate=True)
        self.assertIn("Mesajul 1",[m["content"] for m in seen[-1]]);self.assertEqual(len(self.api("GET","/chats/"+cid)["messages"]),4)
        async def fail(p,key,msgs):
            raise ai.ModelUnavailable("Model indisponibil la test.")
            yield
        with patch("app.ai.generate",fail):
            res=self.stream(cid,"Flux de test","coach");self.assertEqual(res[-1]["state"],"error")
        doc=self.api("GET","/chats/"+cid);self.assertEqual(doc["messages"][-1]["state"],"error")
    def test_provider_keys_encrypted_and_reset(self):
        dummy=secrets.token_hex(20)
        p={"provider":"openrouter","model":"provider/test","key":dummy,"share_context":True}
        self.api("PUT","/settings",p)
        self.assertNotIn(dummy,self.client.get("/api/settings").text)
        with db() as c:
            self.assertNotIn(dummy.encode(),c.execute("SELECT secret FROM settings").fetchone()[0]);self.assertEqual(ai.config(c)[1],dummy)
        self.api("PUT","/settings",{"provider":"ollama","model":"qwen2.5:3b"});self.assertFalse(self.api("GET","/settings")["has_key"])
    def test_complete_backup_restore_and_rollback(self):
        self.api("POST","/memories",{"text":"Fixture"});did=self.doc("exemplu.txt",b"Backup source body.")
        raw=self.client.get("/api/data/backup").content
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            obj=json.loads(z.read("data.json"));self.assertNotIn("account",obj["tables"])
            self.assertEqual(z.read("files/"+did),b"Backup source body.")
        self.api("DELETE","/documents/"+did);r=self.client.post("/api/data/restore",files={"file":("b.zip",raw)},data={"password":self.pw});self.assertEqual(r.status_code,200,r.text)
        self.assertEqual(len(self.api("GET","/memories")),1);self.assertEqual(self.client.get("/api/documents/"+did+"/file").content,b"Backup source body.")
        broken=io.BytesIO();obj["tables"]["programs"][0]["body"]="{}"
        with zipfile.ZipFile(broken,"w") as z: z.writestr("data.json",dumps(obj))
        self.assertEqual(self.client.post("/api/data/restore",files={"file":("b.zip",broken.getvalue())},data={"password":self.pw}).status_code,422)
        self.assertEqual(len(self.api("GET","/memories")),1)
    def test_csv_and_chatgpt_active_branch_deduplication(self):
        self.api("POST","/nutrition",{"day":DAY,"food_id":"rice-cooked","grams":80})
        raw=self.client.get("/api/data/csv/nutrition").content
        self.assertEqual(self.client.post("/api/data/csv/nutrition",files={"file":("data.csv",raw)}).json()["imported"],0)
        w=self.api("POST","/workouts",{"day":DAY})["id"];self.api("PUT",f"/workouts/{w}/sets/one",{"exercise":"Row","muscle":"Spate","reps":8,"kg":25})
        raw=self.client.get("/api/data/csv/workouts").content;self.api("DELETE","/records/workouts/"+w)
        self.assertEqual(self.client.post("/api/data/csv/workouts",files={"file":("w.csv",raw)}).json()["imported"],1)
        nodes={k:{"parent":par,"message":{"author":{"role":role},"content":{"parts":[k]}}} for k,par,role in [("q",None,"user"),("good","q","assistant"),("sibling","q","assistant")]}
        chat=[{"id":"export-1","title":"Test","current_node":"good","mapping":nodes}]
        for expect in [1,0]:
            res=self.client.post("/api/data/chats",files={"file":("conversations.json",json.dumps(chat))});self.assertEqual(res.json()["imported"],expect)
        cid=self.api("GET","/chats")[0]["id"];self.assertEqual([m["content"] for m in self.api("GET","/chats/"+cid)["messages"]],["q","good"])
    def test_trend_minimum_coverage_and_calibration(self):
        self.assertIsNone(self.state()["summary"]["maintenance"])
        for n in range(14):
            day=str(date.fromisoformat(DAY)-timedelta(days=13-n))
            self.api("PUT","/days/"+day,{"weight":90-n*.05,"complete":True})
            self.api("POST","/nutrition",{"food_id":"rice-cooked","grams":2000,"day":day})
        s=self.state()["summary"];self.assertEqual(s["maintenance"],3000);self.assertAlmostEqual(s["average7"],89.5,places=2)
    def test_citation_version_and_image_backup(self):
        cid=self.chat()
        did=self.doc("original.txt",b"A marker called gdantren.")
        ref=self.api("GET","/documents/search?q=gdantren")[0]
        self.doc("second.txt",b"Modified text.",replace=did)
        self.assertEqual(self.client.get(f"/api/documents/{did}/file?version={ref['sha']}").status_code,409)
        self.api("PUT","/settings",{"provider":"ollama","model":"vision","vision":True})
        buf=io.BytesIO();Image.new("RGB",(32,24),(90,10,170)).save(buf,"PNG")
        img=self.doc("im.png",buf.getvalue(),chat_id=cid)
        before=self.client.get(f"/api/documents/{img}/file").content
        z=self.client.get("/api/data/backup").content
        self.assertEqual(self.client.post("/api/data/restore",files={"file":("b.zip",z)},data={"password":self.pw}).status_code,200)
        self.assertEqual(self.client.get(f"/api/documents/{img}/file").content,before)
    def test_memory_crud_search_profile_portability(self):
        mid=self.api("POST","/memories",{"text":"Prefer să merg seara."})["id"]
        self.api("PUT","/memories/"+mid,{"text":"Prefer dimineața."});self.assertEqual(self.api("GET","/memories")[0]["text"],"Prefer dimineața.")
        self.api("DELETE","/records/memories/"+mid);self.assertEqual(self.api("GET","/memories"),[])
        data=self.api("GET","/data/profile");data["name"]="QA"
        self.assertEqual(self.client.post("/api/data/profile",files={"file":("p.json",json.dumps(data))}).status_code,200)
        self.assertEqual(self.state()["profile"]["name"],"QA")
        cid=self.chat();self.stream(cid,"Un termen nou: ametist123.")
        self.assertEqual(self.api("GET","/chats?q=ametist123")[0]["id"],cid)
        self.api("PUT","/chats/"+cid,{"title":"Personal"});archive=self.api("GET","/data/chats")
        self.api("DELETE","/chats/"+cid)
        result=self.client.post("/api/data/chats",files={"file":("c.json",json.dumps(archive))})
        self.assertEqual(result.json()["imported"],1);self.assertEqual(self.api("GET","/chats/"+cid)["title"],"Personal")
    def test_repeated_failed_passwords(self):
        anon=TestClient(app)
        for i in range(8): self.assertEqual(anon.post("/api/login",json={"password":"incorrect"}).status_code,401)
        self.assertEqual(anon.post("/api/login",json={"password":"incorrect"}).status_code,429)
        anon.close()
    def test_account_deletion_persists(self):
        self.api("POST","/delete-account",{"password":self.pw});initialize()
        with db() as c:
            for table in ["account","profile","documents","settings","sessions"]: self.assertEqual(c.execute(f"SELECT count(*) FROM {table}").fetchone()[0],0)
class WireAdapters(unittest.IsolatedAsyncioTestCase):
    async def test_sse_and_native_protocols(self):
        for provider in ("ollama","openrouter","compatible"):
            native=provider=="ollama";observed=[]
            def handler(req):
                observed.append((req.url.path,json.loads(req.content),req.headers.get("authorization")))
                data='{"message":{"content":"abc"},"done":false}\n{"message":{"content":""},"done":true}\n' if native else 'data: {"choices":[{"delta":{"content":"abc"}}]}\n\ndata: [DONE]\n\n'
                return httpx.Response(200,text=data)
            p=Provider(provider=provider,model="test",endpoint="http://runtime.test")
            img={"role":"user","content":"test","images":["AAAA"]}
            with patch("app.ai.client",lambda:httpx.AsyncClient(transport=httpx.MockTransport(handler))):
                self.assertEqual("".join([s async for s in ai.generate(p,"unit", [img])]),"abc")
            path,data,auth=observed[0];self.assertEqual(path,"/api/chat" if native else "/chat/completions")
            self.assertEqual(auth,"Bearer unit")
            self.assertEqual(data["messages"][0]["images"] if native else data["messages"][0]["content"][1]["type"],["AAAA"] if native else "image_url")
if __name__=="__main__": unittest.main()
