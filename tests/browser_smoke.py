"""Real HTTP server + disposable owner. Optional screenshots go outside the project."""
import json,os,secrets,shutil,socket,subprocess,sys,tempfile,time
from pathlib import Path
import httpx
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
def main():
    with tempfile.TemporaryDirectory(prefix="gd-ui-") as temp:
        os.environ.update(GD_DATA_DIR=temp,GD_HTTPS="0",GD_ORIGIN="")
        from app.db import db,initialize,body,dumps
        from app.security import set_password
        initialize()
        pw=secrets.token_urlsafe(24)
        with db(True) as c:
            set_password(c,pw)
            p=body(c,"profile");p.update(name="Alex",weight=82,age=27,constraints="");c.execute("UPDATE profile SET body=?",(dumps(p),))
        with socket.socket() as s: s.bind(("127.0.0.1",0));port=s.getsockname()[1]
        base=f"http://127.0.0.1:{port}"
        proc=subprocess.Popen([sys.executable,"-m","uvicorn","app.main:app","--host","127.0.0.1","--port",str(port),"--no-access-log"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                try:
                    if httpx.get(base+"/health",timeout=1,trust_env=False).is_success: break
                except httpx.HTTPError: pass
                time.sleep(.1)
            else: raise RuntimeError("Server failed to become healthy")
            with sync_playwright() as pwright:
                engine=os.getenv("GD_BROWSER","chromium");opts={"headless":True}
                if engine=="chromium":
                    opts["executable_path"]=os.getenv("GD_CHROMIUM") or shutil.which("chromium")
                    opts["args"]=["--no-sandbox","--disable-dev-shm-usage"]
                browser=getattr(pwright,engine).launch(**opts)
                ctx=browser.new_context(viewport={"width":1440,"height":940},locale="ro-RO",accept_downloads=True)
                page=ctx.new_page();errors=[];page.on("pageerror",lambda exc:errors.append(str(exc)))
                page.goto(base);page.locator("#password").fill(pw);page.get_by_role("button",name="Autentificare").click()
                expect(page.get_by_role("heading",name="Bună, Alex.")).to_be_visible()
                def snap(name):
                    if os.getenv("GD_QA_SHOTS"): page.screenshot(path=str(Path(os.environ["GD_QA_SHOTS"])/(name+".png")))
                snap("desktop")
                page.get_by_role("button",name="Check-in zilnic").click()
                page.get_by_label("Greutate (kg)",exact=True).fill("81.8");page.get_by_label("Pași",exact=True).fill("9000")
                page.get_by_role("button",name="Salvează",exact=True).click();expect(page.locator("dialog")).not_to_be_visible()
                page.get_by_role("button",name="Începe sesiunea").click()
                page.get_by_role("button",name="Adaugă serie pentru Ramat la bara T",exact=True).click()
                page.get_by_label("Greutate externă (kg)").fill("32.5");page.get_by_label("Repetări",exact=True).fill("10")
                page.get_by_role("button",name="Salvează seria").click();page.get_by_role("button",name="90 s",exact=True).click()
                expect(page.locator("#rest-display")).to_contain_text("01:")
                page.get_by_role("button",name="Încheie sesiunea").click();expect(page.get_by_text("Începe o sesiune")).to_be_visible()
                page.get_by_role("link",name="Nutriție",exact=True).click();page.get_by_role("button",name="Adaugă aliment").click()
                page.get_by_label("Aliment și stare la cântărire").select_option("rice-cooked");page.get_by_label("Cantitate (g)").fill("200")
                expect(page.locator("#portion")).to_contain_text("260 kcal");page.get_by_role("button",name="Înregistrează",exact=True).click()
                expect(page.get_by_text("Mic dejun · 200 g · 260 kcal")).to_be_visible()
                page.get_by_role("link",name="Bibliotecă",exact=True).click();page.get_by_label("Cuvinte sau întrebare").fill("proteine suplimentare")
                page.get_by_role("button",name="Caută în documente").click();expect(page.locator(".refs summary").first).to_be_visible()
                page.get_by_role("link",name="Antrenor AI",exact=True).click();page.get_by_label("Mod conversație").select_option("reader")
                page.get_by_label("Mesaj pentru antrenor").fill("Ce spune sinteza despre aportul de proteine?")
                page.get_by_role("button",name="Trimite mesajul").click();expect(page.locator(".msg.assistant .prose")).to_contain_text("[S1]")
                expect(page.get_by_role("button",name="Regenerează răspunsul")).to_be_visible()
                page.get_by_role("button",name="Redenumește conversația").click();page.get_by_label("Titlu",exact=True).fill("Nutriție QA");page.get_by_role("button",name="Salvează",exact=True).click()
                expect(page.get_by_role("heading",name="Nutriție QA")).to_be_visible()
                page.get_by_role("link",name="Setări",exact=True).click();page.get_by_role("button",name="Adaugă memorie").click()
                page.get_by_label("Ce poate folosi antrenorul în alte conversații?").fill("Prefer exerciții cu gantere.")
                page.get_by_role("button",name="Salvează",exact=True).click();expect(page.get_by_text("Prefer exerciții cu gantere.")).to_be_visible()
                with page.expect_download() as download: page.get_by_role("link",name="Exportă tot").click()
                assert download.value.suggested_filename.endswith(".zip")
                page.get_by_role("link",name="Progres",exact=True).click();page.get_by_role("button",name="7 zile").click();page.get_by_role("button",name="Pași",exact=True).click()
                expect(page.locator(".plotpt").first).to_be_visible();page.locator(".plotpt").first.focus();expect(page.locator(".plotinfo").first).to_contain_text("9.000")
                page.get_by_role("button",name="Schimbă tema").click()
                assert page.locator("html").get_attribute("data-theme")=="light"
                page.reload();expect(page.get_by_role("heading",name="Progres",exact=True)).to_be_visible()
                page.evaluate("() => navigator.serviceWorker.ready")
                cache_urls=page.evaluate("async () => (await (await caches.open((await caches.keys())[0])).keys()).map(r=>new URL(r.url).pathname)")
                assert "/static/icon-512.png" in cache_urls and all(not r.startswith("/api/") for r in cache_urls),cache_urls
                if engine=="chromium":
                    cdp=ctx.new_cdp_session(page)
                    manifest=cdp.send("Page.getAppManifest");assert not manifest["errors"]
                    assert not cdp.send("Page.getInstallabilityErrors")["installabilityErrors"]
                    try:
                        cdp.send("PWA.install",{"manifestId":base+"/","installUrlOrBundleUrl":base+"/"})
                        print("Desktop PWA installed by Chromium; OS state available.")
                        cdp.send("PWA.uninstall",{"manifestId":base+"/"})
                    except Exception as exc:
                        print("Desktop install dialogue unavailable in test browser:",str(exc).splitlines()[0])
                page.set_viewport_size({"width":390,"height":844})
                page.get_by_role("button",name="Deschide meniul").click();page.get_by_role("link",name="Astăzi",exact=True).click()
                expect(page.get_by_role("heading",name="Bună, Alex.")).to_be_visible();snap("mobile")
                for width in (320,390,768,1440):
                    page.set_viewport_size({"width":width,"height":900})
                    for route in ("today","training","nutrition","progress","coach","library","settings"):
                        page.goto(base+"/#"+route)
                        page.locator(".view").wait_for()
                        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"),(width,route)
                page.get_by_role("button",name="Deconectare",exact=True).last.click()
                expect(page.get_by_role("button",name="Autentificare")).to_be_visible()
                assert ctx.request.get(base+"/api/memories").status==401
                ctx.set_offline(True);page.reload(wait_until="domcontentloaded");expect(page.get_by_role("heading",name="Server indisponibil")).to_be_visible()
                assert errors==[],errors
                print("PASS UI: login, daily check-in, workout, timer, nutrition, RAG, chat, memory, backup, progress, theme, logout, offline privacy, 28 responsive screens and PWA manifest.")
                browser.close()
        finally:
            proc.terminate();proc.wait(timeout=10)
if __name__=="__main__": main()
