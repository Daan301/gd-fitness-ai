import {S,$,e,ic,num,btn,ib,quick,field,area,sel,dayNames,weekdays,pickedDays,head,panel,empty,metric,rec,api,toast,modal,confirmAction,uid,fmtDay,coach,go} from "./ui.js";
const muscles=["Cvadricepși","Femurali","Fesieri","Spate","Piept","Umeri","Biceps","Triceps","Antebrațe","Gambe","Abdomen","Altă grupă"];
const setTypes=[["straight","Straight Set"],["myorep","Myo-Rep"],["myorep_match","Myo-Rep Match"],["mfd","MFD Set"]];
const setTypeLabel=t=>({straight:"Straight",myorep:"Myo-Rep",myorep_match:"Myo-Match",mfd:"MFD Set"}[t]||t);
const active=()=>S.data.workouts.find(w=>!w.ended);
const prog=id=>S.data.programs.find(x=>x.id===id);

export function nextPlan(){
 const base=new Date(S.day+"T12:00:00");
 for(let n=0;n<8;n++){const d=new Date(base);d.setDate(d.getDate()+n);const dow=(d.getDay()+6)%7;const p=S.data.programs.find(it=>it.days.includes(dow));if(p)return {p,when:n===0?"Astăzi":n===1?"Mâine":dayNames[dow]}}
 return null;
}

