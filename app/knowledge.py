"""Local corpus-trained latent semantic embeddings plus lexical cosine retrieval."""
import csv, hashlib, io, re, unicodedata, warnings, zipfile
from contextlib import contextmanager
from pathlib import Path
import numpy as np
from fastapi import HTTPException
from PIL import Image,ImageOps
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import HashingVectorizer
from sklearn.preprocessing import normalize
from threadpoolctl import threadpool_limits
from .db import require
from .models import uid,now

LIMIT=8*1024*1024
MIMES={".pdf":"application/pdf",".docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
       ".xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",".csv":"text/csv",".txt":"text/plain",".md":"text/markdown",
       ".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp"}
ALIASES={"cot":"elbow","coate":"elbow","tricepsi":"triceps","proteine":"protein","proteina":"protein","proteinelor":"protein",
 "hipertrofie":"hypertrophy","musculara":"muscle","piept":"chest","umeri":"shoulder","umar":"shoulder","ramat":"row",
 "gambe":"calf","picioare":"leg","genuflexiuni":"squat","gresime":"fat","grasime":"fat","slabire":"fat loss",
 "greutate":"weight","forta":"strength","repetari":"reps","serii":"sets","spate":"back","alimentatie":"nutrition",
 "calorii":"calories","recuperare":"recovery","durere":"pain","antebrate":"forearm","impins":"press","priza":"grip",
 "somn":"sleep","hidratare":"hydration","antrenament":"training","antrenamente":"training","crestere":"growth"}
def tokens(s):
    plain=unicodedata.normalize("NFKD",s.casefold()).encode("ascii","ignore").decode()
    words=re.findall(r"[a-z0-9]{2,}",plain)
    return [ALIASES.get(w,w) for w in words]
VEC=HashingVectorizer(analyzer=tokens,n_features=2048,norm=None,alternate_sign=False)
def checked_zip(raw,limit=35*1024*1024):
    z=zipfile.ZipFile(io.BytesIO(raw))
    if len(z.infolist())>4000 or sum(i.file_size for i in z.infolist())>limit:
        z.close()
        raise ValueError("Fișierul dezarhivat depășește limita.")
    return z
def pieces(s):
    words=s.split()
    for i in range(0,len(words),108):
        part=" ".join(words[i:i+144])
        if part: yield part
        if i+144>=len(words): break
def parse(name,raw):
    ext=Path(name).suffix.lower()
    if not raw or len(raw)>LIMIT or ext not in MIMES: raise HTTPException(422,"Format neacceptat sau fișier peste 8 MiB.")
    if ext in {".png",".jpg",".jpeg",".webp"}:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error",Image.DecompressionBombWarning)
                im=Image.open(io.BytesIO(raw))
                if im.format not in {"JPEG","PNG","WEBP"} or im.width*im.height>16_000_000: raise ValueError()
                im=ImageOps.exif_transpose(im).convert("RGB")
                im.thumbnail((1600,1600))
                out=io.BytesIO()
                im.save(out,"JPEG",quality=85)
                return "image/jpeg",out.getvalue(),[]
        except Exception: raise HTTPException(422,"Imagine invalidă sau prea mare.") from None
    sections=[]
    try:
        if ext==".pdf":
            from pypdf import PdfReader
            if not raw.startswith(b"%PDF"): raise ValueError("Semnătură PDF invalidă.")
            reader=PdfReader(io.BytesIO(raw))
            if reader.is_encrypted or len(reader.pages)>220: raise ValueError("PDF protejat sau peste 220 pagini.")
            for n,page in enumerate(reader.pages,1):
                text=page.extract_text() or ""
                if len(text)>130000: raise ValueError("Pagina are prea mult text.")
                sections.append((f"p. {n}",text))
        elif ext in {".docx",".xlsx"}:
            with checked_zip(raw) as z:
                key="word/document.xml" if ext==".docx" else "xl/workbook.xml"
                if key not in z.namelist(): raise ValueError("Structură Office invalidă.")
            if ext==".docx":
                from docx import Document
                doc=Document(io.BytesIO(raw))
                heading="Document"
                for n,p in enumerate(doc.paragraphs,1):
                    if p.style and p.style.name.startswith("Heading"): heading=p.text[:90] or heading
                    if p.text.strip(): sections.append((f"{heading} · §{n}",p.text))
                for n,table in enumerate(doc.tables,1):
                    for j,row in enumerate(table.rows,1): sections.append((f"Tabel {n} · r. {j}"," | ".join(cell.text for cell in row.cells)))
            else:
                from openpyxl import load_workbook
                book=load_workbook(io.BytesIO(raw),read_only=True,data_only=True,keep_links=False)
                try:
                    for sh in book.worksheets:
                        if (sh.max_row or 0)>8000 or (sh.max_column or 0)>120: raise ValueError("Foaie de calcul prea mare.")
                        for j,row in enumerate(sh.values,1):
                            if j>8000 or len(row)>120: raise ValueError("Foaie de calcul prea mare.")
                            sections.append((f"{sh.title} · r. {j}"," | ".join(str(x) for x in row if x is not None)))
                finally: book.close()
        else:
            s=raw.decode("utf-8-sig")
            if "\x00" in s: raise ValueError("Fișierul trebuie să conțină text UTF-8.")
            if ext==".csv":
                for j,row in enumerate(csv.reader(io.StringIO(s)),1): sections.append((f"r. {j}"," | ".join(row)))
            else:
                for j,p in enumerate(re.split(r"\n\s*\n",s),1): sections.append((f"§{j}",p))
        if sum(len(t) for _,t in sections)>1_000_000: raise ValueError("Documentul conține prea mult text.")
        passages=[(loc,part) for loc,t in sections for part in pieces(t)]
        if not passages: raise ValueError("Text absent. Pentru un PDF scanat, aplică OCR înainte de import.")
        if len(passages)>1200: raise ValueError("Împarte documentul în fișiere mai mici.")
        return MIMES[ext],raw,passages
    except Exception as e:
        msg=str(e) if isinstance(e,ValueError) and str(e) in {"Text absent. Pentru un PDF scanat, aplică OCR înainte de import.","Împarte documentul în fișiere mai mici.","PDF protejat sau peste 220 pagini."} else "Fișierul nu poate fi citit sau depășește limitele."
        raise HTTPException(422,msg) from None

