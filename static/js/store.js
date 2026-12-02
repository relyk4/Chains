// Relyk Chains: storage (LS, Store), autosave, conflict dialog, plan list, boot().
// Classic script, no modules. Top-level names are shared globals across static/js/*.js;
// load order is set in index.html.

// ===================================================================== storage
const LS={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
const Store={
 mode:'local',
 async init(){if(/^https?:$/.test(location.protocol)){try{const r=await fetch('api/health',{cache:'no-store'});if(r.ok){const j=await r.json();if(j.ok){this.mode='server';this.ver=j.version||''}}}catch(e){}}},
 user(){return (LS.get('planner.user')||'').trim()||'me'},
 async api(method,url,body,hdr){
  const r=await fetch(url,{method,headers:{'Content-Type':'application/json','X-User':encodeURIComponent(this.user()),...hdr},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
  let j={};try{j=await r.json()}catch(e){}
  if(!r.ok){const e=new Error(j.error||('HTTP '+r.status));e.status=r.status;e.body=j;throw e}
  return j;
 },
 lidx(){try{return JSON.parse(LS.get('planner.index')||'[]')}catch(e){return []}},
 lput(idx){LS.set('planner.index',JSON.stringify(idx))},
 async list(arch){
  if(this.mode==='server')return this.api('GET','api/plans'+(arch?'?archived=1':''));
  return this.lidx().filter(p=>!!p.archived===!!arch).sort((a,b)=>b.updated-a.updated);
 },
 async get(id){
  if(this.mode==='server')return this.api('GET','api/plans/'+encodeURIComponent(id));
  const p=this.lidx().find(p=>p.id===id);if(!p)throw new Error('Plan not found');
  let d=null;try{d=JSON.parse(LS.get('planner.plan.'+id))}catch(e){}
  return {...p,data:d||blank()};
 },
 async create(name,data,copyFrom){
  if(this.mode==='server')return this.api('POST','api/plans',{name,data,copy_from:copyFrom});
  let d=data;if(copyFrom){const src=await this.get(copyFrom);d=src.data;delete d.sample;name=name||('Copy of '+src.name)}
  d={...(d||blank()),title:name||(d&&d.title)||'Untitled plan'};
  const id='p'+nid(),now=Date.now()/1000,idx=this.lidx(),p={id,name:d.title,created:now,updated:now,updated_by:this.user(),rev:1,archived:false};
  // Straight to localStorage (not LS.set) so a full or private-mode store fails the save instead of reporting it saved.
  localStorage.setItem('planner.plan.'+id,JSON.stringify(d));idx.push(p);localStorage.setItem('planner.index',JSON.stringify(idx));return {...p,data:d};
 },
 async save(id,data,rev,force){
  if(this.mode==='server')return this.api('PUT','api/plans/'+encodeURIComponent(id),{data,base_rev:rev,force:!!force});
  const idx=this.lidx(),p=idx.find(p=>p.id===id);if(!p){const e=new Error('Plan not found');e.status=404;throw e}
  p.updated=Date.now()/1000;p.rev=(p.rev||0)+1;p.name=data.title;p.updated_by=this.user();
  localStorage.setItem('planner.plan.'+id,JSON.stringify(data));localStorage.setItem('planner.index',JSON.stringify(idx));return {rev:p.rev,updated:p.updated};
 },
 async patch(id,b){
  if(this.mode==='server')return this.api('PATCH','api/plans/'+encodeURIComponent(id),b);
  const idx=this.lidx(),p=idx.find(p=>p.id===id);if(p&&b.archived!==undefined)p.archived=!!b.archived;this.lput(idx);return p;
 },
 async exportAll(){
  if(this.mode==='server')return this.api('GET','api/export');
  const all=[];for(const p of [...this.lidx()])all.push(await this.get(p.id));return {exported:Date.now()/1000,plans:all};
 }
};
let cur=null,plans=[],archList=[],showArch=false,lastSaved='',saveT=0,histOpen=false,histTab='changes',view='map',relPage=null,gsel=null,gedit=null,lastVW=0;
// Autosave state. savingP: the save in flight, if any. conflicted: a 409 is waiting on the conflict dialog, so autosave
// holds until Keep mine (flush(true)) or Load theirs (openPlan). goneId: a plan the server says no longer exists.
let savingP=null,conflicted=false,goneId=null;
const tmFmt=ts=>{const d=new Date(ts*1000);return d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})};
const dtFmt=ts=>{const d=new Date(ts*1000);return d.toLocaleDateString([],{month:'short',day:'numeric'})+' '+tmFmt(ts)};
const ago=ts=>{const s=Date.now()/1000-ts;return s<60?'just now':s<3600?Math.floor(s/60)+'m ago':s<86400?Math.floor(s/3600)+'h ago':new Date(ts*1000).toLocaleDateString([],{month:'short',day:'numeric'})};
function setSave(t,cls,tip){const e=$('#save');e.textContent=t;e.title=tip||'';e.className='save'+(cls?' '+cls:'')}
function save(){
 if(!cur||conflicted||goneId===cur.id)return;const s=JSON.stringify(S);if(s===lastSaved)return;
 setSave('Unsaved changes','pend');clearTimeout(saveT);saveT=setTimeout(flush,900);
 const p=plans.find(p=>p.id===cur.id);if(p&&p.name!==S.title){p.name=S.title;renderPlans()}
}
// Resolves once S is saved (or the save failed): waits for a save already in flight, then saves what changed since.
async function flush(force){
 clearTimeout(saveT);
 while(savingP)await savingP;
 if(!cur||goneId===cur.id||(conflicted&&force!==true))return;
 const s=JSON.stringify(S);if(s===lastSaved&&force!==true)return;
 conflicted=false;savingP=saveNow(s,force===true);
 try{await savingP}finally{savingP=null}
}
async function saveNow(s,force){
 setSave('Saving…');const id=cur.id;let again=true;
 try{
  const r=await Store.save(id,JSON.parse(s),cur.rev,force),ts=r.updated||Date.now()/1000;
  const p=plans.find(p=>p.id===id);if(p){p.updated=ts;p.updated_by=Store.user()}
  if(cur&&cur.id===id){cur.rev=r.rev;cur.updated=ts;lastSaved=s;if(p)p.name=S.title;dlgClose($('#cfd'));
   // A save with nothing new gets back the time of the last real change, which may be another day.
   const when=new Date(ts*1000).toDateString()===new Date().toDateString()?tmFmt(ts):dtFmt(ts);
   setSave((Store.mode==='server'?'Saved ':'Saved in this browser ')+when,'ok');if(histOpen&&!r.unchanged)loadHist()}
  plans.sort((a,b)=>b.updated-a.updated);renderPlans();
 }catch(e){
  again=false;if(!cur||cur.id!==id)return;
  if(e.status===409){if(!conflicted){conflicted=true;conflict(e.body)}}
  else if(e.status===404){goneId=id;setSave('Not saved: this plan no longer exists','err');toast('This plan was deleted or is no longer on the server. Export it from the menu to keep your changes.')}
  else if(!e.status||e.status>=500){setSave('Not saved: '+(e.message||'cannot reach the server')+'. Retrying…','err');saveT=setTimeout(flush,5000)}
  else setSave('Not saved: '+e.message,'err');
 }finally{if(again&&cur&&JSON.stringify(S)!==lastSaved)save()}
}
window.addEventListener('beforeunload',e=>{if(cur&&JSON.stringify(S)!==lastSaved){flush();e.preventDefault();e.returnValue=''}});
function conflict(b){
 dlgOpen($('#cfd'),$('#cf-load'));
 $('#cft').textContent=`${b&&b.updated_by?b.updated_by:'Someone'} saved this plan${b&&b.updated?' at '+dtFmt(b.updated):''} after you opened it.`;
 setSave('Not saved: changed elsewhere','err');
}
async function openPlan(id){
 if(cur)await flush();
 let p;try{p=await Store.get(id)}catch(e){toast('Could not open that plan: '+e.message);return false}
 conflicted=false;S=norm(p.data)||blank();if(!S.title)S.title=p.name;
 cur={id:p.id,rev:p.rev,name:p.name,archived:p.archived};view=S.view||'map';fltLoad();rowsLoad();
 hist=[];sel=null;selRel=null;relPage=null;calOpen=false;focus=null;gsel=null;gedit=null;tlReset=true;
 lastSaved=JSON.stringify(S);LS.set('planner.last',p.id);syncOpen();
 setSave(p.updated?('Saved '+(new Date(p.updated*1000).toDateString()===new Date().toDateString()?tmFmt(p.updated):new Date(p.updated*1000).toLocaleDateString([],{month:'short',day:'numeric'}))):'','','Last saved '+(p.updated?dtFmt(p.updated):'')+(p.updated_by?' by '+p.updated_by:''));
 $('#app').classList.remove('railopen');render();renderPlans();if(histOpen)loadHist();
 return true;
}
async function refreshPlans(){
 try{plans=await Store.list(false);if(showArch)archList=await Store.list(true)}catch(e){}
 renderPlans();
}
function renderPlans(){
 const qv=$('#plan-q').value.trim().toLowerCase(),list=(showArch?archList:plans).filter(p=>!qv||String(p.name).toLowerCase().includes(qv));
 $('#plans').innerHTML=list.map(p=>railRow({tag:'div',on:cur&&p.id===cur.id,attrs:` data-plan="${esc(p.id)}" role="button" tabindex="0" title="${esc(p.name)}"`,dot:'pdot',name:esc(p.name)||'Untitled plan',trail:esc(ago(p.updated)),extra:showArch?`<button class="btn sm pa" data-unarch="${esc(p.id)}">Restore</button>`:''})).join('')||`<p class="pe">${showArch?'No archived plans.':qv?'No plans match.':'No plans yet.'}</p>`;
 $('#plans-h').textContent=showArch?'Archived plans':'Plans';$('#plans-n').textContent=(showArch?archList:plans).length;
 {const b=$('#show-arch'),l=showArch?'Back to plans':'Show archived plans';b.setAttribute('aria-pressed',showArch);b.setAttribute('aria-label',l);b.title=l}
 connSet();
 $('#hist-btn').disabled=false;
}
// Where plans are kept: one line in the account menu and in Settings (every .conn), plus Settings' longer note.
function connSet(){
 const sv=Store.mode==='server';
 for(const c of document.querySelectorAll('.conn')){c.classList.toggle('off',!sv);c.innerHTML=icn(sv?'server':'alert')+(sv?'Saved on the local server':'Saved in this browser only');c.title=sv?'Plans, versions and the change log are kept in planner.db':'Run server.py to keep plans on disk with versions and history'}
 $('#ap-store').textContent=sv?`In planner.db, with every version and the change log, on the server${Store.ver?' '+Store.ver:''} at ${location.host}.`:'No versions or history, and clearing the browser\'s data deletes them. Run server.py to keep plans on disk.';
}
async function newPlan(data,name){
 await flush();
 try{const p=await Store.create(name||data?.title||'Untitled plan',data||blank());plans.unshift(p);await openPlan(p.id);return p}catch(e){toast('Could not create the plan: '+e.message)}
}
async function boot(){
 await Store.init();
 if(!LS.get('planner.user')&&!LS.get('planner.namehint')&&Store.mode==='server')setTimeout(()=>{LS.set('planner.namehint','1');toast('Add your name at the foot of the sidebar so history shows who changed what.')},600);
 $('#me').value=LS.get('planner.user')||'';meBtn();
 // Seed only a list that loaded and is empty: a failed load must not add another sample plan to the server.
 let listed=true;try{plans=await Store.list(false)}catch(e){plans=[];listed=false;toast('Could not load the plan list: '+e.message)}
 if(listed&&!plans.length){
  let legacy=null;try{legacy=norm(JSON.parse(LS.get('depmap.v3')))}catch(e){}
  try{
   if(legacy&&!legacy.sample)await Store.create(legacy.title||'My plan',legacy);
   await Store.create('Sample plan',sample());
   plans=await Store.list(false);
  }catch(e){toast('Could not create the first plan: '+e.message)}
 }
 renderPlans();
 const last=LS.get('planner.last');
 if(plans.length)await openPlan((plans.find(p=>p.id===last)||plans[0]).id);
}
function download(name,text,type){
 // CSV gets a UTF-8 BOM so Excel reads non-ASCII names correctly.
 const body=/csv/.test(type||'')?'\ufeff'+text:text;
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type:type||'application/json'}));a.download=name;document.body.appendChild(a);a.click();
 setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
}
const fileSafe=s=>String(s||'plan').replace(/[^\w\- ]+/g,'').trim().replace(/\s+/g,'-').slice(0,60)||'plan';