function mesoBuilderModal(){
 const defaultMuscles=[
  {muscle:"Piept",priority:"grow",mev:6,mav:14,mrv:20},
  {muscle:"Spate",priority:"grow",mev:8,mav:16,mrv:22},
  {muscle:"Umeri",priority:"emphasize",mev:8,mav:16,mrv:24},
  {muscle:"Biceps",priority:"emphasize",mev:6,mav:14,mrv:20},
  {muscle:"Triceps",priority:"grow",mev:4,mav:10,mrv:16},
  {muscle:"Cvadricepși",priority:"grow",mev:6,mav:14,mrv:20},
  {muscle:"Femurali",priority:"grow",mev:4,mav:10,mrv:16},
  {muscle:"Gambe",priority:"emphasize",mev:6,mav:14,mrv:20}
 ];
 const muscleRow=m=>`<div class="listrow rp-m-row" data-muscle="${e(m.muscle)}"><div class="grow"><b>${e(m.muscle)}</b><p>MEV ${m.mev} · MAV ${m.mav} · MRV ${m.mrv}</p></div><select name="prio_${e(m.muscle)}" style="width:auto"><option value="emphasize" ${m.priority==="emphasize"?"selected":""}>Emphasize (+1 serie)</option><option value="grow" ${m.priority==="grow"?"selected":""}>Grow (MEV)</option><option value="maintain" ${m.priority==="maintain"?"selected":""}>Maintain (60%)</option></select></div>`;
 const exRow=(dayIdx,x={name:"",muscle:"Spate",indirect:"",sets:3,low:8,high:12,set_type:"straight",start_kg:40,increment_kg:2.5})=>`<fieldset class="ex-edit" data-day="${dayIdx}"><legend>Exercițiu</legend><div class="formgrid">${field("ex","Denumire",x.name,"text","required maxlength=140")}${sel("muscle","Grupă principală",muscles,x.muscle)}${sel("set_type","Tip serie",setTypes,x.set_type)}${field("sets","Serii start",x.sets,"number","required min=1 max=20")}${field("low","Rep min",x.low,"number","required min=1 max=200")}${field("high","Rep max",x.high,"number","required min=1 max=300")}${field("start_kg","Greutate start (kg)",x.start_kg,"number","required min=0 max=1200 step=0.5")}${field("increment_kg","Increment (kg)",x.increment_kg,"number","required min=0.25 max=50 step=0.25")}</div><button class="linkbtn ex-remove" type="button">Elimină exercițiul</button></fieldset>`;

 const presetDays=[
  {day_index:0,title:"Upper A (Push Focus)",exercises:[
   {name:"Împins la piept cu gantere înclinat",muscle:"Piept",indirect:"Triceps",sets:3,low:8,high:12,set_type:"straight",start_kg:32,increment_kg:2},
   {name:"Ramat la bara T",muscle:"Spate",indirect:"Biceps",sets:3,low:8,high:12,set_type:"straight",start_kg:60,increment_kg:2.5},
   {name:"Ridicări laterale la cablu",muscle:"Umeri",indirect:"",sets:3,low:12,high:16,set_type:"myorep_match",start_kg:10,increment_kg:1.25},
   {name:"Flexii biceps la cablu",muscle:"Biceps",indirect:"",sets:3,low:10,high:15,set_type:"straight",start_kg:25,increment_kg:2.5}
  ]},
  {day_index:2,title:"Lower A (Quad Focus)",exercises:[
   {name:"Hack Squat",muscle:"Cvadricepși",indirect:"",sets:3,low:8,high:10,set_type:"straight",start_kg:65,increment_kg:5},
   {name:"Extensii cvadricepși",muscle:"Cvadricepși",indirect:"",sets:3,low:10,high:15,set_type:"mfd",start_kg:65,increment_kg:5},
   {name:"Flexii femurale din șezut",muscle:"Femurali",indirect:"",sets:3,low:8,high:12,set_type:"straight",start_kg:30,increment_kg:2.5},
   {name:"Ridicări pe vârfuri din picioare",muscle:"Gambe",indirect:"",sets:4,low:10,high:15,set_type:"straight",start_kg:80,increment_kg:5}
  ]},
  {day_index:4,title:"Upper B (Pull & Delts)",exercises:[
   {name:"Tracțiuni la helcometru priză neutră",muscle:"Spate",indirect:"Biceps",sets:3,low:8,high:12,set_type:"straight",start_kg:65,increment_kg:2.5},
   {name:"Împins la aparat piept",muscle:"Piept",indirect:"Triceps",sets:3,low:10,high:14,set_type:"straight",start_kg:55,increment_kg:2.5},
   {name:"Fluturări posterioare la aparat",muscle:"Umeri",indirect:"",sets:3,low:12,high:16,set_type:"myorep",start_kg:35,increment_kg:2.5},
   {name:"Extensii triceps cu sfoara",muscle:"Triceps",indirect:"",sets:3,low:10,high:15,set_type:"straight",start_kg:25,increment_kg:2.5}
  ]}
 ];

 modal("Constructor Mezociclu RP Hypertrophy",`
  ${field("title","Nume mezociclu","Hipertrofie RP · 5 Săptămâni","text","required maxlength=140")}
  ${sel("weeks","Durată (ultima săptămână = Deload automat)",[["4","4 Săptămâni (3 acumulare + 1 Deload)"],["5","5 Săptămâni (4 acumulare + 1 Deload)"],["6","6 Săptămâni (5 acumulare + 1 Deload)"]], "5")}
  <details open><summary>Priorități grupe musculare (MEV / MAV / MRV)</summary><div class="stack tight">${defaultMuscles.map(muscleRow).join("")}</div></details>
  <div id="rp-days-wrap" class="stack">${presetDays.map(d=>`<div class="panel rp-day-box" data-day-idx="${d.day_index}"><div class="between">${field("day_title_"+d.day_index,"Ziua ("+dayNames[d.day_index]+")",d.title,"text","required maxlength=140")}</div><div class="stack tight day-ex-list">${d.exercises.map(x=>exRow(d.day_index,x)).join("")}</div><button type="button" class="btn small add-day-ex" data-day="${d.day_index}">${ic("Plus")}Adaugă exercițiu</button></div>`).join("")}</div>
 `,async(v,f)=>{
  const musclesCfg=defaultMuscles.map(m=>({...m,priority:f.querySelector(`[name="prio_${m.muscle}"]`).value}));
  const days=[...f.querySelectorAll(".rp-day-box")].map(box=>{
   const dIdx=+box.dataset.dayIdx;
   const dTitle=box.querySelector(`[name="day_title_${dIdx}"]`).value;
   const exs=[...box.querySelectorAll(".ex-edit")].map(el=>{
    const at=k=>el.querySelector('[name="'+k+'"]').value;
    return {name:at("ex"),muscle:at("muscle"),indirect:"",sets:+at("sets"),low:+at("low"),high:+at("high"),set_type:at("set_type"),start_kg:+at("start_kg"),increment_kg:+at("increment_kg")};
   });
   return {day_index:dIdx,title:dTitle,exercises:exs};
  });
  await api("/rp/mesocycles","POST",{title:v.title,weeks:+v.weeks,current_week:1,active:true,muscles:musclesCfg,days});
  await S.refresh();toast("Mezociclu RP activat!");
 },"Activează Mezociclul",f=>{
  f.onclick=ev=>{
   if(ev.target.matches(".ex-remove"))ev.target.closest("fieldset").remove();
   const addBtn=ev.target.closest(".add-day-ex");
   if(addBtn){const d=+addBtn.dataset.day;addBtn.previousElementSibling.insertAdjacentHTML("beforeend",exRow(d))}
  };
 });
}

