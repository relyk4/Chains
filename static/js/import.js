// Relyk Chains: CSV and .xlsx import.
// Classic script, no modules. Top-level names are shared globals across static/js/*.js;
// load order is set in index.html.

// ====================================================================== import
const IMP={rows:[],head:[],name:''};
const IFIELDS=[
 ['name','Name',true,['summary','task name','name','title','task','issue summary']],
 ['key','Ticket key',false,['issue key','key','ticket','ticket key','id']],
 ['iid','Issue id',false,['issue id']],
 ['type','Type (epic/story/task)',false,['issue type','type','level','work type']],
 ['parent','Parent (key or issue id)',false,['parent id','parent','parent key','parent link']],
 ['feature','Feature or epic it belongs to',false,['epic link','epic name','parent summary','feature','epic','custom field (epic link)']],
 ['objective','Objective',false,['objective','initiative','theme']],
 ['owner','Owner',false,['assignee','assigned to','owner','resource']],
 ['status','Status',false,['status','state']],
 ['cat','Status category',false,['status category']],
 ['startBy','Start by',false,['start date','start','planned start','target start','begin']],
 ['due','Due',false,['due date','due','finish','end date','target end','end']],
 ['startedOn','Started',false,['actual start','started','actual start date']],
 ['doneOn','Done',false,['resolved','resolution date','actual finish','completed','done date','actual end date']],
 ['deps','Depends on (keys or row numbers)',false,['predecessors','depends on','blocked by','inward issue link (blocks)','dependencies','dependency']],
 ['blocks','Blocks (issues this one blocks)',false,['outward issue link (blocks)']],
 ['rel','Release (Jira Fix Version)',false,['fix version/s','fix versions','fix version','release']],
 ['labels','Labels',false,['labels']],
 ['rid','Relyk Chains id',false,['relyk chains id']],
 ['notes','Notes',false,['description','notes','comments','comment']]];
