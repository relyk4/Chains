// Relyk Chains: map (renderBoard), link routing, timeline, drawer editor, render()/soft(),
// actions, drag, and the views switch (renderView, renderGantt).
// Classic script, no modules. Top-level names are shared globals across static/js/*.js;
// load order is set in index.html.

function poly(p){
 const pts=p.filter((q,i)=>i===0||Math.abs(q[0]-p[i-1][0])+Math.abs(q[1]-p[i-1][1])>.5);
 let d=`M${pts[0][0]},${pts[0][1]}`;
 for(let i=1;i<pts.length-1;i++){const [x0,y0]=pts[i-1],[x1,y1]=pts[i],[x2,y2]=pts[i+1],l1=Math.hypot(x1-x0,y1-y0),l2=Math.hypot(x2-x1,y2-y1),r=Math.min(5,l1/2,l2/2);
  d+=`L${x1-(x1-x0)/l1*r},${y1-(y1-y0)/l1*r}Q${x1},${y1} ${x1+(x2-x1)/l2*r},${y1+(y2-y1)/l2*r}`}
 const L=pts[pts.length-1];return [d+`L${L[0]},${L[1]}`,pts];
}
// Corner points of a link's line from port a to port b (p), with what each segment is (ks) and how far
// it may be nudged by hand (#36). Pieces: s and e, the stubs leaving and entering a bar (they stay within
// the bar's height, a.sl/b.sl around its centre c); x, the channel between them; a and b, a detour's channels
// beside the item it leaves or enters (out to M from it, or across the free room beside it, m, when wider: #53);
// y, the detour itself (between the two items' rows); '' is fixed. ln holds each piece's lane (#40), how far its
// automatic place moves off the default: x, a and b away from the bar they sit beside, y down (or up when negative).
// lim[k] is [automatic place, lowest, highest]. nz holds the nudges in drawn pixels; a nudged piece moves off its
// automatic place and stops at its limits. With no nudges the route is the automatic one.
function route(a,b,ln,RH,nz={},M=0){
 const st=9,dir=b.c>a.c?1:-1,lim={},out1=p=>Math.max(M,(p?.m||0)-2*st);
 const nv=(k,v,lo,hi)=>{const L=lim[k]=[v,Math.min(lo,v),Math.max(hi,v)];return nz[k]?Math.max(L[1],Math.min(L[2],v+nz[k])):v};
 const out=(p,ks)=>({p,ks,lim});
 const ycv=()=>{const e1=a.c+dir*((a.v?a.vd:a.hh)+3),e2=b.c-dir*((b.v?b.vd:b.hh)+3);return nv('y',b.c-dir*RH/2+(ln.y||0),Math.min(e1,e2),Math.max(e1,e2))};
 const ch=(k,p,d)=>{const e=p.x,M2=out1(p);return nv(k,e+d*(st+(ln[k]||0)),Math.min(e+d*st,e+d*(st+M2)),Math.max(e+d*st,e+d*(st+M2)))};
 if(a.v&&b.v){const sy=a.y+dir*a.vd,ty=b.y-dir*b.vd;if(Math.abs(a.x-b.x)<1)return out([[a.x,sy],[b.x,ty]],['']);const yc=ycv();return out([[a.x,sy],[a.x,yc],[b.x,yc],[b.x,ty]],['','y',''])}
 const ay=a.v?a.y:nv('s',a.y,a.c-a.sl,a.c+a.sl),by=b.v?b.y:nv('e',b.y,b.c-b.sl,b.c+b.sl);
 if(a.v){const sy=a.y+dir*a.vd;if((b.x-a.x)*b.d>=st)return out([[a.x,sy],[a.x,by],[b.x,by]],['','e']);const yc=ycv(),bx=ch('b',b,-b.d);return out([[a.x,sy],[a.x,yc],[bx,yc],[bx,by],[b.x,by]],['','y','b','e'])}
 if(b.v){const ty=b.y-dir*b.vd;if((b.x-a.x)*a.d>=st)return out([[a.x,ay],[b.x,ay],[b.x,ty]],['s','']);const ax=ch('a',a,a.d),yc=ycv();return out([[a.x,ay],[ax,ay],[ax,yc],[b.x,yc],[b.x,ty]],['s','a','y',''])}
 // pl and ph: the ends setting the channel's lower and upper limits.
 let lo=-1e9,hi=1e9,pl=null,ph=null;
 if(a.d>0){lo=a.x+st;pl=a}else{hi=a.x-st;ph=a}
 if(b.d>0){if(b.x-st<hi){hi=b.x-st;ph=b}}else if(b.x+st>lo){lo=b.x+st;pl=b}
 // A channel open on one side (both ends leave and enter on the same side) may move out to M from the nearer end,
 // or across the free room beside it.
 if(lo<=hi){const o=ln.x||0,x=nv('x',Math.max(lo,Math.min(hi,b.d>0?hi-o:lo+o)),lo>-1e9?lo:hi-out1(ph),hi<1e9?hi:lo+out1(pl));return out([[a.x,ay],[x,ay],[x,by],[b.x,by]],['s','x','e'])}
 const ax=ch('a',a,a.d),bx=ch('b',b,-b.d),yc=ycv();
 return out([[a.x,ay],[ax,ay],[ax,yc],[bx,yc],[bx,by],[b.x,by]],['s','a','y','b','e']);
}
// Ends and lanes (#40), worked out for all of renderBoard()'s automatic routes (rts: {a, b} ports, ln lanes) before
// any is drawn. fanOut() gives each line on the same edge of the same bar (or a collapsed row's) its own point on it:
// lines whose other end is higher take the upper points, then by the other end's x. The points spread evenly within
// sl of the centre, at least an arrowhead (9px) apart; on a bar too short for that they squeeze evenly, in order.
// On a milestone or external, the lines into its top (or bottom) sit an arrowhead apart: those coming from the left
// on the left, nearest row outermost, so they don't cross, then those from the right the same way round.
// A lone line keeps the centre.
function fanOut(rts,zf,D){
 const ends={};
 for(const t of rts)for(const [e,o] of [[t.a,t.b],[t.b,t.a]])(ends[e.row+':'+Math.round(e.x)+(e.v?(o.c>e.c?'v':'^'):'')]??=[]).push([e,o]);
 const vk=(e,o)=>{const s=o.x<e.x-.5?0:o.x>e.x+.5?2:1,d=Math.abs(o.row-e.row);return [s,s===0?d:s===2?-d:0]};
 for(const g of Object.values(ends)){
  const n=g.length,e0=g[0][0];if(n<2)continue;
  g.sort(([e,p],[f,q])=>{if(!e0.v)return p.row-q.row||p.x-q.x;const a=vk(e,p),b=vk(f,q);return a[0]-b[0]||a[1]-b[1]||p.x-q.x});
  const h=e0.v?(e0.ms?10.6:9)*zf-1:e0.hh-3,sp=Math.min(e0.v?9:Math.max(9,2*Math.min(e0.sl,e0.hh-5)/(n-1)),2*h/(n-1));
  // A diamond narrows away from its tip, so a line off its middle stops that much nearer its centre.
  g.forEach(([e],i)=>{const o=(i-(n-1)/2)*sp;if(!e.v)e.y+=o;else{e.x+=o;if(e.ms)e.vd=D-Math.abs(o)}});
 }
}
// laneOut() then moves pieces that would run along another line onto their own lane, sp apart: a channel (x, a, b)
// away from the bar it sits beside, inside the free space between steps it runs in (gx), and a detour (y) down or
// up, inside the gap between rows (gy), both within route()'s limits. Where the free space is wider than the usual
// gap between bars (gx's third value, the extra width, when task boxes have a fixed width: #53), the channels in it
// space their lanes further apart, sharing out the extra width, so a wider step spreads its lines further.
// Longest pieces go first, each to the lane beside the fewest other lines, then crossing the fewest, then nearest
// its automatic place. Last, two pieces near each other swap lanes when that makes fewer crossings. go(t) re-routes t into t.R.
function laneOut(rts,go,sp,gx,gy){
 const isL=k=>!!k&&'xaby'.includes(k),seg=(t,k)=>{const j=t.R.ks.indexOf(k);return [t.R.p[j],t.R.p[j+1]]};
 const span=(a,b,i)=>[Math.min(a[i],b[i]),Math.max(a[i],b[i])];
 const re=t=>{go(t);const xs=t.R.p.map(p=>p[0]),ys=t.R.p.map(p=>p[1]);t.bb=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
 // Pieces of other lines running alongside t's piece k (closer than a lane, overlapping it), counting only fixed and placed ones.
 const near=(t,k)=>{const [p,q]=seg(t,k),i=k==='y'?1:0,[lo,hi]=span(p,q,1-i);let n=0;
  for(const u of rts)if(u!==t)u.R.ks.forEach((kk,j)=>{if(isL(kk)&&!u.set.has(kk))return;const a=u.R.p[j],b=u.R.p[j+1];if(Math.abs(a[i]-b[i])>.5||Math.abs(a[i]-p[i])>=sp*.8)return;const [l2,h2]=span(a,b,1-i);if(h2>l2&&l2<hi+1&&lo<h2+1)n++});
  return n};
 const cross=t=>{let n=0;const [x0,y0,x1,y1]=t.bb;for(const u of rts){const B=u.bb;if(u!==t&&B[0]<=x1&&x0<=B[2]&&B[1]<=y1&&y0<=B[3])n+=xings(t.R.p,u.R.p)}return n};
 for(const t of rts){t.set=new Set();re(t)}
 // A run's place is v0+d*ln for a channel (d: the way away from its bar) and v0+ln for a detour.
 const runs=rts.flatMap(t=>t.R.ks.filter(isL).map(k=>{const [p,q]=seg(t,k),[v0,L,H]=t.R.lim[k],v=k!=='y',[g0,g1,gw=0]=(v?gx:gy)(v0);
  return {t,k,v,v0,g0,gw,d:k==='x'?(t.b.d>0?-1:1):k==='a'?t.a.d:k==='b'?-t.b.d:1,len:Math.abs(p[0]-q[0])+Math.abs(p[1]-q[1]),lo:Math.max(L,g0)-.5,hi:Math.min(H,g1)+.5}}));
 const ng={};for(const r of runs)if(r.v)ng[r.g0]=(ng[r.g0]||0)+1;
 for(const r of runs)r.sp=sp+(r.v&&r.gw>.5?r.gw/(ng[r.g0]+1):0);
 const at=r=>r.v0+r.d*(r.t.ln[r.k]||0),ok=(r,x)=>x>=r.lo&&x<=r.hi;
 runs.sort((r,s)=>s.len-r.len);
 for(const r of runs){
  let best=null;
  for(let i=0,j=0;i<12;i++){const o=r.v?i*r.sp:(i%2?1:-1)*Math.ceil(i/2)*sp;if(!ok(r,r.v0+r.d*o))continue;r.t.ln[r.k]=o;re(r.t);const s=near(r.t,r.k)*1e3+cross(r.t)*10+j++;if(!best||s<best[0])best=[s,o]}
  r.t.ln[r.k]=best?best[1]:0;re(r.t);r.t.set.add(r.k);
 }
 for(let pass=0;pass<2;pass++)for(const r of runs)for(const s of runs){
  if(r.t===s.t||r.v!==s.v)continue;const pr=at(r),ps=at(s),i=r.v?1:0,[a0,a1]=span(...seg(r.t,r.k),i),[b0,b1]=span(...seg(s.t,s.k),i);
  if(Math.abs(pr-ps)<.5||Math.abs(pr-ps)>3*Math.max(r.sp,s.sp)||a1<b0||b1<a0||!ok(r,ps)||!ok(s,pr))continue;
  const n0=near(r.t,r.k)+near(s.t,s.k),c0=cross(r.t)+cross(s.t),o0=[r.t.ln[r.k],s.t.ln[s.k]];
  r.t.ln[r.k]=(ps-r.v0)/r.d;s.t.ln[s.k]=(pr-s.v0)/s.d;re(r.t);re(s.t);
  if(near(r.t,r.k)+near(s.t,s.k)>n0||cross(r.t)+cross(s.t)>=c0){[r.t.ln[r.k],s.t.ln[s.k]]=o0;re(r.t);re(s.t)}
 }
}
// How often two right-angled lines cross (touching ends don't count).
function xings(p,q){
 let n=0;
 for(let i=1;i<p.length;i++)for(let j=1;j<q.length;j++){
  const a=p[i-1],b=p[i],c=q[j-1],d=q[j],ah=Math.abs(a[1]-b[1])<.5;if(ah===(Math.abs(c[1]-d[1])<.5))continue;
  const [h0,h1,v0,v1]=ah?[a,b,c,d]:[c,d,a,b],x=v0[0],y=h0[1];
  if(x>Math.min(h0[0],h1[0])&&x<Math.max(h0[0],h1[0])&&y>Math.min(v0[1],v1[1])&&y<Math.max(v0[1],v1[1]))n++;
 }
 return n;
}
// Where a link's tag goes on its line (pts): the middle of a long level piece, else a row's centre on an upright one,
// preferring rows where it doesn't cover a bar (free). hit(x,y) scores what a tag there would cover (other tags,
// arrowheads, line starts; 0 for nothing). A level piece first tries further along itself and an upright one slides
// along itself to the nearest clear place; the line's clearest place wins, then the usual preferences.
function tagAt(pts,w,RH,kinds,free,hit){
 let best=pts[0],bs=-Infinity;
 for(let i=0;i<pts.length-1;i++){
  const [x0,y0]=pts[i],[x1,y1]=pts[i+1],h=Math.abs(y1-y0)<.5,len=Math.abs(x1-x0)+Math.abs(y1-y0);
  let s,pt=[(x0+x1)/2,(y0+y1)/2],hv=hit(...pt);
  const clearer=p=>{const v=hit(...p);if(v<hv){hv=v;pt=p}};
  if(h){s=len>=w+18?len+1e4:len*.3;if(len>=w+18){const a=Math.min(x0,x1)+w/2+9,b=Math.max(x0,x1)-w/2-9;for(const t of [.3,.7,.15,.85])if(hv)clearer([a+(b-a)*t,y0])}}
  else{const lo=Math.min(y0,y1)+11,hi=Math.max(y0,y1)-11,mid=(y0+y1)/2;let c=null;
   let cr=9;for(let r=0;r<kinds.length;r++){const cy=r*RH+RH/2;if(cy<lo||cy>hi)continue;const rk=(free(r,x0,w)?0:kinds[r]==='obj'||kinds[r]==='feat'?2:1)+(hit(x0,cy)?3:0);if(c===null||rk<cr||(rk===cr&&Math.abs(cy-mid)<Math.abs(c-mid))){c=cy;cr=rk}}
   s=c===null?len*.2:len-cr*20;if(c!==null){pt=[x0,c];hv=hit(...pt)}
   const y0p=pt[1];for(let d=2;hv&&d<=hi-lo;d+=2)for(const y of [y0p-d,y0p+d])if(y>=lo&&y<=hi)clearer([x0,y])}
  s-=2e4*hv;
  if(s>bs){bs=s;best=pt}
 }
 return best;
}

// The plan summary above the views (#47): progress on the left, then only the problems that need attention.
// Each segment, chip and the externals count sets `focus` by data-focus, which focusSet() turns into the highlight.
let smryOpen=false;
function renderStats(){
 const c={};C.order.forEach(t=>{c[C.eff[t.id]]=(c[C.eff[t.id]]||0)+1});
 const down=C.order.filter(t=>held(t.id)&&C.eff[t.id]!=='blocked').length,mr=C.mss.filter(m=>C.done(m.id)).length;
 const all=[...C.mss,...C.exts,...C.order,...C.feats].flatMap(n=>C.own(n)),bl=all.filter(l=>l.st==='blocked').length,nw=Object.keys(C.warn).length;
 const dfl=[...C.mss,...C.exts,...C.order].map(n=>C.df[n.id]||{}),nl=dfl.filter(f=>f.ls||f.od).length,no=dfl.filter(f=>f.od).length,nr=dfl.filter(f=>f.rk).length;
 const lh=[...C.mss,...C.exts,...C.order].filter(n=>lateHeld(n.id)&&!C.df[n.id]?.od&&!C.df[n.id]?.ls).length;
 const xd=C.exts.filter(x=>C.done(x.id)).length,xo=C.exts.filter(x=>!C.done(x.id)),xbad=xo.some(x=>C.df[x.id]?.od||C.df[x.id]?.rk);
 const n=C.order.length,nd=c.done||0,pct=n?Math.min(nd<n?99:100,Math.round(nd/n*100)):0,pr=k=>`data-focus="${k}" aria-pressed="${focus===k}"`;
 const segs=[['done','done'],['doing','in progress'],['ready','ready now'],['waiting','waiting'],['blocked','blocked']].filter(([k])=>c[k]);
 const bar=n?`<div class="pb" role="group" aria-label="Tasks by status. Click a part to highlight those tasks">${segs.map(([k,l])=>`<button class="pbs ${k}" style="flex-grow:${c[k]}" ${pr(k)} ${tipA(`${c[k]} ${l}`)}></button>`).join('')}</div>`:'';
 const meta=[C.mss.length?`${mr} of ${C.mss.length} milestones`:'',C.exts.length?`<button class="pmx" ${pr('ext')} title="Highlight the external items not yet delivered and the work that waits on them">${xd} of ${C.exts.length} externals delivered</button>`:''].filter(Boolean).join(' · ');
 const chip=(k,cls,html,tip)=>`<button class="chip alert ${cls}" ${pr(k)} title="${tip}. Click to highlight them"><span>${html}</span></button>`,s=(v,one,many)=>v===1?one:many;
 const chips=[
  c.blocked||down?chip('blocked','a-red',`<b>${c.blocked||0}</b> blocked${down?` · ${down} held up`:''}`,'Blocked tasks and the tasks held up behind them'):'',
  nl||lh?chip('late','a-late',`<b>${nl}</b> late${no?` · ${no} overdue`:''}${lh?` · ${lh} held up`:''}`,'Late or overdue items and the ones held up by overdue work'):'',
  nr?chip('risk','a-risk',`<b>${nr}</b> at risk`,'Items at risk of missing their date'):'',
  nw?chip('warn','a-red',`<b>${nw}</b> ${s(nw,'link conflict','link conflicts')}`,'Tasks whose status breaks a link: started or finished before what they wait on'):'',
  bl?chip('bklink','a-red',`<b>${bl}</b> blocked ${s(bl,'link','links')}`,`${bl} of ${all.length} links are marked blocked`):'',
  xbad?chip('ext','a-late',`<b>${xo.length}</b> ${s(xo.length,'external','externals')} not delivered`,'External items not yet delivered, some overdue or at risk, and the work that waits on them'):''
 ].filter(Boolean);
 // The status date sits in the header next to Last saved; phones hide that, so the summary carries its own copy there.
 const asTx=`As of ${fd(C.T)}${S.cal.asof?' (set)':''}`,asTip=(S.cal.asof?'Status date, set in Plan settings':'Status date: today')+'. Late, overdue and at-risk are worked out as of this date. Click to change it';
 const tal=$('#tal');tal.classList.toggle('open',smryOpen);
 tal.innerHTML=`<div class="tpg">${bar}<span class="ptx">${n?`<b>${nd} of ${n}</b> ${s(n,'task','tasks')} done · ${pct}%`:'No tasks yet'}</span>${meta?`<span class="pmeta"><span>${meta}</span></span>`:''}<button class="pmx asof" data-cal="0" title="${asTip}">${asTx}</button></div>`+
  (chips.length?`<button class="chip amore" aria-expanded="${smryOpen}" aria-controls="att">${chips.length} need attention ${icn('chev-down')}</button>`:'')+
  `<div class="att${chips.length?' has':''}" id="att" role="group" aria-label="Needs attention">${chips.join('')||`<span class="aok">${icn('check')}Nothing blocked or late</span>`}</div>`;
 const ab=$('#asof-btn');ab.innerHTML=icn('calendar')+asTx;ab.title=asTip;
 $('#undo').disabled=!hist.length;
 $('#note').hidden=!S.sample||!!(cur&&LS.get('planner.notex.'+cur.id));
 for(const [s,on] of [['#crit',critOn],['#tags',tagsOn]])$(s).setAttribute('aria-checked',on);
 if(document.activeElement!==ttl)ttl.value=S.title;
 renderFlt();
}
// Feature colours (docs/DESIGN.md, Colour): one lightness and chroma, the same hue families in the same places. Plans
// store the literal hex, so PAL0, the palette before the retune (decision 35), shows as the swatch in its place.
const PAL=['#3673cb','#038586','#725abd','#b64466','#cd9130','#3b874a','#708c34','#93499e','#4391b1','#535c66'],PAL0=['#2f6fdb','#0c8599','#7048e8','#c2255c','#f59f00','#2b8a3e','#5c940d','#9c36b5','#1098ad','#495057'],palNow=c=>{const i=PAL0.indexOf(c);return i<0?c:PAL[i]},okc=v=>/^#[0-9a-fA-F]{6}$/.test(String(v??''))?String(v):'';
const fcol=n=>{const f=n.type==='feat'?n:n.type==='obj'?null:map[n.parent]?.type==='feat'?map[n.parent]:null;return f&&palNow(okc(f.color))};
const fcs=n=>{const c=fcol(n);return c?`<i class="fcs ${n.type}" style="background:${c}"></i>`:''};
const featsOf=o=>(kids[o.id]||[]).filter(f=>f.type==='feat');
const featDone=f=>{const ts=tasksUnder(f);return ts.length>0&&ts.every(t=>t.status==='done')};
const featLate=f=>tasksUnder(f).some(t=>C.df[t.id]?.od||C.df[t.id]?.ls);
const featRisk=f=>!featLate(f)&&tasksUnder(f).some(t=>C.df[t.id]?.rk);
const objCount=o=>{const fs=featsOf(o);return {n:fs.length,d:fs.filter(featDone).length,fs}};
// Left padding of a Work breakdown row at outline level lvl. The first 14px hold the reorder grip.
const rowPad=(lvl,W,zf)=>(14+lvl*(W<600?10:18))*zf;
// A collapsible section row in the Work breakdown (Milestones, External dependencies, Releases): tog is its TOGK key.
const secRow=(tog,cls,open,name,meta,style,extra='',attrs='')=>`<div class="lr ${cls}" data-tog="${tog}" role="button" tabindex="0" aria-expanded="${open}"${attrs} style="${style}"><span class="car" aria-hidden="true">${icn(open?'chev-down':'chev-right')}</span><span class="nm">${name}</span><span class="ow">${meta}</span>${extra}</div>`;
// A row's accessible name: kind, ID, name and state, which the map and Gantt otherwise show only by colour and shape.
const rowLbl=n=>{const ts=n.type==='obj'||n.type==='feat'?tasksUnder(n):null,f=C.df[n.id]||{};return esc(`${KIND[n.type]} ${C.lbl[n.id]} ${n.name||'Untitled'}: ${ts?`${ts.filter(t=>t.status==='done').length} of ${ts.length} tasks done`:LBL[C.eff[n.id]]}${f.od?`, overdue ${days(f.od)}`:f.ls?`, late start ${days(f.ls)}`:''}${f.rk&&!f.od?', at risk':''}${!ts&&held(n.id)?', held up by blocked work':''}`)};
// The status glyph of a task (dot), milestone (diamond) or external item (square), '' for objectives and features: one
// per-kind hook for every item row. rich (the map's Work breakdown) adds the held-up marks and a tooltip.
const GLYPH={task:'dot',ms:'dia',ext:'xq'};
const kindGlyph=(n,rich)=>{const g=GLYPH[n.type],ef=C.eff[n.id];if(!g)return '';if(!rich)return `<span class="${g} ${ef}"></span>`;const lh=n.type==='task'&&lateHeld(n.id);return `<span class="${g} ${ef}${lh?' lchain':''}${n.type!=='ext'&&held(n.id)?' chain':''}" title="${LBL[ef]}${lh?', held up by overdue work':''}"></span>`};
function tlDates(n){
 if(n.type==='task')return [n.startBy,n.startedOn,n.due,n.doneOn].map(dn).filter(v=>v!==null);
 if(n.type==='ms')return [dn(n.due)].filter(v=>v!==null);
 if(n.type==='ext')return [n.due,n.doneOn].map(dn).filter(v=>v!==null);
 if(n.type==='feat'||n.type==='obj')return tasksUnder(n).flatMap(tlDates);
 return [];
}
// flat: the map's Priority rows (#73), where every label sits at the left edge.
function renderTimeline(rows,W,LW,full,flat){
 const tl=S.tl,z=ZO[tl.zoom],T=C.T;
 const list=rows.filter(r=>r.type!=='msh'&&r.type!=='exth'&&r.type!=='nph'&&(!tl.only||tlDates(r).length));
 const all=[...list.flatMap(tlDates),...S.releases.map(r=>dn(r.due)).filter(v=>v!==null),T];
 // ±10 years around the status date: one stray date (year 0002, 9999) would otherwise build millions of cells.
 const lo0=Math.max(T-3653,Math.min(...all)),hi0=Math.min(T+3653,Math.max(...all));
 const mY=n=>{const d=dObj(n);return MON[d.getUTCMonth()]+' '+d.getUTCFullYear()};
 const rangeTxt=list.length?`${mY(lo0)} to ${mY(hi0)}`:'No dates yet';
 const open=full||tl.open;
 const head=`<div class="tlh">${full?'':`<button class="car" data-tl="toggle" aria-expanded="${tl.open}" aria-label="${tl.open?'Collapse':'Expand'} timeline">${icn(tl.open?'chev-down':'chev-right')}</button>`}<b>${full?'Gantt':'Timeline'}</b><span class="muted">${rangeTxt}</span>${open?`<span class="tlsp"></span>${segHtml('Timeline scale','tl',Object.entries(ZO).map(([k,o])=>['z-'+k,o.label]),'z-'+tl.zoom)}<button class="btn sm" data-tl="only" aria-pressed="${tl.only}">Dated items only</button>`:''}</div>`;
 if(!open){tlGeo=null;return {html:`<div class="tl" style="width:${W}px">${head}</div>`,h:36,tx:0}}
 const ppd=z.ppd,lo=uStart(lo0-2,z.bot);let hi=uNext(uStart(hi0+3,z.bot),z.bot);
 while((hi-lo)*ppd<W-LW-6)hi=uNext(hi,z.bot);
 const span=Math.round((hi-lo)*ppd),X=d=>(d-lo)*ppd,RH2=30,H2=Math.max(list.length,1)*RH2;
 let ax='',gl='',bars='',lab='';
 for(const [u,cls] of [[z.top,'up'],[z.bot,'lo']]){for(let n=uStart(lo,u);n<hi;n=uNext(n,u)){const a=Math.max(n,lo),b=Math.min(uNext(n,u),hi),now=cls==='lo'&&T>=n&&T<uNext(n,u);const txt=cls==='up'?(u==='month'?mY(n):uLabel(n,u)):uLabel(n,u);ax+=`<span class="tlu ${cls}${now?' now':''}" style="left:${X(a)}px;width:${(b-a)*ppd}px">${txt}</span>`;if(cls==='lo')gl+=`<i class="tlg" style="left:${X(n)}px"></i>`}}
 if(z.bot==='day')for(let n=lo;n<hi;n++){const w=dObj(n).getUTCDay();if(w===0||w===6)gl+=`<i class="tlw" style="left:${X(n)}px;width:${ppd}px"></i>`}
 S.releases.forEach(r=>{const d=dn(r.due);if(d!==null&&d>=lo&&d<hi)gl+=`<i class="tlr" style="left:${X(d)+ppd/2}px" title="${esc(r.name)} due ${fd(d)}"></i>`});
 const tx=X(T)+ppd/2;gl+=`<i class="tlt" style="left:${tx-1}px" title="Today, ${fd(T)}"></i>`;
 const tipD=(l,v)=>v?`${l} ${fd(dn(v))}`:'';
 list.forEach((n,i)=>{
  const y=i*RH2,lvl=flat?0:lvlOf(n),cd=esc(C.lbl[n.id]);
  lab+=`<div class="tlrow"><div class="tll ${n.type}" data-id="${esc(n.id)}" role="button" tabindex="0" aria-label="${rowLbl(n)}" style="width:${LW}px;padding-left:${6+lvl*14}px">${fcs(n)}${kindGlyph(n)}<span class="cd${idk(n.id)}">${cd}</span><span class="nm">${esc(n.name)||'Untitled'}</span></div></div>`;
  const f=C.df[n.id]||{};
  if(n.type==='task'){
   const sb=dn(n.startBy),du=dn(n.due),st=dn(n.startedOn),dd=dn(n.doneOn),done=n.status==='done',started=done||n.status==='doing'||st!==null;
   let s0=sb??du,e0=du??sb;if(s0!==null&&s0>e0)[s0,e0]=[e0,s0];
   const a0=st??(done?dd:n.status==='doing'?(s0??T):null),a1=done?(dd??a0):(started?T:null),segs=[];
   if(a0!==null&&a1!==null&&a1>=a0){const c=done?'done':'prog';if(du!==null&&a1>du){if(du>=a0)segs.push([a0,du,c]);segs.push([Math.max(a0,du+1),a1,'over'])}else segs.push([a0,a1,c])}
   if(!started&&s0!==null&&T>s0)segs.push([s0,T,'ls']);
   const what=done?'Done':n.status==='doing'?'In progress':n.status==='blocked'?'Blocked':'Not started';
   const tip=esc(`${C.lbl[n.id]} ${n.name}. ${what}. `+[tipD('Start by',n.startBy),tipD('due',n.due),tipD('started',n.startedOn),tipD('done',n.doneOn)].filter(Boolean).join(', ')+(f.od?`. ${days(f.od)} past due`:'')+(f.ls?`. Should have started ${days(f.ls)} ago`:''));
   const seg=(base)=>segs.map(([a,b,c])=>`<i class="sg ${c}" style="left:${X(a)-base}px;width:${Math.max(4,(b-a+1)*ppd)}px"></i>`).join('');
   if(s0!==null)bars+=`<div class="tk${n.status==='blocked'||C.eff[n.id]==='blocked'?' blk':''}" data-id="${esc(n.id)}" data-tdrag="${esc(n.id)}" role="button" tabindex="0" ${tipA(`${tip}`)} style="left:${X(s0)}px;width:${Math.max(6,(e0-s0+1)*ppd)}px;top:${y+6}px">${seg(X(s0))}<i class="th l" data-h="s"></i><i class="th r" data-h="e"></i></div>`;
   else if(segs.length)bars+=`<div class="tko" data-id="${esc(n.id)}" title="${tip}" style="left:0;top:${y+6}px">${seg(0)}</div>`;
  }else if(n.type==='ms'||n.type==='ext'){
   const d=dn(n.due),dd=n.type==='ext'&&n.status==='delivered'?dn(n.doneOn):null,cls=n.type==='ms'?'dia':'xq';
   const tip=esc(`${C.lbl[n.id]} ${n.name}. ${LBL[C.eff[n.id]]}. ${[tipD(n.type==='ms'?'Due':'Expected',n.due),tipD('delivered',dd!==null?n.doneOn:'')].filter(Boolean).join(', ')}${f.od?`. ${days(f.od)} past due`:''}`);
   if(d!==null&&dd!==null&&d!==dd)bars+=`<i class="tln" style="left:${X(Math.min(d,dd))+ppd/2}px;width:${Math.abs(dd-d)*ppd}px;top:${y+14}px"></i>`;
   if(d!==null)bars+=`<span class="tmk${f.od?' od':''}" data-id="${esc(n.id)}" data-tdrag="${esc(n.id)}" role="button" tabindex="0" aria-label="${tip}" title="${tip}. Drag to change the date" style="left:${X(d)+ppd/2-8}px;top:${y+7}px"><span class="${cls} ${dd!==null?'':C.eff[n.id]}"></span></span>`;
   if(dd!==null)bars+=`<span class="tmk" data-id="${esc(n.id)}" role="button" tabindex="0" ${tipA(`${tip}`)} style="left:${X(dd)+ppd/2-8}px;top:${y+7}px"><span class="${cls} delivered"></span></span>`;
  }else{
   const ds=tlDates(n);if(ds.length){
    const a=Math.min(...ds),b=Math.max(...ds),ob=n.type==='obj',ts=tasksUnder(n),x=X(a),wd=Math.max(6,(b-a+1)*ppd);
    const relPast=f=>{const rr=S.releases.find(r=>r.id===f.rel),rd=rr?dn(rr.due):null,e=Math.max(...tlDates(f),-1e9);return rd!==null&&e>rd?rr:null};
    let nd,tot,late,risk,past,unit;
    if(ob){const fs=featsOf(n).filter(f=>tasksUnder(f).length);unit=fs.length===1?'feature':'features';tot=fs.length;nd=fs.filter(featDone).length;late=fs.filter(featLate).length;risk=fs.filter(featRisk).length;past=fs.filter(relPast).length}
    else{unit=ts.length===1?'task':'tasks';tot=ts.length;nd=ts.filter(t=>t.status==='done').length;late=ts.filter(t=>C.df[t.id]?.od||C.df[t.id]?.ls).length;risk=ts.filter(t=>C.df[t.id]?.rk&&!C.df[t.id]?.od).length;past=relPast(n)}
    const pct=tot?Math.round(nd/tot*100):0;
    const info=`<b>${nd} of ${tot} ${unit} done</b> · ${fr(a,b)}${late?` · <span class="ltc">${late}${ob?(late===1?' feature':' features')+' with late work':' late'}</span>`:''}${risk?` · <span class="ltc">${risk}${ob?(risk===1?' feature':' features'):''} at risk</span>`:''}${past?` · <span class="ltc">${ob?`${past} ${past===1?'feature ends':'features end'} after release due`:`ends after ${esc(past.name)} due ${fd(dn(past.due))}`}</span>`:''}`;
    bars+=`<div class="tsum ${n.type}${late||past?' late':''}" data-id="${esc(n.id)}" role="button" tabindex="0" title="${cd} ${esc(n.name)}: ${nd} of ${tot} ${unit} done (${pct}%), ${fd(a)} to ${fd(b)}" style="left:${x}px;width:${wd}px;top:${y+(ob?8:10)}px"><i style="width:${pct}%"></i>${!ob&&fcol(n)?`<b class="cap" style="background:${fcol(n)}"></b>`:''}</div><span class="tsl" style="left:${x+wd+10}px;top:${y+6}px">${info}</span>`;
   }
  }
 });
 tlGeo={lo,ppd,RH2,ids:list.map(n=>n.id)};
 // The Gantt's is as tall as its rows: the page does the vertical scrolling (#51). The map's is pinned in the header, so
 // it is as tall as its rows up to TLAUTO, or the viewer's chosen height (tlH), within tlMax(); taller content scrolls
 // inside it. Its bottom edge (.tlrz) resizes it. bh estimates the box's height where there's no layout.
 const tb=full?0:tlBody(),bh=full?42+H2+3:tlH===null?Math.min(43+H2,tb):tb;
 const body=list.length?`<div class="tlb"${full?'':` style="${tlH===null?'max-':''}height:${tb}px"`}><div class="tli" style="width:${LW+span}px"><div class="tla"><div class="tlc" style="width:${LW}px">Calendar</div><div class="tlx" style="width:${span}px">${ax}</div></div>${lab}<div class="tlp" style="left:${LW}px;top:42px;width:${span}px;height:${H2}px">${gl}${bars}</div></div></div>`:`<p class="empty">Add start-by, due, started or done dates to tasks, or due dates to milestones and external items, to see them here.</p>`;
 const rz=full||!list.length?'':sepHandle('tlrz','h','Drag to resize the timeline. Double-click to reset it',{label:'Timeline height',min:Math.min(TLMIN,bh),max:tlMax(),now:bh});
 return {html:`<div class="tl" style="width:${W}px">${head}${body}${rz}</div>`,h:(full?52:54)+(list.length?bh:48),tx:LW+tx,tb,bh};
}
// Width at 100% zoom of the widest ticket key shown on a task bar (0 when none is): its ID when that's a key,
// or with Task box shows set to the ticket key (S.taskLabel 'key', #53), the key or ID it shows. renderBoard()
// widens the default step width so a bar that fills its step fits that key in full, plus its padding, borders and
// status square (68px). Keys past 156px (12em, the row label cap) don't widen columns further.
function keyW(){
 const ks=S.taskLabel==='key'?C.order.map(t=>tkKey(t)||C.lbl[t.id]):C.order.filter(t=>C.lbl[t.id]!==C.code[t.id]).map(t=>C.lbl[t.id]);if(!ks.length)return 0;
 const m=document.createElement('span');m.style.cssText='position:absolute;visibility:hidden;font-size:13px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap';
 m.innerHTML=ks.map(k=>`<div>${esc(k)}</div>`).join('');document.body.appendChild(m);const w=m.getBoundingClientRect().width;m.remove();
 return Math.min(156,Math.ceil(w));
}
function renderBoard(){
 const W=board.clientWidth||960,zf=mapZ;lastW=W;
 // Zoom scales the map's geometry here; --z (set on #grid below) scales its text and markers in app.css.
 const N=C.N,X0=18*zf,LW0=lbWidth(W),LW=Math.round(LW0*zf),FV=C.fs,vs=stepsShown(),NC=Math.max(1,vs.length),RH=Math.round(42*zf),P=14*zf,D=10*zf;
 // Task bars are TW wide when the plan fixes their width (S.taskW, #53), else they fill their step (TW 0). SM is the
 // narrowest a step may be, at 100% zoom (stMin()).
 const TW=S.taskW?S.taskW*zf:0,SM=stMin(),KW=TW?0:keyW();
 // Default step width at 100% zoom: the viewer's chosen width (stDef), or by default the room left after the labels;
 // never narrower than a ticket key needs (when bars fill the step) or SM. Steps with their own width (stOwn(), from
 // S.stepW) use that instead, at least SM. cws holds each visible step's drawn width, ex the x of each one's left edge
 // (ex[NC] is the chart's right end; one entry with no steps shown).
 const CW0=Math.max(stDef===null?Math.max(W<600?126:146,Math.floor((W-LW0-18-28)/NC)):stClamp(stDef),KW?KW+68:0,SM),CW=Math.round(CW0*zf);
 const w0=vs.map(k=>{const o=stOwn(k);return o?Math.max(SM,o):CW0}),cws=vs.length?w0.map(w=>Math.round(w*zf)):[CW],ex=[0];cws.forEach((w,i)=>ex.push(ex[i]+w));
 const bc=Array(N+2).fill(0);{const vset=new Set(vs);let k=0;for(let g=0;g<=N+1;g++){if(vset.has(g))k++;bc[g]=k}}
 const bx=g=>ex[bc[Math.max(0,Math.min(N+1,g))]];
 // A task bar in step s runs from bL(s) to bR(s). gap(j) is the free space at the gate before visible column j: from the
 // end of column j-1's bars to the start of column j's (2P wide when bars fill their steps). Lines run in it.
 const bL=s=>bx(s-1)+P,bR=s=>TW?bx(s-1)+P+TW:bx(s)-P;
 const gap=j=>{j=Math.max(0,Math.min(NC,j));return [j>0?ex[j-1]+P+(TW||cws[j-1]-2*P):-P,ex[j]+P]};
 // A chart x as a position counted in visible steps (u, 2.5 is halfway through the third) and back, for keeping a step in place across redraws.
 const cu=x=>{if(x<0)return x/cws[0];for(let i=0;i<cws.length;i++)if(x<ex[i+1])return i+(x-ex[i])/cws[i];return cws.length+(x-ex[cws.length])/CW};
 const cx=u=>{const i=Math.floor(u);return u<0?u*cws[0]:i>=cws.length?ex[cws.length]+(u-cws.length)*CW:ex[i]+(u-i)*cws[i]};
 // Releases row (#45), pinned in the header under the timeline. Each release with tasks sits on the gate after the step
 // its last task lands in, or the later gate it's pinned to (x.at; bx, so one in a hidden step sits at the gap marker);
 // releases on the same gate share a group.
 const RL=C.rel,rcol=!!S.relCollapsed,rgs=new Map();RL.forEach(x=>{if(x.at){const k=bx(x.at);if(!rgs.has(k))rgs.set(k,[]);rgs.get(k).push(x)}});
 const SH=Math.round(50*zf),RRH=RL.length?Math.round((rcol?30:8+16*Math.max(2,...[...rgs.values()].map(g=>g.length)))*zf):0;
 // With a release selected (rx), F is its tasks and the unfinished work they wait on (rx.need). The outside part (rxP) is
 // outlined (.b.rpre) and gets a Needed pill and tooltip; the release's done tasks show quieter (rdn).
 // PM: Priority rows (#73). Only the rows differ: steps, bars and links are those of the Breakdown rows.
 const PM=prioRows,rows=rowsVisible({prio:PM}),TL=renderTimeline(rows,W,LW,false,PM),H=Math.max(rows.length,1)*RH,F=focusSet(),rx=selRel&&C.rel.find(x=>x.r.id===selRel),SC=selChain();
 const rxP=new Set(rx&&F?[...rx.need].filter(d=>!rx.ids.has(d)):[]),rxN=rx?esc(rx.r.name||'Untitled release'):'',rdn=id=>rx&&F&&rx.ids.has(id)&&C.done(id)?' rdn':'';
 const preTip=id=>rxP.has(id)?`. Needed for ${rxN}, outside the release`:'';
 const prePill=id=>rxP.has(id)?`<i class="chip dir rpre" title="Needed for ${rxN}: not in the release, but it must be done before the release can ship">Needed</i>`:'';
 // With an item selected: its chain items are marked upstream (fup, it waits on them) or downstream (fdn, they wait on it),
 // on the map by tooltip and in the Work breakdown by a pill that shortens to Up or Down when the column is under 300px.
 const cdir=id=>!SC||SC.base.has(id)?'':SC.up.has(id)?'fup':SC.down.has(id)?'fdn':'',dirTip=id=>cdir(id)?`. ${cdir(id)==='fup'?'Upstream':'Downstream'} of ${esc(C.lbl[sel])}`:'';
 const dirPill=id=>{const c=cdir(id);return c?`<i class="chip dir ${c}" title="${c==='fup'?`Upstream: ${esc(C.lbl[sel])} waits on this`:`Downstream: this waits on ${esc(C.lbl[sel])}`}">${c==='fup'?'Up':'Down'}${LW0<300?'':'stream'}</i>`:''};
 const ri={};rows.forEach((r,i)=>ri[r.id]=i);const kinds=rows.map(r=>r.type),occ=[];
 const free=(r,x,w)=>{const o=occ[r];return !o||x+w/2+3<o[0]||x-w/2-3>o[1]};
 const anc=id=>{if(id in ri)return ri[id];const n=map[id];if(!n)return -1;if(n.type==='ms'&&(PM||!n.parent))return ri.__ms??-1;if(n.type==='ext'&&(PM||!n.parent))return ri.__ext??-1;let p=map[n.parent];while(p&&!(p.id in ri))p=map[p.parent];return p?ri[p.id]:-1};
 const per=Array(N+2).fill(0),lateS=Array(N+2).fill(0);C.order.forEach(t=>{if(FV&&!FV.has(t.id))return;per[C.step[t.id]]++;const f=C.df[t.id];if(f.ls||f.od)lateS[C.step[t.id]]++});
 const grpIn=it=>!F||tasksUnder(it).some(t=>F.has(t.id));
 const cy=i=>i*RH+RH/2;
 let L='',B='',BG='',E='',G='',T='';
 // Edge points per task, milestone and external, for the link handles (lkShow) and drop targets (lkHit).
 const pt={},ptM=(id,i)=>{const x=bx(C.step[id]);pt[id]={l:x-16*zf,r:x+16*zf,y:cy(i),h:20*zf,row:i}};
 const msMark=(m,i)=>{ptM(m.id,i);const g=C.step[m.id],ef=C.eff[m.id],cls=[ef,lateHeld(m.id)?'lchain':'',held(m.id)?'chain':'',C.df[m.id]?.od?'late':C.df[m.id]?.rk?'risk':'',critOn&&C.crit.has(m.id)?'crit':'',sel===m.id?'on':'',cdir(m.id),F&&!F.has(m.id)?'dim':''].join(' ');return `<div class="mk ${cls}" data-id="${esc(m.id)}" title="${esc(C.lbl[m.id])} ${esc(m.name)}: ${LBL[ef]}, gate after step ${g}${m.gate?' (pinned)':''}${dirTip(m.id)}${preTip(m.id)}. Drag to move" style="left:${bx(g)-7.5*zf}px;top:${cy(i)-7.5*zf}px"></div>`};
 const dueTag=(n,i,x)=>{const f=C.df[n.id]||{},dl=n.type==='ext'&&n.status==='delivered'?(n.doneOn?'Delivered '+fd(dn(n.doneOn)):''):n.due?(n.type==='ext'?'Expected ':'Due ')+fd(dn(n.due)):'';return dl?`<span class="xd${f.od?' late':''}${F&&!F.has(n.id)?' dim':''}" style="left:${x}px;top:${cy(i)-9*zf}px">${dl}</span>`:''};
 const xMark=(x,i,bar)=>{ptM(x.id,i);const g=C.step[x.id],ef=C.eff[x.id],f=C.df[x.id]||{},dm=F&&!F.has(x.id)?' dim':'',cls=[ef,lateHeld(x.id)?'lchain':'',f.od?'late':'',critOn&&C.crit.has(x.id)?'crit':'',sel===x.id?'on':'',cdir(x.id)].join(' ');const tip=`${esc(C.lbl[x.id])} ${esc(x.name)}${x.team?' ('+esc(x.team)+')':''}: ${LBL[ef]}${x.due?', expected '+fd(dn(x.due)):''}${dirTip(x.id)}${preTip(x.id)}`;return (bar&&g>0?`<div class="xb ${ef}${dm}" data-id="${esc(x.id)}" title="${tip}" style="left:0;width:${Math.max(0,bx(g)-12*zf)}px;top:${cy(i)-4*zf}px"></div>`:'')+`<div class="xk ${cls}${dm}" data-id="${esc(x.id)}" title="${tip}${x.gate?`, pinned to ${gateTxt(g)}`:''}. Drag to move" style="left:${bx(g)-7*zf}px;top:${cy(i)-7*zf}px"></div>`};
 rows.forEach((it,i)=>{
  const y=i*RH;
  // Section headers count and, when collapsed, mark only the items in their section (not those shown under an objective or feature).
  if(it.type==='exth'){BG+=`<div class="rbg exth" style="top:${y}px;height:${RH}px"></div>`;const xs=C.exts.filter(x=>PM||!x.parent),xd=xs.filter(x=>C.done(x.id)).length;L+=secRow('__ext','exth',!S.extCollapsed,'External dependencies',`${xd} of ${xs.length} delivered`,`height:${RH}px;padding-left:${rowPad(0,W,zf)}px`);if(S.extCollapsed)xs.filter(x=>!FV||FV.has(x.id)).forEach(x=>B+=xMark(x,i,false));return}
  // Priority rows (#73): the divider over the tasks with no priority yet. Dropping a task under it takes it off the list.
  if(it.type==='nph'){BG+=`<div class="rbg nph" style="top:${y}px;height:${RH}px"></div>`;const n=C.order.filter(t=>!C.rank[t.id]).length;L+=`<div class="lr nph" title="Tasks with no priority yet, in outline order. Drag a task here to take it off the priority list" style="height:${RH}px;padding-left:${rowPad(0,W,zf)}px"><span class="nm">Not prioritized</span><span class="ow">${n} ${n===1?'task':'tasks'}</span></div>`;return}
  BG+=`<div class="rbg ${it.type}" style="top:${y}px;height:${RH}px"></div>`;
  if(it.type==='msh'){
   const ms=C.mss.filter(m=>PM||!m.parent),mr=ms.filter(m=>C.done(m.id)).length;
   L+=secRow('__ms','msh',!S.msCollapsed,'Milestones',`${mr} of ${ms.length} reached`,`height:${RH}px;padding-left:${rowPad(0,W,zf)}px`);
   if(S.msCollapsed)ms.filter(m=>!FV||FV.has(m.id)).forEach(m=>B+=msMark(m,i));
   return;
  }
  const lvl=PM?0:lvlOf(it),cd=esc(C.lbl[it.id]),pad=rowPad(lvl,W,zf);
  const dim=(it.type==='task'||it.type==='ms'||it.type==='ext'?F&&!F.has(it.id):!grpIn(it))?' dim':'',on=sel===it.id?' on':'';
  const ef=C.eff[it.id],chn=(it.type==='task'||it.type==='ms'||it.type==='ext')&&held(it.id)?' chain':'';
  const relN=it.type==='task'?S.releases.find(r=>r.id===C.relOf[it.id])?.name:it.type==='feat'?S.releases.find(r=>r.id===it.rel)?.name:'';
  const icon=kindGlyph(it,true)||`<button class="car" data-tog="${esc(it.id)}" aria-expanded="${!it.collapsed}" aria-label="${it.collapsed?'Expand':'Collapse'} ${cd}">${icn(it.collapsed?'chev-right':'chev-down')}</button>`;
  // "+" at the end of objective and feature rows adds a feature or task under it (styled in app.css: hover/focus on mouse, always on touch).
  const add=it.type==='obj'||it.type==='feat'?`<button class="lra" data-addto="${esc(it.id)}" ${tipA(`Add ${it.type==='obj'?'feature':'task'} to ${cd} ${esc(it.name)||'Untitled'}`)}>${icn('plus')}</button>`:'';
  // Priority rows (#73): a task shows its rank and its feature (pill), as there are no feature rows. Only tasks drag there.
  const rk=PM&&C.rank[it.id],fp=PM&&it.type==='task'&&map[it.parent],fpl=fp?`<i class="fpl" title="Feature: ${esc(C.lbl[fp.id])} ${esc(fp.name)}"${fcol(it)?` style="--fpc:${fcol(it)}"`:''}><b>${esc(C.lbl[fp.id])}</b><span>${esc(fp.name)||'Untitled'}</span></i>`:'';
  L+=`<div class="lr ${it.type}${PM?' pm':''}${on}${dim}${rdn(it.id)}" data-id="${esc(it.id)}" role="button" tabindex="0" aria-label="${rowLbl(it)}" style="height:${RH}px;padding-left:${pad}px">${fcs(it)}${PM&&it.type!=='task'?'':`<span class="grip" style="left:${pad-13*zf}px" title="Drag up or down to ${PM?'change its priority':'reorder'}. Or use Move up and Move down in its editor" aria-hidden="true">${icn('grip')}</span>`}${rk?`<span class="prk" title="Priority ${rk}">${rk} ·</span>`:''}${icon}${idk(it.id)?tkHtml(it,cd,'cd idk'):`<span class="cd">${cd}</span>`}${it.key&&!(S.itemIds==='key'&&(it.type==='feat'||it.type==='task'))?tkHtml(it,esc(it.key),'ky'):''}<span class="nm">${esc(it.name)||'Untitled'}</span>${fpl}${dirPill(it.id)}${prePill(it.id)}${lrMeta(it,ef)}${add}</div>`;
  if(it.type==='task'){
   const s=C.step[it.id],h=Math.round(RH-14*zf);occ[i]=[bL(s),bR(s)];pt[it.id]={l:bL(s),r:bR(s),y:cy(i),h,row:i};
   const df=C.df[it.id]||{},cls=[ef,lateHeld(it.id)?'lchain':'',chn,C.warn[it.id]?'warn':'',df.ls?'lstart':'',df.od?'over':df.rk?'risk':'',critOn&&C.crit.has(it.id)?'crit':'',rxP.has(it.id)?'rpre':'',rdn(it.id),cdir(it.id),on,dim].join(' ');
   // With Task box shows set to the ticket key (#53) the bar shows only its key, or its ID when it has none; the name stays in the tooltip.
   B+=`<div class="b ${cls}" data-id="${esc(it.id)}" title="${cd} ${esc(it.name)}: ${LBL[ef]}${relN?', '+esc(relN):''}${C.warn[it.id]?'. Status breaks a link':''}${dateTip(it.id)}${dirTip(it.id)}${preTip(it.id)}" style="${fcol(it)?`--fc:inset 0 4px 0 ${fcol(it)};`:''}left:${bL(s)}px;top:${y+7*zf}px;width:${TW||bx(s)-bx(s-1)-2*P}px;height:${h}px;line-height:${h-3}px">${S.taskLabel==='key'?`<span class="cd">${esc(tkKey(it))||cd}</span>`:`<span class="cd">${cd}</span>${esc(it.name)}`}</div>`;
  }else if(it.type==='ext'){
   B+=xMark(it,i,true)+dueTag(it,i,bx(C.step[it.id])+16*zf);occ[i]=[0,bx(C.step[it.id])+150*zf];
  }else if(it.type==='ms'){
   B+=msMark(it,i)+dueTag(it,i,bx(C.step[it.id])+16*zf);
   const g=C.step[it.id];occ[i]=[bx(g)-10*zf,bx(g)+(it.due?110:10)*zf];G+=`<line class="g ${ef}${chn}${dim}" x1="${bx(g)}" y1="${cy(i)+D}" x2="${bx(g)}" y2="${H}"/>`;
  }else{
   // Collapsed: milestones and externals shown under it put their markers on this row, as on a collapsed top section.
   if(it.collapsed)placedIn(it).filter(n=>!FV||FV.has(n.id)).forEach(n=>B+=n.type==='ms'?msMark(n,i):xMark(n,i,false));
   const ts=tasksUnder(it);if(!ts.length)return;
   const ss=ts.map(t=>C.step[t.id]),a=Math.min(...ss),z=Math.max(...ss),d=ts.filter(t=>t.status==='done').length,h=Math.round(RH-20*zf),l=bx(a-1)+P/2,w=Math.max(24*zf,bx(z)-bx(a-1)-P);occ[i]=[l,bx(z)-P/2];
   if(it.type==='obj'){
    // A thin summary bracket in a transparent hit area that fills most of the row, so clicks and selection still cover the row. --p fills the bar by the share of features done.
    const oc=objCount(it),ct=`${oc.d} of ${oc.n} ${oc.n===1?'feature':'features'} done`;
    B+=`<div class="sp obj${on}${dim}" data-id="${esc(it.id)}" title="${cd} spans steps ${a} to ${z}. ${ct}" style="--p:${oc.n?Math.round(oc.d/oc.n*100):0}%;left:${l}px;top:${y+4*zf}px;width:${w}px;height:${RH-8*zf}px"><span>${ct}</span></div>`;
   }else B+=`<div class="sp feat${on}${dim}" data-id="${esc(it.id)}" title="${cd} spans steps ${a} to ${z}" style="${fcol(it)?`background:color-mix(in srgb,${fcol(it)} 14%,var(--bg));box-shadow:inset 4px 0 0 ${fcol(it)};`:''}left:${l}px;top:${y+10*zf}px;width:${w}px;height:${h}px;line-height:${h}px">${d} of ${ts.length} done</div>`;
  }
 });
 // A port is where a line attaches: x on the item's edge, y its row centre c until fanOut() spreads the lines on
 // one edge, d the way a line leaves it (1 right, -1 left). On a bar, hh is half its height and sl how far a stub
 // on it may be nudged up or down, staying on the bar; on a task bar, m is the free space beside that edge (gap()).
 // Milestones and externals (v) attach vd above or below their marker's centre.
 const port=(id,side,row,tgt)=>{const n=map[id],y=cy(row);if(n.type==='ms'||n.type==='ext')return {x:bx(C.step[id]),y,c:y,row,v:true,vd:D,ms:n.type==='ms'};const hh=Math.round(RH-(rows[row].type==='task'?14:20)*zf)/2,o={y,c:y,row,hh,sl:Math.max(0,hh-4*zf)};if(n.type==='feat'){const ss=tasksUnder(n).map(t=>C.step[t.id]),a=Math.min(...ss),z=Math.max(...ss);return side==='S'?{...o,x:bx(a-1)+P/2,d:tgt?1:-1}:{...o,x:bx(z)-P/2,d:tgt?-1:1}}const s=C.step[id],g=gap(bc[s]-(side==='S'?1:0)),m=g[1]-g[0];return side==='S'?{...o,x:bL(s),d:tgt?1:-1,m}:{...o,x:bR(s),d:tgt?-1:1,m}};
 const seen={},rts={},ls=[];
 const inF=id=>!F||F.has(id)||(map[id]?.type==='feat'&&tasksUnder(map[id]).some(t=>F.has(t.id)));
 // With an item selected, each link gets a chain rank: 2 a direct link of the selection, 1 further along its chain
 // (into something it waits on, or out of something that waits on it), 0 off the chain, which is hidden.
 // A link drawn on a feature counts as drawn on each of its tasks.
 const hasT=(s,id)=>s.has(id)||(map[id]?.type==='feat'&&tasksUnder(map[id]).some(t=>s.has(t.id)));
 const rank=(l,n)=>hasT(SC.base,n.id)||SC.base.has(l.id)?2:hasT(SC.up,n.id)||(SC.down.has(l.id)&&hasT(SC.down,n.id))?1:0;
 for(const n of [...C.mss,...C.exts,...C.order,...C.feats])for(const l of C.own(n)){
  if(n.type==='feat'&&!tasksUnder(n).length)continue;
  if(FV&&(!FV.has(l.id)||!FV.has(n.id)))continue;
  // m is the row end the line draws to: n itself, or with Priority rows (no feature rows, #73) each task shown of feature n.
  const ra=anc(l.id);if(ra<0)continue;
  for(const m of PM&&n.type==='feat'?tasksUnder(n).filter(t=>t.id in ri):[n]){
   const rb=anc(m.id);if(rb<0||ra===rb)continue;
   // Links that would draw on the same path draw once; with an item selected, the one highest on its chain wins,
   // then one whose ends are both on screen. A link to an item hidden in a collapsed row draws to that row, untagged.
   // A link nudged differently draws on its own, nudged off the same automatic route (rts[k0]).
   const vis=l.id in ri&&m.id in ri,k0=ra+'.'+C.step[l.id]+'.'+rb+'.'+C.step[m.id]+'.'+l.type,k=k0+'|'+nzSig(l.nudge),r=SC?rank(l,m):0;if(k in seen){const o=seen[k];if(r>o.r||(r===o.r&&vis&&!o.vis))Object.assign(o,{l,n,m,r,vis});continue}
   const t=rts[k0]??={a:port(l.id,l.type[0],ra,false),b:port(m.id,l.type[1],rb,true),ln:{}};
   ls.push(seen[k]={l,n,m,r,vis,t});
  }
 }
 // Every automatic route once, hidden chain links included so selecting doesn't move lines: spread the ends on each
 // edge, then give parallel pieces their own lanes, within the free space between steps (x: gap(), plus how much
 // wider it is than the usual 2P) or the gap between rows (y) they run in.
 {const RT=Object.values(rts);fanOut(RT,zf,D);
  laneOut(RT,t=>{t.R=route(t.a,t.b,t.ln,RH,{},RH)},Math.max(3,5*zf),x=>{let b=null,bd=Infinity;for(let j=0;j<=NC;j++){const [l,h]=gap(j),d=x<l?l-x:x>h?x-h:0;if(d<bd){bd=d;b=[l+3,h-3,h-l-2*P]}}return b},y=>{const g=Math.round(y/RH)*RH,m=7*zf-2;return [g-m,g+m]})}
 // draw(nudge) routes the line with nudges given at 100% zoom; nudging redraws with it as the pointer moves.
 for(const o of ls){const {a,b,ln}=o.t;o.draw=nz=>{const z={};for(const q in nz||{})z[q]=nz[q]*zf;const R=route(a,b,ln,RH,z,RH);return [R,...poly(R.p)]};[o.R,o.pa,o.pts]=o.draw(o.l.nudge)}
 // Chain links draw after the rest, direct ones last, so they sit on top. Critical path underlays (U) go under every link.
 // Each line that shows gets hit bands (NH) over the pieces that can be nudged, in a layer above the lines and below the bars.
 // Tags keep clear of the tags already placed (tgs: x, y, width, line) and of where lines meet items (tips: x, y,
 // and 1 for an arrowhead, worse to cover, 0 for a start) where their lines allow; hidden lines don't count.
 // With Link tags off (#66) only chain links (r>0) get tags; every other line keeps its tag in th, which tgShow()
 // adds while the pointer is on the line, placed then against the tags already showing.
 // With a release selected, a link shows only when both its ends are highlighted (F); the rest are hidden too (lhid).
 const lhid=(l,n,r)=>SC?!r:!!(rx&&F)&&!(inF(l.id)&&inF(n.id));
 let U='',NH='';const lines=[],tgs=[],TH=16*zf+5,tips=ls.filter(o=>!lhid(o.l,o.m,o.r)).flatMap(o=>[[...o.pts[0],0],[...o.pts[o.pts.length-1],1]]);
 for(const {l,n,m,r,vis,draw,R,pa,pts} of SC?ls.sort((x,y)=>x.r-y.r):ls){
  const bk=l.st==='blocked'||(!C.sat(l)&&C.eff[l.id]==='blocked'),sat=!bk&&C.sat(l),ov=!bk&&!sat&&!!C.df[l.id]?.od,hd=lhid(l,m,r);
  const dim=hd?' hid':!SC&&F&&!(inF(l.id)&&inF(m.id))?' dim':'',cls=`${l.type}${bk?' bk':''}${sat?' sat':''}${ov?' ovd':''}${dim}${r>0?' cl':''}${r>1?' cl1':''}`;
  const tip=`${C.lbl[l.id]} → ${C.lbl[n.id]}: ${TYPES[l.type]}${l.lag?`, lag ${lagTxt(l)}`:''}, ${linkState(l)}${ov?`, ${C.lbl[l.id]} is overdue`:''}`,li=lines.length;
  if(critOn&&(m.type==='feat'?tasksUnder(m).some(t=>C.critE.has(l.id+'>'+t.id)):C.critE.has(l.id+'>'+m.id)))U+=`<path class="e u${dim}" data-li="${li}" d="${pa}"/>`;
  E+=`<path class="e ${cls}" data-li="${li}" d="${pa}" marker-end="url(#m${bk?'bk':sat?'ok':ov?'ovd':l.type}${r>0?'c':''})"><title>${esc(tip)}</title></path>`;
  let tg=null,th=null;
  if(vis){const tx=l.st==='blocked'?tag(l):l.type+lagTxt(l),w=(tx.length*8+10)*zf;
   // How much a tag at x,y would cover: the overlap with each other tag, more for an arrowhead, less for a line's start.
   const ov=(dx,dy,hw,hh)=>Math.max(0,hw-Math.abs(dx))*Math.max(0,hh-Math.abs(dy))/100;
   const hit=(x,y)=>{let v=0;for(const t of tgs)if(t[3]!==li)v+=ov(t[0]-x,t[1]-y,(t[2]+w)/2+3,TH);for(const [px,py,a] of tips)v+=(a?6:1)*ov(px-x,py-y,w/2+(a?9:3),TH/2+(a?5:0));return v};
   tg=p=>{const [x0,y]=tagAt(p,w,RH,kinds,free,hit);return [Math.max(w/2+3-X0,x0),y]};
   const span=([x,y],hv)=>`<span class="tp lk ${cls}${hv?' tgh':''}" data-li="${li}" data-lk="${esc(n.id)}" data-from="${esc(l.id)}"${hv?'':` role="button" tabindex="0" aria-label="Edit link: ${esc(tip)}"`} title="${esc(tip)}" style="left:${x}px;top:${y}px">${esc(tx)}</span>`;
   if(tagsOn||r>0){const p=tg(pts);if(!dim.includes('hid'))tgs.push([...p,w,li]);T+=span(p)}else th=()=>span(tg(pts),true)}
  lines.push({l,n,draw,R,tg,th,i:li});
  if(hd)continue;
  NH+=R.ks.map((k,j)=>{const L=R.lim[k];if(!k||L[2]-L[1]<1)return '';const [x1,y1]=R.p[j],[x2,y2]=R.p[j+1],v='xab'.includes(k),adj=!!l.nudge?.[k];
   return `<line class="lnh ${v?'v':'h'}" data-li="${li}" data-k="${k}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><title>${esc(tip)}. Drag ${v?'left or right':'up or down'} to nudge this line${adj?'; double-click to put it back':''}</title></line>`}).join('');
 }
 // Step headers, then a resize handle on each one's right edge (stHtml), in .hst, the header's first row; the timeline and the Releases row follow.
 // Each step's own width means the column lines (CL, down the chart and the Releases row) are drawn one by one.
 const CL=ex.map(x=>`<i class="colln" style="left:${x}px"></i>`).join('');
 const cols=vs.map((k,ci)=>{const gp=ci>0&&vs[ci-1]!==k-1;if(gp)BG+=`<div class="gapl" style="left:${ex[ci]-1}px;height:${H}px"></div>`;return `<div class="ch${gp?' gap':''}" style="width:${cws[ci]}px"${gp?` title="${k-vs[ci-1]-1===1?'Step '+(k-1)+' is':'Steps '+(vs[ci-1]+1)+' to '+(k-1)+' are'} hidden by the filter"`:''}><b>Step ${k}</b><span>${per[k]} ${per[k]===1?'task':'tasks'}${lateS[k]?` · <span class="ltc">${lateS[k]} late</span>`:''}</span></div>`}).join('')+stHtml(LW+X0,ex,vs,w0);
 // The map is wider than its steps when a marker or release label sits on the last gate, so the label has room.
 const last=vs[vs.length-1],gw=LW+X0+ex[NC]+Math.max([...C.mss,...C.exts].some(n=>C.step[n.id]>=last)?120:28,RL.some(x=>x.at>=last)?160:28)*zf;
 // Releases row: a section-style label (sticky, toggles rcol), then each gate's triangles side by side, centred on the
 // gate, and their labels after them: name over date or state for a lone release, one line each for several, cut short
 // before the next gate's group. Collapsed, only the triangles show. Each release's gate line (.rgl) runs from under its
 // triangle down the map, faint until the release is selected (on) or hovered (hov, relHov()).
 let RR='';
 if(RL.length){
  const x0=LW+X0,TW=18*zf,TG=3*zf,gs=[...rgs].sort((a,b)=>a[0]-b[0]).map(([k,xs])=>{const w=xs.length*TW+(xs.length-1)*TG;return {xs,gx:x0+k,l:x0+k-w/2,w}});
  const nm=x=>x.r.name||'Untitled release',st=x=>x.r.status==='released'?'Released':x.od?`Overdue ${x.od}d`:x.rk?'At risk':x.due!==null?'Due '+fd(x.due):RST[x.r.status];
  const why=x=>[x.after.length?`${x.after.map(t=>C.lbl[t.id]).join(', ')} due after the release date`:'',x.xlate.length?`waits on ${x.xlate.map(d=>C.lbl[d]).join(', ')}, expected after it`:''].filter(Boolean).join('; ');
  const tip=x=>esc(`${nm(x)}: ${RST[x.r.status]}${x.due!==null?`, due ${fd(x.due)}`:''}${x.od?`. Overdue by ${days(x.od)}`:''}${x.rk?`. At risk: ${why(x)}`:''}. ${x.done} of ${x.ts.length} tasks done. ${relLeft(x).map(p=>p.t).join(', ')||'Nothing left to do'}. Last task lands in step ${x.land}${x.at>x.land?`; pinned to ${gateTxt(x.at)}`:''}. Click to show what it still needs on the map, drag to move it`);
  const dimR=x=>selRel?x.r.id!==selRel:!!F&&![...x.ids].some(id=>F.has(id));
  // Each release's gate line runs from under its triangle to the bottom of the map: one piece here, one down the chart.
  const rgc=x=>`rgl ${x.r.status}${x.od?' late':''}${selRel===x.r.id?' on':''}${dimR(x)?' dim':''}`;
  const ty=rcol?(RRH-1-15*zf)/2:5*zf;let M='';
  gs.forEach((g,j)=>{
   g.xs.forEach((x,i)=>{M+=`<i class="${rgc(x)}" data-rg="${esc(x.r.id)}" style="left:${g.gx-zf}px;top:${ty+15*zf}px;height:${RRH-1-ty-15*zf}px"></i><button class="rmk ${x.r.status}${x.od?' late':x.rk?' risk':''}${selRel===x.r.id?' on':''}${dimR(x)?' dim':''}" data-rmk="${esc(x.r.id)}" ${tipA(`${tip(x)}`)} style="left:${g.l+i*(TW+TG)}px;top:${ty}px"></button>`});
   if(rcol)return;
   const lx=g.l+g.w+5*zf,mx=(gs[j+1]?gs[j+1].l-8*zf:gw-4*zf)-lx,one=g.xs.length===1;
   M+=`<div class="rml" aria-hidden="true" style="left:${lx}px;top:${4*zf}px;max-width:${Math.max(0,mx)}px">${g.xs.map(x=>`<span class="rmn${one?' r2':''}${dimR(x)?' dim':''}" data-rmk="${esc(x.r.id)}" title="${tip(x)}"><b>${esc(nm(x))}</b> <span>${x.od||x.rk?`<span class="ltc">${st(x)}</span>`:st(x)}${x.r.status==='released'?'':' · '+relLeftShort(x)}</span></span>`).join('')}</div>`;
  });
  RL.forEach(x=>{if(x.at)BG+=`<div class="${rgc(x)}" data-rg="${esc(x.r.id)}" style="left:${bx(x.at)-zf}px;height:${H}px"></div>`});
  const nd=RL.filter(x=>!x.land),rd=RL.filter(x=>x.r.status==='released').length;
  RR=`<div class="hrl" style="height:${RRH}px"><div class="rlg" style="left:${x0}px;width:${ex[NC]+1}px">${CL}</div>${M}${secRow('__rel','rlh',!rcol,'Releases',`${rd} of ${RL.length} released`,`width:${LW}px;padding-left:${rowPad(0,W,zf)}px`,lbHtml(LW0,W,false),` title="${esc(nd.length?nd.map(x=>`${nm(x)} has no tasks yet, so it isn't on the map`).join('. '):`${rcol?'Show':'Hide'} release names and dates`)}"`)}</div>`;
 }
 grid.style.width=gw+'px';grid.style.setProperty('--z',zf);grid.classList.toggle('lbn',LW0<LBNARROW);grid.classList.toggle('sfo',!!SC||!!(rx&&F));
 const otl=grid.querySelector('.tl .tlb'),tsl=otl?otl.scrollLeft:null,tst=otl?otl.scrollTop:0;
 // The sticky header (.hdr): the step row, the timeline (#52), then the Releases row. Its height (HH) is measured once
 // drawn, as the timeline's own header wraps in a narrow window; estimated where there's no layout.
 grid.innerHTML=`<div class="hdr"><div class="hst" style="height:${SH-2}px"><div class="corner" style="width:${LW}px">Work breakdown${lbHtml(LW0,W,true)}</div><div style="flex:none;width:${X0}px"></div>${cols}</div>${TL.html}${RR}</div><div class="labels" style="width:${LW}px;min-height:${H}px">${L||(FV?'<p class="empty">Nothing matches the filter. <button class="lnk2" data-fp="all">Show all</button></p>':'<p class="empty">Add an objective to start.</p>')}${lbHtml(LW0,W,false)}</div><div class="chart" style="left:${LW+X0}px;width:${ex[NC]+1}px;height:${H}px">${CL}${BG}<svg class="edges" width="${ex[NC]}" height="${H}" aria-hidden="true">${DEFS}${G}${U}${E}</svg><svg class="edges lnhs" width="${ex[NC]}" height="${H}" aria-hidden="true">${NH}</svg>${B}${T}</div>`;
 const HH=grid.querySelector('.hdr').offsetHeight||SH+TL.h+RRH;grid.querySelector('.chart').style.top=HH+'px';board.style.setProperty('--hh',HH+'px');
 // ex has one more gate after the last step, a default width on, for dragging a bar or marker into a new step.
 geo={LW,LW0,X0,CW,CW0,w0,ex:[...ex,ex[NC]+CW],cu,cx,H,N,HH,vs,RH,pt,lines,TB:TL.tb,TBH:TL.bh};
 const ntl=grid.querySelector('.tl .tlb');if(ntl){if(tsl!==null&&!tlReset)ntl.scrollLeft=tsl;else ntl.scrollLeft=Math.max(0,TL.tx-LW-(W-LW)/2);ntl.scrollTop=tst;tlReset=false;if(ntl.offsetHeight)grid.querySelector('.tlrz').setAttribute('aria-valuenow',ntl.offsetHeight)}
 hsFit('map');
}

// One quiet meta per Work breakdown row (the release shows as triangles, the team in the editor and Grid): a date flag if
// there is one, else the owner, a milestone's note or an external's state.
const lrMeta=(it,ef)=>{const lp=it.type==='ext'&&!C.df[it.id]?.od&&C.df[it.id]?.their?'':latePill(it.id);if(lp&&it.type!=='obj'&&it.type!=='feat')return lp;const t=it.type==='ext'?LBL[ef]:it.type==='ms'?it.target:it.owner;return t?`<span class="ow">${esc(t)}</span>`:''};
const latePill=id=>{const f=C.df[id];if(!f)return '';return f.od?`<i class="chip late" title="Overdue by ${days(f.od)}">Overdue ${f.od}d</i>`:f.ls?`<i class="chip late" title="Its step started ${days(f.ls)} ago and it has not">Late start ${f.ls}d</i>`:f.rk?`<i class="chip late rk" title="${f.their?'The external team says this is at risk':esc(rkTxt(f).replace(/<[^>]+>/g,''))}">At risk</i>`:''};
const dateTip=id=>{const f=C.df[id]||{};return (f.od?`. Overdue ${days(f.od)}`:'')+(f.ls?`. Late start ${days(f.ls)}`:'')+(f.rk&&!f.their?`. At risk: ${rkTxt(f)}`:'')};
// Date flags under an item's dates: overdue, late start, at risk, and a start or finish later than planned.
function dateSay(it){
 const f=C.df[it.id]||{},l=[];
 if(f.od)l.push(`<b class="ltc">Overdue by ${days(f.od)}</b>${it.type==='task'?`: due ${fd(f.due)}`:''}.`);
 if(f.ls)l.push(`<b class="ltc">Late start:</b> should have started by ${fd(f.sb)}, ${days(f.ls)} ago.`);
 if(f.rk)l.push(`<b class="ltc">At risk:</b> ${rkTxt(f)}.`);
 if(f.sl)l.push(`Started ${days(f.sl)} after its start-by date.`);
 if(f.fl)l.push(`Finished ${days(f.fl)} after its due date.`);
 return l.length?`<p class="dsay">${l.join('<br>')}</p>`:'';
}
// Editor sections (decision 40): everything past an item's primary fields sits in a collapsed section whose open state
// is kept per viewer (planner.edsec; More options keeps planner.edmore). Its summary names what is set inside, so nothing
// set is out of sight. edLk: link cards opened to edit (item>link); edPick: the item whose Add link picker is open.
let edSec=null,edLk=new Set(),edPick=null;
const edSecs=()=>{if(!edSec){try{edSec=JSON.parse(LS.get('planner.edsec')||'{}')||{}}catch(e){edSec={}}}return edSec};
const edOpen=k=>k==='more'?LS.get('planner.edmore')==='1':!!edSecs()[k];
const edBox=(k,title,body,say)=>`<details class="more" data-sec="${k}"${k==='more'?' id="ed-more"':''}${edOpen(k)?' open':''}><summary>${icn('chev-right','cv')}${title}${say?` <span class="muted">· ${say}</span>`:''}</summary>${body}</details>`;
function calForm(){
 const k=S.itemIds==='key',a=okUrl(S.ticketUrl),ex=S.items.map(tkKey).find(x=>x&&!okUrl(x))||'UDM-123';
 return `${panelHd('Plan settings','data-act="close"','Close plan settings')}
 <p class="dsay scope">${icn('info')}<span>For everyone on this plan. Your own name, theme and map preferences are in <button class="lnk inl" data-appset>Settings</button> at the foot of the sidebar.</span></p>
 <p class="dsay">Late starts, overdue work and risks are worked out as of the status date.</p>
 <label class="field">Status date<input id="c-asof" data-cf="asof" type="date" value="${esc(S.cal.asof)}"></label><p class="hint">Leave it blank to use today, ${fd(dn(todayIso()))}.</p>
 <label class="field">Item IDs<select id="c-ids" data-pf="itemIds"><option value="outline"${k?'':' selected'}>Outline numbers (1.2.3)</option><option value="key"${k?' selected':''}>Ticket keys (UDM-123)</option></select></label><p class="hint">With ticket keys, features and tasks show their ticket key in place of the outline number. Ones without a key keep their number. Objectives, milestones and external items always keep theirs.</p>
 <label class="field">Ticket link address<input id="c-tku" data-pf="ticketUrl" type="url" value="${esc(S.ticketUrl)}"${S.ticketUrl&&!a?' aria-invalid="true"':''} placeholder="e.g. https://jira.example/browse/" autocomplete="off"></label><p class="hint">${a?`Ticket keys open in a new tab. ${esc(ex)} opens ${esc(a+encodeURIComponent(ex))}`:S.ticketUrl?'<span class="ferr">Only http:// and https:// addresses work.</span> Ticket keys stay plain text until this is fixed':'With an address, each ticket key becomes a link to the address plus the key. Leave it blank to keep keys as plain text'}. An item\'s link override always wins.</p>
 ${mapSet()}${syncSet()}`;
}
// The map's layout settings (#53): task box width and label, and the steps' own widths.
function mapSet(){
 const tw=S.taskW,kl=S.taskLabel==='key',n=Object.keys(S.stepW||{}).length;
 return `<h3>Map layout</h3><label class="field" style="margin-top:0">Task box width<select id="c-tw" data-pf="taskW"><option value="fill"${tw?'':' selected'}>Fill the step</option><option value="fixed"${tw?' selected':''}>Fixed</option></select></label>${tw?`<label class="field">Width in pixels<input id="c-twpx" data-pf="taskWpx" type="number" min="${TWMIN}" max="${TWMAX}" step="10" inputmode="numeric" value="${tw}"></label>`:''}<p class="hint">${tw?`Every task bar on the map is ${tw}px wide (${TWMIN} to ${TWMAX}), at the start of its step. Widen a step to make room for lines after its bars.`:'Task bars on the map stretch to the width of their step.'}</p>
 <label class="field">Task box shows<select id="c-tl" data-pf="taskLabel"><option value="full"${kl?'':' selected'}>ID and name</option><option value="key"${kl?' selected':''}>Ticket key only</option></select></label><p class="hint">${kl?'Task bars on the map show just their ticket key, or their ID when they have no key. The name is in the bar\'s tooltip and everywhere else.':'Task bars on the map show their ID and name.'}</p>
 <div class="field">Step widths</div><p class="hint">${n?`${n} ${n===1?'step has its':'steps have their'} own width. `:'Every step uses the default width. '}Drag a step's right edge on the map to resize just that step, or Shift+drag to resize all of them.</p><div class="btns"><button class="btn" data-act="st-reset"${n?'':' disabled'}>Reset step widths</button></div>`;
}
// Link override for an item's ticket, and a line that opens the ticket (or says why it can't).
// tkSay() is also called while typing, so the line keeps up with the key and override fields.
const urlBad=it=>{const v=String(it.url||'').trim();return !!v&&!okUrl(v)};
function tkSay(it){
 const u=tkUrl(it),k=tkKey(it);
 return urlBad(it)?'<span class="ferr">Only http:// and https:// links work.</span>':u?`<a class="tkl" href="${esc(u)}" target="_blank" rel="noopener noreferrer">Open ${k?esc(k):'ticket'} in a new tab</a>`:k?'Set a ticket link address in <button class="lnk inl" data-cal="0">plan settings</button>, or a link override here, to open this ticket from the plan.':'Leave it blank to use the plan\'s ticket link address.';
}
const tkField=it=>`<label class="field">Link override<input id="f-url" data-f="url" type="url" value="${esc(it.url)}"${urlBad(it)?' aria-invalid="true"':''} placeholder="Optional full https:// link" autocomplete="off"></label><p class="hint" id="f-tkl">${tkSay(it)}</p>`;
function openCal(k){sel=null;selRel=null;calOpen=true;calStep=k||null;render();if(k){const el=document.getElementById('srow-'+k);if(el)el.scrollIntoView({block:'nearest'})}}
const icon=d=>kindGlyph(map[d]);
const nameOf=d=>`${esc(C.lbl[d])} ${esc(map[d].name)}`;
// An item as a chip (docs/DESIGN.md, Item chip): its status shape (for milestones and externals, or every kind with all;
// pre replaces it), its ID and name opening it, then an optional link tag for link l and trailing html meta.
const ltag=l=>`<i class="tp ${l.type}${l.st==='blocked'?' bk':''}" title="${TYPES[l.type]}">${esc(tag(l))}</i>`;
const itemChip=(d,o={})=>`<span class="irow">${o.pre??(o.all||C.isP(d)?icon(d):'')}<button class="lnk" data-go="${esc(d)}">${nameOf(d)}</button>${o.l?ltag(o.l):''}${o.meta||''}</span>`;
const relOpts=(cur,first)=>first+S.releases.map(r=>`<option value="${esc(r.id)}"${cur===r.id?' selected':''}>${esc(r.name)||'Untitled release'}</option>`).join('');
function sayLink(n,l){
 const me=esc(C.lbl[n.id]),it=esc(C.lbl[l.id]),lg=l.lag?`, ${l.lag>0?'plus':'minus'} ${Math.abs(l.lag)} ${Math.abs(l.lag)===1?'step':'steps'}`:'',pv=C.isX(l.id)?'is delivered':l.type[0]==='S'?'has started':'finishes';
 if(n.type==='ms')return `${me} is reached only after ${it} ${pv}${lg}.`;
 if(n.type==='ext')return `${me} can be delivered only after ${it} ${pv}${lg}.`;
 const v=l.type[1]==='S'?'starts'+(l.type[0]==='S'&&!C.isX(l.id)?' once':' after'):'can finish only '+(l.type[0]==='S'&&!C.isX(l.id)?'once':'after');
 return `${n.type==='feat'?'Every task in '+me:me} ${v} ${it} ${pv}${lg}.`;
}
// A link as one row (its item, type tag, state, edit and remove); its type, lag, status and note open under it on Edit.
function depCard(n,l){
 const s=linkState(l),bk=l.st==='blocked',id=esc(l.id),on=edLk.has(n.id+'>'+l.id);
 return `<div class="dep ${l.type}${bk?' bk':''}" id="dep-${id}"><div class="dtop">${icon(l.id)}<button class="lnk" data-go="${id}">${nameOf(l.id)}</button><i class="tp ${l.type}${bk?' bk':''}">${esc(l.type+lagTxt(l))}</i><span class="dst ${s.toLowerCase()}">${s}</span><button class="btn icon sm dlk" id="dlo-${id}" data-lko="${id}" aria-expanded="${on}" aria-controls="dlk-${id}" aria-label="Edit the link to ${esc(C.lbl[l.id])}" title="Type, lag, status and note">${icn('chev-down','cv')}</button><button class="btn icon sm danger" data-rmdep="${id}" aria-label="Remove link to ${esc(C.lbl[l.id])}" title="Remove link">${icn('x')}</button></div>
 ${!on&&l.note?`<p class="dnote">${esc(l.note)}</p>`:''}<div class="dbody" id="dlk-${id}"${on?'':' hidden'}>
 <div class="drow"><label>Type<select id="lt-${id}" data-lk="${id}" data-lf="type">${Object.entries(TYPES).map(([k,v])=>`<option value="${k}"${l.type===k?' selected':''}>${k}: ${v}</option>`).join('')}</select></label><label>Lag<input id="lg-${id}" data-lk="${id}" data-lf="lag" type="number" min="-9" max="9" step="1" inputmode="numeric" value="${l.lag}"></label><label>Link status<select id="ls-${id}" data-lk="${id}" data-lf="st"><option value="auto"${bk?'':' selected'}>Automatic</option><option value="blocked"${bk?' selected':''}>Blocked</option></select></label></div>
 <p class="dsay">${sayLink(n,l)}</p>
 <label class="field">Note<input id="ln-${id}" data-lk="${id}" data-lf="note" value="${esc(l.note)}" placeholder="${bk?'What is blocking this handoff?':'Handoff details, ticket link'}"></label>${l.nudge?`<p class="hint">Line position: adjusted · <button class="lnk inl" data-unnudge="${id}" aria-label="Reset the line position of the link to ${esc(C.lbl[l.id])}">Reset</button></p>`:''}</div></div>`;
}
function pickList(it){
 const base=it.type==='feat'?tasksUnder(it).map(t=>t.id):[it.id],bs=new Set(base),down=downOf(base),ql=q.trim().toLowerCase();
 const list=[...C.mss,...C.exts,...C.order].filter(t=>t.id!==it.id&&!bs.has(t.id)&&(!ql||(C.lbl[t.id]+' '+C.code[t.id]+' '+t.name).toLowerCase().includes(ql)));
 if(!list.length)return '<p class="empty">Nothing matches.</p>';
 return list.map(t=>{const loop=down.has(t.id);return checkRow(`pk${loop?' off':''}`,`data-dep="${esc(t.id)}"${it.deps.some(l=>l.id===t.id)?' checked':''}${loop?' disabled':''}`,`<span class="cd">${esc(C.lbl[t.id])}</span><span class="nm">${esc(t.name)}</span>${loop?'<em>would loop</em>':''}`)}).join('');
}
// Links in, as rows, then one Add link button that opens the search picker (which also unticks links), then links out.
function depBlock(it,title,say=''){
 const ls=C.own(it),inh=it.type==='task'?C.links(it).filter(l=>!it.deps.includes(l)):[],out=C.succL[it.id]||[],on=edPick===it.id;
 return `<h3>${title} <span>${ls.length}</span></h3>${say&&ls.length?`<p class="hint">${say}</p>`:''}<div class="ilist">${ls.map(l=>depCard(it,l)).join('')||(inh.length?'':'<p class="muted">None yet.</p>')}</div>${inh.length?`<p class="hint">From feature ${esc(C.lbl[it.parent])} (edit there):</p><div class="ilist">${inh.map(l=>itemChip(l.id,{all:true,l})).join('')}</div>`:''}
 <div class="btns"><button class="btn sm" id="f-pick" data-act="pick" aria-expanded="${on}"${on?' aria-controls="pickw"':''}>${icn(on?'chev-up':'plus')}${on?'Close link search':'Add link'}</button></div>
 ${on?`<div id="pickw" class="pickw"><span class="srch">${icn('search')}<input id="f-q" type="search" aria-label="Find a task, milestone or external item to link" placeholder="Search tasks, milestones, external" value="${esc(q)}" autocomplete="off"></span><div id="pick" class="pick">${pickList(it)}</div><p class="hint">Tick to link, untick to remove. New links start as FS.</p></div>`:''}
 ${it.type==='feat'?'':`<h3>Unlocks <span>${out.length}</span></h3><div class="ilist">${out.map(({n,l})=>itemChip(n.id,{all:true,l})).join('')||'<p class="muted">Nothing waits on this yet.</p>'}</div>`}`;
}
const heldBy=id=>[...upOf([id])].filter(d=>C.eff[d]==='blocked');
const heldTxt=list=>list.length?`<br>Held up by: ${list.map(d=>`<button class="lnk inl bad" data-go="${esc(d)}">${nameOf(d)}</button>`).join(', ')}`:'';
function renderDrawer(){
 const it=sel&&map[sel],rx=selRel&&C.rel.find(x=>x.r.id===selRel);
 if(!it&&!rx&&!calOpen){dr.classList.remove('open');dr.innerHTML='';return}
 const sc=dr.scrollTop,ae=document.activeElement,act=dr.contains(ae)?ae.id:'',aa=!act&&dr.contains(ae)?ae.dataset.act:'';
 let h='';
 if(calOpen)h=calForm();
 else if(rx){
  const r=rx.r,pct=rx.ts.length?Math.round(rx.done/rx.ts.length*100):0;
  // What's left to release it (#70): each part lists its items under the box when clicked (relLst); "Hide the rest" (relHide) is for the map.
  const lp=relLeft(rx),lk=relLst&&relLst[0]===r.id&&lp.some(p=>p.k===relLst[1])?relLst[1]:'',lc=d=>itemChip(d,{all:true});
  h=`${panelHd('Release','data-act="close"','Close editor')}
  <div class="info${rx.ts.length&&!lp.length?' ready':''}">${!rx.ts.length?'<b>No tasks yet</b>. Assign a feature or task to this release to see what is left.':lp.length?`<b>Left to release:</b> ${lp.map(p=>`<button class="lnk rlp" id="rl-${p.k}" data-rl="${p.k}" aria-expanded="${p.k===lk}">${p.t}</button>`).join(' · ')}`:r.status==='released'?'<b>Released</b>. Every task in it is done.':'<b>Ready to release</b>. Every task in it is done and nothing it waits on is still open.'}</div>
  ${lk?`<div class="ilist">${rx[lk].map(lc).join('')}</div>`:''}
  ${view==='map'&&rx.ts.length?`${checkRow('pk rhd',`id="f-rhide"${relHide===r.id?' checked':''}`,'<span class="nm">Hide the rest</span>')}<p class="hint">Shows only the rows with this release's work and what it waits on, until you close the release.</p>`:''}
  <label class="field">Name<input id="f-name" data-rf="name" value="${esc(r.name)}"></label>
  <div class="two"><label class="field">Target<input id="f-target" data-rf="target" value="${esc(r.target)}" placeholder="e.g. end of PI or a date"></label><label class="field">Status<select id="f-rstatus" data-rf="status">${Object.entries(RST).map(([v,l])=>`<option value="${v}"${r.status===v?' selected':''}>${l}</option>`).join('')}</select></label></div>
  <label class="field">Due date<input id="f-rdue" data-rf="due" type="date" value="${esc(r.due)}"></label>${rx.land?relGateRow(rx):''}${relSay(rx)}
  <div class="info${rx.blk?' blocked':''}"><b>${rx.done} of ${rx.ts.length} tasks done (${pct}%)</b>${rx.land?`. Last task lands after step ${rx.land}.`:''}${rx.blk?`<br>${rx.blk} blocked or held up by a blocker.`:''}</div>
  <h3>Features <span>${rx.feats.length}</span></h3><div class="ilist">${rx.feats.map(f=>itemChip(f)).join('')||'<p class="muted">Assign a feature from its editor.</p>'}</div>
  <h3>Tasks <span>${rx.ts.length}</span></h3><div class="ilist">${rx.ts.map(t=>lc(t.id)).join('')||'<p class="muted">No tasks yet.</p>'}</div>
  <h3>Needed from outside <span>${rx.up.length}</span></h3><div class="ilist">${rx.up.map(lc).join('')||'<p class="muted">This release depends only on its own work.</p>'}</div>${rx.xt.length?`<h3>Waiting on external teams <span>${rx.xt.length}</span></h3><div class="ilist">${rx.xt.map(d=>itemChip(d)).join('')}</div>`:''}
  <label class="field">Notes<textarea id="f-notes" data-rf="notes" placeholder="Scope, release criteria, links">${esc(r.notes)}</textarea></label>
  <div class="acts"><button class="btn danger" data-act="del-rel">Delete release</button></div>`;
 }else{
  // pm: Priority rows on the map (#73), where a task's Move up and Move down step through the priority order (prioMove).
  const kind=KIND[it.type],pm=view==='map'&&prioRows&&it.type==='task';
  // Primary fields first: name, status, owner, dates, then links. The rest sits in collapsed sections (edBox), each
  // remembered per viewer; More options holds the rarely used ones (link override, pinned step, Show under).
  const mo=[],more=[],hasTk=['task','feat','obj','ext'].includes(it.type),ext=it.type==='ext';
  if(hasTk){more.push(tkField(it));if(okUrl(it.url)||String(it.url||'').trim())mo.push('link override')}
  if(it.type==='task'){more.push(`<label class="field">Pinned to step<input id="f-earliest" data-f="earliest" type="number" min="1" inputmode="numeric" value="${esc(it.earliest||'')}" placeholder="Auto"></label><p class="hint">Keeps it at this step or later.</p>`);if(it.earliest)mo.push('pinned to step '+it.earliest)}
  if(it.type==='ms'||ext){more.push(underRow(it));if(it.parent)mo.push('shown under '+esc(C.lbl[it.parent]||''))}
  const owner=`<label class="field">${ext?'Contact':'Owner'}<input id="f-owner" data-f="owner" value="${esc(it.owner)}" placeholder="${ext?'Who to ask on their side':'Unassigned'}"></label>`;
  const key=`<label class="field">Ticket key<input id="f-key" data-f="key" value="${esc(it.key||'')}" placeholder="e.g. UDM-1031"></label>`,kk=String(it.key||'').trim();
  const opt=(v,l,on)=>`<option value="${v}"${on?' selected':''}>${l}</option>`;
  const side=[];
  h=`${panelHd(`${kind} ${esc(C.lbl[it.id]||'')}`,'data-act="close"','Close editor')}
  <label class="field">Name<input id="f-name" data-f="name" value="${esc(it.name)}"></label>`;
  if(it.type==='task'){
   const s=C.step[it.id],ef=C.eff[it.id],ls=C.links(it);
   const sw=ls.filter(l=>l.type[1]==='S'&&!C.sat(l)),fw=ls.filter(l=>l.type[1]==='F'&&!C.sat(l)),bl=ls.filter(l=>l.st==='blocked');
   const feats=S.items.filter(f=>f.type==='feat'&&C.lbl[f.id]).map(f=>`<option value="${esc(f.id)}"${f.id===it.parent?' selected':''}>${esc(C.lbl[f.id])} ${esc(f.name)}</option>`).join('');
   const frn=S.releases.find(r=>r.id===map[it.parent]?.rel)?.name,orn=it.rel&&it.rel!=='-'?S.releases.find(r=>r.id===it.rel)?.name:'';
   const w=C.warn[it.id]||[],rk=C.rank[it.id];
   h+=`<div class="two"><label class="field">Status<select id="f-status" data-f="status">${[['todo','Not started'],['doing','In progress'],['done','Done'],['blocked','Blocked']].map(([v,l])=>opt(v,l,it.status===v)).join('')}</select></label>${owner}</div>
   <div class="info ${ef}"><b>Step ${s} of ${C.N}</b>. ${LBL[ef]}${ef==='blocked'&&it.blocker.trim()?`: ${esc(it.blocker)}`:''}${bl.length?`<br>Blocked link${bl.length>1?'s':''}: ${bl.map(l=>`${esc(C.lbl[l.id])}${l.note?` (${esc(l.note)})`:''}`).join(', ')}`:''}${sw.length&&it.status!=='done'?`<br>Can't start until: ${sw.map(l=>esc(C.lbl[l.id])+' '+(C.isX(l.id)?'is delivered':l.type[0]==='S'?'starts':'finishes')).join(', ')}`:''}${fw.length&&it.status!=='done'?`<br>Can't finish until: ${fw.map(l=>esc(C.lbl[l.id])+' '+(C.isX(l.id)?'is delivered':l.type[0]==='S'?'starts':'finishes')).join(', ')}`:''}${ef==='done'?'':heldTxt(heldBy(it.id))+lateTxt(it.id)}${C.crit.has(it.id)?'<br>On the critical path.':''}</div>
   ${w.length?`<div class="info warn">Status breaks ${w.length===1?'a link':w.length+' links'}: ${w.map(l=>`this is ${l.type[1]==='S'?'started':'done'} but ${esc(C.lbl[l.id])} has not ${l.type[0]==='S'?'started':'finished'} (${l.type})`).join('; ')}.</div>`:''}
   <div class="two"><label class="field">Start by<input id="f-startBy" data-f="startBy" type="date" value="${esc(it.startBy)}"></label><label class="field">Due<input id="f-due" data-f="due" type="date" value="${esc(it.due)}"></label></div>${dateSay(it)}
   ${depBlock(it,'Depends on')}`;
   side.push(edBox('det','Details',`${key}
   <div class="two"><label class="field">Feature<select id="f-parent" data-f="parent">${feats}</select></label><label class="field">Release<select id="f-rel" data-f="rel">${relOpts(it.rel,`<option value="">Same as feature (${frn?esc(frn):'none'})</option><option value="-"${it.rel==='-'?' selected':''}>No release</option>`)}</select></label></div>
   <div class="two"><label class="field">Priority<input id="f-prio" type="number" min="1" step="1" inputmode="numeric" value="${rk||''}" placeholder="Not prioritized" aria-describedby="f-prioh"></label><label class="field">External blocker<input id="f-blocker" data-f="blocker" value="${esc(it.blocker)}" placeholder="Outside this plan"></label></div><p class="hint" id="f-prioh">${rk?`${rk} of ${Object.keys(C.rank).length} prioritized. `:''}Priority 1 comes first; blank takes it off the list.</p>`,
    [kk&&esc(kk),orn&&esc(orn),it.rel==='-'&&'no release',rk&&'priority '+rk,it.blocker.trim()&&'blocker'].filter(Boolean).join(', ')));
   side.push(edBox('step','Step and dates',`${moveRow(it)}<div class="two"><label class="field">Started<input id="f-startedOn" data-f="startedOn" type="date" value="${esc(it.startedOn)}"></label><label class="field">Done<input id="f-doneOn" data-f="doneOn" type="date" value="${esc(it.doneOn)}"></label></div><p class="hint">Filled in when the status changes.</p>`,
    ['step '+s,it.startedOn&&'started '+fd(dn(it.startedOn)),it.doneOn&&'done '+fd(dn(it.doneOn))].filter(Boolean).join(', ')));
  }else if(it.type==='ms'){
   const ls=C.links(it),dd=ls.filter(C.sat).length,ef=C.eff[it.id];
   h+=`<div class="two"><label class="field">Reached<select id="f-status" data-f="status">${opt('todo','When links are met',it.status!=='done')}${opt('done','Mark as reached',it.status==='done')}</select></label>${owner}</div>
   <div class="info${held(it.id)?' blocked':''}"><b>Gate after step ${C.step[it.id]}</b>. ${ef==='reached'?(it.status==='done'?'Marked as reached':'Reached: every link is satisfied'):ls.length?`Open: ${dd} of ${ls.length} links satisfied`:'Open: add what it requires, or mark it reached'}.${ef==='reached'?'':heldTxt(heldBy(it.id))+lateTxt(it.id)}${C.crit.has(it.id)?'<br>On the critical path.':''}</div>
   <div class="two"><label class="field">Target<input id="f-target" data-f="target" value="${esc(it.target)}" placeholder="e.g. sprint 3"></label><label class="field">Due date<input id="f-due" data-f="due" type="date" value="${esc(it.due)}"></label></div>${dateSay(it)}
   ${depBlock(it,'Requires')}`;
   side.push(edBox('step','Gate',gateRow(it),it.gate?'pinned':''));
  }else if(ext){
   const ef=C.eff[it.id],f=C.df[it.id]||{},out=C.succ[it.id]||[];
   h+=`<div class="two"><label class="field">Status<select id="f-status" data-f="status">${XS.map(([v,l])=>opt(v,l,it.status===v)).join('')}</select></label><label class="field">Expected date<input id="f-due" data-f="due" type="date" value="${esc(it.due)}"></label></div>
   <div class="info${ef==='blocked'?' blocked':''}"><b>${LBL[ef]}</b>${it.due?`. Expected ${fd(dn(it.due))}`:''}.${ef!=='delivered'?`<br>${out.length} ${out.length===1?'item waits':'items wait'} on this until it is delivered.`:''}${f.od?`<br><b class="ltc">Overdue by ${days(f.od)}</b>.`:''}${f.rk&&!f.their?`<br><b class="ltc">At risk:</b> ${rkTxt(f)}.`:''}${ef==='delivered'?'':heldTxt(heldBy(it.id))+lateTxt(it.id)}${C.crit.has(it.id)?'<br>On the critical path.':''}</div>
   <div class="two"><label class="field">Team<input id="f-team" data-f="team" value="${esc(it.team)}" placeholder="e.g. Platform team"></label>${owner}</div>
   ${depBlock(it,'Needs from us first')}`;
   side.push(edBox('det','Details',`<div class="two"><label class="field">Their ticket or link<input id="f-ref" data-f="ref" value="${esc(it.ref)}" placeholder="e.g. PLAT-412"></label><label class="field">Delivered on<input id="f-doneOn" data-f="doneOn" type="date" value="${esc(it.doneOn)}"></label></div>`,
    [it.ref&&esc(it.ref),it.doneOn&&'delivered '+fd(dn(it.doneOn))].filter(Boolean).join(', ')));
   side.push(edBox('step','Gate',gateRow(it),it.gate?'pinned':''));
  }else if(it.type==='feat'){
   const ts=tasksUnder(it),ss=ts.map(t=>C.step[t.id]),own=new Set(ts.map(t=>t.id));
   const waits=[...new Set(ts.flatMap(t=>ids(t)).filter(d=>!own.has(d)).map(d=>C.isP(d)?d:map[d].parent))];
   const feeds=[...new Set(ts.flatMap(t=>C.succ[t.id]||[]).filter(d=>!own.has(d)).map(d=>C.isP(d)?d:map[d].parent))];
   const over=ts.filter(t=>t.rel).length;
   h+=`<div class="two">${owner}<label class="field">Release<select id="f-rel" data-f="rel">${relOpts(it.rel,'<option value="">No release</option>')}</select></label></div>${over?`<p class="hint">${over} ${over===1?'task sets':'tasks set'} its own release.</p>`:''}
   <div class="info"><b>${ts.length} ${ts.length===1?'task':'tasks'}</b>${ts.length?`, steps ${Math.min(...ss)} to ${Math.max(...ss)}, ${ts.filter(t=>t.status==='done').length} done`:''}</div>
   <div class="btns"><button class="btn sm" data-act="add-task">${icn('plus')}Add task</button></div>
   ${depBlock(it,'Feature depends on','Every task in it waits on these.')}`;
   side.push(edBox('flow','Waits on and feeds',`<h3>Waits on, all tasks <span>${waits.length}</span></h3><div class="ilist">${waits.map(d=>itemChip(d)).join('')||'<p class="muted">No outside dependencies.</p>'}</div>
   <h3>Feeds <span>${feeds.length}</span></h3><div class="ilist">${feeds.map(d=>itemChip(d)).join('')||'<p class="muted">Nothing outside this feature waits on it.</p>'}</div>`,`waits on ${waits.length}, feeds ${feeds.length}`));
   side.push(edBox('det','Details',`${key}<div class="field">Color<div class="sws" role="group" aria-label="Feature color">${PAL.map(c=>`<button class="sw2${palNow(it.color)===c?' on':''}" data-col="${c}" style="background:${c}" aria-label="Color ${c}" aria-pressed="${palNow(it.color)===c}"></button>`).join('')}<label class="sw2 cust${it.color&&!PAL.includes(palNow(it.color))?' on':''}" title="Pick any color"><input type="color" id="f-color" data-f="color" value="${palNow(okc(it.color))||PAL[0]}" aria-label="Custom color"></label><button class="sw2${it.color?'':' on'}" data-col="" ${tipA('No color')} aria-pressed="${!it.color}">${icn('x')}</button></div></div>`,
    [kk&&esc(kk),it.color&&'color'].filter(Boolean).join(', ')));
  }else{
   const fs=(kids[it.id]||[]).filter(f=>f.type==='feat');
   const fdn=fs.filter(featDone).length,fl=fs.filter(featLate).length,frk=fs.filter(featRisk).length;
   h+=`${owner}<div class="info"><b>${fdn} of ${fs.length} ${fs.length===1?'feature':'features'} done</b>${fl?`<br><span class="ltc">${fl} ${fl===1?'feature has':'features have'} late work</span>`:''}${frk?`<br><span class="ltc">${frk} ${frk===1?'feature is':'features are'} at risk</span>`:''}</div>
   <h3>Features <span>${fs.length}</span></h3><div class="ilist">${fs.map(f=>itemChip(f.id,{pre:`<span class="dot ${featDone(f)?'done':featLate(f)?'blocked':tasksUnder(f).some(t=>t.status==='doing'||t.status==='done')?'doing':''}"></span>`,meta:`<span class="muted">${tasksUnder(f).filter(t=>t.status==='done').length}/${tasksUnder(f).length} tasks</span>`})).join('')||'<p class="muted">No features yet.</p>'}</div>
   <div class="btns"><button class="btn sm" data-act="add-feat">${icn('plus')}Add feature</button></div>`;
   side.push(edBox('det','Details',key,kk&&esc(kk)));
  }
  const nt=String(it.notes||'').trim();
  h+=`<div class="edsecs">${side.join('')}
  ${edBox('notes','Notes',`<textarea id="f-notes" data-f="notes" aria-label="Notes" placeholder="Acceptance criteria, links, ticket numbers">${esc(it.notes)}</textarea>`,nt&&esc(nt.length>40?nt.slice(0,40).trimEnd()+'…':nt))}
  ${more.length?edBox('more','More options',more.join(''),mo.join(', ')):''}
  <details class="more" data-ih="${esc(it.id)}"><summary>${icn('chev-right','cv')}Change history</summary><div class="ihl"><p class="muted">Loading…</p></div></details></div>
  <div class="acts">${pm?`<button class="btn" data-act="up" title="Move up the priority order"${C.rank[it.id]===1?' disabled':''}>Move up</button><button class="btn" data-act="down" title="Move down the priority order"${C.rank[it.id]?'':' disabled'}>Move down</button>`:'<button class="btn" data-act="up">Move up</button><button class="btn" data-act="down">Move down</button>'}<button class="btn danger" data-act="del" title="Delete this ${kind.toLowerCase()}">Delete</button></div>`;
 }
 dr.innerHTML=h;dr.classList.add('open');dr.scrollTop=sc;
 if(act){const el=document.getElementById(act);if(el&&dr.contains(el))el.focus()}
 // A focused action button with no id (Move up, Earlier step…) keeps focus across the redraw, or its pair takes it once it's disabled.
 else if(aa){const el=dr.querySelector(`[data-act="${aa}"]`),pr={up:'down',down:'up',mvl:'mvr',mvr:'mvl','rg-l':'rg-r','rg-r':'rg-l'}[aa],alt=pr&&dr.querySelector(`[data-act="${pr}"]`);(el&&!el.disabled?el:alt||el)?.focus()}
}
function render(){if(sel||selRel)calOpen=false;if((sel||selRel||calOpen)&&histOpen){histOpen=false;renderHist()}S.view=view;recalc();renderStats();renderRailRels();renderView();renderDrawer();save()}
// Closes the editor (an item, a release or Plan settings). A field still in focus is blurred first, so its change handler
// commits it before the drawer is emptied. When focus was in the editor it goes back to where the editor was opened from.
function closeEditor(){const a=document.activeElement,back=!!a&&a!==dr&&dr.contains(a),was=[sel,selRel,calOpen];if(back)a.blur();sel=null;selRel=null;calOpen=false;render();if(back)edBack(...was)}
function edBack(id,rid,cal){
 const qs=(r,s)=>r.querySelector(s);
 const el=id?(view==='gantt'?qs($('#ganttv'),`.tll[data-id="${id}"]`):view==='grid'?$('#gridv'):view==='map'?qs(grid,`.lr[data-id="${id}"]`):null)
  :rid?(view==='map'&&qs(grid,`.rmk[data-rmk="${rid}"]`))||(view==='rel'&&qs($('#relv'),'[data-act="rel-edit"]'))||qs($('#rail-rel-l'),`[data-rp="${rid}"]`):cal?$('#more-btn'):null;
 if(el&&!el.closest('[hidden]'))el.focus({preventScroll:true});
}
// Editor sections stay open or closed for this viewer (decisions 32, 40). Capture phase: toggle doesn't bubble.
dr.addEventListener('toggle',e=>{const k=e.target.dataset?.sec;if(!k)return;if(k==='more')LS.set('planner.edmore',e.target.open?'1':'0');else{edSecs()[k]=e.target.open;LS.set('planner.edsec',JSON.stringify(edSec))}},true);
function soft(){clearTimeout(tm);tm=setTimeout(()=>{recalc();renderStats();renderRailRels();renderView();save()},180)}

function moveRow(it){const s=C.step[it.id],mn=C.minOf(it.id),pin=it.earliest&&it.earliest>mn;
 return `<div class="btns"><button class="btn" data-act="mvl"${s<=mn?' disabled':''}>Earlier step</button><button class="btn" data-act="mvr">Later step</button>${pin?'<button class="btn" data-act="unpin">Unpin</button>':''}<span class="muted">${pin?`Pinned. Its links allow step ${mn}.`:s<=mn&&mn>1?`Earliest its links allow: step ${mn}.`:'Or drag its bar on the board.'}</span></div>`}
const gateTxt=g=>g>0?'the gate after step '+g:'the gate before step 1',allowTxt=mn=>mn>0?'Its links allow '+gateTxt(mn):'Without the pin it would sit at the start';
function gateRow(it){const g=C.step[it.id],mn=C.minOf(it.id),p=it.gate;
 return `<div class="btns"><button class="btn" data-act="mvl"${g<=mn?' disabled':''}>Earlier gate</button><button class="btn" data-act="mvr">Later gate</button>${p?'<button class="btn" data-act="unpin">Reset to auto</button>':''}<span class="muted">${p?(p>=mn?`Pinned to ${gateTxt(p)}. ${allowTxt(mn)}.`:`Pinned to ${gateTxt(p)}, but its links push it to ${gateTxt(mn)}.`):`At ${gateTxt(g)}, the earliest its links allow. Drag its marker on the map to pin it.`}</span></div>`}
// "Show under" for milestones and externals: their top section, or any objective or feature. It only moves the row.
function underRow(it){
 const o=(n,pad)=>`<option value="${esc(n.id)}"${n.id===it.parent?' selected':''}>${pad}${esc(C.lbl[n.id])} ${esc(n.name)}</option>`;
 return `<label class="field">Show under<select id="f-parent" data-f="parent"><option value="">${it.type==='ms'?'Milestones':'External dependencies'} section (top)</option>${(kids.root||[]).filter(n=>n.type==='obj').map(ob=>o(ob,'')+featsOf(ob).map(f=>o(f,'&nbsp;&nbsp;&nbsp;')).join('')).join('')}</select></label><p class="hint">Only where its row is shown. It doesn't add links.</p>`;
}
function toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>{t.hidden=true},4200)}
function moveTo(id,tgt){
 const t=map[id];if(!t||t.type!=='task')return;const mn=C.minOf(id);
 if(tgt<mn){toast(`${C.lbl[id]} can't move before step ${mn}: ${C.whyMin(id)}.`);render();return}
 if(tgt===C.step[id]&&(t.earliest||0)===(tgt>mn?tgt:0)){render();return}
 mut(()=>{t.earliest=tgt>mn?tgt:null});
 toast(tgt>mn?`${C.lbl[id]} pinned to step ${tgt}. Its links allow step ${mn}.`:`${C.lbl[id]} moved to step ${tgt}, the earliest its links allow.`);
}
// Pins a release's map triangle to the gate after step tgt (#45), as moveGate() does for a milestone. It can't sit before
// the step its last task lands in: an earlier target snaps there, which also clears the pin.
function moveRelGate(id,tgt){
 const x=C.rel.find(x=>x.r.id===id);if(!x||!x.land)return;const mn=x.land,g=Math.max(Math.min(tgt,C.N),mn),pin=g>mn?g:null,nm=x.r.name||'The release';
 if((x.r.gate||null)!==pin)mut(()=>{x.r.gate=pin});else render();
 toast(tgt<mn?`${nm} snapped to ${gateTxt(mn)}: its last task lands in step ${mn}.`:pin?`${nm} pinned to ${gateTxt(g)}. Its last task lands in step ${mn}.`:`${nm} moved to ${gateTxt(g)}, where its last task lands.`);
}
function relGateRow(x){const p=x.r.gate;
 return `<div class="btns"><button class="btn" data-act="rg-l"${x.at<=x.land?' disabled':''}>Earlier gate</button><button class="btn" data-act="rg-r"${x.at>=C.N?' disabled title="Already at the last gate"':''}>Later gate</button>${p?'<button class="btn" data-act="rg-x">Reset to auto</button>':''}<span class="muted">${p?(p>=x.land?`Pinned to ${gateTxt(p)}. Its last task lands in step ${x.land}.`:`Pinned to ${gateTxt(p)}, but its last task lands in step ${x.land}.`):`At ${gateTxt(x.at)}, where its last task lands. Drag its triangle on the map to pin it later.`}</span></div>`}