def ingest(c,name,raw,kind="document",chat_id=None,replace=None,rebuild=True,forced_id=None):
    name=Path(name.replace("\\","/")).name.strip()[:170]
    mime,data,segments=parse(name,raw)
    if mime.startswith("image/") and not chat_id: raise HTTPException(422,"Atașează imaginea într-o conversație.")
    if mime.startswith("image/"): kind="image"
    did=replace or forced_id or uid()
    if replace: require(c.execute("SELECT id FROM documents WHERE id=? AND chat_id IS ?",(replace,chat_id)).fetchone())
    count=c.execute("SELECT COUNT(*),COALESCE(SUM(length(data)),0) FROM documents WHERE id<>?",(did,)).fetchone()
    if count[0]>=100 or count[1]+len(data)>48*1024*1024: raise HTTPException(422,"Biblioteca are limita de 100 fișiere și 48 MiB.")
    if replace:
        c.execute("DELETE FROM passages WHERE doc_id=?",(did,))
        c.execute("UPDATE documents SET name=?,mime=?,kind=?,data=?,sha=?,created=? WHERE id=?",(name,mime,kind,data,hashlib.sha256(data).hexdigest(),now(),did))
    else:
        c.execute("INSERT INTO documents VALUES(?,?,?,?,?,?,?,?)",(did,name,mime,kind,chat_id,data,hashlib.sha256(data).hexdigest(),now()))
    if segments:
        if c.execute("SELECT count(*) FROM passages").fetchone()[0]+len(segments)>3500: raise HTTPException(422,"Limita este de 3.500 de pasaje.")
        c.executemany("INSERT INTO passages VALUES(?,?,?,?,NULL)",[(uid(),did,loc,t) for loc,t in segments])
        if rebuild: reindex(c)
    return did
def reindex(c):
    rows=c.execute("SELECT id,text FROM passages ORDER BY id").fetchall()
    c.execute("DELETE FROM embedding_model")
    if not rows: return
    mat=VEC.transform([r[1] for r in rows])
    idf=(1+np.log((1+len(rows))/(1+np.asarray((mat>0).sum(axis=0)).ravel()))).astype("float32")
    weighted=normalize(mat.multiply(idf)).astype("float32")
    if len(rows)>2:
        with threadpool_limits(limits=1):
            svd=TruncatedSVD(n_components=min(64,len(rows)-1),n_iter=5,random_state=17).fit(weighted)
        basis=svd.components_.astype("float32")
    else: basis=np.empty((0,2048),dtype="float32")
    vectors=normalize(weighted@basis.T) if len(basis) else weighted.toarray()
    buf=io.BytesIO()
    np.savez_compressed(buf,idf=idf,basis=basis)
    c.execute("INSERT INTO embedding_model VALUES(1,?)",(buf.getvalue(),))
    c.executemany("UPDATE passages SET vector=? WHERE id=?",[(v.astype("<f4").tobytes(),r[0]) for r,v in zip(rows,vectors)])
def retrieve(c,query,chat_id=None,attached=(),limit=5):
    model=c.execute("SELECT body FROM embedding_model WHERE id=1").fetchone()
    if not model: return []
    rows=c.execute("""SELECT p.id,p.locator,p.text,p.vector,d.id doc,d.name,d.kind,d.chat_id FROM passages p
       JOIN documents d ON d.id=p.doc_id WHERE d.chat_id IS NULL OR d.chat_id=?""",(chat_id,)).fetchall()
    if not rows: return []
    with np.load(io.BytesIO(model[0]),allow_pickle=False) as params:
        idf,basis=params["idf"],params["basis"]
    q=normalize(VEC.transform([query]).multiply(idf)).astype("float32")
    qlatent=normalize(q@basis.T)[0] if len(basis) else q.toarray()[0]
    lex=normalize(VEC.transform([r["text"] for r in rows]).multiply(idf))
    literal=(lex@q.T).toarray().ravel()
    dense=np.stack([np.frombuffer(r["vector"],dtype="<f4") for r in rows])
    scores=(0.52*(dense@qlatent)+0.48*literal)
    ranked=[]
    for i,r in enumerate(rows):
        score=float(scores[i])+(0.40 if r["doc"] in attached else 0)
        if score>0.105: ranked.append((score,r))
    selected=[]; seen=set()
    for score,r in sorted(ranked,key=lambda pair:-pair[0]):
        key=(r["doc"],r["locator"])
        if key in seen: continue
        selected.append({"label":f"S{len(selected)+1}","id":r["doc"],"name":r["name"],"locator":r["locator"],"text":r["text"],"kind":r["kind"]})
        seen.add(key)
        if len(selected)==limit: break
    return selected