// Jira repeats a column header once per value (links, versions, labels): every column with the mapped header is read.
const IMULTI=new Set(['deps','blocks','rel','labels']);
// The Jira download appends plan details below this line in each description; import drops them again.
const JMARK='-- Relyk Chains --';
function parseCSV(text){
 text=text.replace(/^﻿/,'');const first=text.split(/\r?\n/)[0]||'';
 const d=(first.split('\t').length>first.split(',').length)?'\t':(first.split(';').length>first.split(',').length)?';':',';
 // csv() prefixes formula-like cells with ' so spreadsheets show them as text; drop it again here.
 const rows=[];let row=[],f='',q=false;const cell=v=>/^'[=+\-@]/.test(v)?v.slice(1):v;
 for(let i=0;i<text.length;i++){const c=text[i];
  if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
  else if(c==='"'&&f==='')q=true;
  else if(c===d){row.push(cell(f));f=''}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell(f));rows.push(row);row=[];f=''}
  else f+=c}
 if(f!==''||row.length){row.push(cell(f));rows.push(row)}
 return rows.filter(r=>r.some(v=>String(v).trim()!==''));
}
const colIdx=s=>{let n=0;for(const ch of s.toUpperCase())n=n*26+(ch.charCodeAt(0)-64);return n-1};
async function readXlsx(buf){
 const u8=new Uint8Array(buf),dv=new DataView(buf);let e=u8.length-22;
 while(e>=0&&dv.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw new Error('This is not an .xlsx file.');
 const n=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const files={},td2=new TextDecoder();
 for(let i=0;i<n;i++){const meth=dv.getUint16(p+10,true),csz=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),el=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),lo=dv.getUint32(p+42,true);files[td2.decode(u8.subarray(p+46,p+46+nl))]={meth,csz,lo};p+=46+nl+el+cl}
 const read=async name=>{const f=files[name];if(!f)return null;const st=f.lo+30+dv.getUint16(f.lo+26,true)+dv.getUint16(f.lo+28,true),data=u8.slice(st,st+f.csz);
  if(f.meth===0)return td2.decode(data);if(typeof DecompressionStream==='undefined')throw new Error('This browser cannot open .xlsx files. Save the sheet as CSV instead.');
  return td2.decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())};
 const X=s=>new DOMParser().parseFromString(s,'application/xml');
 const wb=X(await read('xl/workbook.xml')),sh=wb.getElementsByTagName('sheet')[0];
 const rid=sh&&(sh.getAttribute('r:id')||[...sh.attributes].find(a=>a.localName==='id')?.value);
 let target='worksheets/sheet1.xml';const relx=await read('xl/_rels/workbook.xml.rels');
 if(relx)for(const r of X(relx).getElementsByTagName('Relationship'))if(r.getAttribute('Id')===rid)target=r.getAttribute('Target');
 const path=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');
 const ssx=await read('xl/sharedStrings.xml'),ss=ssx?[...X(ssx).getElementsByTagName('si')].map(si=>[...si.getElementsByTagName('t')].map(t=>t.textContent).join('')):[];
 const sx=X(await read(path)),rows=[];
 for(const r of sx.getElementsByTagName('row')){const row=[];
  for(const c of r.getElementsByTagName('c')){const col=colIdx((c.getAttribute('r')||'A').replace(/\d+/g,''));const t=c.getAttribute('t'),v=c.getElementsByTagName('v')[0]?.textContent??'';
   row[col]=t==='s'?(ss[+v]??''):t==='inlineStr'?[...c.getElementsByTagName('t')].map(x=>x.textContent).join(''):t==='b'?(v==='1'?'TRUE':'FALSE'):v}
  rows.push(Array.from(row,v=>v??''))}
 return rows.filter(r=>r.some(v=>String(v).trim()!==''));
}
function pdate(v){
 v=String(v??'').trim();if(!v)return '';
 if(/^\d{4}-\d{2}-\d{2}/.test(v))return v.slice(0,10);
 if(/^\d{4,5}(\.\d+)?$/.test(v)){const n=+v;if(n>20000&&n<80000)return iso(Math.floor(n)-25569)}
 // M/D/Y unless the first part can't be a month (then D/M/Y); impossible dates are skipped, not rolled over.
 let m=v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);if(m){let y=+m[3];if(y<100)y+=2000;const df=+m[1]>12,mo=df?+m[2]:+m[1],d=df?+m[1]:+m[2];
  if(mo<1||mo>12||d<1||d>new Date(Date.UTC(y,mo,0)).getUTCDate())return '';return iso(Math.round(Date.UTC(y,mo-1,d)/864e5))}
 m=v.match(/^(\d{1,2})[\/\- ]([A-Za-z]{3})[A-Za-z]*[\/\- ,]+(\d{2,4})/);if(m){const mi=MON.findIndex(x=>x.toLowerCase()===m[2].toLowerCase());let y=+m[3];if(y<100)y+=2000;if(mi>=0)return iso(Math.round(Date.UTC(y,mi,+m[1])/864e5))}
 const t=Date.parse(v);if(!isNaN(t)){const d=new Date(t);return iso(Math.round(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5))}
 return '';
}
function pstatus(s){s=String(s||'').toLowerCase();if(/done|closed|resolved|complete|released|finished|accepted/.test(s))return 'done';if(/progress|doing|review|active|testing|dev|started|implement/.test(s))return 'doing';if(/block|imped|hold/.test(s))return 'blocked';return 'todo'}
function guessMap(head){
 const lh=head.map(h=>String(h).trim().toLowerCase()),m={};
 for(const [f,,,alts] of IFIELDS){let i=-1;for(const a of alts){i=lh.indexOf(a);if(i>=0)break}if(i<0)for(const a of alts){i=lh.findIndex(h=>h.includes(a));if(i>=0)break}m[f]=i}
 if(m.name<0)m.name=0;return m;
}
function impRead(){const m={};for(const [f] of IFIELDS){const s=$('#im-'+f);m[f]=s?+s.value:-1}return m}
// src (optional) is {head, rows, m, objName} from code, as a live sync passes; without it, the import dialog's file and choices.
function buildImport(src){
 const m=src?src.m:impRead(),rows=src?src.rows:IMP.rows,head=src?src.head:IMP.head,objName=src?src.objName:($('#im-objname').value||'Imported work').trim();
 const cols=f=>m[f]<0?[]:IMULTI.has(f)?head.map((h,i)=>h===head[m[f]]?i:-1).filter(i=>i>=0):[m[f]];
 const vals=(r,f)=>cols(f).map(i=>String(r[i]??'').trim()).filter(Boolean);
 const val=(r,f)=>vals(r,f).join(IMULTI.has(f)?',':' ');
 // Rows by ticket key or Jira issue id, so Parent and link columns may name either.
 const rowBy={};rows.forEach((r,ri)=>{for(const f of ['key','iid']){const k=val(r,f).toLowerCase();if(k&&!(k in rowBy))rowBy[k]=ri}});
 const pr=rows.map(r=>{const p=val(r,'parent').toLowerCase();return p&&p in rowBy?rowBy[p]:-1});
 const ty=rows.map(r=>val(r,'type').toLowerCase()),lab=rows.map(r=>new Set(vals(r,'labels').flatMap(v=>v.toLowerCase().split(/[\s,]+/))));
 const epic=ri=>/^(epic|feature|capability)/.test(ty[ri]),up=new Set(rows.map((r,ri)=>epic(ri)?pr[ri]:-1));
 // Plan level per row: the parent of an epic is an objective, as are initiatives; Jira has no milestones or externals, so the Jira download labels them.
 const lvl=rows.map((r,ri)=>!val(r,'name')?'':lab[ri].has('relyk-milestone')?'ms':lab[ri].has('relyk-external')?'ext':/^(initiative|objective|theme)/.test(ty[ri])||up.has(ri)?'obj':epic(ri)?'feat':'task');
 const hasSt=m.status>=0||m.cat>=0;
 const st=r=>{const c=val(r,'cat').toLowerCase(),p=pstatus(val(r,'status'));if(!c||p==='blocked')return m.status>=0?p:'todo';return /done|complete/.test(c)?'done':/progress/.test(c)?'doing':'todo'};
 const notes=r=>{const v=val(r,'notes'),i=v.indexOf(JMARK);return (i<0?v:v.slice(0,i)).trim()};
 const rels=[],relBy={};let multiRel=0;
 const relOf=r=>{const vs=vals(r,'rel');if(!vs.length)return '';if(vs.length>1)multiRel++;const k=vs[0].toLowerCase();if(!relBy[k]){relBy[k]={id:nid(),name:vs[0],target:'',status:'planned',notes:''};rels.push(relBy[k])}return relBy[k].id};
 const items=[],objBy={},featBy={},rowItem=[];
 const keyed=(it,r)=>{it.key=val(r,'key');const id=val(r,'rid');if(id)it.rid=id;return it};
 // auto marks groups made up by the import (not rows), dropped when importing into a plan that already has all their items.
 const obj=name=>{const k=name.toLowerCase();if(!objBy[k]){const o=mk(nid(),'obj',null,name);o.auto=true;items.push(o);objBy[k]=o}return objBy[k]};
 const group=(k,o,name)=>{if(!featBy[k]){const f=mk(nid(),'feat',o.id,name);f.auto=true;items.push(f);featBy[k]=f}return featBy[k]};
 rows.forEach((r,ri)=>{if(lvl[ri]!=='obj')return;const o=keyed(obj(val(r,'name')),r);delete o.auto;o.owner=val(r,'owner');o.notes=notes(r);rowItem[ri]=o});
 rows.forEach((r,ri)=>{if(lvl[ri]!=='feat')return;const nm=val(r,'name'),po=rowItem[pr[ri]];
  const f=keyed(mk(nid(),'feat',(po?.type==='obj'?po:obj(val(r,'objective')||objName)).id,nm,{owner:val(r,'owner'),notes:notes(r),rel:relOf(r)}),r);items.push(f);rowItem[ri]=f;featBy[nm.toLowerCase()]=f});
 const featFor=(r,ri)=>{const p=rowItem[pr[ri]];
  if(p?.type==='feat')return p;if(p?.type==='task')return items.find(x=>x.id===p.parent);if(p?.type==='obj')return group('\n'+p.id,p,'Ungrouped');
  const fv=val(r,'feature'),fr=rowItem[rowBy[fv.toLowerCase()]];if(fr?.type==='feat')return fr;
  const fname=fv||'Ungrouped';return group(fname.toLowerCase(),obj(val(r,'objective')||objName),fname)};
 const task=(r,ri)=>{const t=keyed(mk(nid(),'task',featFor(r,ri).id,val(r,'name'),{owner:val(r,'owner'),status:hasSt?st(r):'todo',startBy:pdate(val(r,'startBy')),due:pdate(val(r,'due')),startedOn:pdate(val(r,'startedOn')),doneOn:pdate(val(r,'doneOn')),notes:notes(r),rel:relOf(r)}),r);items.push(t);rowItem[ri]=t};
 // Sub-tasks go after the tasks they belong to and join the same feature: the plan has three levels.
 let sub=0;
 rows.forEach((r,ri)=>{if(lvl[ri]==='task'&&lvl[pr[ri]]!=='task')task(r,ri)});
 rows.forEach((r,ri)=>{if(lvl[ri]==='task'&&!rowItem[ri]){sub++;task(r,ri)}});
 rows.forEach((r,ri)=>{const l=lvl[ri];if(l!=='ms'&&l!=='ext')return;const dn=hasSt&&st(r)==='done';
  const x=keyed(mk(nid(),l,null,val(r,'name'),{owner:val(r,'owner'),status:l==='ms'?(dn?'done':'todo'):(dn?'delivered':'pending'),due:pdate(val(r,'due')),notes:notes(r)}),r);items.push(x);rowItem[ri]=x});
 let nl=0,miss=0;
 // A new link "it waits on src" loops when src already (transitively) waits on it, or on a task under it if it is a feature.
 // A task also waits on what its feature waits on, as compute() does.
 const byId=Object.fromEntries(items.map(i=>[i.id,i]));
 const loops=(src,it)=>{const tg=new Set([it.id]);if(it.type==='feat')for(const t of items)if(t.parent===it.id)tg.add(t.id);
  const seen=new Set(),st=[src];while(st.length){const n=st.pop();if(!n||seen.has(n.id))continue;seen.add(n.id);if(tg.has(n.id))return true;
   for(const l of n.deps)st.push(byId[l.id]);const f=n.type==='task'&&byId[n.parent];if(f)for(const l of f.deps)st.push(byId[l.id])}
  return false};
 // A whole entry that is a key in the file wins, so GitHub and GitLab references (group/project#12) work too.
 const find=s=>{const w=s.trim().toLowerCase();if(w in rowBy)return {it:rowItem[rowBy[w]],ty:'FS'};const mm=s.match(/([A-Za-z][A-Za-z0-9_]*-\d+|^\d+)\s*(FS|SS|FF|SF)?/i);if(!mm)return null;const k=mm[1].toLowerCase(),ri=k in rowBy?rowBy[k]:/^\d+$/.test(k)?+k-1:-1;return {it:rowItem[ri],ty:(mm[2]||'FS').toUpperCase()}};
 const add=(to,from,type)=>{if(!to||!from||to===from||to.type==='obj'||!['task','ms','ext'].includes(from.type)){miss++;return}if(to.deps.some(d=>d.id===from.id))return;if(loops(from,to)){miss++;return}to.deps.push(link(from.id,type));nl++};
 const toks=(r,f)=>val(r,f).split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
 rows.forEach((r,ri)=>{const it=rowItem[ri];if(!it)return;
  for(const s of toks(r,'deps')){const h=find(s);if(h)add(it,h.it,h.ty);else miss++}
  // "Outward issue link (Blocks)" on this row names the issues this one blocks: each waits for it to finish.
  for(const s of toks(r,'blocks')){const h=find(s);if(h)add(h.it,it,'FS');else miss++}});
 const used=new Set(IFIELDS.flatMap(([f])=>cols(f))),skip=[...new Set(head.filter((h,i)=>h&&!used.has(i)))];
 const n=t=>items.filter(i=>i.type===t).length;
 return {items,rels,nl,miss,sub,multiRel,skip,hasSt,counts:{obj:n('obj'),feat:n('feat'),task:n('task'),ms:n('ms'),ext:n('ext')}};
}
// Pairs imported items with items already in plan P, so importing the same file again updates instead of duplicating:
// by Relyk Chains id (from the Jira download), then ticket key, then same type, parent and name when neither has a key.
function impMatch(P,b){
 const idm={},upd=[],used=new Set(),k=i=>String(i.key||'').trim().toLowerCase(),nm=i=>i.name.trim().toLowerCase();let add=[];
 for(const it of b.items){const p=it.parent?idm[it.parent]||it.parent:null,ok=e=>e.type===it.type&&!used.has(e.id);
  const e=(it.rid&&P.items.find(e=>ok(e)&&e.id===it.rid))||(k(it)&&P.items.find(e=>ok(e)&&k(e)===k(it)))||P.items.find(e=>ok(e)&&e.parent===p&&nm(e)===nm(it)&&!(k(e)&&k(it)));
  if(e){idm[it.id]=e.id;used.add(e.id);upd.push([e,it])}else add.push(it)}
 for(const t of ['feat','obj']){const has=new Set(add.map(i=>i.parent));add=add.filter(i=>!(i.auto&&i.type===t&&!has.has(i.id)))}
 return {idm,upd,add};
}
// Adds an import to plan P (inside mut() for the open plan). Matched items get the file's non-empty values and any new links; they are not moved.
function impApply(P,b){
 const x=impMatch(P,b),rm={};
 for(const r of b.rels){const e=P.releases.find(q=>q.name.trim().toLowerCase()===r.name.toLowerCase());if(e)rm[r.id]=e.id;else P.releases.push(r)}
 const id=v=>x.idm[v]||v,fix=it=>{if(it.parent)it.parent=id(it.parent);it.deps=it.deps.map(l=>({...l,id:id(l.id)}));if(it.rel)it.rel=rm[it.rel]||it.rel;delete it.auto;delete it.rid;return it};
 // Jira puts the Fix Version on every issue; a task whose feature already has that release just inherits it.
 const inh=(it,par)=>{if(it.type==='task'&&it.rel&&(P.items.find(i=>i.id===par)||x.add.find(i=>i.id===par))?.rel===it.rel)it.rel=''};
 for(const [e,it] of x.upd){fix(it);inh(it,e.parent);e.name=it.name;for(const f of ['owner','notes','due','startBy','startedOn','doneOn','key','rel'])if(it[f])e[f]=it[f];
  // A file only says whether an external is delivered, so a not-delivered row keeps its finer state (committed, at risk…).
  if(b.hasSt&&e.type!=='obj'&&e.type!=='feat'&&!(e.type==='ext'&&it.status==='pending'&&e.status!=='delivered'))e.status=it.status;
  for(const l of it.deps)if(l.id!==e.id&&!e.deps.some(d=>d.id===l.id))e.deps.push(l)}
 for(const it of x.add){fix(it);inh(it,it.parent)}
 P.items.push(...x.add);
 return x;
}
function impPreview(){
 if(!IMP.rows.length){$('#impgo').disabled=true;return}
 const b=buildImport(),c=b.counts,pl=(n,w)=>`${n} ${w}${n===1?'':'s'}`;
 let s=`Found ${pl(c.obj,'objective')}, ${pl(c.feat,'feature')}, ${pl(c.task,'task')}${c.ms?', '+pl(c.ms,'milestone'):''}${c.ext?', '+pl(c.ext,'external'):''}, ${pl(b.nl,'link')} and ${pl(b.rels.length,'release')}.`;
 if($('#im-dest')?.value==='cur'){const x=impMatch(S,b);s+=` ${x.upd.length} already in this plan will be updated; ${x.add.length} will be added.`}
 $('#impsum').textContent=s;
 const nt=[];
 if(b.sub)nt.push(`${pl(b.sub,'sub-task')} became ${b.sub===1?'a task':'tasks'} in the parent's feature: plans have three levels.`);
 if(b.miss)nt.push(`${b.miss} dependency ${b.miss===1?'entry names':'entries name'} no item in the file and will be skipped.`);
 if(b.multiRel)nt.push(`${pl(b.multiRel,'issue')} with more than one Fix Version will go in the first one: an item has one release.`);
 if(b.skip.length)nt.push(`Not imported, no matching plan field: ${b.skip.slice(0,8).join(', ')}${b.skip.length>8?` and ${b.skip.length-8} more`:''}.`);
 $('#impnote').innerHTML=nt.map(t=>`<li>${esc(t)}</li>`).join('');
 $('#impgo').disabled=!(c.task||c.feat);
}
function impShow(rows,name){
 if(rows.length<2){$('#impmsg').textContent='That file has no data rows.';return}
 IMP.head=rows[0].map(h=>String(h).trim());IMP.rows=rows.slice(1);IMP.name=name;
 const g=guessMap(IMP.head),opts=sel2=>`<option value="-1">Not in file</option>`+IMP.head.map((h,i)=>`<option value="${i}"${i===sel2?' selected':''}>${esc(h||'Column '+(i+1))}</option>`).join('');
 const ex=f=>{const i=g[f];if(i<0)return '';const v=IMP.rows.map(r=>r[i]).find(v=>String(v??'').trim());return esc(String(v??'').slice(0,60))};
 const lh=IMP.head.map(h=>h.toLowerCase()),jira=lh.includes('issue type')&&(lh.includes('issue key')||lh.includes('issue id'));
 $('#impmap').innerHTML=`<p class="hint">${IMP.rows.length} rows in ${esc(name)}.${jira?' This looks like a Jira export: epics become features, the issues above them objectives, and other issues tasks.':''} Check that each plan field reads from the right column.</p>
 <div class="imt">${IFIELDS.map(([f,l,req])=>`<label for="im-${f}">${l}${req?' *':''}</label><select id="im-${f}" data-imf="${f}">${opts(g[f])}</select><span class="muted imex" id="ix-${f}">${ex(f)}</span>`).join('')}</div>
 <div class="two" style="margin-top:var(--s4)"><label class="field">Objective for rows that do not name one<input id="im-objname" value="${esc(name.replace(/\.[^.]+$/,''))}"></label><label class="field">Import into<select id="im-dest"><option value="new">A new plan</option>${cur?`<option value="cur">This plan (${esc(S.title)})</option>`:''}</select></label></div>
 <p id="impsum" class="dsay"></p><ul id="impnote" class="hint"></ul>`;
 impPreview();
}
async function impFile(f){
 $('#impmsg').textContent='Reading '+f.name+'…';
 try{if(/\.json$/i.test(f.name)){await impJson(JSON.parse(await f.text()));return}
  let rows;if(/\.xlsx$/i.test(f.name))rows=await readXlsx(await f.arrayBuffer());else rows=parseCSV(await f.text());$('#impmsg').textContent='';impShow(rows,f.name)}
 catch(e){$('#impmsg').textContent='Could not read that file: '+e.message}
}
// A plan file or a full backup, chosen as a file or pasted: it opens as new plans, never into the open one.
async function impJson(j){
 if(Array.isArray(j.plans)){dlgClose($('#impd'));let n=0;for(const p of j.plans){const d=norm(p.data||p);if(d){delete d.sample;await Store.create(p.name||d.title,d);n++}}plans=await Store.list(false);renderPlans();toast(`Restored ${n} ${n===1?'plan':'plans'} from the backup.`);return}
 const d=norm(j);if(!d)throw new Error('it is not a plan file from Relyk Chains');dlgClose($('#impd'));delete d.sample;await newPlan(d,d.title);toast('Plan file imported as a new plan.');
}
function openImport(){IMP.rows=[];IMP.head=[];$('#impmap').innerHTML='';$('#impf').value='';$('#impx').value='';$('#impmsg').textContent='';$('#impgo').disabled=true;dlgOpen($('#impd'),$('#impf'))}
$('#impf').addEventListener('change',e=>{const f=e.target.files[0];if(f)impFile(f)});
$('#impparse').onclick=async()=>{const t=$('#impx').value.trim();if(!t){$('#impmsg').textContent='Paste CSV text or a plan file first.';return}
 if(t[0]==='{'){try{await impJson(JSON.parse(t))}catch(e){$('#impmsg').textContent='Could not read that plan file: '+e.message}return}
 impShow(parseCSV(t),'pasted text')};
$('#impmap').addEventListener('change',e=>{const f=e.target.dataset.imf;if(f){const i=+e.target.value;const v=i<0?'':IMP.rows.map(r=>r[i]).find(v=>String(v??'').trim());$('#ix-'+f).textContent=String(v??'').slice(0,60)}impPreview()});
$('#impmap').addEventListener('input',e=>{if(e.target.id==='im-objname')impPreview()});
$('#impclose').onclick=()=>dlgClose($('#impd'));
$('#impd').addEventListener('click',e=>{if(e.target.id==='impd')dlgClose($('#impd'))});
$('#impgo').onclick=async()=>{
 const b=buildImport(),dest=$('#im-dest').value;dlgClose($('#impd'));
 if(dest==='cur'){let x;mut(()=>{x=impApply(S,b)});toast(`Imported into this plan: ${x.add.length} added, ${x.upd.length} updated.`)}
 else{const d=blank();d.items=[];impApply(d,b);d.title=IMP.name.replace(/\.[^.]+$/,'')||'Imported plan';await newPlan(d,d.title);toast(`Imported ${b.counts.task} tasks into a new plan.`)}
};