function moveGate(id,tgt){
 const n=map[id];if(!n||!C.isP(id))return;const mn=C.minOf(id),g=Math.max(tgt,mn),pin=g>mn?g:null;
 if(tgt===C.step[id]&&(n.gate||null)===pin){render();return}
 if((n.gate||null)!==pin)mut(()=>{n.gate=pin});else render();
 toast(tgt<mn?`${C.lbl[id]} snapped to ${gateTxt(mn)}, the earliest its links allow: ${C.whyMin(id)}.`:pin?`${C.lbl[id]} pinned to ${gateTxt(g)}. ${allowTxt(mn)}.`:`${C.lbl[id]} moved to ${gateTxt(g)}, the earliest its links allow.`);
}
function addItem(type,parent){
 const it=mk(nid(),type,parent||null,{obj:'New objective',feat:'New feature',task:'New task',ms:'New milestone',ext:'New external dependency'}[type]);
 if(type==='ext')it.status='pending';
 if(view==='rel')view='map';
 mut(()=>{S.items.push(it);for(let p=map[parent];p;p=map[p.parent])p.collapsed=false;if(type==='ms')S.msCollapsed=false;if(type==='ext')S.extCollapsed=false;sel=it.id;selRel=null;q=''});
 const n=$('#f-name');if(n){n.focus();n.select()}
 reveal(it.id);
 // The status filter keeps the selected item visible; say so, or the new task seems to vanish once it's closed.
 const fh=it.type==='task'&&C.fs&&FST.find(f=>f[0]===C.eff[it.id]&&flt.hide.includes(f[0]));
 if(fh)toast(`The filter hides "${fh[1]}" tasks, so ${C.lbl[it.id]} shows only while it's open. Clear the filter to keep it in view.`);
}
// Where the Add menu puts a feature or task: under the selection, else the last objective or feature on the map. null: nowhere yet.
function addHome(type){
 const objs=(kids.root||[]).filter(o=>o.type==='obj'),last=a=>a[a.length-1]||null;let n=map[sel];
 if(type==='feat'){while(n&&n.type!=='obj')n=map[n.parent];return n||last(objs)}
 while(n&&n.type!=='feat'&&n.type!=='obj')n=map[n.parent];
 return (n&&n.type==='obj'?last(featsOf(n)):n)||last(objs.flatMap(featsOf));
}
function addRel(){const r={id:nid(),name:'R'+(S.releases.length+1),target:'',status:'planned',notes:''};view='rel';relPage=r.id;mut(()=>{S.releases.push(r);selRel=r.id;sel=null});const n=$('#f-name');if(n){n.focus();n.select()}}
function del(id){
 // Milestones and externals shown under a deleted objective or feature go back to their top section.
 const gone=new Set([id]),back=new Set();let ch=true;
 while(ch){ch=false;for(const i of S.items)if(i.parent&&gone.has(i.parent)&&!gone.has(i.id)){if(i.type==='ms'||i.type==='ext')back.add(i);else{gone.add(i.id);ch=true}}}
 const bl=[...back],ms=bl.some(i=>i.type==='ms'),xs=bl.some(i=>i.type==='ext'),names=bl.map(i=>C.lbl[i.id]).join(', ');
 mut(()=>{bl.forEach(i=>i.parent=null);if(ms)S.msCollapsed=false;if(xs)S.extCollapsed=false;S.items=S.items.filter(i=>!gone.has(i.id));S.items.forEach(i=>i.deps=i.deps.filter(l=>!gone.has(l.id)));S.prio=S.prio.filter(x=>!gone.has(x));sel=null});
 if(bl.length)toast(`${names} ${bl.length===1?'was':'were'} shown under it and ${bl.length===1?'is':'are'} back in ${ms&&xs?'their sections':ms?'the Milestones section':'the External dependencies section'} at the top.`);
}
// Puts item id under parent p (null: top level), just before or after sibling ref, or last when ref is
// null. Sibling order is S.items order among items with the same parent and type, so only S.items
// order and the item's parent change: steps, links and children (they follow via parent) stay. Call inside mut().
function placeItem(id,p,ref,after){
 if(ref===id)return;const it=map[id];S.items.splice(S.items.indexOf(it),1);it.parent=p||null;
 S.items.splice(ref?S.items.indexOf(map[ref])+(after?1:0):S.items.length,0,it);
}
function move(id,dir){
 const it=map[id],sib=S.items.filter(i=>i.parent===it.parent&&i.type===it.type),o=sib[sib.indexOf(it)+dir];if(!o)return;
 mut(()=>placeItem(id,it.parent,o.id,dir>0));
}
// Priority rows (#73): Move up and Move down step a task past the ranked task shown before or after it. A task not yet
// ranked moves up to the end of the list; the last one moves down off it.
function prioMove(id,dir){
 const vis=rowsVisible({prio:true}).filter(r=>r.type==='task'&&C.rank[r.id]).map(r=>r.id),p=S.prio.filter(x=>C.rank[x]),i=vis.indexOf(id);
 let at;
 if(!C.rank[id]){if(dir>0)return;at=p.length}
 else if(i<0)return;
 else if(dir<0){if(!i)return;at=p.indexOf(vis[i-1])}
 else at=i===vis.length-1?null:p.indexOf(vis[i+1]);
 mut(()=>prioPut(id,at));
}
function go(id,from){
 const n=map[id],top=!n?.parent||view==='map'&&prioRows;if(!n)return;if(n.type==='ms'&&top)S.msCollapsed=false;if(n.type==='ext'&&top)S.extCollapsed=false;let p=n;while(p&&(p=map[p.parent]))p.collapsed=false;
 sel=id;selRel=null;q='';if(from)edLk.add(id+'>'+from);render();reveal(id);
 if(from){const el=document.getElementById('dep-'+from);if(el){el.scrollIntoView({block:'center'});el.classList.add('flash')}}
}
// Brings an item into view: the page scrolls up or down (scroll-margin in app.css keeps it clear of the sticky header), the view sideways.
function reveal(id){const k=view==='grid'||view==='gantt'?view:'map',el=k==='grid'?$('#gridv').querySelector(`td[data-id="${id}"]`):k==='gantt'?$('#ganttv').querySelector(`.tll[data-id="${id}"]`):grid.querySelector(`.b[data-id="${id}"],.mk[data-id="${id}"],.xk[data-id="${id}"]`)||grid.querySelector(`.lr[data-id="${id}"]`);if(el){el.scrollIntoView({block:'nearest'});hsReveal(k,el)}}
function arm(b,label,fn){
 if(b.dataset.armed){delete b.dataset.armed;b.textContent=b.dataset.l;fn();return}
 b.dataset.l=b.textContent;b.dataset.armed='1';b.textContent=label;
 setTimeout(()=>{if(b.isConnected&&b.dataset.armed){delete b.dataset.armed;b.textContent=b.dataset.l}},3500);
}
function csv(){
 // A value a spreadsheet would run as a formula gets a leading '. A plain negative number stays a number and a "- note"
 // bullet stays as typed; a - before anything else (-2+3+cmd|…) is a formula.
 const qv=v=>{v=String(v??'');if(/^([=+@\t\r]|-(?!\d+(\.\d+)?$|\s+[^\s\d=+@-]))/.test(v))v="'"+v;return /[",\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
 const rn=id=>S.releases.find(r=>r.id===id)?.name||'';
 const dl=n=>C.links(n).map(l=>`${C.lbl[l.id]} ${tag(l)}${l.note?` (${l.note})`:''}`).join('; ');
 const ul=n=>(C.succL[n.id]||[]).map(({n:s,l})=>`${C.lbl[s.id]} ${tag(l)}`).join('; ');
 const flagT=f=>f.od?`Overdue ${days(f.od)}`:f.ls?`Late start ${days(f.ls)}`:f.their?'At risk (their call)':f.rk?`At risk: ${rkTxt(f)}`:'';
 const dcols=n=>{const f=C.df[n.id]||{};return [n.startBy||'',n.due,n.startedOn||'',n.doneOn||'',flagT(f)]};
 const out=[[S.itemIds==='key'?'ID':'WBS','Level','Name','Owner','Release','Target','Status','State','Step','Depends on (type, lag, status)','Unlocks','External blocker','Notes','Start by','Due','Started','Done','Date flag']];
 for(const m of C.mss)out.push([C.lbl[m.id],'Milestone',m.name,m.owner,'',m.target,m.status==='done'?'Marked reached':'Automatic',LBL[C.eff[m.id]],'after '+C.step[m.id],dl(m),ul(m),'',m.notes,...dcols(m)]);
 for(const x of C.exts)out.push([C.lbl[x.id],'External',x.name,x.owner,'',x.team,XSL[x.status],LBL[C.eff[x.id]],'after '+C.step[x.id],dl(x),ul(x),x.ref,x.notes,...dcols(x)]);
 for(const o of (kids.root||[]).filter(x=>x.type==='obj'))for(const it of [o,...(kids[o.id]||[]).filter(f=>f.type==='feat').flatMap(f=>[f,...(kids[f.id]||[]).filter(t=>t.type==='task')])]){
  const ts=tasksUnder(it),ss=ts.map(t=>C.step[t.id]),isT=it.type==='task';
  out.push([C.lbl[it.id],KIND[it.type],it.name,it.owner,isT?rn(C.relOf[it.id]):it.type==='feat'?rn(it.rel):'','',isT?{todo:'Not started',doing:'In progress',done:'Done',blocked:'Blocked'}[it.status]:'',isT?LBL[C.eff[it.id]]:'',isT?C.step[it.id]:ss.length?Math.min(...ss)+'-'+Math.max(...ss):'',isT||it.type==='feat'?dl(it):'',isT?ul(it):'',it.blocker,it.notes,...(isT?dcols(it):['','','','',''])]);
 }
 for(const x of C.rel)out.push(['','Release',x.r.name,'',x.r.name,x.r.target,RST[x.r.status],`${x.done} of ${x.ts.length} done`,x.land||'',x.up.map(d=>C.lbl[d]).join('; '),'','',x.r.notes,'',x.r.due,'','',x.od?`Overdue ${days(x.od)}`:x.rk?`At risk: ${x.rk} due after release`:'']);
 return out.map(r=>r.map(qv).join(',')).join('\n');
}
// Jira download: a file for Jira's CSV importer, one row per item, parents first. Issue Id numbers the rows and
// Parent holds the parent's Issue Id. FS links become Blocks links; what Jira can't hold (steps, lag, other link
// types, milestones, externals) goes in labels and in the description below JMARK, which import drops again.
function jiraCsv(){
 const qv=v=>{v=String(v??'');return /[",\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
 const rn=id=>S.releases.find(r=>r.id===id)?.name||'';
 const tree=(kids.root||[]).filter(x=>x.type==='obj').flatMap(o=>[o,...(kids[o.id]||[]).filter(f=>f.type==='feat').flatMap(f=>[f,...(kids[f.id]||[]).filter(t=>t.type==='task')])]);
 const rows=[...tree,...C.mss,...C.exts],num={},blocks={},extra={};rows.forEach((n,i)=>num[n.id]=i+1);
 for(const n of rows)for(const l of n.deps){if(!num[l.id]||l.id===n.id)continue;
  if(l.type==='FS')(blocks[l.id]??=[]).push(num[n.id]);
  if(l.type!=='FS'||l.lag||l.st==='blocked'||l.note)(extra[n.id]??=[]).push(`Depends on ${C.lbl[l.id]} ${map[l.id].name} (${tag(l)})${l.note?': '+l.note:''}`)}
 const JST={todo:'To Do',doing:'In Progress',done:'Done',blocked:'Blocked'};
 const status=n=>{if(n.type==='task')return JST[n.status];if(n.type==='ms')return n.status==='done'?'Done':'To Do';if(n.type==='ext')return n.status==='delivered'?'Done':'To Do';
  const ts=tasksUnder(n);return ts.length&&ts.every(t=>t.status==='done')?'Done':ts.some(t=>t.status!=='todo')?'In Progress':'To Do'};
 const more=n=>[...(n.type==='task'?[`Step ${C.step[n.id]}`]:n.type==='ms'?[`Milestone after step ${C.step[n.id]}`]:[]),
  ...(n.type==='ext'?[`External dependency: ${XSL[n.status]}${n.team?', team '+n.team:''}${n.ref?', their ticket '+n.ref:''}`]:[]),
  ...(n.blocker?.trim()?['Blocked by: '+n.blocker.trim()]:[]),...(extra[n.id]||[])];
 const lab=n=>n.type==='ms'?['relyk-milestone']:n.type==='ext'?['relyk-external']:[];
 const nl=Math.max(1,...rows.map(n=>lab(n).length)),nb=Math.max(1,...rows.map(n=>(blocks[n.id]||[]).length)),pad=(a,k)=>[...a,...Array(k-a.length).fill('')];
 const out=[['Issue Id','Parent','Issue Type','Summary','Status','Assignee','Start date','Due date','Fix Version/s',...Array(nl).fill('Labels'),...Array(nb).fill('Outward issue link (Blocks)'),'Description','Issue key','Relyk Chains id']];
 for(const n of rows){const m=more(n);
  out.push([num[n.id],(n.type==='feat'||n.type==='task')&&num[n.parent]||'',{obj:'Initiative',feat:'Epic'}[n.type]||'Task',n.name,status(n),n.owner,n.startBy||'',n.due||'',n.type==='task'?rn(C.relOf[n.id]):n.type==='feat'?rn(n.rel):'',
   ...pad(lab(n),nl),...pad(blocks[n.id]||[],nb),[n.notes.trim(),m.length?JMARK+'\n'+m.join('\n'):''].filter(Boolean).join('\n\n'),n.key||'',n.id])}
 return out.map(r=>r.map(qv).join(',')).join('\r\n');
}

views.addEventListener('pointerdown',e=>{
 // A release triangle drags like a milestone, along the gates; it pins the release (moveRelGate) on release.
 const rk=e.target.closest('.rmk');if(rk){const x=e.button===0&&C.rel.find(x=>x.r.id===rk.dataset.rmk);if(x&&x.land)drag={id:x.r.id,rel:true,el:rk,gt:true,l0:parseFloat(rk.style.left)||0,x0:e.clientX,sx:hsGet('map'),on:false,from:x.at,min:x.land,pid:e.pointerId,tgt:x.at};return}
 const b=e.target.closest('.b,.mk,.xk');if(!b||e.button!==0)return;const t=map[b.dataset.id];if(!t)return;
 drag={id:t.id,el:b,gt:t.type!=='task',l0:parseFloat(b.style.left)||0,x0:e.clientX,sx:hsGet('map'),on:false,from:C.step[t.id],min:C.minOf(t.id),pid:e.pointerId,tgt:C.step[t.id]};
});
function dragMove(e){
 if(!drag)return;
 if(!drag.on){if(Math.abs(e.clientX-drag.x0)<6)return;drag.on=true;try{drag.el.setPointerCapture(drag.pid)}catch(_){}
  drag.el.classList.add('drag');grid.classList.add('dragging');grid.style.width=(parseFloat(grid.style.width)+geo.CW)+'px';
  drag.gh=document.createElement('div');drag.gh.className='ghost';drag.gh.innerHTML='<span></span>';grid.querySelector('.chart').appendChild(drag.gh)}
 e.preventDefault();
 const r=board.getBoundingClientRect(),sx=hsGet('map');if(e.clientX>r.right-48)hsSet('map',sx+16);else if(e.clientX<r.left+geo.LW+48)hsSet('map',sx-16);
 // Steps can differ in width (#53): a gate lands on the gate nearest where the marker is dragged to, a bar in the
 // step under its middle (geo.ex holds the gates, one more past the last step for a new one).
 const dx=e.clientX-drag.x0+(hsGet('map')-drag.sx),vs=geo.vs,last=vs[vs.length-1]||0,E=geo.ex;let c=0,tgt;
 if(drag.gt){const k0=vs.filter(s=>s<=drag.from).length,x=E[k0]+dx;for(let i=1;i<=vs.length+1;i++)if(Math.abs(E[i]-x)<Math.abs(E[c]-x))c=i;if(drag.rel&&c>vs.length)c=vs.length;tgt=c===k0?drag.from:c===0?(vs[0]||1)-1:c<=vs.length?vs[c-1]:last+1}
 else{const p=geo.pt[drag.id],x=(p?(p.l+p.r)/2:E[Math.max(0,vs.indexOf(drag.from))])+dx;for(let i=1;i<=vs.length;i++)if(E[i]<=x)c=i;tgt=c<vs.length?vs[c]:Math.min(geo.N+1,last+1)}
 if(drag.gt)drag.el.style.left=(drag.l0+dx)+'px';else drag.el.style.transform=`translateX(${dx}px)`;drag.tgt=tgt;
 const bad=tgt<drag.min;drag.gh.className='ghost'+(drag.gt?' gl':'')+(bad?' bad':'');drag.gh.style.cssText=drag.gt?`left:${E[c]-1}px;height:${geo.H}px`:`left:${E[c]+3}px;width:${E[c+1]-E[c]-6}px;height:${geo.H}px`;
 drag.gh.firstChild.textContent=drag.gt?(bad?(drag.rel?`Too early. Its last task lands in step ${drag.min}`:`Too early. Snaps to ${gateTxt(drag.min)}`):tgt===drag.from?'No change':`Move to ${gateTxt(tgt)}`):bad?`Too early. Step ${drag.min} at the soonest`:tgt===drag.from?`Step ${tgt} (no change)`:`Move to step ${tgt}`;
}
function dragEnd(cancel){
 if(!drag)return;const d=drag;drag=null;if(!d.on)return;
 noClick=true;setTimeout(()=>{noClick=false},0);grid.classList.remove('dragging');
 if(cancel){render();return}
 (d.rel?moveRelGate:d.gt?moveGate:moveTo)(d.id,d.tgt);
}
// Reordering rows. Press a Work breakdown row (or its grip) and drag it up or down; a line and hint
// show where it lands. Tasks land in any feature and features in any objective (as the editor's
// Feature field does), objectives among objectives, milestones and externals among their siblings.
// What is shown under a row moves with it. Steps and links don't change. One drop is one mut().
let rowMv=null;
const rowUnder=(n,a)=>{for(let p=map[n.parent];p;p=map[p.parent])if(p===a)return true;return false};
const rowNo=it=>'Not here: '+(it.type==='task'?'tasks go inside a feature':it.type==='feat'?'features go inside an objective':it.type==='obj'?'objectives go between objectives':`it stays ${it.parent?'under '+C.lbl[it.parent]:'in its section'}. Show under in its editor moves it`);
views.addEventListener('pointerdown',e=>{
 if(e.button!==0||view!=='map'||!e.target.isConnected)return;
 const el=e.target.closest('.labels>.lr[data-id]');if(!el||!map[el.dataset.id]||prioRows&&map[el.dataset.id].type!=='task')return;
 rowMv={id:el.dataset.id,el,lab:el.parentNode,y0:e.clientY,cy:e.clientY,pid:e.pointerId,on:false,raf:0};
});
// Drop spots for it among the visible rows: before or after a row of its type ("after" is below
// everything shown under that row), or into an objective or feature that shows none of its type.
// Spots at the same height collapse into one; same marks a spot that leaves the order as it is.
// spans are the rows each row of its type covers with what's shown under it: over one, the nearer
// of its two edges is the spot. Elsewhere only a spot within 3/4 of a row counts.
function rowSlots(it,rows){
 const T=it.type,pk=it.parent||null,RH=geo.RH,by=new Map(),spans=[];
 const at=S.items.filter(n=>(n.parent||null)===pk&&n.type===T&&n!==it).map(n=>n.id),now=S.items.filter(n=>(n.parent||null)===pk&&n.type===T).indexOf(it);
 const add=(y,p,ref,after)=>{const same=ref===it.id||p===pk&&(ref?at.indexOf(ref)+(after?1:0):at.length)===now,o=by.get(y);if(o&&(o.same||!same&&!after))return;by.set(y,{y,p,ref,after,same})};
 rows.forEach((n,i)=>{
  if(n.type===T&&(T==='task'||T==='feat'||T==='obj'||(n.parent||null)===pk)){
   let j=i;while(j+1<rows.length&&rowUnder(rows[j+1],n))j++;
   add(i*RH,n.parent||null,n.id,false);add((j+1)*RH,n.parent||null,n.id,true);spans.push([i*RH,(j+1)*RH]);
  }else if((T==='task'&&n.type==='feat'||T==='feat'&&n.type==='obj')&&!(rows[i+1]?.type===T&&rows[i+1].parent===n.id))add((i+1)*RH,n.id,null,false);
 });
 return {by,spans};
}
// Priority rows (#73): drop spots before each ranked task shown and after the last one, and one under the "Not prioritized"
// divider, which takes the task off the list. at is the task's index in the list without it (null: off the list). Over a
// ranked row the nearer edge is the spot; anywhere under the divider, the divider's.
function prSlots(it,rows){
 const RH=geo.RH,by=new Map(),spans=[],p=S.prio.filter(x=>C.rank[x]),q=p.filter(x=>x!==it.id),di=rows.findIndex(r=>r.type==='nph');
 const add=(y,at)=>{const o={y,at,same:at===null?!C.rank[it.id]:p.indexOf(it.id)===at,txt:at===null?'Take it off the priority list':`Move to priority ${at+1}`};by.set(y,o);return o};
 let last=-1;
 rows.forEach((n,i)=>{if(n.type==='task'&&C.rank[n.id]){add(i*RH,n.id===it.id?p.indexOf(it.id):q.indexOf(n.id));spans.push([i*RH,(i+1)*RH]);last=i}});
 if(last<0)add(di*RH,q.length);else add((last+1)*RH,rows[last].id===it.id?p.indexOf(it.id):q.indexOf(rows[last].id)+1);
 spans.push([(di+1)*RH,rows.length*RH,add((di+1)*RH,null)]);
 return {by,spans};
}
function rowSlotAt(m,y){
 const sp=m.spans.find(([a,b])=>y>=a&&y<b);if(sp)return sp[2]||m.by.get(y-sp[0]<sp[1]-y?sp[0]:sp[1]);
 let s=null,bd=geo.RH*.75;for(const o of m.by.values()){const d=Math.abs(o.y-y);if(d<bd){bd=d;s=o}}return s;
}
function rowMvStart(m){
 const it=map[m.id],rows=rowsVisible({prio:prioRows}),i=rows.findIndex(r=>r.id===m.id),els=[...m.lab.children].filter(c=>c.classList.contains('lr'));
 if(i<0||els.length!==rows.length){rowMv=null;return}
 let j=i;while(j+1<rows.length&&rowUnder(rows[j+1],it))j++;
 m.on=true;try{m.el.setPointerCapture(m.pid)}catch(_){}
 m.blk=els.slice(i,j+1);m.blk.forEach(r=>r.classList.add('rmv'));m.lo=-i*geo.RH;m.hi=(rows.length-j-1)*geo.RH;
 m.ly0=m.y0-m.lab.getBoundingClientRect().top;m.pr=prioRows;Object.assign(m,(m.pr?prSlots:rowSlots)(it,rows));m.x=rowPad(m.pr?0:lvlOf(it),lastW,mapZ);
 m.ln=document.createElement('div');m.ln.innerHTML='<span></span>';m.lab.appendChild(m.ln);
 grid.classList.add('rowdrag');lkHide();
}
function rowMvMove(e){
 const m=rowMv;if(!m||e.pointerId!==m.pid)return;
 if(!m.on){if(Math.abs(e.clientY-m.y0)<6)return;rowMvStart(m);if(!rowMv)return}
 e.preventDefault();m.cy=e.clientY;rowMvAt();
}
// Follows the pointer within the rows, and keeps scrolling the page while the pointer rests near the top (under the
// sticky header) or bottom of the visible map.
function rowMvAt(){
 const m=rowMv;if(!m||!m.on)return;m.raf=0;
 const r=board.getBoundingClientRect(),top=grid.querySelector('.hdr').getBoundingClientRect().bottom,bot=Math.min(r.bottom,innerHeight),sy=scrollY;
 const v=r.height?(m.cy>bot-36?1:m.cy<top+36?-1:0):0;if(v)scrollBy(0,v*14);
 const y=m.cy-m.lab.getBoundingClientRect().top,dy=Math.max(m.lo,Math.min(m.hi,y-m.ly0));m.blk.forEach(el=>el.style.transform=`translateY(${dy}px)`);
 const s=rowSlotAt(m,y);
 m.tgt=s;m.ln.className='rdl'+(s?'':' bad');m.ln.style.cssText=`top:${s?s.y:y}px;left:${m.x}px`;
 m.ln.firstChild.textContent=s?(s.same?'No change':s.txt||(s.ref?`Move to ${s.after?'after':'before'} ${C.lbl[s.ref]}`:`Move into ${C.lbl[s.p]}`)):m.pr?'Not here: drop it between tasks, or under Not prioritized':rowNo(map[m.id]);
 if(v&&scrollY!==sy)m.raf=requestAnimationFrame(rowMvAt);
}
// esc: the button is still down, so the click that follows its release is swallowed too.
function rowMvEnd(cancel,esc){
 const m=rowMv;if(!m)return;rowMv=null;if(!m.on)return;
 cancelAnimationFrame(m.raf);grid.classList.remove('rowdrag');noClick=true;
 if(esc){const off=()=>{removeEventListener('pointerup',off);removeEventListener('pointercancel',off);setTimeout(()=>{noClick=false},0)};addEventListener('pointerup',off);addEventListener('pointercancel',off)}
 else setTimeout(()=>{noClick=false},0);
 const s=m.tgt,it=map[m.id];
 if(cancel||!s||s.same||!it){render();return}
 if(m.pr){mut(()=>prioPut(it.id,s.at));return}
 const np=s.p!==(it.parent||null);
 mut(()=>{placeItem(it.id,s.p,s.ref,s.after);if(np&&map[s.p])map[s.p].collapsed=false});
}
window.addEventListener('pointermove',rowMvMove,{passive:false});
window.addEventListener('pointerup',()=>rowMvEnd(false));
window.addEventListener('pointercancel',()=>rowMvEnd(true));
// Drawing links. Hovering a task bar, milestone or external shows a handle on its start (left) and
// end (right) edge. Dragging a handle onto another item adds a link to the item it is dropped on:
// the dragged edge is the predecessor's, the drop edge the successor's (end → start = FS, and so on).
let ld=null,lkHov=null;
function lkShow(id){
 const p=geo.pt&&geo.pt[id],ch=grid.querySelector('.chart');if(!p||!ch){lkHide();return}
 if(lkHov&&lkHov.id===id&&lkHov.els[0].isConnected)return;
 lkHide();
 lkHov={id,els:['S','F'].map(s=>{const h=document.createElement('i');h.className='lkh';h.dataset.side=s;h.title=`Drag from the ${s==='S'?'start':'end'} of ${C.lbl[id]} onto another item to link them`;h.style.left=(s==='S'?p.l:p.r)+'px';h.style.top=p.y+'px';ch.appendChild(h);return h})};
}
function lkHide(){if(lkHov){lkHov.els.forEach(h=>h.remove());lkHov=null}}
const lkWhy=(a,b)=>map[b].deps.some(l=>l.id===a)?{tag:'Already linked',msg:`${C.lbl[b]} already depends on ${C.lbl[a]}. Change that link in ${C.lbl[b]}'s editor`}:downOf([b]).has(a)?{tag:'Would make a loop',msg:`${C.lbl[a]} already waits on ${C.lbl[b]}, so the link would make a loop`}:null;
function lkHit(x,y){
 const row=Math.floor(y/geo.RH);let id=null,bd=1e9;
 for(const k in geo.pt){const p=geo.pt[k];if(p.row!==row||k===ld.id||x<p.l-8||x>p.r+8)continue;const d=Math.abs(x-(p.l+p.r)/2);if(d<bd){bd=d;id=k}}
 if(!id)return null;const p=geo.pt[id],side=x<(p.l+p.r)/2?'S':'F';
 return {id,side,type:ld.side+side,x:side==='S'?p.l:p.r,y:p.y,h:p.h,why:lkWhy(ld.id,id)};
}
views.addEventListener('pointerdown',e=>{
 const h=e.target.closest('.lkh');if(!h||e.button!==0||!lkHov)return;const p=geo.pt[lkHov.id],s=h.dataset.side;if(!p)return;
 e.preventDefault();lkHov.els.forEach(x=>{if(x!==h)x.remove()});
 ld={id:lkHov.id,side:s,el:h,x0:e.clientX,y0:e.clientY,sx:s==='S'?p.l:p.r,sy:p.y,on:false,hit:null};lkHov=null;
 try{h.setPointerCapture(e.pointerId)}catch(_){}
});
function lkMove(e){
 if(!ld)return;
 const ch=grid.querySelector('.chart');if(!ch||!ld.el.isConnected){lkEnd(true);return}
 if(!ld.on){if(Math.abs(e.clientX-ld.x0)+Math.abs(e.clientY-ld.y0)<5)return;ld.on=true;
  grid.classList.add('linking');ld.el.classList.add('on');
  ch.insertAdjacentHTML('beforeend','<svg class="lkd idle" aria-hidden="true"><defs><marker id="mlkd" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path class="ah" d="M0,0L8,4L0,8z"/></marker></defs><path class="e" marker-end="url(#mlkd)"/></svg><i class="lke" hidden></i><span class="lkt" hidden></span>');
  ld.svg=ch.querySelector('.lkd');ld.edge=ch.querySelector('.lke');ld.lab=ch.querySelector('.lkt')}
 e.preventDefault();
 const b=board.getBoundingClientRect(),sx=hsGet('map'),top=grid.querySelector('.hdr').getBoundingClientRect().bottom;
 if(e.clientX>b.right-48)hsSet('map',sx+16);else if(e.clientX<b.left+geo.LW+48)hsSet('map',sx-16);
 if(e.clientY>Math.min(b.bottom,innerHeight)-40)scrollBy(0,16);else if(e.clientY<top+40)scrollBy(0,-16);
 const r=ch.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,hit=lkHit(x,y);ld.hit=hit;
 const ex=hit?hit.x:x,ey=hit?hit.y:y,ds=ld.side==='S'?-1:1,de=hit?(hit.side==='S'?-1:1):0,k=Math.max(28*mapZ,Math.abs(ex-ld.sx)/3),cls=hit?(hit.why?'bad':hit.type):'idle';
 ld.svg.setAttribute('class','lkd '+cls);
 ld.svg.lastChild.setAttribute('d',`M${ld.sx},${ld.sy}C${ld.sx+ds*k},${ld.sy} ${ex+de*k},${ey} ${ex},${ey}`);
 ld.edge.hidden=ld.lab.hidden=!hit;
 if(hit){ld.edge.className='lke '+cls;ld.edge.style.cssText=`left:${hit.x}px;top:${hit.y}px;height:${hit.h+8*mapZ}px`;
  ld.lab.className='lkt '+cls;ld.lab.style.cssText=`left:${hit.x}px;top:${hit.y-hit.h/2-6*mapZ}px`;
  ld.lab.textContent=hit.why?hit.why.tag:`${hit.type} · ${TYPES[hit.type]}`}
}
function lkEnd(cancel){
 if(!ld)return;const l=ld;ld=null;grid.classList.remove('linking');
 for(const el of [l.el,l.svg,l.edge,l.lab])if(el)el.remove();
 if(!l.on)return;
 noClick=true;setTimeout(()=>{noClick=false},0);
 if(cancel||!map[l.id])return;
 const h=l.hit,a=C.lbl[l.id];
 if(!h||!map[h.id]){toast(`To link ${a}, drop the arrow on a task, milestone or external item.`);return}
 const b=C.lbl[h.id];
 if(h.why){toast(`Can't link ${a} to ${b}: ${h.why.msg}.`);return}
 edLk.add(h.id+'>'+l.id);mut(()=>{map[h.id].deps.push(link(l.id,h.type));sel=h.id;selRel=null;q=''});
 const c=document.getElementById('dep-'+l.id);if(c){c.scrollIntoView({block:'center'});c.classList.add('flash');document.getElementById('lt-'+l.id)?.focus({preventScroll:true})}
 toast(`${b} now depends on ${a}: ${h.type}, ${TYPES[h.type].toLowerCase()}. Change the type or lag in the editor.`);
}
window.addEventListener('pointermove',lkMove,{passive:false});
window.addEventListener('pointerup',()=>lkEnd(false));
window.addEventListener('pointercancel',()=>lkEnd(true));
grid.addEventListener('pointerover',e=>{
 if(ld||drag||td||lnd?.on||e.target.closest('.lkh'))return;
 const it=e.target.closest('.chart .b,.chart .mk,.chart .xk');if(it)lkShow(it.dataset.id);else lkHide();
});
grid.addEventListener('pointerleave',()=>{if(!ld)lkHide()});
// A release's faint gate line down the chart shows while its triangle or label is hovered or focused (and while it's selected).
function relHov(id){grid.querySelectorAll('.rgl').forEach(l=>l.classList.toggle('hov',l.dataset.rg===id))}
grid.addEventListener('pointerover',e=>relHov(e.target.closest('[data-rmk]')?.dataset.rmk??null));
grid.addEventListener('pointerleave',()=>relHov(null));
grid.addEventListener('focusin',e=>relHov(e.target.closest('[data-rmk]')?.dataset.rmk??null));
grid.addEventListener('focusout',()=>relHov(null));
// With Link tags off, pointing at a line (its hit band, or the tag shown for it) shows its tag (th from renderBoard).
let tgHov=null;
function tgShow(li){
 if(tgHov&&tgHov.li===li&&tgHov.el.isConnected)return;
 tgHide();const g=li===null?null:geo.lines?.[+li],ch=grid.querySelector('.chart');if(!g?.th||!ch)return;
 ch.insertAdjacentHTML('beforeend',g.th());tgHov={li,el:ch.lastElementChild};
}
function tgHide(){if(tgHov){tgHov.el.remove();tgHov=null}}
grid.addEventListener('pointerover',e=>{if(!lnd?.on)tgShow(e.target.closest('.lnh,.lk.tgh')?.dataset.li??null)});
grid.addEventListener('pointerleave',()=>{if(!lnd?.on)tgHide()});
// Nudging lines (#36). Each piece of a drawn line that can move has a hit band (.lnh, from renderBoard): press
// one and drag across it to slide that piece left/right or up/down, in 4px steps at 100% zoom, stopping at its
// limits (route()). The line, its tag and underlay redraw as it moves. Release saves the offset in the link's
// nudge with one mut(), keeping only pieces its current route has. A second press on the same piece within
// 500ms puts it back (counted here, as the press's default is prevented). Esc cancels.
let lnd=null,lnTap=null;
// Keeps only the nudges the line's route still has (lim), so ones that no longer apply drop out. Call inside mut().
function lnSet(l,nz,lim){const o={};for(const k in nz)if(k in lim&&nz[k])o[k]=nz[k];if(Object.keys(o).length)l.nudge=o;else delete l.nudge}
function lnDraw(g,nz){
 const [R,pa,pts]=g.draw(nz),t=g.tg&&g.tg(pts);
 for(const el of grid.querySelectorAll(`.chart [data-li="${g.i}"]`)){
  const tn=el.tagName.toLowerCase();
  if(tn==='path')el.setAttribute('d',pa);
  else if(tn==='line'){const j=R.ks.indexOf(el.dataset.k);if(j<0)continue;const [x1,y1]=R.p[j],[x2,y2]=R.p[j+1];el.setAttribute('x1',x1);el.setAttribute('y1',y1);el.setAttribute('x2',x2);el.setAttribute('y2',y2)}
  else if(t){el.style.left=t[0]+'px';el.style.top=t[1]+'px'}
 }
}
views.addEventListener('pointerdown',e=>{
 if(e.button!==0||view!=='map'||!e.target.isConnected)return;
 const h=e.target.closest('.lnh'),g=h&&geo.lines?.[+h.dataset.li];if(!g)return;
 e.preventDefault();lkHide();
 const k=h.dataset.k,id=g.n.id+'>'+g.l.id+':'+k,t=lnTap;
 if(t&&t.id===id&&e.timeStamp-t.ts<500&&Math.abs(e.clientX-t.x)+Math.abs(e.clientY-t.y)<6){lnTap=null;if(g.l.nudge?.[k])mut(()=>lnSet(g.l,{...g.l.nudge,[k]:0},g.R.lim));return}
 lnTap={id,ts:e.timeStamp,x:e.clientX,y:e.clientY};
 lnd={g,k,el:h,v:'xab'.includes(k),x0:e.clientX,y0:e.clientY,pid:e.pointerId,on:false,n0:g.l.nudge||{},nz:null};
});
function lnMove(e){
 const m=lnd;if(!m||e.pointerId!==m.pid)return;
 const d=m.v?e.clientX-m.x0:e.clientY-m.y0;
 if(!m.on){if(Math.abs(d)<6)return;m.on=true;lnTap=null;try{m.el.setPointerCapture(m.pid)}catch(_){}m.el.classList.add('on');grid.classList.add(m.v?'lnx':'lny')}
 e.preventDefault();
 const [v0,lo,hi]=m.g.R.lim[m.k],z=mapZ,p=Math.max(lo,Math.min(hi,v0+Math.round(((m.n0[m.k]||0)+d/z)/4)*4*z));
 m.nz={...m.n0,[m.k]:Math.round((p-v0)/z)};lnDraw(m.g,m.nz);
}
function lnEnd(cancel){
 const m=lnd;if(!m)return;lnd=null;if(!m.on)return;
 grid.classList.remove('lnx','lny');noClick=true;setTimeout(()=>{noClick=false},0);
 const l=m.g.l;
 if(cancel||!m.nz||nzSig(m.nz)===nzSig(m.n0)||!map[m.g.n.id]?.deps.includes(l)){render();return}
 mut(()=>lnSet(l,m.nz,m.g.R.lim));
}
window.addEventListener('pointermove',lnMove,{passive:false});
window.addEventListener('pointerup',()=>lnEnd(false));
window.addEventListener('pointercancel',()=>lnEnd(true));
views.addEventListener('pointerdown',e=>{
 if(e.button!==0||!tlGeo)return;
 const h=e.target.closest('[data-tdrag]');
 if(h){const n=map[h.dataset.tdrag];if(!n)return;
  if(n.type==='task'){let s0=dn(n.startBy)??dn(n.startedOn)??dn(n.due),e0=dn(n.due)??dn(n.startBy)??dn(n.doneOn);if(s0===null||e0===null)return;if(s0>e0)[s0,e0]=[e0,s0];td={id:n.id,mode:e.target.closest('[data-h]')?.dataset.h||'m',el:h,x0:e.clientX,s0,e0,dx:0,on:false,pid:e.pointerId}}
  else{const d0=dn(n.due);if(d0===null)return;td={id:n.id,mode:'d',el:h,x0:e.clientX,s0:d0,e0:d0,dx:0,on:false,pid:e.pointerId}}
  return}
 const p=e.target.closest('.tlp');if(!p||e.target.closest('.sg,.tsum,.tln,.tko'))return;
 const r=p.getBoundingClientRect(),i=Math.floor((e.clientY-r.top)/tlGeo.RH2),n=map[tlGeo.ids[i]];
 if(!n||n.type!=='task'||n.startBy||n.due)return;
 const d0=tlGeo.lo+Math.floor((e.clientX-r.left)/tlGeo.ppd),g=document.createElement('div');
 g.className='tk draw';g.style.cssText=`left:${(d0-tlGeo.lo)*tlGeo.ppd}px;width:${Math.max(6,tlGeo.ppd)}px;top:${i*tlGeo.RH2+3}px`;p.appendChild(g);
 td={id:n.id,mode:'n',el:g,x0:e.clientX,s0:d0,e0:d0,dx:0,on:false,pid:e.pointerId};
});
function tdRange(t){const D=Math.round(t.dx/tlGeo.ppd);let s=t.s0,en=t.e0;
 if(t.mode==='m'){s+=D;en+=D}else if(t.mode==='s')s=Math.min(t.s0+D,t.e0);else if(t.mode==='e')en=Math.max(t.e0+D,t.s0);else if(t.mode==='n'){const x=t.s0+D;s=Math.min(t.s0,x);en=Math.max(t.s0,x)}else{s=en=t.s0+D}
 return [s,en,D]}
function tip(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(toastT)}
function tdMove(e){
 if(!td)return;td.dx=e.clientX-td.x0;
 if(!td.on){if(Math.abs(td.dx)<4)return;td.on=true;try{td.el.setPointerCapture(td.pid)}catch(_){}td.el.classList.add('tdrag')}
 e.preventDefault();
 const [s,en]=tdRange(td),X=d=>(d-tlGeo.lo)*tlGeo.ppd,n=map[td.id],c=C.lbl[n.id];
 if(td.mode==='d')td.el.style.left=(X(s)+tlGeo.ppd/2-7)+'px';else{td.el.style.left=X(s)+'px';td.el.style.width=Math.max(6,(en-s+1)*tlGeo.ppd)+'px'}
 tip(td.mode==='d'?`${c} ${n.type==='ext'?'expected':'due'} ${fd(s)}`:td.mode==='s'?`${c} start by ${fd(s)} (due ${fd(en)})`:td.mode==='e'?`${c} due ${fd(en)} (start by ${fd(s)})`:`${c} start by ${fd(s)}, due ${fd(en)}`);
}
function tdEnd(cancel){
 if(!td)return;const t=td;td=null;
 if(!t.on){if(t.mode==='n')t.el.remove();return}
 noClick=true;setTimeout(()=>{noClick=false},0);
 if(cancel){$('#toast').hidden=true;render();return}
 const [s,en,D]=tdRange(t),n=map[t.id],c=C.lbl[n.id];
 if(D===0&&t.mode!=='n'){$('#toast').hidden=true;render();return}
 mut(()=>{if(t.mode==='d')n.due=iso(s);else if(t.mode==='s')n.startBy=iso(s);else if(t.mode==='e')n.due=iso(en);else{n.startBy=iso(s);n.due=iso(en)}});
 toast(t.mode==='d'?`${c} ${n.type==='ext'?'expected':'due'} ${fd(s)}.`:t.mode==='s'?`${c} start by ${fd(s)}.`:t.mode==='e'?`${c} due ${fd(en)}.`:`${c} start by ${fd(s)}, due ${fd(en)}.`);
}
window.addEventListener('pointermove',tdMove,{passive:false});
window.addEventListener('pointerup',()=>tdEnd(false));
window.addEventListener('pointercancel',()=>tdEnd(true));
window.addEventListener('pointermove',dragMove,{passive:false});
window.addEventListener('pointerup',()=>dragEnd(false));
window.addEventListener('pointercancel',()=>dragEnd(true));
// Panning the map is view-only, so it skips mut(). Press on empty map space and drag to scroll the map
// sideways and the page up and down, 1:1 with the pointer; the sticky header and labels column stay put.
// Bars, milestones, externals, link tags and handles keep their own drag and click. Holding Space pans from
// anywhere on the map, bars included. Touch is left to scroll.js (sideways) and the page (up and down).
let pan=null,spaceOn=false;
views.addEventListener('pointerdown',e=>{
 if(e.button!==0||e.pointerType==='touch'||view!=='map'||!grid.contains(e.target)||e.target.closest('button,input,select,textarea,a,label,summary'))return;
 if(!spaceOn&&e.target.closest('[data-id],.lk,.lkh,.lnh,[data-tdrag],[data-tog],.hdr,.labels,.tl'))return;
 pan={x0:e.clientX,y0:e.clientY,sl:hsGet('map'),st:scrollY,pid:e.pointerId,on:false};
 // Space-pan starts over bars too, so keep the bar drag, link and date handlers from seeing this press.
 if(spaceOn){e.stopPropagation();e.preventDefault()}
},true);
function panMove(e){
 if(!pan||e.pointerId!==pan.pid)return;
 const dx=e.clientX-pan.x0,dy=e.clientY-pan.y0;
 if(!pan.on){if(Math.abs(dx)+Math.abs(dy)<6)return;pan.on=true;try{board.setPointerCapture(pan.pid)}catch(_){}board.classList.add('panning');lkHide()}
 e.preventDefault();
 hsSet('map',pan.sl-dx);scrollTo(scrollX,pan.st-dy);
}
function panEnd(){
 if(!pan)return;const p=pan;pan=null;board.classList.remove('panning');
 if(p.on){noClick=true;setTimeout(()=>{noClick=false},0)}
}
window.addEventListener('pointermove',panMove,{passive:false});
window.addEventListener('pointerup',panEnd);
window.addEventListener('pointercancel',panEnd);
document.addEventListener('selectstart',e=>{if(pan||rowMv)e.preventDefault()});
// Space is only taken over when focus is not on a field, button or row, so typing and keyboard activation still work.
function spacePan(on){if(spaceOn!==on){spaceOn=on;board.classList.toggle('spacepan',on)}}
document.addEventListener('keydown',e=>{
 if(e.code!=='Space'||view!=='map'||e.ctrlKey||e.metaKey||e.altKey||e.target.closest?.('input,textarea,select,button,a,summary,[contenteditable],[role=button],[tabindex]'))return;
 e.preventDefault();spacePan(true);
});
document.addEventListener('keyup',e=>{if(e.code==='Space')spacePan(false)});
window.addEventListener('blur',()=>spacePan(false));
views.addEventListener('click',e=>{
 if(!e.target.isConnected||e.target.closest('#gridv,#relv,.hsb'))return;
 if(noClick){noClick=false;return}
 // A press on a line only nudges it; a plain click on one leaves the editor as it is.
 if(e.target.closest('.lnh'))return;
 // Ticket links open in a new tab on their own; the row under them stays as it is.
 if(e.target.closest('a[href]'))return;
 const tb=e.target.closest('[data-tl]');if(tb){const a=tb.dataset.tl;if(a==='toggle'){S.tl.open=!S.tl.open;tlReset=true}else if(a==='only')S.tl.only=!S.tl.only;else{S.tl.zoom=a.slice(2);tlReset=true}render();return}
 const cb=e.target.closest('[data-cal]');if(cb){openCal(null);return}
 const lk=e.target.closest('.lk');if(lk){go(lk.dataset.lk,lk.dataset.from);return}
 const ad=e.target.closest('[data-addto]');if(ad){const p=map[ad.dataset.addto];if(p)addItem(p.type==='obj'?'feat':'task',p.id);return}
 // A release's triangle or label selects the release, as Show on map does: the editor opens it and the map highlights its work.
 const rm=e.target.closest('[data-rmk]');
 if(rm){const id=rm.dataset.rmk;selRel=selRel===id&&dr.classList.contains('open')?null:id;sel=null;q='';if(selRel)relShow(selRel);render();return}
 const tg=e.target.closest('[data-tog]');
 if(tg){const id=tg.dataset.tog;if(TOGK[id])S[TOGK[id]]=!S[TOGK[id]];else map[id].collapsed=!map[id].collapsed;render();return}
 const el=e.target.closest('[data-id]');
 if(el){sel=sel===el.dataset.id&&dr.classList.contains('open')?null:el.dataset.id;selRel=null;q='';render();return}
 if(sel||selRel||calOpen)closeEditor();
});
// Enter or Space selects a focused row, link tag or Gantt bar (.tk, .tmk, .tsum), as a click does.
views.addEventListener('keydown',e=>{
 if(e.target.closest('#gridv'))return;
 if(!(e.key==='Enter'||e.key===' '))return;const el=e.target.closest('.lr,.tll,.lk,.tk,.tmk,.tsum');if(!el||e.target!==el)return;e.preventDefault();
 if(el.dataset.tog){const k=TOGK[el.dataset.tog];S[k]=!S[k];render();return}
 // A link tag opens its link in the editor, ready to change its type.
 if(el.dataset.lk){go(el.dataset.lk,el.dataset.from);document.getElementById('lt-'+el.dataset.from)?.focus();return}
 sel=el.dataset.id;selRel=null;q='';render();const n=$('#f-name');if(n)n.focus();
});
$('#relv').addEventListener('click',e=>{
 if(!e.target.isConnected)return;
 const b=e.target.closest('button'),a=b&&b.dataset.act;
 if(b&&b.dataset.go){go(b.dataset.go);return}
 if(b&&b.dataset.rel){openRel(b.dataset.rel);return}
 if(a==='add-rel'){addRel();return}
 if(a==='rel-back'){openRel(null);return}
 if(a==='rel-edit'){selRel=relPage;sel=null;render();const n=$('#f-name');if(n)n.focus();return}
 if(a==='rel-map'){view='map';selRel=relPage;sel=null;tlReset=true;relShow(selRel);render();return}
 if(sel||selRel||calOpen)closeEditor();
});
$('#tal').addEventListener('click',e=>{
 if(e.target.closest('[data-cal]')){openCal(null);return}
 const m=e.target.closest('.amore');if(m){smryOpen=!smryOpen;$('#tal').classList.toggle('open',smryOpen);m.setAttribute('aria-expanded',smryOpen);return}
 const b=e.target.closest('[data-focus]');if(!b)return;const k=b.dataset.focus,cl=b.classList[0],had=document.activeElement===b;
 focus=focus===k?null:k;sel=null;selRel=null;render();
 // render() rebuilds the summary; keep keyboard focus on the same control
 if(had)$('#tal').querySelector(`.${cl}[data-focus="${k}"]`)?.focus();
});
$('#asof-btn').addEventListener('click',()=>openCal(null));
dr.addEventListener('focusin',e=>{const d=e.target.dataset;if(d.f||d.rf||d.lk)pend=JSON.stringify(S)});
// Chrome fires change for each finished segment of a date input; rebuilding the drawer then would drop focus mid-typing.
// Redraw once focus has landed, so the drawer puts it back on the field Tab moved to. Leaving for a drawer button skips
// the redraw: rebuilding the drawer between mousedown and mouseup would lose the click, and the button redraws anyway.
dr.addEventListener('focusout',e=>{const t=e.target;if(t.type!=='date'||!t.dataset.dirty||e.relatedTarget?.closest?.('#dr button'))return;setTimeout(()=>{if(t.dataset.dirty){delete t.dataset.dirty;render()}})});
// A date input reports half-typed years (0002-…) while typing; only accept a plausible full date.
const isoOk=v=>/^\d{4}-\d\d-\d\d$/.test(v)&&+v.slice(0,4)>=1900&&+v.slice(0,4)<=2200;
const pushPend=()=>{if(pend){histPush(pend);pend=null}};
dr.addEventListener('input',e=>{
 const t=e.target;if(t.tagName==='SELECT')return;
 if(t.id==='f-q'){const it=map[sel];if(it){q=t.value;$('#pick').innerHTML=pickList(it)}return}
 if(t.dataset.cf)return;
 const f=t.dataset.f,rf=t.dataset.rf,lk=t.dataset.lk;
 if(lk&&t.dataset.lf!=='note')return;
 if(!f&&!rf&&!lk)return;
 if(t.type==='date'&&t.value&&!isoOk(t.value))return;
 pushPend();
 if(rf){const r=S.releases.find(r=>r.id===selRel);if(r)r[rf]=t.value}
 else if(lk){const l=map[sel]?.deps.find(x=>x.id===lk);if(l)l.note=t.value}
 else{const it=map[sel];if(!it)return;if(f==='earliest')it.earliest=+t.value>0?Math.floor(+t.value):null;else it[f]=t.value;if(f==='key'||f==='ref'||f==='url'){const p=$('#f-tkl');if(p)p.innerHTML=tkSay(it);if(f==='url')t.toggleAttribute('aria-invalid',urlBad(it))}}
 S.sample=false;soft();
});
dr.addEventListener('change',e=>{
 const t=e.target,f=t.dataset.f;
 if(t.id==='f-rhide'){relHide=t.checked?selRel:null;render();return}
 // Priority (#73): typing n puts the task nth and shifts the rest down; blank takes it off the list.
 if(t.id==='f-prio'){const v=t.value.trim(),n=Math.floor(+v),r=C.rank[sel]||null;if(!map[sel]||(v?!(n>0)||n===r:!r)){render();return}mut(()=>prioPut(sel,v?n-1:null));return}
 if(t.dataset.rf==='status'){const r=S.releases.find(r=>r.id===selRel);if(r)mut(()=>{r.status=t.value});return}
 if(t.dataset.cf){const f=t.dataset.cf;mut(()=>{S.cal[f]=f==='len'?Math.max(1,Math.min(120,Math.round(+t.value)||14)):okd(t.value)});return}
 if(t.dataset.pf==='itemIds'){mut(()=>{S.itemIds=t.value==='key'?'key':'outline'});return}
 if(t.dataset.pf==='ticketUrl'){mut(()=>{S.ticketUrl=t.value.trim()});return}
 if(t.dataset.pf==='taskW'){mut(()=>{S.taskW=t.value==='fixed'?S.taskW||140:null});return}
 if(t.dataset.pf==='taskWpx'){const v=Math.round(+t.value);if(t.value!==''&&Number.isFinite(v))mut(()=>{S.taskW=Math.min(TWMAX,Math.max(TWMIN,v))});else render();return}
 if(t.dataset.pf==='taskLabel'){mut(()=>{S.taskLabel=t.value==='key'?'key':'full'});return}
 if(t.type==='date'&&(f||t.dataset.rf)){const o=t.dataset.rf?S.releases.find(r=>r.id===selRel):map[sel],k=f||t.dataset.rf;
  // activeElement reads <body> for a moment while Chrome moves between segments, so check focus after the event settles.
  const left=()=>document.activeElement!==t;
  if(o&&t.value!==(o[k]||'')){if(t.value&&!isoOk(t.value)){setTimeout(()=>{if(left()&&t.value&&!isoOk(t.value))t.value=o[k]||''});return}pushPend();o[k]=t.value;S.sample=false}
  t.dataset.dirty='1';soft();setTimeout(()=>{if(t.dataset.dirty&&left()){delete t.dataset.dirty;render()}});return}
 const it=map[sel];if(!it)return;
 if(t.dataset.lk){const lf=t.dataset.lf,l=it.deps.find(x=>x.id===t.dataset.lk);if(!l)return;if(lf==='note'){render();return}pend=null;mut(()=>{l[lf]=lf==='lag'?clampLag(t.value):t.value});return}
 if(t.dataset.dep){const d=t.dataset.dep;mut(()=>{it.deps=t.checked?[...it.deps,link(d)]:it.deps.filter(x=>x.id!==d)});return}
 if(f==='status')mut(()=>{const v=t.value,td=todayIso();it.status=v;if(v==='done')it.blocker='';
  if(it.type==='ext'){if(v==='delivered'){if(!it.doneOn)it.doneOn=td}else it.doneOn=''}
  if(it.type==='task'){if(v==='doing'){if(!it.startedOn)it.startedOn=td;it.doneOn=''}else if(v==='done'){if(!it.startedOn)it.startedOn=td;if(!it.doneOn)it.doneOn=td}else if(v==='todo'){it.startedOn='';it.doneOn=''}else it.doneOn=''}});
 else if(f==='rel')mut(()=>{it.rel=t.value});
 else if(f==='parent'&&it.type==='task')mut(()=>{placeItem(it.id,t.value,null);map[t.value].collapsed=false});
 // Milestones and externals keep their place in S.items, so their M#/X# code doesn't change.
 else if(f==='parent')mut(()=>{const p=map[t.value];it.parent=p&&(p.type==='obj'||p.type==='feat')?p.id:null;if(!it.parent){if(it.type==='ms')S.msCollapsed=false;else S.extCollapsed=false}for(let a=p;a;a=map[a.parent])a.collapsed=false});
 else if(['earliest','blocker','color'].includes(f))render();
});
dr.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.rl){const k=b.dataset.rl;relLst=relLst&&relLst[0]===selRel&&relLst[1]===k?null:[selRel,k];renderDrawer();return}
 if(b.dataset.cal){openCal(+b.dataset.cal||null);return}
 if(b.dataset.col!==undefined&&map[sel]){const c=b.dataset.col;mut(()=>{map[sel].color=c});return}
 if(b.dataset.go){go(b.dataset.go);return}
 if(b.dataset.rmdep){const d=b.dataset.rmdep;mut(()=>{map[sel].deps=map[sel].deps.filter(x=>x.id!==d)});return}
 if(b.dataset.unnudge){const l=map[sel]?.deps.find(x=>x.id===b.dataset.unnudge);if(l)mut(()=>{delete l.nudge});return}
 if(b.dataset.lko){const k=sel+'>'+b.dataset.lko;if(!edLk.delete(k))edLk.add(k);renderDrawer();document.getElementById('dlo-'+b.dataset.lko)?.focus();return}
 if(b.dataset.act==='pick'){edPick=edPick===sel?null:sel;q='';renderDrawer();(edPick?$('#f-q'):$('#f-pick'))?.focus();return}
 const a=b.dataset.act;
 if(a==='close')closeEditor();
 else if(a==='st-reset')mut(()=>{S.stepW={}});
 else if(a==='mvl'||a==='mvr'||a==='unpin')(C.isP(sel)?moveGate:moveTo)(sel,a==='unpin'?C.minOf(sel):C.step[sel]+(a==='mvl'?-1:1));
 else if(a==='rg-l'||a==='rg-r'||a==='rg-x'){const x=C.rel.find(x=>x.r.id===selRel);if(x)moveRelGate(x.r.id,a==='rg-x'?x.land:x.at+(a==='rg-l'?-1:1))}
 else if(a==='add-task')addItem('task',sel);
 else if(a==='add-feat')addItem('feat',sel);
 else if(a==='up'||a==='down')(view==='map'&&prioRows&&map[sel]?.type==='task'?prioMove:move)(sel,a==='up'?-1:1);
 else if(a==='del'){const it=map[sel],n=tasksUnder(it).length;arm(b,it.type==='task'||it.type==='ms'||it.type==='ext'?'Click again to delete':`Delete with ${n} ${n===1?'task':'tasks'}?`,()=>del(sel))}
 else if(a==='del-rel'){const id=selRel;arm(b,'Click again: tasks keep their place',()=>mut(()=>{S.releases=S.releases.filter(r=>r.id!==id);S.items.forEach(i=>{if(i.rel===id)i.rel=''});selRel=null}))}
});
ttl.addEventListener('input',()=>{S.title=ttl.value;save()});
ttl.addEventListener('change',()=>{if(!ttl.value.trim()){S.title='Untitled plan';ttl.value=S.title;save()}});
$('#undo').onclick=undo;
$('#exp').onclick=()=>{S.items.forEach(i=>i.collapsed=false);S.msCollapsed=false;S.extCollapsed=false;S.relCollapsed=false;render()};
$('#col').onclick=()=>{S.items.forEach(i=>{if(i.type==='feat')i.collapsed=true;if(i.type==='obj')i.collapsed=false});render()};
$('#crit').onclick=()=>{critOn=!critOn;render()};
// Link tags are a per-viewer preference too (localStorage 'planner.tags', '1' on, loaded in wiring.js), off by
// default (#66). T toggles them, like the button, unless focus is in a field.
$('#tags').onclick=()=>{tagsOn=!tagsOn;LS.set('planner.tags',tagsOn?'1':'');render()};
document.addEventListener('keydown',e=>{
 if(e.key.toLowerCase()!=='t'||e.ctrlKey||e.metaKey||e.altKey||/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'')||document.activeElement?.isContentEditable||$('#tags').disabled)return;
 e.preventDefault();$('#tags').click();
});