function feedbackModal(muscleDefault=""){
 const rp=S.rp;if(!rp)return;
 const w=active()||S.data.workouts.find(x=>x.ended);
 if(!w){toast("Pornește sau finalizează mai întâi o sesiune.");return}
 const mList=rp.muscles.map(m=>m.muscle);
 modal("Feedback Autoreglare RP (Săpt. "+rp.week+")",`
  <p class="caption">Sesiune: <strong>${e(w.title)}</strong></p>
  ${sel("muscle","Grupă musculară evaluată",mList,muscleDefault||mList[0])}
  ${sel("soreness","Febră musculară (înainte de sesiune)",[["0","0 · Niciodată febră (+1 serie)"],["1","1 · Recuperat devreme (+1 serie)"],["2","2 · Recuperat fix la timp (0 serii)"],["3","3 · Încă am febră azi (-1 serie)"]],"1")}
  ${sel("pump","Pompare resimțită (Pump)",[["0","0 · Fără pompare"],["1","1 · Pompare ușoară"],["2","2 · Pompare solidă"],["3","3 · Pompare maximă"]],"2")}
  ${sel("workload","Efort / Workload",[["0","0 · Prea ușor (+1 serie)"],["1","1 · Optim / Sweet spot (+1 serie)"],["2","2 · Greu, dar recuperabil (0 serii)"],["3","3 · Prea mult, oboseală excesivă (-1 serie)"]],"1")}
 `,async v=>{
  const res=await api("/rp/feedback","POST",{workout_id:w.id,mesocycle_id:rp.mesocycle_id,week:rp.week,muscle:v.muscle,soreness:+v.soreness,pump:+v.pump,workload:+v.workload});
  await S.refresh();
  const d=res.recommended_set_delta;
  toast(`Feedback salvat! Ajustare volum săptămâna viitoare: ${d>=0?"+":""}${d} serii.`);
 },"Salvează Feedback");
}

function programForm(id){
 const p=prog(id)||{title:"",split:"Full body",days:[0,2,4],exercises:[]};
 const formExercise=(x={name:"",muscle:"Spate",indirect:"",sets:3,low:8,high:12})=>`<fieldset class="ex-edit"><legend>Exercițiu</legend><div class="formgrid">${field("ex","Denumire",x.name,"text","required maxlength=140")}${sel("muscle","Grupă principală",muscles,x.muscle)}${sel("indirect","Grupă indirectă",[["","Niciuna"],...muscles],x.indirect)}${field("sets","Serii de lucru",x.sets,"number","required min=1 max=20")}${field("low","Repetări minime",x.low,"number","required min=1 max=200")}${field("high","Repetări maxime",x.high,"number","required min=1 max=300")}</div><button class="linkbtn ex-remove" type="button">Elimină exercițiul</button></fieldset>`;
 modal(id?"Editează programul":"Program clasic nou",`${field("title","Nume program",p.title,"text","required maxlength=140")}${sel("split","Structură",["Full body","Upper/lower","Push/pull/legs","Personalizat"],p.split)}${weekdays(p.days)}<div id="ex-list" class="stack tight">${(p.exercises.length?p.exercises:[undefined]).map(x=>formExercise(x)).join("")}</div><button type="button" class="btn" id="ex-add">${ic("Plus")}Adaugă exercițiu</button>`,
 async(v,f)=>{const exercises=[...f.querySelectorAll(".ex-edit")].map(el=>{const at=k=>el.querySelector('[name="'+k+'"]').value;return {name:at("ex"),muscle:at("muscle"),indirect:at("indirect"),sets:+at("sets"),low:+at("low"),high:+at("high")}});
 await api("/programs"+(id?"/"+id:""),id?"PUT":"POST",{title:v.title,split:v.split,days:pickedDays(v),exercises});await S.refresh();toast("Program salvat.")},
 "Salvează",f=>{f.querySelector("#ex-add").onclick=()=>f.querySelector("#ex-list").insertAdjacentHTML("beforeend",formExercise());f.onclick=ev=>{if(ev.target.matches(".ex-remove"))ev.target.closest("fieldset").remove()}});
}

