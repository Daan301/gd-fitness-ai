import {S,$,e,ic,btn,ib,api,toast,fmtDay,go} from "./ui.js";
import {training,trainingActions,tick} from "./training.js";
import {nutrition,nutritionActions} from "./nutrition.js";
import {overview,progress,dashboardActions,changeExercise} from "./dashboard.js";
import {settings,library,settingsActions,searchDocs} from "./settings.js";
import {chatPage,chatActions,loadChats,send,keepDraft,bottom} from "./coach.js";
const pages={today:["Astăzi","LayoutDashboard",overview],training:["Antrenament","Dumbbell",training],nutrition:["Nutriție","Utensils",nutrition],progress:["Progres","ChartNoAxesCombined",progress],coach:["Antrenor AI","MessagesSquare",chatPage],library:["Bibliotecă","BookOpen",library],settings:["Setări","Settings",settings]};
const root=$("#root");
const brand=`<span class="brand"><img src="/static/icon-192.png" width="38" height="38" alt=""><span>GD Fitness <b>AI</b></span></span>`;
function login(){
 root.innerHTML=`<main class="auth"><div class="auth-left">${brand}<section class="auth-main"><div class="eyebrow">Jurnal personal</div><h1>Bine ai revenit.</h1><p class="muted">Intră în jurnalul tău de antrenament și nutriție.</p><form class="stack" data-form="login"><label class="field">Parolă<span class="pass"><input type="password" id="password" name="password" placeholder="Parola contului tău" autocomplete="current-password" required maxlength="512">${ib("show-pass","Eye","Arată parola")}</span></label><p class="error" id="login-error" role="alert"></p><button type="submit" class="btn primary">${ic("LockKeyhole")}Autentificare</button></form></section><div class="auth-foot">${ic("ShieldCheck")} Acces privat · GD Fitness AI</div></div><div class="auth-photo" role="img" aria-label="Disc de halteră într-o sală de forță"><div class="photo-caption"><span class="eyebrow">GD Fitness AI</span><p>Antrenament.<br>Nutriție. Progres.</p></div></div></main>`;
 root.setAttribute("aria-busy","false");
}
function lock(){Object.assign(S,{csrf:"",data:null,rp:null,chats:[],chat:null,chatId:null,attached:[],draft:"",docResults:null,docQ:"",docs:[],memories:[],query:"",probe:"",showHistory:false});localStorage.removeItem("gd-rest");const d=$("#modal");if(d.open)d.close();login()}
S.lock=lock;
function menu(p){return `<a href="#${p}" class="nav ${p===S.page?"active":""}" ${p===S.page?'aria-current="page"':""}>${ic(pages[p][1])}${pages[p][0]}</a>`}
function draw(){
 if(!S.data)return;
 const p=S.data.profile,view=pages[S.page]||pages.today;
 root.innerHTML=`<div class="shell"><button class="scrim" aria-label="Închide meniul" data-act="menu"></button><aside class="sidebar">${brand}<nav aria-label="Navigație principală"><div class="navgroup"><span class="group-title">Jurnal</span>${["today","training","nutrition","progress"].map(menu).join("")}</div><div class="navgroup"><span class="group-title">Asistent</span>${["coach","library"].map(menu).join("")}</div></nav><div class="sidebottom">${menu("settings")}<div class="identity"><span class="avatar">${e(p.name.trim()[0]?.toUpperCase()||"G")}</span><div class="grow"><b>${e(p.name)}</b><small>Profil personal</small></div>${ib("logout","LogOut","Deconectare")}</div></div></aside><main class="workspace"><header class="topbar"><div class="crumb"><button class="ico mobilebar" data-act="menu" aria-label="Deschide meniul">${ic("Menu")}</button><span>Jurnal personal</span>${ic("ChevronRight")}<strong>${e(view[0])}</strong></div><div class="row"><span class="caption">${fmtDay(S.day)}</span>${ib("theme",document.documentElement.dataset.theme==="light"?"Moon":"Sun","Schimbă tema")}</div></header><div class="view">${view[2]()}</div></main></div>`;
 root.setAttribute("aria-busy","false");document.title=view[0]+" · GD Fitness AI";tick();
}
S.draw=draw;
let requestSeq=0;
async function refresh(){
 if(!S.csrf)return;
 const id=++requestSeq;
 const page=location.hash.slice(1);S.page=pages[page]?page:"today";
 const current=S.page;
 const [data,rpData]=await Promise.all([api("/state?day="+S.day+"&span="+S.span),api("/rp/mesocycles/active/week").catch(()=>({active:null}))]);
 if(id!==requestSeq||!S.csrf)return;S.data=data;S.rp=rpData?.active?rpData:null;
 if(current==="library")S.docs=await api("/documents");
 if(current==="settings")S.memories=await api("/memories");
 if(current==="coach"&&!S.generating)await loadChats();
 if(id===requestSeq&&S.csrf)draw();
}
S.refresh=refresh;
const actions={...trainingActions,...nutritionActions,...dashboardActions,...settingsActions,...chatActions,
 goto:id=>go(id),close:()=>$("#modal").close(),menu:()=>$(".shell")?.classList.toggle("menu-open"),
 logout:async()=>{if(S.generating&&S.chatId)await api("/chats/"+S.chatId+"/stop","POST");await api("/logout","POST");lock()},
 theme:()=>{keepDraft();const v=document.documentElement.dataset.theme==="light"?"dark":"light";document.documentElement.dataset.theme=v;localStorage.setItem("gd-theme",v);draw()},
 "show-pass":()=>{const p=$("#password"),show=p.type==="password";p.type=show?"text":"password";const b=$('[data-act="show-pass"]');b.setAttribute("aria-label",show?"Ascunde parola":"Arată parola");b.innerHTML=ic(show?"EyeOff":"Eye")}
};
document.addEventListener("click",async event=>{const el=event.target.closest("[data-act]");if(!el||el.disabled)return;const fn=actions[el.dataset.act];if(!fn)return;el.disabled=true;try{await fn(el.dataset.id||"",el)}catch(err){toast(err.message)}finally{el.disabled=false}});
document.addEventListener("submit",async ev=>{
 const f=ev.target,k=f.dataset.form;if(!k)return;ev.preventDefault();const v=Object.fromEntries(new FormData(f));
 const submit=f.querySelector('[type="submit"]');if(submit)submit.disabled=true;
 try{
 if(k==="login"){const s=await api("/login","POST",{password:v.password});S.csrf=s.csrf;await refresh()}
 if(k==="chat-send")await send();
 if(k==="chatsearch"){keepDraft();S.query=v.q;await loadChats();draw()}
 if(k==="docsearch")await searchDocs(v.q);
 }catch(err){if(k==="login"&&$("#login-error"))$("#login-error").textContent=err.message;else toast(err.message)}finally{if(submit)submit.disabled=false}
});
document.addEventListener("change",async ev=>{const el=ev.target;if(!el.dataset.change)return;try{
 if(el.dataset.change==="date"&&el.value){S.day=el.value;await refresh()}
 if(el.dataset.change==="strength")changeExercise(el.value);
 if(el.dataset.change==="chat-mode"){keepDraft();S.mode=el.value;draw()}
 }catch(err){toast(err.message)}});