// Map zoom and full screen are view-only, so they skip mut(). The zoom level is a per-viewer
// preference (localStorage 'planner.mapzoom', loaded in wiring.js). renderBoard() redraws the
// map at mapZ, so it stays sharp and drag hit areas match what's drawn.
const ZMIN=.5,ZMAX=2,ZSTEPS=[.5,.67,.75,.8,.9,1,1.1,1.25,1.5,1.75,2];
let mapZ=1,zPend=null,zRaf=0,gz=null,fsOn=false;
const zClamp=v=>Number.isFinite(v)?Math.min(ZMAX,Math.max(ZMIN,v)):1;
// Zoom to z keeping the map point under (cx,cy) where it is; default is the middle of the map's visible part.
// Requests are batched to one redraw per frame.
function zoomTo(z,cx,cy){
 if(view!=='map'||drag||td||ld||lb||stD||pan?.on||lnd?.on)return;
 const r=board.getBoundingClientRect();
 zPend={z:zClamp(z),cx:cx??r.left+r.width/2,cy:cy??(Math.max(r.top,0)+Math.min(r.bottom,innerHeight))/2};
 if(!zRaf)zRaf=requestAnimationFrame(zoomApply);
}
function zoomApply(){
 zRaf=0;const p=zPend;zPend=null;
 if(!p||view!=='map'||!C||Math.abs(p.z-mapZ)<1e-4)return;
 // The labels column and the step header stay put, so a point under them anchors at the chart's visible edge.
 // Sideways that's the map's own offset; up and down it's the page's scroll.
 const r=board.getBoundingClientRect(),ax=p.cx-r.left-board.clientLeft,k=p.z/mapZ,top=()=>grid.querySelector('.hdr').getBoundingClientRect().bottom,c0=grid.querySelector('.chart');
 const ay=Math.max(p.cy,top()),x=hsGet('map')+Math.max(ax,geo.LW)-(c0?c0.offsetLeft:0),y=ay-(c0?c0.getBoundingClientRect().top:0);
 mapZ=p.z;LS.set('planner.mapzoom',String(mapZ));renderBoard();zoomUi();
 const c1=grid.querySelector('.chart');
 hsSet('map',(c1?c1.offsetLeft:0)+x*k-Math.max(ax,geo.LW));if(c1)scrollBy(0,c1.getBoundingClientRect().top+y*k-Math.max(ay,top()));
}
// Zoom is the map's own, so off the map it's hidden like the Rows switch rather than shown disabled.
function zoomUi(){const off=view!=='map',b=$('#zm-0');$('.zm>.seg').hidden=$('.zm>.tsep').hidden=off;$('#zm-out').disabled=mapZ<=ZMIN+1e-3;$('#zm-in').disabled=mapZ>=ZMAX-1e-3;b.textContent=Math.round(mapZ*100)+'%'}
$('#zm-in').onclick=()=>zoomTo(ZSTEPS.find(s=>s>mapZ+.005)??ZMAX);
$('#zm-out').onclick=()=>zoomTo([...ZSTEPS].reverse().find(s=>s<mapZ-.005)??ZMIN);
$('#zm-0').onclick=()=>zoomTo(1);
// Ctrl/Cmd + wheel, and trackpad pinch (Chrome, Edge and Firefox send it as Ctrl + wheel; Safari as gesture events).
board.addEventListener('wheel',e=>{
 if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();
 const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?400:1);
 zoomTo((zPend?zPend.z:mapZ)*2**(-Math.max(-25,Math.min(25,dy))/100),e.clientX,e.clientY);
},{passive:false});
board.addEventListener('gesturestart',e=>{e.preventDefault();gz=mapZ});
board.addEventListener('gesturechange',e=>{e.preventDefault();if(gz!==null)zoomTo(gz*e.scale,e.clientX,e.clientY)});
board.addEventListener('gestureend',e=>{e.preventDefault();gz=null});
// The Work breakdown column's width is a per-viewer preference too (localStorage 'planner.lbw', the
// width at 100% zoom, loaded in wiring.js; null is the default for the window size). It scales with
// the zoom. Drag its right edge or focus the edge and press Left/Right; double-click resets it.
// Below LBNARROW the owner and release pill hide (class lbn on #grid) so names keep the room.
const LBMIN=120,LBNARROW=240;
let lbW=null,lb=null,lbRaf=0,lbTap=null;
const lbMax=W=>Math.max(LBMIN,Math.floor(W*.6/mapZ));
const lbClamp=(v,W)=>Math.min(lbMax(W),Math.max(LBMIN,Math.round(v)));
const lbWidth=W=>lbW===null?(W<600?170:W<900?250:330):lbClamp(lbW,W);
const lbHtml=(w,W,kb)=>sepHandle('lbw','v','Drag to resize the Work breakdown column. Double-click to reset it',kb&&{label:'Work breakdown column width',min:LBMIN,max:Math.max(w,lbMax(W)),now:w});
// Redraw at width w (null: the default), keeping the first visible step where it was.
function lbSet(w){
 const sl=hsGet('map'),u=geo.cu(sl-geo.X0);
 lbW=w===null?null:lbClamp(w,board.clientWidth||960);renderBoard();
 if(sl>0)hsSet('map',geo.X0+geo.cx(u));
 LS.set('planner.lbw',lbW===null?'':String(lbW));
}
// Handled on #grid and stopped there, so a press on the edge never reaches the board's other drags.
// A second press within 500ms is the double-click that resets the width (counted here because
// preventing the press's default stops some browsers from sending dblclick, and touch never does).
grid.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.lbw'))return;e.stopPropagation();
 if(e.button!==0||drag||td||ld)return;e.preventDefault();
 const t=lbTap,dbl=t&&e.timeStamp-t.ts<500&&Math.abs(e.clientX-t.x)<6;lbTap=dbl?null:{ts:e.timeStamp,x:e.clientX};
 if(dbl)lbSet(null);
 lb={x0:e.clientX,w0:geo.LW0,w:geo.LW0,prev:lbW,on:false};
});
function lbMove(e){
 if(!lb)return;
 if(!lb.on){if(Math.abs(e.clientX-lb.x0)<3)return;lb.on=true;document.documentElement.classList.add('lbdrag')}
 e.preventDefault();lb.w=lb.w0+(e.clientX-lb.x0)/mapZ;
 if(!lbRaf)lbRaf=requestAnimationFrame(()=>{lbRaf=0;if(lb)lbSet(lb.w)});
}
function lbEnd(cancel){
 if(!lb)return;const l=lb;lb=null;cancelAnimationFrame(lbRaf);lbRaf=0;
 noClick=true;setTimeout(()=>{noClick=false},0);
 if(!l.on)return;lbTap=null;document.documentElement.classList.remove('lbdrag');
 lbSet(cancel?l.prev:l.w);
}
window.addEventListener('pointermove',lbMove,{passive:false});
window.addEventListener('pointerup',()=>lbEnd(false));
window.addEventListener('pointercancel',()=>lbEnd(true));
grid.addEventListener('keydown',e=>{
 if(!e.target.matches('.lbw')||(e.key!=='ArrowLeft'&&e.key!=='ArrowRight'))return;e.preventDefault();
 lbSet(geo.LW0+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?50:10));
 grid.querySelector('.lbw[tabindex]')?.focus({preventScroll:true});
});
// Step widths (#53). Each step can have its own width, saved with the plan (S.stepW: pixels at 100% zoom by step
// number) so everyone sees the same layout and line nudges land in the same place. Steps without one use the default
// width: a per-viewer preference (stDef; localStorage 'planner.stepw', loaded in wiring.js; null fits the steps to
// the window). There is no maximum; a step is never narrower than stMin(), which keeps fixed-width task boxes
// (S.taskW) inside it. Zoom scales everything on top.
// Drag a step header's right edge (.stw) to resize that step, live (stLive), saved with one mut() on release.
// Shift+drag changes the default width, so every step without its own width. Left/Right on a focused edge
// resize its step, Shift+Left/Right the default. A double-click resets the step (Shift: the default).
const STMIN=60;
let stDef=null,stD=null,stRaf=0,stTap=null,stLive=null;
const stClamp=v=>Math.max(STMIN,Math.round(v));
const stMin=()=>S.taskW?S.taskW+28:STMIN;
// Step k's own width at 100% zoom (0 when it uses the default), the one being dragged while it is.
const stOwn=k=>stLive&&stLive.k===k?stLive.w:Math.max(0,+S.stepW?.[k]||0);
// A handle on each visible step's right edge: x0 is the chart's left edge, ex the steps' edges, w0 their widths at 100% zoom.
const stHtml=(x0,ex,vs,w0)=>vs.map((k,i)=>sepHandle('stw','v',`Drag to resize step ${k}${stOwn(k)?' (its own width)':''}. Shift+drag resizes every step without its own width. Double-click to reset it`,{label:`Step ${k} width`,min:stMin(),now:w0[i]},` data-ci="${i}" style="left:${x0+ex[i+1]-6}px"`)).join('');
// Redraw at default width w (null: automatic). With u set, the point u steps into the chart stays at x=a in the board.
function stSet(w,u,a){
 stDef=w===null?null:stClamp(w);renderBoard();
 if(u!==null)hsSet('map',geo.LW+geo.X0+geo.cx(u)-a);
 LS.set('planner.stepw',stDef===null?'':String(stDef));
}
// Step k's own width set to w (null: back to the default), as one undo step.
function stPut(k,w){
 const o={...S.stepW};if(w===null){if(!(k in o))return;delete o[k]}else o[k]=w;
 mut(()=>{S.stepW=o});
}
// As with the Work breakdown edge: handled on #grid and stopped there, and a second press within 500ms resets.
// mb counts the steps before the dragged one that use the default width, and own says whether it has its own.
grid.addEventListener('pointerdown',e=>{
 const h=e.target.closest('.stw');if(!h)return;e.stopPropagation();
 if(e.button!==0||drag||td||ld)return;e.preventDefault();
 const ci=+h.dataset.ci,k=geo.vs[ci],all=e.shiftKey,at=()=>geo.LW+geo.X0+geo.ex[ci]-hsGet('map');
 const t=stTap,dbl=t&&e.timeStamp-t.ts<500&&Math.abs(e.clientX-t.x)<6;stTap=dbl?null:{ts:e.timeStamp,x:e.clientX};
 if(dbl){if(all)stSet(null,ci,at());else stPut(String(k),null)}
 const own=!!stOwn(k);
 stD={x0:e.clientX,ci,k,all,own,mb:geo.vs.slice(0,ci).filter(s=>!stOwn(s)).length,a:at(),sl:hsGet('map'),cw:all?geo.CW:geo.ex[ci+1]-geo.ex[ci],w0:geo.w0[ci],gw:parseFloat(grid.style.width),prev:stDef,w:null,on:false};
});
// The dragged edge follows the pointer. On its own, the step's left edge stays put. With Shift, the dragged step's
// left edge stays put (a), or the map's start does when that would scroll past it; when the dragged step has its own
// width, the default-width steps before it share the move. The map keeps at least its starting width meanwhile, so
// the scroll is never clamped.
function stMove(e){
 if(!stD)return;const s=stD,dx=e.clientX-s.x0;
 if(!s.on){if(Math.abs(dx)<3)return;s.on=true;document.documentElement.classList.add('stdrag');grid.style.minWidth=s.gw+'px'}
 e.preventDefault();
 if(!s.all)s.w=Math.max(stMin(),Math.round((s.cw+dx)/mapZ));
 else{const n=s.mb+1;s.w=(s.own?s.cw+dx/Math.max(1,s.mb):s.sl+s.mb*dx<0?(n*s.cw-s.sl+dx)/n:s.cw+dx)/mapZ}
 if(!stRaf)stRaf=requestAnimationFrame(()=>{stRaf=0;if(stD)stShow(stD)});
}
function stShow(s){if(s.all)stSet(s.w,s.own?0:s.ci,s.own?geo.LW+geo.X0-s.sl:s.a);else{stLive={k:s.k,w:s.w};renderBoard()}}
function stEnd(cancel){
 if(!stD)return;const s=stD;stD=null;cancelAnimationFrame(stRaf);stRaf=0;
 noClick=true;setTimeout(()=>{noClick=false},0);
 if(!s.on)return;stTap=null;document.documentElement.classList.remove('stdrag');grid.style.minWidth='';
 if(s.all){stShow(cancel?{...s,w:s.prev}:s);return}
 stLive=null;
 if(cancel||s.w===null||s.w===s.w0)renderBoard();else stPut(String(s.k),s.w);
}
window.addEventListener('pointermove',stMove,{passive:false});
window.addEventListener('pointerup',()=>stEnd(false));
window.addEventListener('pointercancel',()=>stEnd(true));
// Shift+keys keep the step at the visible chart's left edge in place, as lbSet does; focus stays on the edge.
grid.addEventListener('keydown',e=>{
 if(!e.target.matches('.stw')||(e.key!=='ArrowLeft'&&e.key!=='ArrowRight'))return;e.preventDefault();
 const ci=+e.target.dataset.ci,dw=e.key==='ArrowLeft'?-10:10,sl=hsGet('map');
 if(e.shiftKey)stSet(geo.CW0+dw,sl>0?geo.cu(sl-geo.X0):null,geo.LW);else stPut(String(geo.vs[ci]),Math.max(stMin(),geo.w0[ci]+dw));
 grid.querySelector(`.stw[data-ci="${ci}"]`)?.focus({preventScroll:true});
});
// The map timeline's height is a per-viewer preference too (localStorage 'planner.tlh', loaded in wiring.js): the
// height of its dated rows' box (.tlb) in pixels, which the map zoom leaves alone like the rest of the timeline; null
// is automatic, as tall as its rows up to TLAUTO. The timeline is pinned in the header, so the box stays between
// TLMIN (its date row and two rows) and tlMax(), which keeps the whole timeline within 70% of the window under the
// toolbar. Drag the open timeline's bottom edge (.tlrz) or focus it and press Up/Down; double-click resets it.
const TLMIN=103,TLAUTO=380;
let tlH=null,tz=null,tzRaf=0,tzTap=null;
const tlMax=()=>Math.max(TLMIN,Math.floor((innerHeight-(parseFloat(document.documentElement.style.getPropertyValue('--stk'))||0))*.7)-50);
const tlClamp=v=>Math.min(tlMax(),Math.max(TLMIN,Math.round(v)));
// The box's height when chosen, or the automatic one's cap.
const tlBody=()=>tlH===null?Math.min(TLAUTO,tlMax()):tlClamp(tlH);
// The box's height as drawn, for drags and keys to start from.
const tlNow=()=>grid.querySelector('.tl .tlb')?.offsetHeight||geo.TBH;
function tlSet(h){
 tlH=h===null?null:tlClamp(h);renderBoard();
 LS.set('planner.tlh',tlH===null?'':String(tlH));
}
// As with the Work breakdown edge: handled on #grid and stopped there, and a second press within 500ms resets.
grid.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.tlrz'))return;e.stopPropagation();
 if(e.button!==0||drag||td||ld)return;e.preventDefault();
 const t=tzTap,dbl=t&&e.timeStamp-t.ts<500&&Math.abs(e.clientY-t.y)<6;tzTap=dbl?null:{ts:e.timeStamp,y:e.clientY};
 if(dbl)tlSet(null);
 const h=tlNow();tz={y0:e.clientY,h0:h,h,prev:tlH,on:false};
});
function tzMove(e){
 if(!tz)return;
 if(!tz.on){if(Math.abs(e.clientY-tz.y0)<3)return;tz.on=true;document.documentElement.classList.add('tzdrag')}
 e.preventDefault();tz.h=tz.h0+e.clientY-tz.y0;
 if(!tzRaf)tzRaf=requestAnimationFrame(()=>{tzRaf=0;if(tz)tlSet(tz.h)});
}
function tzEnd(cancel){
 if(!tz)return;const z=tz;tz=null;cancelAnimationFrame(tzRaf);tzRaf=0;
 noClick=true;setTimeout(()=>{noClick=false},0);
 if(!z.on)return;tzTap=null;document.documentElement.classList.remove('tzdrag');
 tlSet(cancel?z.prev:z.h);
}
window.addEventListener('pointermove',tzMove,{passive:false});
window.addEventListener('pointerup',()=>tzEnd(false));
window.addEventListener('pointercancel',()=>tzEnd(true));
grid.addEventListener('keydown',e=>{
 if(!e.target.matches('.tlrz')||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;e.preventDefault();
 tlSet(tlNow()+(e.key==='ArrowUp'?-1:1)*(e.shiftKey?50:10));
 grid.querySelector('.tlrz')?.focus({preventScroll:true});
});
// The limit follows the window's height: redraw when it changes the box's height.
addEventListener('resize',()=>{if(C&&view==='map'&&grid.querySelector('.tlrz')&&tlBody()!==geo.TB)renderBoard()});
// Side panel width is a per-viewer preference too (localStorage 'planner.drw' for the editor, which Plan
// settings and Release share, and 'planner.hpw' for History; loaded in wiring.js;
// null is the default). Drag a panel's left edge (.drh, a sibling of the panel, so re-renders keep it) or
// focus it and press Left/Right; double-click resets it. app.css keeps the width between DRMIN and 70% of
// the window as the window changes; drMax/drNow work out the same numbers here.
const DRMIN=440,pnW={drw:null,hpw:null};
let drD=null,drRaf=0,drTap=null;
const drMax=()=>Math.max(DRMIN,Math.floor(innerWidth*.7));
const drNow=k=>Math.round(Math.min(innerWidth,Math.max(DRMIN,Math.min(pnW[k]??DRMIN,innerWidth*.7))));
function drAria(){for(const h of document.querySelectorAll('.drh')){h.setAttribute('aria-valuemin',DRMIN);h.setAttribute('aria-valuemax',drMax());h.setAttribute('aria-valuenow',drNow(h.dataset.pw))}}
function drApply(k){const r=document.documentElement.style;if(pnW[k]===null)r.removeProperty('--'+k);else r.setProperty('--'+k,pnW[k]+'px');drAria()}
// Set panel width k to w (null: the default), within the limits unless exact (a cancelled drag restores as it was).
function drSet(k,w,exact){
 pnW[k]=w===null||exact?w:Math.min(drMax(),Math.max(DRMIN,Math.round(w)));drApply(k);
 LS.set('planner.'+k,pnW[k]===null?'':String(pnW[k]));
}
// The press is stopped at the edge, and the click-outside check in wiring.js counts the edge as inside its
// panel, so neither the map nor click-outside sees it. A second press within 500ms is the double-click.
for(const h of document.querySelectorAll('.drh')){
 h.addEventListener('pointerdown',e=>{
  e.stopPropagation();if(e.button!==0)return;e.preventDefault();
  const k=h.dataset.pw,t=drTap,dbl=t&&t.k===k&&e.timeStamp-t.ts<500&&Math.abs(e.clientX-t.x)<6;drTap=dbl?null:{k,ts:e.timeStamp,x:e.clientX};
  if(dbl)drSet(k,null);
  drD={k,x0:e.clientX,w0:drNow(k),w:drNow(k),prev:pnW[k],on:false};
 });
 h.addEventListener('keydown',e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;e.preventDefault();
  const k=h.dataset.pw;drSet(k,drNow(k)+(e.key==='ArrowLeft'?1:-1)*(e.shiftKey?50:10));
 });
}
// The edge follows the pointer: dragging left widens the panel. Redrawn once per frame; only the width changes.
function drMove(e){
 if(!drD)return;
 if(!drD.on){if(Math.abs(e.clientX-drD.x0)<3)return;drD.on=true;document.documentElement.classList.add('drdrag')}
 e.preventDefault();drD.w=drD.w0-(e.clientX-drD.x0);
 if(!drRaf)drRaf=requestAnimationFrame(()=>{drRaf=0;if(drD)drSet(drD.k,drD.w)});
}
function drEnd(cancel){
 if(!drD)return;const d=drD;drD=null;cancelAnimationFrame(drRaf);drRaf=0;
 noClick=true;setTimeout(()=>{noClick=false},0);
 if(!d.on)return;drTap=null;document.documentElement.classList.remove('drdrag');
 if(cancel)drSet(d.k,d.prev,true);else drSet(d.k,d.w);
}
window.addEventListener('pointermove',drMove,{passive:false});
window.addEventListener('pointerup',()=>drEnd(false));
window.addEventListener('pointercancel',()=>drEnd(true));
window.addEventListener('resize',drAria);
// Full screen hides the sidebar, header and tallies (the Legend button still works), and asks the browser for real full screen
// when it can. Without the Fullscreen API (or if the browser refuses) the page still fills the window.
function fullScreen(on){
 fsOn=on;$('#app').classList.toggle('fullmap',on);
 const b=$('#fs-btn');b.setAttribute('aria-pressed',String(on));const l=on?'Exit full screen':'Full screen';b.setAttribute('aria-label',l);b.title=l+(on?'. Esc also exits.':': hide the sidebar and header. Esc exits.');
 const de=document.documentElement;
 try{if(on&&!document.fullscreenElement&&de.requestFullscreen)Promise.resolve(de.requestFullscreen()).catch(()=>{});
  else if(!on&&document.fullscreenElement)Promise.resolve(document.exitFullscreen()).catch(()=>{})}catch(_){}
 if(C)renderView();
}
$('#fs-btn').onclick=()=>fullScreen(!fsOn);
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&fsOn)fullScreen(false)});
const exportText=()=>JSON.stringify({title:S.title,tl:S.tl,msCollapsed:S.msCollapsed,extCollapsed:S.extCollapsed,relCollapsed:S.relCollapsed,itemIds:S.itemIds,ticketUrl:S.ticketUrl,stepW:S.stepW,taskW:S.taskW,taskLabel:S.taskLabel,cal:S.cal,releases:S.releases,prio:S.prio,items:S.items},null,1);
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&ld){lkEnd(true);return}
 if(e.key==='Escape'&&lnd){lnEnd(true);return}
 if(e.key==='Escape'&&drag){dragEnd(true);return}
 if(e.key==='Escape'&&rowMv?.on){rowMvEnd(true,true);return}
 if(e.key==='Escape'&&td){tdEnd(true);return}
 if(e.key==='Escape'&&lb){lbEnd(true);return}
 if(e.key==='Escape'&&stD){stEnd(true);return}
 if(e.key==='Escape'&&drD){drEnd(true);return}
 // Esc closes the topmost thing first: a dialog (not the conflict one, which needs an answer), a menu, a side panel, then full screen.
 if(e.key==='Escape'){const o=document.querySelector('.ov:not([hidden]):not(#cfd)');if(o){dlgClose(o);return}if(menuOn){menuClose(true);return}if(histOpen&&!sel&&!selRel&&!calOpen){histOpen=false;renderHist();$('#hist-btn').focus();return}if(sel||selRel||calOpen)closeEditor();else if(fsOn)fullScreen(false)}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'')){e.preventDefault();undo()}
});