function setForm(exName="",sid="",workout=null){
 const w=workout||active();if(!w)return;
 const old=w.sets.find(s=>s.id===sid);
 const plan=w.plan.find(x=>x.name===exName)||{};
 const defaultKg=old?old.kg:(plan.target_kg??S.data.records[exName]?.last.kg??0);
 const defaultReps=old?old.reps:(plan.target_reps??plan.low??8);
 const defaultRir=old?old.rir:(plan.target_rir??2);
 const x=old||{exercise:exName,muscle:plan.muscle||"Spate",indirect:plan.indirect||"",reps:defaultReps,kg:defaultKg,rir:defaultRir,target_rir:plan.target_rir??null,target_reps:plan.target_reps??null,target_kg:plan.target_kg??null,set_type:plan.set_type||"straight",pain:0,limitation:"",substitute_for:""};
 modal(old?"Editează seria":"Înregistrează o serie",`${field("exercise","Exercițiu efectuat",x.exercise,"text","required maxlength=140")}<div class="formgrid">${sel("muscle","Grupă principală",muscles,x.muscle)}${sel("set_type","Tip serie",setTypes,x.set_type)}${field("kg","Greutate externă (kg)",x.kg,"number","required min=0 max=1200 step=0.1")}${field("reps","Repetări",x.reps,"number","required min=1 max=500")}${field("rir","RIR realizat (Țintă: "+(plan.target_rir??2)+")",x.rir,"number","required min=0 max=10")}${field("pain","Durere resimțită (0–10)",x.pain,"number","required min=0 max=10")}</div>${field("substitute_for","Înlocuiește exercițiul (opțional)",x.substitute_for,"text","maxlength=140")}${area("limitation","Limitări de mișcare sau observații",x.limitation,"maxlength=1500")}`,
 async v=>{await api("/workouts/"+w.id+"/sets/"+(sid||uid()),"PUT",{...v,indirect:plan.indirect||"",reps:+v.reps,kg:+v.kg,rir:+v.rir,target_rir:plan.target_rir??null,target_reps:plan.target_reps??null,target_kg:plan.target_kg??null,pain:+v.pain});await S.refresh();toast("Serie salvată.")},"Salvează seria");
}

function previous(name,w){for(const it of S.data.workouts){if(it.id===w.id||!it.ended||it.day>w.day||(it.day===w.day&&it.started>=w.started))continue;const s=it.sets.filter(s=>s.exercise===name);if(s.length)return {s,day:it.day}}return null}
function guidance(x,w){
 const hist=previous(x.name,w),sets=w.sets.filter(s=>s.exercise===x.name);
 if([...sets,...(hist?.s||[])].some(s=>s.pain>0||s.limitation)||S.data.daily.symptom)return "Ai notat simptome. Oprește mișcarea dacă se agravează și cere o evaluare dacă pierzi controlul.";
 if([x.muscle,x.indirect].includes("Triceps")&&/cot|extensi|elbow/i.test(S.data.profile.constraints))return "Ai notat o limitare la cot. Urmărește controlul extensiei și oprește seria dacă acesta scade.";
 if(x.target_kg!=null)return `Țintă RP: ${x.sets} serii × ${x.target_reps} rep @ ${num(x.target_kg)} kg · ${x.target_rir} RIR (${setTypeLabel(x.set_type)})`;
 if(!hist)return "Prima sesiune înregistrată pentru acest exercițiu.";
 const desc="Ultima sesiune · "+fmtDay(hist.day)+" · "+hist.s.map(s=>num(s.kg)+" kg × "+s.reps).join(" / ");
 return desc+(hist.s.length>=x.sets&&hist.s.every(s=>s.reps>=x.high&&s.rir>=2)?" · Dacă mișcarea rămâne confortabilă, poți încerca următorul increment mic.":"");
}

