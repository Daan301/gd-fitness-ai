export const S={csrf:"",page:"today",data:null,day:localDay(),span:28,chats:[],chat:null,chatId:null,query:"",mode:"coach",attached:[],draft:"",generating:false,docResults:null};
export function localDay(d=new Date()){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")}
export function fmtDay(s,long=false){if(!s)return "—";return new Intl.DateTimeFormat("ro-RO",long?{weekday:"long",day:"numeric",month:"long",year:"numeric"}:{day:"numeric",month:"short"}).format(new Date(s.slice(0,10)+"T12:00:00"))}
export const $=s=>document.querySelector(s);
export function e(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
export const ic=(n)=>`<svg class="icon" aria-hidden="true"><use href="/static/icons.svg#${e(n)}"></use></svg>`;
export const num=(v,d=1)=>v==null?"—":Number(v).toLocaleString("ro-RO",{maximumFractionDigits:d});
export const btn=(act,label,icon="",kind="",id="")=>`<button type="button" class="btn ${kind}" data-act="${act}" data-id="${e(id)}">${icon?ic(icon):""}${e(label)}</button>`;
export const ib=(act,icon,label,id="")=>`<button type="button" class="ico" data-act="${act}" data-id="${e(id)}" title="${e(label)}" aria-label="${e(label)}">${ic(icon)}</button>`;
export const quick=(act,label,icon,id="")=>`<button type="button" class="quick" data-act="${act}" data-id="${e(id)}">${ic(icon)}<span>${e(label)}</span>${ic("ChevronRight")}</button>`;
export const field=(name,label,val="",type="text",extra="")=>`<label class="field">${e(label)}<input name="${e(name)}" type="${type}" value="${e(val)}" ${extra}></label>`;
export const area=(name,label,val="",extra="")=>`<label class="field">${e(label)}<textarea name="${e(name)}" ${extra}>${e(val)}</textarea></label>`;
export const sel=(name,label,items,value)=>`<label class="field">${e(label)}<select name="${e(name)}">${items.map(x=>{const [id,n]=Array.isArray(x)?x:[x,x];return `<option value="${e(id)}" ${String(id)===String(value)?"selected":""}>${e(n)}</option>`}).join("")}</select></label>`;
export const check=(name,label,on=false)=>`<label class="check"><input name="${e(name)}" type="checkbox" ${on?"checked":""}>${e(label)}</label>`;
export const dayNames=["Luni","Marți","Miercuri","Joi","Vineri","Sâmbătă","Duminică"];
export const weekdays=days=>`<fieldset><legend>Zile de antrenament</legend><div class="daychecks">${dayNames.map((n,i)=>check("day"+i,n,days.includes(i))).join("")}</div></fieldset>`;
export const pickedDays=v=>dayNames.map((_,i)=>i).filter(i=>v["day"+i]);
export const head=(name,desc="",actions="")=>`<div class="pagehead"><div><h1>${e(name)}</h1>${desc?`<p>${e(desc)}</p>`:""}</div><div class="actions">${actions}</div></div>`;
export const panel=(title,content,action="")=>`<section class="panel"><div class="cardhead"><h2>${e(title)}</h2>${action}</div>${content}</section>`;
export const empty=t=>`<p class="empty">${e(t)}</p>`;
export const metric=(icon,name,value,unit,sub)=>`<article class="metriccard"><div class="metrichead">${ic(icon)}${e(name)}</div><div class="metric">${e(value)} <small>${e(unit)}</small></div><div class="caption">${e(sub)}</div></article>`;
export function bar(label,value,target,unit,color="var(--violet)"){return `<div class="macro"><div class="between"><span>${e(label)}</span><small>${num(value)} / ${num(target)} ${e(unit)}</small></div><div class="metricbar"><i style="width:${Math.min(100,Math.max(0,100*(value||0)/(target||1)))}%;background:${color}"></i></div></div>`}
export const rec=(title,desc,actions="",icon="")=>`<div class="listrow">${icon?`<span class="tileicon">${ic(icon)}</span>`:""}<div class="grow"><strong>${e(title)}</strong><p>${e(desc)}</p></div><div class="list-controls">${actions}</div></div>`;
export async function api(path,method="GET",payload=null){
 const opts={method,credentials:"same-origin",headers:{"X-GD-CSRF":S.csrf}};
 if(payload instanceof FormData)opts.body=payload;
 else if(payload!==null){opts.headers["Content-Type"]="application/json";opts.body=JSON.stringify(payload)}
 const res=await fetch("/api"+path,opts);
 if(!res.ok){let msg;try{msg=(await res.json()).detail}catch{} if(res.status===401&&path!=="/login"){S.csrf="";S.lock?.()}throw Error(typeof msg==="string"?msg:"Cererea a eșuat.")}
 return res.json();
}
let timer;
export function toast(t){$("#toast").textContent=t;clearTimeout(timer);timer=setTimeout(()=>{$("#toast").textContent=""},3800)}
export function modal(title,html,save,label="Salvează",ready=null){
 const d=$("#modal");if(d.open)d.close();
 $("#modal-content").innerHTML=`<div class="modalhead"><h2>${e(title)}</h2>${ib("close","X","Închide")}</div><form class="stack">${html}<p class="formerror" role="alert"></p><div class="actions">${btn("close","Anulează","","ghost")}<button class="btn primary" type="submit">${e(label)}</button></div></form>`;
 const f=d.querySelector("form");
 f.onsubmit=async ev=>{ev.preventDefault();const b=f.querySelector('[type=submit]');b.disabled=true;try{await save(Object.fromEntries(new FormData(f)),f);d.close()}catch(err){f.querySelector(".formerror").textContent=err.message}finally{b.disabled=false}};
 if(ready)ready(f);d.showModal();
}
export function confirmAction(title,desc,run,label="Șterge"){modal(title,`<p>${e(desc)}</p>`,async()=>{await run();await S.refresh()},label)}
export async function uploadFile(url,file,extras={}){const f=new FormData();f.append("file",file);for(const [k,v] of Object.entries(extras))if(v!=null)f.append(k,v);return api(url,"POST",f)}
export function uploadDialog(title,accept,run,extra=""){modal(title,`<label class="field">Fișier<input type="file" required name="file" accept="${accept}"></label>${extra}`,async(v,f)=>{await run(f.elements.file.files[0],v);await S.refresh()},"Importă")}
export const dateControl=()=>`<label class="field">Data<input type="date" data-change="date" value="${S.day}" required></label>`;
export function uid(){return globalThis.crypto.randomUUID?.().replaceAll("-","")||Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("")}
export function go(page){if(S.page===page)S.refresh();else location.hash=page}
export function coach(text){S.draft=text;S.chatId=null;S.chat=null;S.attached=[];go("coach")}

