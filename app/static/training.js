import {S,$,e,ic,num,btn,ib,quick,field,area,sel,dayNames,weekdays,pickedDays,head,panel,empty,metric,rec,api,toast,modal,confirmAction,uid,fmtDay,coach,go} from "./ui.js";
const muscles=["Cvadricepși","Femurali","Fesieri","Spate","Piept","Umeri","Biceps","Triceps","Antebrațe","Gambe","Abdomen","Altă grupă"];
const active=()=>S.data.workouts.find(w=>!w.ended);
const prog=id=>S.data.programs.find(x=>x.id===id);
export function nextPlan(){
 const base=new Date(S.day+"T12:00:00");
 for(let n=0;n<8;n++){const d=new Date(base);d.setDate(d.getDate()+n);const dow=(d.getDay()+6)%7;const p=S.data.programs.find(it=>it.days.includes(dow));if(p)return {p,when:n===0?"Astăzi":n===1?"Mâine":dayNames[dow]}}
 return null;
}
function programForm(id){
 const p=prog(id)||{title:"",split:"Full body",days:[0,2,4],exercises:[]};
 const formExercise=(x={name:"",muscle:"Spate",indirect:"",sets:3,low:8,high:12})=>`<fieldset class="ex-edit"><legend>Exercițiu</legend><div class="formgrid">${field("ex","Denumire",x.name,"text","required maxlength=140")}${sel("muscle","Grupă principală",muscles,x.muscle)}${sel("indirect","Grupă indirectă",[["","Niciuna"],...muscles],x.indirect)}${field("sets","Serii de lucru",x.sets,"number","required min=1 max=20")}${field("low","Repetări minime",x.low,"number","required min=1 max=200")}${field("high","Repetări maxime",x.high,"number","required min=1 max=300")}</div><button class="linkbtn ex-remove" type="button">Elimină exercițiul</button></fieldset>`;
 modal(id?"Editează programul":"Program nou",`${field("title","Nume program",p.title,"text","required maxlength=140")}${sel("split","Structură",["Full body","Upper/lower","Push/pull/legs","Personalizat"],p.split)}${weekdays(p.days)}<div id="ex-list" class="stack tight">${(p.exercises.length?p.exercises:[undefined]).map(x=>formExercise(x)).join("")}</div><button type="button" class="btn" id="ex-add">${ic("Plus")}Adaugă exercițiu</button>`,
 async(v,f)=>{const exercises=[...f.querySelectorAll(".ex-edit")].map(el=>{const at=k=>el.querySelector('[name="'+k+'"]').value;return {name:at("ex"),muscle:at("muscle"),indirect:at("indirect"),sets:+at("sets"),low:+at("low"),high:+at("high")}});
 await api("/programs"+(id?"/"+id:""),id?"PUT":"POST",{title:v.title,split:v.split,days:pickedDays(v),exercises});await S.refresh();toast("Program salvat.")},
 "Salvează",f=>{f.querySelector("#ex-add").onclick=()=>f.querySelector("#ex-list").insertAdjacentHTML("beforeend",formExercise());f.onclick=ev=>{if(ev.target.matches(".ex-remove"))ev.target.closest("fieldset").remove()}});
}
function setForm(exName="",sid="",workout=null){
 const w=workout||active();if(!w)return;
 const old=w.sets.find(s=>s.id===sid);
 const plan=w.plan.find(x=>x.name===exName)||{};
 const x=old||{exercise:exName,muscle:plan.muscle||"Spate",indirect:plan.indirect||"",reps:plan.low||8,kg:S.data.records[exName]?.last.kg||0,rir:2,pain:0,limitation:"",substitute_for:""};
 modal(old?"Editează seria":"Înregistrează o serie",`${field("exercise","Exercițiu efectuat",x.exercise,"text","required maxlength=140")}<div class="formgrid">${sel("muscle","Grupă principală",muscles,x.muscle)}${sel("indirect","Grupă indirectă",[["","Niciuna"],...muscles],x.indirect)}${field("kg","Greutate externă (kg)",x.kg,"number","required min=0 max=1200 step=0.1")}${field("reps","Repetări",x.reps,"number","required min=1 max=500")}${field("rir","Repetări în rezervă (RIR)",x.rir,"number","required min=0 max=10")}${field("pain","Durere resimțită (0–10)",x.pain,"number","required min=0 max=10")}</div>${field("substitute_for","Înlocuiește exercițiul (opțional)",x.substitute_for,"text","maxlength=140")}${area("limitation","Limitări de mișcare sau observații",x.limitation,"maxlength=1500")}`,
 async v=>{await api("/workouts/"+w.id+"/sets/"+(sid||uid()),"PUT",{...v,reps:+v.reps,kg:+v.kg,rir:+v.rir,pain:+v.pain});await S.refresh();toast("Serie salvată.")},"Salvează seria");
}
function previous(name,w){for(const it of S.data.workouts){if(it.id===w.id||!it.ended||it.day>w.day||(it.day===w.day&&it.started>=w.started))continue;const s=it.sets.filter(s=>s.exercise===name);if(s.length)return {s,day:it.day}}return null}
function guidance(x,w){
 const hist=previous(x.name,w),sets=w.sets.filter(s=>s.exercise===x.name);
 if([...sets,...(hist?.s||[])].some(s=>s.pain>0||s.limitation)||S.data.daily.symptom)return "Ai notat simptome. Oprește mișcarea dacă se agravează și cere o evaluare dacă pierzi controlul.";
 if([x.muscle,x.indirect].includes("Triceps")&&/cot|extensi|elbow/i.test(S.data.profile.constraints))return "Ai notat o limitare la cot. Urmărește controlul extensiei și oprește seria dacă acesta scade.";
 if(!hist)return "Prima sesiune înregistrată pentru acest exercițiu.";
 const desc="Ultima sesiune · "+fmtDay(hist.day)+" · "+hist.s.map(s=>num(s.kg)+" kg × "+s.reps).join(" / ");
 return desc+(hist.s.length>=x.sets&&hist.s.every(s=>s.reps>=x.high&&s.rir>=2)?" · Dacă mișcarea rămâne confortabilă, poți încerca următorul increment mic.":"");
}
function history(w){return `<details><summary>${e(w.title)} · ${fmtDay(w.day)} · ${num(w.minutes)} min</summary>${w.sets.map(s=>rec(s.exercise,num(s.kg)+" kg × "+s.reps+" · RIR "+s.rir+(s.substitute_for?" · în loc de "+s.substitute_for:"")+(s.pain?" · durere "+s.pain+"/10":"")+(s.limitation?" · "+s.limitation:""),ib("set-edit","Pencil","Editează seria",s.id))).join("")}${btn("work-delete","Șterge sesiunea","Trash2","ghost danger",w.id)}</details>`}
export function training(){
 const w=active(),programs=S.data.programs;
 const main=w?panel(w.title,`<div class="row caption">${ic("Clock3")}<span data-start="${e(w.started)}">${num(w.minutes)} min</span><span>· ${w.sets.length} serii înregistrate</span></div><div class="stack tight">${w.plan.map(x=>`<div class="exercise"><div class="between"><div><h3>${e(x.name)}</h3><span class="caption">${x.sets} × ${x.low}–${x.high} · ${e(x.muscle)}</span></div>${ib("set-add","CirclePlus","Adaugă serie pentru "+x.name,x.name)}</div><p class="caption">${e(guidance(x,w))}</p>${w.sets.filter(s=>s.exercise===x.name).map(s=>`<div class="setline"><span>${ic("Check")} ${num(s.kg)} kg × ${s.reps} · RIR ${s.rir}</span>${ib("set-edit","Pencil","Modifică seria",s.id)}</div>`).join("")}</div>`).join("")}${w.sets.filter(s=>!w.plan.some(x=>x.name===s.exercise)).map(s=>rec(s.exercise,num(s.kg)+" kg × "+s.reps,ib("set-edit","Pencil","Modifică seria",s.id))).join("")}</div><hr class="divider"><div class="actions">${btn("set-add","Exercițiu liber","Plus")}${btn("work-finish","Încheie sesiunea","Check","primary")}${ib("work-delete","Trash2","Șterge sesiunea activă",w.id)}</div>`,`<span class="pill">Sesiune activă</span>`)
 :panel("Începe o sesiune",`<div class="stack tight">${programs.map(p=>quick("work-start",p.title,"Play",p.id)).join("")}${btn("work-start","Sesiune liberă","Plus","ghost")}</div>`);
 const prs=Object.entries(S.data.records);
 return head("Antrenament","Programe, serii și progresie.",btn("program-new","Program nou","Plus","primary"))+`<div class="columns"><div class="stack">${main}${panel("Istoricul sesiunilor",S.data.workouts.filter(w=>w.ended).map(history).join("")||empty("Sesiunile încheiate vor apărea aici."))}</div><div class="stack">${panel("Cronometru de pauză",`<div class="row"><strong class="timer" id="rest-display">00:00</strong>${btn("rest","60 s","","",60)}${btn("rest","90 s","","",90)}${btn("rest","120 s","","",120)}${ib("rest-stop","Square","Resetează cronometrul")}</div>`)}${panel("Programele mele",programs.map(p=>rec(p.title,p.split+" · "+p.days.map(d=>dayNames[d].slice(0,3)).join(", ")+" · "+p.exercises.length+" exerciții",ib("program-edit","Pencil","Editează programul",p.id)+ib("program-delete","Trash2","Șterge programul",p.id))).join("")||empty("Creează primul program."))}${panel("Recorduri personale",prs.length?prs.map(([n,s])=>rec(n,num(s.kg)+" kg × "+s.reps)).join(""):empty("Recordurile se calculează din seriile înregistrate."))}</div></div>`;
}
export const trainingActions={
 "program-new":()=>programForm(),"program-edit":id=>programForm(id),
 "program-delete":id=>confirmAction("Șterge programul","Sesiunile deja înregistrate rămân în istoric.",()=>api("/records/programs/"+id,"DELETE")),
 "work-start":async id=>{await api("/workouts","POST",{day:S.day,program_id:id||null,title:"Sesiune liberă"});if(S.page!=="training")go("training");else await S.refresh();toast("Sesiune pornită.")},
 "work-finish":async()=>{await api("/workouts/"+active().id+"/finish","POST");localStorage.removeItem("gd-rest");await S.refresh();toast("Sesiune încheiată.")},
 "work-delete":id=>confirmAction("Șterge sesiunea","Sesiunea și seriile ei vor fi șterse.",()=>api("/records/workouts/"+id,"DELETE")),
 "set-add":id=>setForm(id),"set-edit":sid=>{const w=S.data.workouts.find(it=>it.sets.some(s=>s.id===sid));if(w)setForm(w.sets.find(s=>s.id===sid).exercise,sid,w)},
 rest:id=>{localStorage.setItem("gd-rest",Date.now()+Number(id)*1000);tick()},
 "rest-stop":()=>{localStorage.removeItem("gd-rest");tick()}
};
export function tick(){const el=$("#rest-display");if(el){const until=Number(localStorage.getItem("gd-rest")||0),s=Math.max(0,Math.ceil((until-Date.now())/1000));el.textContent=String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0");if(until&&s===0){localStorage.removeItem("gd-rest");toast("Pauza s-a încheiat.")}}for(const a of document.querySelectorAll("[data-start]"))a.textContent=Math.max(0,Math.floor((Date.now()-Date.parse(a.dataset.start))/60000))+" min"}