function rpDashboard(){
 const rp=S.rp;
 if(!rp){
  return panel("RP Hypertrophy Engine",`<p class="muted">Activează un mezociclu de 4–6 săptămâni cu progresie automată RIR (3 → 0 RIR + Deload), praguri MEV/MAV/MRV și autoreglare pe baza febrei musculare și pompării.</p><div class="actions" style="margin-top:12px">${btn("rp-new","Creează Mezociclu RP","Plus","primary")}</div>`,`<span class="pill">Autoreglare</span>`);
 }
 const rirPill=rp.is_deload?`<span class="pill warn">DELOAD · ${rp.target_rir} RIR</span>`:`<span class="pill">Săpt. ${rp.week}/${rp.total_weeks} · Țintă ${rp.target_rir} RIR</span>`;
 const bars=rp.muscles.map(m=>{
  const cur=rp.weekly_target_sets[m.muscle]||0;
  const pct=Math.min(100,Math.round((cur/Math.max(1,m.mrv))*100));
  const zone=cur<m.mev?"Sub MEV":cur<=m.mav?"Zona MAV":cur<=m.mrv?"Aproape MRV":"Peste MRV";
  return `<div class="macro"><div class="between"><span><b>${e(m.muscle)}</b> <span class="pill">${e(m.priority)}</span></span><small>${cur} serii (${zone} · MEV ${m.mev}/MRV ${m.mrv})</small></div><div class="metricbar"><i style="width:${pct}%"></i></div></div>`;
 }).join("");
 const daysHtml=rp.days.map(d=>`<div class="exercise"><div class="between"><div><h3>${e(d.title)} <span class="caption">(${dayNames[d.day_index]})</span></h3><span class="caption">${d.exercises.map(x=>`${x.name} (${x.target_sets}×${x.target_reps} @ ${x.target_kg}kg)`).join(" · ")}</span></div>${btn("rp-start","Pornește","Play","primary",String(d.day_index))}</div></div>`).join("");
 return panel(rp.title,`<div class="stack">${bars}</div><hr class="divider"><div class="stack tight">${daysHtml}</div><hr class="divider"><div class="actions">${btn("rp-feedback","Feedback Mușchi","SlidersHorizontal")}${btn("rp-advance","Avansează Săptămâna","FastForward")}${btn("rp-new","Mezociclu Nou","Plus","ghost")}</div>`,rirPill);
}

function history(w){return `<details><summary>${e(w.title)} · ${fmtDay(w.day)} · ${num(w.minutes)} min</summary>${w.sets.map(s=>rec(s.exercise,num(s.kg)+" kg × "+s.reps+" · RIR "+s.rir+(s.set_type&&s.set_type!=="straight"?" · "+setTypeLabel(s.set_type):"")+(s.substitute_for?" · în loc de "+s.substitute_for:"")+(s.pain?" · durere "+s.pain+"/10":"")+(s.limitation?" · "+s.limitation:""),ib("set-edit","Pencil","Editează seria",s.id))).join("")}${btn("work-delete","Șterge sesiunea","Trash2","ghost danger",w.id)}</details>`}