// ======================================================================= views
function renderView(){
 board.hidden=view!=='map';$('#gridv').hidden=view!=='grid';$('#ganttv').hidden=view!=='gantt';$('#relv').hidden=view!=='rel';
 // View tabs (APG tabs): the chosen one is the only tab stop; arrow keys move between them (wiring.js).
 document.querySelectorAll('.tabs [data-view]').forEach(b=>{const on=b.dataset.view===view;b.setAttribute('aria-selected',on);b.tabIndex=on?0:-1});
 const rv=view==='rel';for(const s of ['#flt-btn','#vw-btn','#exp','#col','#crit','#tags','#unnudge'])$(s).disabled=rv;if(rv&&(menuOn==='flt'||menuOn==='vwl'))menuSet(menuOn,false);$('#fltsum').hidden=rv||!fltOn();zoomUi();
 // The map's Rows switch (#73) shows only on the map. Priority rows have no objective or feature rows to expand or collapse.
 const pr=view==='map'&&prioRows;$('#rows-sw').hidden=$('#rows-sep').hidden=view!=='map';
 syncSeg($('#rows-sw'),'rows',prioRows?'prio':'tree');
 for(const s of ['#exp','#col']){const b=$(s);if(pr)b.disabled=true;b.title=pr?'Priority rows have no objectives or features to expand or collapse':''}
 $('#lgd').dataset.view=view==='map'||view==='gantt'?view:'list';$('#lgd-on').textContent={map:'Dependency map',grid:'Grid',gantt:'Gantt',rel:'Releases'}[view];
 lastVW=views.clientWidth;
 if(view==='map')renderBoard();else if(view==='grid')renderGrid();else if(view==='gantt')renderGantt();else renderRelv();
}
function renderGantt(){
 const el=$('#ganttv'),W=el.clientWidth||1000,LW=W<700?190:320;
 const TL=renderTimeline(rowsVisible(),W,LW,true);el.innerHTML=TL.html+HSB;hsFit('gantt');
 // Opening the view puts today in the middle of the dates; after that a redraw keeps the sideways place.
 if(tlReset&&el.querySelector('.tlb')){hsSet('gantt',TL.tx-LW-(W-LW)/2);tlReset=false}
}

