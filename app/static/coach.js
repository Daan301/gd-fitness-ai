import {S,$,e,ic,btn,ib,quick,field,head,empty,api,toast,modal,confirmAction,uploadFile} from "./ui.js";
import {marked} from "./vendor/marked.js";
import {renderToString} from "./vendor/katex.js";
const allowed=new Set("P BR STRONG B EM I UL OL LI H1 H2 H3 H4 PRE CODE BLOCKQUOTE TABLE THEAD TBODY TR TH TD HR DEL A".split(" "));
function markdown(source,refs=[]){
 const holder=document.createElement("template");
 holder.innerHTML=marked.parse(source,{gfm:true,breaks:true,async:false});
 function visit(node,skipMath=false){
  if(node.nodeType===3){
   const str=node.textContent;if(skipMath)return e(str);
   const re=/(\$\$[^$]{1,850}\$\$|\\\[[\s\S]{1,850}?\\\]|\\\([^]{1,500}?\\\)|\$[^$\n]{1,350}\$)/g;
   return str.split(re).map((val,i)=>{if(i%2===0)return e(val);const pair=val.startsWith("$$")||val.startsWith("\\");const math=val.slice(pair?2:1,pair?-2:-1);
    try{return renderToString(math,{output:"mathml",displayMode:val.startsWith("$$")||val.startsWith("\\["),trust:false,throwOnError:true,strict:"ignore",maxSize:5,maxExpand:120})}catch{return e(val)}}).join("")
  }
  if(node.nodeType!==1)return "";
  const tag=node.tagName;if(["SCRIPT","IFRAME","STYLE","OBJECT","SVG","MATH","IMG","VIDEO","FORM"].includes(tag))return "";
  const inside=[...node.childNodes].map(n=>visit(n,skipMath||tag==="CODE"||tag==="PRE")).join("");
  if(!allowed.has(tag))return inside;
  if(tag==="A"){const href=node.getAttribute("href")||"";if(!/^https?:\/\//i.test(href)||!refs.some(r=>r.text.includes(href)))return inside;return `<a href="${e(href)}" target="_blank" rel="noopener noreferrer">${inside}</a>`}
  return "<"+tag+">"+inside+"</"+tag+">";
 }
 return [...holder.content.childNodes].map(n=>visit(n)).join("");
}
function refDetails(refs){
 if(!refs?.length)return "";
 return `<details class="refs"><summary>Pasaje consultate (${refs.length})</summary>${refs.map(r=>`<details><summary>[${e(r.label)}] ${e(r.name)} · ${e(r.locator)}</summary><p>${e(r.text)}</p><a href="/api/documents/${encodeURIComponent(r.id)}/file" download>Descarcă documentul</a></details>`).join("")}</details>`
}
function message(m,i){
 const assistant=m.role==="assistant",files=m.attachments||[];
 return `<article class="msg ${assistant?"assistant":"user"}"><div class="who">${assistant?"GD Fitness AI":"Tu"}${m.state==="stopped"?" · oprit":m.state==="error"?" · model indisponibil":""}</div><div class="prose" id="msg-${e(m.id)}">${assistant?markdown(m.content,m.refs):e(m.content).replaceAll("\n","<br>")}</div>${files.map(f=>`<a class="attachment" href="/api/documents/${encodeURIComponent(f.id)}/file" download>${ic(f.kind==="image"?"Image":"FileText")}${e(f.name)}</a>`).join("")}${assistant?refDetails(m.refs):""}<div class="actions">${ib("copy","Copy","Copiază mesajul",m.id)}${assistant&&i===(S.chat?.messages.length||0)-1&&!S.generating?ib("regen","RotateCcw","Regenerează răspunsul"):""}</div></article>`
}
export function chatPage(){
 const d=S.data,p=d.settings,ms=S.chat?.messages||[],vision=p.vision&&S.mode==="coach";
 return head("Antrenor AI","Conversații, recomandări și lectură cu surse.",`<button class="btn mobile-history" data-act="chat-history">${ic("History")}Istoric</button>${btn("chat-new","Conversație nouă","Plus","primary")}`)+`<div class="chatlayout"><aside class="chatlist ${S.showHistory?"open":""}"><form data-form="chatsearch" class="stack tight"><label class="field">Caută în istoric<input type="search" name="q" value="${e(S.query)}" maxlength="140" placeholder="Cuvânt sau titlu"></label><button type="submit" class="btn ghost">${ic("Search")}Caută</button></form><hr class="divider">${S.chats.map(c=>`<button class="chatitem ${S.chatId===c.id?"sel":""}" data-act="chat-open" data-id="${e(c.id)}">${e(c.title)}</button>`).join("")||empty("Nicio conversație încă.")}</aside><section class="chatwindow"><div class="chathead between"><div class="grow"><h3>${e(S.chat?.title||"Conversație nouă")}</h3><span class="caption">${S.mode==="reader"?"Lectură semantică locală":e(p.model)}</span></div><div class="actions">${S.chatId?ib("chat-rename","Pencil","Redenumește conversația")+ib("chat-delete","Trash2","Șterge conversația"):""}</div></div><div class="messages" id="messages">${ms.length?ms.map(message).join(""):`<div class="chatintro"><span class="tileicon">${ic("MessagesSquare")}</span><h2>Cu ce lucrăm astăzi?</h2><p class="caption">${S.mode==="reader"?"Caută extrase în documentele tale, cu indicarea paginii.":"Întreabă despre antrenamente, mese sau evoluția din jurnal."}</p></div>`}</div>${!S.generating&&ms.length?`<div class="chipline" style="padding:0 15px 8px">${["Cum aplic asta în programul meu?","Ce surse susțin răspunsul?"].map(q=>`<button class="chip" data-act="follow" data-id="${e(q)}">${e(q)}</button>`).join("")}</div>`:""}<form class="composer" data-form="chat-send"><div class="chipline">${S.attached.map(f=>`<span class="attachment">${e(f.name)}${ib("detach","X","Scoate atașamentul",f.id)}</span>`).join("")}</div><textarea aria-label="Mesaj pentru antrenor" name="message" placeholder="${S.mode==="reader"?"Ce vrei să găsești în documente?":"Scrie un mesaj…"}" maxlength="10000" ${S.generating?"disabled":""}>${e(S.draft)}</textarea><div class="between"><div class="actions">${ib("attach","Paperclip","Atașează document")}${vision?ib("attach-image","Image","Atașează imagine"):`<button type="button" class="ico" disabled aria-label="Imagini indisponibile pentru modelul curent" title="Selectează un model cu vedere">${ic("Image")}</button>`}<select aria-label="Mod conversație" data-change="chat-mode" ${S.generating?"disabled":""}><option value="coach" ${S.mode==="coach"?"selected":""}>Antrenor AI</option><option value="reader" ${S.mode==="reader"?"selected":""}>Lectură locală</option></select></div>${S.generating?btn("stop","Oprește","Square","primary"):`<button type="submit" class="btn primary" aria-label="Trimite mesajul">${ic("Send")}Trimite</button>`}</div></form></section></div>`
}
async function ensureChat(){if(!S.chatId){const c=await api("/chats","POST",{title:"Conversație nouă"});S.chatId=c.id;S.chat=await api("/chats/"+c.id)}return S.chatId}
export async function loadChats(){
 S.chats=await api("/chats?q="+encodeURIComponent(S.query));
 if(S.chatId){try{S.chat=await api("/chats/"+S.chatId)}catch(err){if(!S.csrf)throw err;S.chatId=null;S.chat=null}}
}
export function keepDraft(){const el=document.querySelector('.composer textarea');if(el)S.draft=el.value}
export function bottom(){const box=$("#messages");if(box)box.scrollTop=box.scrollHeight}
let liveId=null;
export async function send(regenerate=false){
 if(S.generating)return;keepDraft();
 const txt=S.draft.trim();
 if(!regenerate&&!txt&&!S.attached.length)return toast("Scrie un mesaj.");
 const cid=await ensureChat(),attached=[...S.attached],originalDraft=S.draft;let accepted=false;
 S.generating=true;liveId=cid;
 if(!regenerate){S.chat.messages.push({id:"draft",role:"user",content:txt,state:"done",attachments:attached});S.draft="";S.attached=[]}
 S.chat.messages.push({id:"live",role:"assistant",content:"",state:"streaming",refs:[]});S.draw();bottom();
 try{
 const res=await fetch("/api/chats/"+cid+"/turn?mode="+S.mode,{method:"POST",headers:{"Content-Type":"application/json","X-GD-CSRF":S.csrf},body:JSON.stringify({content:txt,attachments:attached.map(f=>f.id),regenerate,day:S.day})});
 if(!res.ok){const data=await res.json();throw Error(data.detail||"Nu s-a putut porni generarea.")}
 accepted=true;
 const reader=res.body.getReader(),decoder=new TextDecoder();let pending="",text="",ended=false;
 while(true){const part=await reader.read();pending+=decoder.decode(part.value||new Uint8Array(),{stream:!part.done});
  let end;while((end=pending.indexOf("\n\n"))!==-1){const block=pending.slice(0,end);pending=pending.slice(end+2);const line=block.split("\n").find(s=>s.startsWith("data: "));if(!line)continue;
   const event=JSON.parse(line.slice(6));if(event.type==="delta"){text+=event.text;const el=$("#msg-live");if(el){el.textContent=text;bottom()}}if(event.type==="error")toast(event.message);if(event.type==="end")ended=true;
  }if(part.done)break
 }
 if(!ended)toast("Conexiunea s-a întrerupt. Verifică istoricul salvat.");
 }catch(err){if(!accepted&&!regenerate){S.draft=originalDraft;S.attached=attached}toast(err.message)}
 finally{S.generating=false;liveId=null;if(S.csrf){await S.refresh();bottom()}}
}
async function attach(image=false){
 if(S.generating)return;
 if(S.attached.length>=4)return toast("Maximum patru fișiere per mesaj.");
 keepDraft();const input=document.createElement("input");input.type="file";input.accept=image?".jpeg,.jpg,.png,.webp":".pdf,.docx,.xlsx,.csv,.md,.txt";
 input.onchange=async()=>{if(!input.files[0])return;try{const id=await ensureChat();const f=await uploadFile("/documents",input.files[0],{chat_id:id});S.attached.push(f);await S.refresh()}catch(err){toast(err.message)}};input.click()
}
export const chatActions={
 "chat-new":async()=>{if(S.generating)return toast("Oprește răspunsul în curs.");S.chatId=null;S.chat=null;S.attached=[];S.query="";S.draft="";S.showHistory=false;await S.refresh()},
 "chat-open":async id=>{if(S.generating)return toast("Oprește răspunsul în curs.");S.chatId=id;S.attached=[];S.draft="";S.showHistory=false;await S.refresh();bottom()},
 "chat-rename":()=>modal("Redenumește conversația",field("title","Titlu",S.chat.title,"text","required maxlength=140"),async v=>{await api("/chats/"+S.chatId,"PUT",v);await S.refresh()}),
 "chat-delete":()=>confirmAction("Șterge conversația","Mesajele și atașamentele acestei conversații vor fi șterse.",async()=>{await api("/chats/"+S.chatId,"DELETE");S.chatId=null;S.chat=null;S.attached=[];S.draft=""}),
 "chat-history":()=>{keepDraft();S.showHistory=!S.showHistory;S.draw()},
 attach:()=>attach(false),"attach-image":()=>attach(true),detach:async id=>{keepDraft();await api("/documents/"+id,"DELETE");S.attached=S.attached.filter(f=>f.id!==id);S.draw()},
 copy:async id=>{const m=S.chat.messages.find(m=>m.id===id);if(m){await navigator.clipboard.writeText(m.content);toast("Text copiat.")}},
 regen:()=>send(true),stop:async()=>{if(liveId)await api("/chats/"+liveId+"/stop","POST")},
 follow:id=>{S.draft=id;S.draw();$(".composer textarea")?.focus()}
};