document.addEventListener("input",ev=>{if(ev.target.matches(".composer textarea"))S.draft=ev.target.value});
for(const type of ["pointerover","focusin","click"]){document.addEventListener(type,ev=>{const p=ev.target.closest?.(".plotpt");if(p)p.closest("svg").nextElementSibling.textContent=p.dataset.point})}
document.addEventListener("keydown",ev=>{if(ev.target.matches(".composer textarea")&&ev.key==="Enter"&&!ev.shiftKey&&!ev.isComposing){ev.preventDefault();ev.target.form.requestSubmit()}if(ev.key==="Escape")$(".shell")?.classList.remove("menu-open")});
window.addEventListener("hashchange",()=>{keepDraft();refresh().catch(err=>toast(err.message));window.scrollTo(0,0)});
window.addEventListener("beforeinstallprompt",ev=>{ev.preventDefault();S.installPrompt=ev});
window.addEventListener("offline",()=>toast("Conexiune întreruptă. Jurnalul necesită acces la server."));
setInterval(tick,1000);
document.documentElement.dataset.theme=localStorage.getItem("gd-theme")||"dark";
if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});
try{const v=await api("/session");if(v.authenticated){S.csrf=v.csrf;await refresh()}else login()}
catch{root.innerHTML=`<main class="view stack"><h1>Server indisponibil</h1><p>Reconectează-te la server pentru a accesa jurnalul privat.</p><a class="btn" href="/">Reîncearcă</a></main>`;root.setAttribute("aria-busy","false")}
