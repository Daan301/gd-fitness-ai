"""Manual or CI: verify actual token generation through a running authenticated app and Ollama."""
import json,os,secrets
from datetime import date
import httpx
def main():
    url=os.environ.get("GD_TEST_URL","http://127.0.0.1:8000").rstrip("/")
    with httpx.Client(base_url=url,timeout=180) as c:
        pw=os.environ.get("GD_TEST_PASSWORD")
        if not pw:
            from getpass import getpass
            pw=getpass("Parola contului de test: ")
        session=c.post("/api/login",json={"password":pw});session.raise_for_status()
        c.headers["X-GD-CSRF"]=session.json()["csrf"]
        config=c.get("/api/settings").json()
        if os.environ.get("GD_TEST_MODEL"):
            config.pop("has_key")
            config.update(provider="ollama",endpoint="",model=os.environ["GD_TEST_MODEL"],vision=False,share_context=False)
            c.put("/api/settings",json=config).raise_for_status()
        if config["provider"]!="ollama": raise SystemExit("Testul live automat folosește numai Ollama local.")
        c.post("/api/settings/test").raise_for_status()
        cid=c.post("/api/chats",json={"title":"QA generare locală"}).json()["id"]
        try:
            result="";events=0;ended=""
            with c.stream("POST",f"/api/chats/{cid}/turn",json={"day":str(date.today()),"content":"Answer in English in one short sentence. Give one example of a gentle warm-up before lifting weights."}) as stream:
                stream.raise_for_status()
                for line in stream.iter_lines():
                    if not line.startswith("data: "): continue
                    event=json.loads(line[6:])
                    if event["type"]=="error": raise RuntimeError(event["message"])
                    if event["type"]=="delta":
                        result+=event["text"];events+=1
                    if event["type"]=="end": ended=event["state"]
            assert len(result.strip())>=12 and events>0 and ended=="done","No complete model-generated answer"
            stored=c.get(f"/api/chats/{cid}").json()["messages"][-1]
            assert stored["content"]==result
            print("Verified Ollama model",config["model"],"—",events,"chunks,",len(result),"characters.")
            if os.environ.get("GD_QA_SYNTHETIC")=="1": print("Synthetic prompt response:",result[:800])
        finally: c.delete(f"/api/chats/{cid}").raise_for_status()
if __name__=="__main__": main()