export function training(){
 const w=active(),programs=S.data.programs;
 const main=w?panel(w.title,`<div class="row caption">${ic("Clock3")}<span data-start="${e(w.started)}">${num(w.minutes)} min</span><span>· ${w.sets.length} serii înregistrate</span></div><div class="stack tight">${w.plan.map(x=>{
  const logged=w.sets.filter(s=>s.exercise===x.name);
  const doneBadge=logged.length>=x.sets?`<span class="pill">Complet (${logged.length}/${x.sets})</span>`:`<span class="caption">${logged.length}/${x.sets} serii</span>`;
  return `<div class="exercise"><div class="between"><div><h3>${e(x.name)} ${x.set_type&&x.set_type!=="straight"?`<span class="pill">${setTypeLabel(x.set_type)}</span>`:""}</h3><span class="caption">${x.sets} × ${x.low}–${x.high} · ${e(x.muscle)} ${doneBadge}</span></div><div class="row">${S.rp?ib("rp-fb-muscle","SlidersHorizontal","Feedback autoreglare "+x.muscle,x.muscle):""}${ib("set-add","CirclePlus","Adaugă serie pentru "+x.name,x.name)}</div></div><p class="caption">${e(guidance(x,w))}</p>${logged.map(s=>`<div class="setline"><span>${ic("Check")} ${num(s.kg)} kg × ${s.reps} · RIR ${s.rir}</span>${ib("set-edit","Pencil","Modifică seria",s.id)}</div>`).join("")}</div>`;
 }).join("")}${w.sets.filter(s=>!w.plan.some(x=>x.name===s.exercise)).map(s=>rec(s.exercise,num(s.kg)+" kg × "+s.reps,ib("set-edit","Pencil","Modifică seria",s.id))).join("")}</div><hr class="divider"><div class="actions">${btn("set-add","Exercițiu liber","Plus")}${S.rp?btn("rp-feedback","Feedback RP","SlidersHorizontal"):""}${btn("work-finish","Încheie sesiunea","Check","primary")}${ib("work-delete","Trash2","Șterge sesiunea activă",w.id)}</div>`,`<span class="pill">Sesiune activă</span>`)
 :rpDashboard();
 const prs=Object.entries(S.data.records);
 return head("Antrenament","RP Hypertrophy, autoreglare și progresie.",btn("rp-new","Mezociclu RP","Plus","primary")+" "+btn("program-new","Program clasic","Plus"))+`<div class="columns"><div class="stack">${main}${!w?panel("Programe clasice rapide",`<div class="stack tight">${programs.map(p=>quick("work-start",p.title,"Play",p.id)).join("")}${btn("work-start","Sesiune liberă","Plus","ghost")}</div>`):""}${panel("Istoricul sesiunilor",S.data.workouts.filter(w=>w.ended).map(history).join("")||empty("Sesiunile încheiate vor apărea aici."))}</div><div class="stack">${panel("Cronometru de pauză",`<div class="row"><strong class="timer" id="rest-display">00:00</strong>${btn("rest","60 s","","",60)}${btn("rest","90 s","","",90)}${btn("rest","120 s","","",120)}${ib("rest-stop","Square","Resetează cronometrul")}</div>`)}${panel("Programele mele",programs.map(p=>rec(p.title,p.split+" · "+p.days.map(d=>dayNames[d].slice(0,3)).join(", ")+" · "+p.exercises.length+" exerciții",ib("program-edit","Pencil","Editează programul",p.id)+ib("program-delete","Trash2","Șterge programul",p.id))).join("")||empty("Creează primul program."))}${panel("Recorduri personale",prs.length?prs.map(([n,s])=>rec(n,num(s.kg)+" kg × "+s.reps)).join(""):empty("Recordurile se calculează din seriile înregistrate."))}</div></div>`;
}

export const trainingActions={
 "rp-new":()=>mesoBuilderModal(),
 "rp-start":async dayIdx=>{if(!S.rp)return;await api("/rp/mesocycles/"+S.rp.mesocycle_id+"/start-session","POST",{day:S.day,mesocycle_id:S.rp.mesocycle_id,day_index:+dayIdx});await S.refresh();toast("Sesiune RP pornită!")},
 "rp-advance":async()=>{if(!S.rp)return;const r=await api("/rp/mesocycles/"+S.rp.mesocycle_id+"/advance-week","POST");await S.refresh();toast(r.active?`Ai avansat la Săptămâna ${r.current_week}!`:"Mezociclu finalizat!")},
 "rp-feedback":()=>feedbackModal(),
 "rp-fb-muscle":m=>feedbackModal(m),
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