// ----------------------------------------------------------------------- releases
function openRel(id){view='rel';relPage=id||null;sel=null;selRel=null;calOpen=false;gsel=null;$('#app').classList.remove('railopen');render()}
// Opens the objectives and features holding a release's tasks and the outside tasks they wait on, so every one of them has its own bar on the map.
function relShow(id){const x=C.rel.find(x=>x.r.id===id);if(x)for(const d of [...x.ids,...x.up])for(let p=map[map[d].parent];p;p=map[p.parent])p.collapsed=false}
// What's left to release it (#70): a part per kind with something open, k naming its list in relStats() and t its wording.
const relLeft=x=>[['todo','task','tasks','left in the release'],['up','prerequisite','prerequisites','outside it'],['ms','milestone','milestones','not reached'],['xt','external','externals','not delivered']].filter(([k])=>x[k].length).map(([k,a,b,w])=>({k,t:`${x[k].length} ${x[k].length===1?a:b} ${w}`}));
// The same in a few words, for its label in the map's Releases row.
const relLeftShort=x=>x.todo.length?`${x.todo.length} left`:x.need.size?`waiting on ${x.need.size}`:'ready';
function relSay(x){
 const why=[x.after.length?`${x.after.map(t=>esc(C.lbl[t.id])).join(', ')} ${x.after.length===1?'is':'are'} due after the release date`:'',x.xlate.length?`it waits on ${x.xlate.map(d=>esc(C.lbl[d])).join(', ')}, expected after the release date`:''].filter(Boolean).join('; ');
 return (x.od?`<p class="dsay"><b class="ltc">Overdue by ${days(x.od)}</b>.</p>`:'')+(x.rk?`<p class="dsay"><b class="ltc">At risk:</b> ${why}.</p>`:'');
}
function relFlag(x){return x.od?`<i class="chip late">Overdue ${x.od}d</i>`:x.rk?'<i class="chip late rk" title="Work due after the release date">At risk</i>':''}
function relListHtml(){
 const un=C.order.filter(t=>!C.relOf[t.id]).length;
 return `<div class="rh"><h2>Releases <span class="muted">${C.rel.length}</span></h2><button class="btn" data-act="add-rel">Add release</button></div>`+(C.rel.length?`<div class="rl">${C.rel.map(x=>{const pct=x.ts.length?Math.round(x.done/x.ts.length*100):0;return `<button class="rr" data-rel="${esc(x.r.id)}"><span class="rn"><b>${esc(x.r.name)||'Untitled release'}</b><span>${esc(x.r.target)||'No target set'}${x.due!==null?` · due ${fd(x.due)}`:''}</span>${relFlag(x)}</span><span class="pg" title="${pct}% of tasks done"><i style="width:${pct}%"></i></span><span class="rf"><b>${x.done}</b> of ${x.ts.length} done</span><span class="rf">${x.land?`Lands after step <b>${x.land}</b>`:'No tasks yet'}</span><span class="rf${x.blk?' red':''}"><b>${x.blk}</b> blocked</span><span class="rf"><b>${x.up.length}</b> needed from outside${x.xt.length?`, <b>${x.xt.length}</b> external`:''}</span><span class="chip st ${x.r.status}">${RST[x.r.status]}</span></button>`}).join('')}</div><p class="muted">${un?`${un} ${un===1?'task is':'tasks are'} not in any release.`:'Every task is in a release.'} Click a release to open its page.</p>`:'<p class="muted">No releases yet. Add one, then assign features or tasks to it from their editor.</p>');
}
function relPageHtml(x){
 const r=x.r,pct=x.ts.length?Math.round(x.done/x.ts.length*100):0,k=(v,l,c)=>`<div class="kpi${c?' '+c:''}"><b>${v}</b><span>${l}</span></div>`;
 const chips=(ids,none)=>`<div class="ilist">${ids.map(d=>itemChip(d,{all:true})).join('')||`<p class="muted">${none}</p>`}</div>`;
 const rows=x.ts.map(t=>`<tr><td class="gcd">${esc(C.lbl[t.id])}</td><td><button class="lnk" data-go="${esc(t.id)}" title="${esc(t.name)}">${esc(t.name)}</button></td><td>${esc(t.owner)}</td><td>${cellHtml(t,'status')}</td><td>${C.step[t.id]}</td><td>${t.due?fd(dn(t.due)):''}</td><td>${flagsHtml(t)}</td></tr>`).join('');
 return `<div class="relp"><button class="btn quiet" data-act="rel-back">${icn('chev-left')}All releases</button>
 <div class="relp-h"><h2>${esc(r.name)||'Untitled release'}</h2><span class="chip st ${r.status}">${RST[r.status]}</span>${relFlag(x)}<span class="grow"></span><button class="btn" data-act="rel-map"${x.ts.length?'':' disabled'}>Show on map</button><button class="btn pri" data-act="rel-edit">Edit release</button></div>
 <p class="muted">${esc(r.target)||'No target set'}${x.due!==null?` · due ${fd(x.due)}`:''}</p>
 <div class="kpis relp-k">${k(`${x.done}/${x.ts.length}`,'tasks done')}${k(pct+'%','complete')}${x.land?k('Step '+x.land,'last task lands'):''}${k(x.blk,'blocked or held up',x.blk?'bad':'')}${k(x.up.length,'needed from outside')}${x.xt.length?k(x.xt.length,'external, not delivered'):''}</div>
 <div class="pg" title="${pct}% of tasks done"><i style="width:${pct}%"></i></div>${relSay(x)}
 <h3>Tasks <span>${x.ts.length}</span></h3>${rows?`<div class="relp-tw"><table class="relp-t"><thead><tr><th>Code</th><th>Task</th><th>Owner</th><th>Status</th><th>Step</th><th>Due</th><th>Flags</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted">No tasks yet. Assign a feature or task to this release from its editor.</p>'}
 <div class="relp-g"><section><h3>Features <span>${x.feats.length}</span></h3>${chips(x.feats,'Assign a feature from its editor.')}</section>
 <section><h3>Needed from outside <span>${x.up.length}</span></h3>${chips(x.up,'This release depends only on its own work.')}${x.xt.length?`<h3>Waiting on external teams <span>${x.xt.length}</span></h3>${chips(x.xt,'')}`:''}</section>
 <section><h3>Notes</h3>${r.notes.trim()?`<p class="relp-nt">${esc(r.notes)}</p>`:'<p class="muted">No notes. Add scope or release criteria with Edit release.</p>'}</section></div></div>`;
}
function renderRelv(){const x=relPage&&C.rel.find(x=>x.r.id===relPage);$('#relv').innerHTML=x?relPageHtml(x):relListHtml()}
function renderRailRels(){
 const on=id=>view==='rel'&&relPage===id;
 $('#rail-rel-n').textContent=C.rel.length;
 $('#rail-rel-l').innerHTML=railRow({on:on(null),attrs:' data-rp=""',name:'All releases'})+C.rel.map(x=>railRow({on:on(x.r.id),attrs:` data-rp="${esc(x.r.id)}" title="${esc(x.r.name)}${x.od?', overdue':x.rk?', at risk':''}"`,dot:`rail-rel-d ${x.r.status}${x.od||x.rk?' bad':''}`,name:esc(x.r.name)||'Untitled release',trail:`${x.done}/${x.ts.length}`})).join('');
}
