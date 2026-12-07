// Link routing for the map: poly, route, fanOut, laneOut, xings, tagAt. Ported from the classic links.js (kept in web/test/classic/) with types;
// the shapes are frozen (decision 9), so the bodies stay line for line with the original. Golden-tested.
// Line-for-line port: `!` marks indexes the original always had in range.
export type Pt = [number, number];
/** One end of a link on the map: x, y the point; c the bar's centre; d +1 leaving right, -1 left; v an upright end
 * (milestone or external top/bottom) with vd its offset; hh half the bar's height; sl how far ends may spread; m free
 * room beside it; row its row; ms a milestone. */
export interface Port { x: number; y: number; c: number; d: number; v?: boolean; vd: number; hh: number; sl: number; m?: number; row: number; ms?: boolean }
export interface Route { p: Pt[]; ks: string[]; lim: Record<string, [number, number, number]> }
interface Run { t: RouteTask; k: string; v: boolean; v0: number; g0: number; gw: number; d: number; len: number; lo: number; hi: number; sp: number }
export interface RouteTask { a: Port; b: Port; ln: Record<string, number>; R: Route; set: Set<string>; bb: [number, number, number, number] }
export function poly(p: Pt[]): [string, Pt[]] {
 const pts=p.filter((q,i)=>i===0||Math.abs(q[0]-p[i-1]![0])+Math.abs(q[1]-p[i-1]![1])>.5);
 let d=`M${pts[0]![0]},${pts[0]![1]}`;
 for(let i=1;i<pts.length-1;i++){const [x0,y0]=pts[i-1]!,[x1,y1]=pts[i]!,[x2,y2]=pts[i+1]!,l1=Math.hypot(x1-x0,y1-y0),l2=Math.hypot(x2-x1,y2-y1),r=Math.min(5,l1/2,l2/2);
  d+=`L${x1-(x1-x0)/l1*r},${y1-(y1-y0)/l1*r}Q${x1},${y1} ${x1+(x2-x1)/l2*r},${y1+(y2-y1)/l2*r}`}
 const L=pts[pts.length-1]!;return [d+`L${L[0]},${L[1]}`,pts];
}
// Corner points of a link's line from port a to port b (p), with what each segment is (ks) and how far
// it may be nudged by hand (#36). Pieces: s and e, the stubs leaving and entering a bar (they stay within
// the bar's height, a.sl/b.sl around its centre c); x, the channel between them; a and b, a detour's channels
// beside the item it leaves or enters (out to M from it, or across the free room beside it, m, when wider: #53);
// y, the detour itself (between the two items' rows); '' is fixed. ln holds each piece's lane (#40), how far its
// automatic place moves off the default: x, a and b away from the bar they sit beside, y down (or up when negative).
// lim[k] is [automatic place, lowest, highest]. nz holds the nudges in drawn pixels; a nudged piece moves off its
// automatic place and stops at its limits. With no nudges the route is the automatic one.
export function route(a: Port, b: Port, ln: Record<string, number>, RH: number, nz: Record<string, number> = {}, M = 0): Route {
 const st=9,dir=b.c>a.c?1:-1,lim:Route['lim']={},out1=(p?:Port)=>Math.max(M,(p?.m||0)-2*st);
 const nv=(k:string,v:number,lo:number,hi:number)=>{const L=lim[k]=[v,Math.min(lo,v),Math.max(hi,v)];return nz[k]?Math.max(L[1],Math.min(L[2],v+nz[k])):v};
 const out=(p:Pt[],ks:string[]):Route=>({p,ks,lim});
 const ycv=()=>{const e1=a.c+dir*((a.v?a.vd:a.hh)+3),e2=b.c-dir*((b.v?b.vd:b.hh)+3);return nv('y',b.c-dir*RH/2+(ln.y||0),Math.min(e1,e2),Math.max(e1,e2))};
 const ch=(k:string,p:Port,d:number)=>{const e=p.x,M2=out1(p);return nv(k,e+d*(st+(ln[k]||0)),Math.min(e+d*st,e+d*(st+M2)),Math.max(e+d*st,e+d*(st+M2)))};
 if(a.v&&b.v){const sy=a.y+dir*a.vd,ty=b.y-dir*b.vd;if(Math.abs(a.x-b.x)<1)return out([[a.x,sy],[b.x,ty]],['']);const yc=ycv();return out([[a.x,sy],[a.x,yc],[b.x,yc],[b.x,ty]],['','y',''])}
 const ay=a.v?a.y:nv('s',a.y,a.c-a.sl,a.c+a.sl),by=b.v?b.y:nv('e',b.y,b.c-b.sl,b.c+b.sl);
 if(a.v){const sy=a.y+dir*a.vd;if((b.x-a.x)*b.d>=st)return out([[a.x,sy],[a.x,by],[b.x,by]],['','e']);const yc=ycv(),bx=ch('b',b,-b.d);return out([[a.x,sy],[a.x,yc],[bx,yc],[bx,by],[b.x,by]],['','y','b','e'])}
 if(b.v){const ty=b.y-dir*b.vd;if((b.x-a.x)*a.d>=st)return out([[a.x,ay],[b.x,ay],[b.x,ty]],['s','']);const ax=ch('a',a,a.d),yc=ycv();return out([[a.x,ay],[ax,ay],[ax,yc],[b.x,yc],[b.x,ty]],['s','a','y',''])}
 // pl and ph: the ends setting the channel's lower and upper limits.
 let lo=-1e9,hi=1e9,pl:Port|undefined,ph:Port|undefined;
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
export function fanOut(rts: { a: Port; b: Port }[], zf: number, D: number) {
 const ends:Record<string,[Port,Port][]>={};
 for(const t of rts)for(const [e,o] of [[t.a,t.b],[t.b,t.a]] as [Port,Port][])(ends[e.row+':'+Math.round(e.x)+(e.v?(o.c>e.c?'v':'^'):'')]??=[]).push([e,o] as [Port,Port]);
 const vk=(e:Port,o:Port):[number,number]=>{const s=o.x<e.x-.5?0:o.x>e.x+.5?2:1,d=Math.abs(o.row-e.row);return [s,s===0?d:s===2?-d:0]};
 for(const g of Object.values(ends)){
  const n=g.length,e0=g[0]![0];if(n<2)continue;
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
export function laneOut(rts: RouteTask[], go: (t: RouteTask) => void, sp: number, gx: (v: number) => number[], gy: (v: number) => number[]) {
 const isL=(k:string)=>!!k&&'xaby'.includes(k),seg=(t:RouteTask,k:string):[Pt,Pt]=>{const j=t.R.ks.indexOf(k);return [t.R.p[j]!,t.R.p[j+1]!]};
 const span=(a:Pt,b:Pt,i:number):[number,number]=>[Math.min(a[i]!,b[i]!),Math.max(a[i]!,b[i]!)];
 const re=(t:RouteTask)=>{go(t);const xs=t.R.p.map(p=>p[0]),ys=t.R.p.map(p=>p[1]);t.bb=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
 // Pieces of other lines running alongside t's piece k (closer than a lane, overlapping it), counting only fixed and placed ones.
 const near=(t:RouteTask,k:string)=>{const [p,q]=seg(t,k),i=k==='y'?1:0,[lo,hi]=span(p,q,1-i);let n=0;
  // A line whose bounding box is out of reach has no piece that counts (#319).
  for(const u of rts){const B=u.bb;if(u===t||p[i]<=B[i]-sp*.8||p[i]>=B[i+2]!+sp*.8||B[1-i]!>=hi+1||B[3-i]!<=lo-1)continue;u.R.ks.forEach((kk,j)=>{if(isL(kk)&&!u.set.has(kk))return;const a=u.R.p[j]!,b=u.R.p[j+1]!;if(Math.abs(a[i]-b[i])>.5||Math.abs(a[i]-p[i])>=sp*.8)return;const [l2,h2]=span(a,b,1-i);if(h2>l2&&l2<hi+1&&lo<h2+1)n++})}
  return n};
 const cross=(t:RouteTask)=>{let n=0;const [x0,y0,x1,y1]=t.bb;for(const u of rts){const B=u.bb;if(u!==t&&B[0]<=x1&&x0<=B[2]&&B[1]<=y1&&y0<=B[3])n+=xings(t.R.p,u.R.p)}return n};
 for(const t of rts){t.set=new Set();re(t)}
 // A run's place is v0+d*ln for a channel (d: the way away from its bar) and v0+ln for a detour.
 const runs:Run[]=rts.flatMap(t=>t.R.ks.filter(isL).map(k=>{const [p,q]=seg(t,k),[v0,L,H]=t.R.lim[k]!,v=k!=='y',[g0,g1,gw=0]=(v?gx:gy)(v0) as [number,number,number?];
  return {sp:0,t,k,v,v0,g0,gw,d:k==='x'?(t.b.d>0?-1:1):k==='a'?t.a.d:k==='b'?-t.b.d:1,len:Math.abs(p[0]-q[0])+Math.abs(p[1]-q[1]),lo:Math.max(L,g0)-.5,hi:Math.min(H,g1)+.5}}));
 const ng:Record<number,number>={};for(const r of runs)if(r.v)ng[r.g0]=(ng[r.g0]||0)+1;
 for(const r of runs)r.sp=sp+(r.v&&r.gw>.5?r.gw/(ng[r.g0]!+1):0);
 const at=(r:Run)=>r.v0+r.d*(r.t.ln[r.k]||0),ok=(r:Run,x:number)=>x>=r.lo&&x<=r.hi;
 runs.sort((r,s)=>s.len-r.len);
 for(const r of runs){
  let best:[number,number]|null=null;
  for(let i=0,j=0;i<12;i++){const o=r.v?i*r.sp:(i%2?1:-1)*Math.ceil(i/2)*sp;if(!ok(r,r.v0+r.d*o))continue;r.t.ln[r.k]=o;re(r.t);const s=near(r.t,r.k)*1e3+cross(r.t)*10+j++;if(!best||s<best[0])best=[s,o]}
  r.t.ln[r.k]=best?best[1]:0;re(r.t);r.t.set.add(r.k);
 }
 for(let pass=0;pass<2;pass++)for(const r of runs)for(const s of runs){
  // The cheap distance test first (#319): seg() and span() only read the routes, so the order doesn't change the result.
  if(r.t===s.t||r.v!==s.v)continue;const pr=at(r),ps=at(s);if(Math.abs(pr-ps)<.5||Math.abs(pr-ps)>3*Math.max(r.sp,s.sp))continue;
  const i=r.v?1:0,[a0,a1]=span(...seg(r.t,r.k),i),[b0,b1]=span(...seg(s.t,s.k),i);
  if(a1<b0||b1<a0||!ok(r,ps)||!ok(s,pr))continue;
  const n0=near(r.t,r.k)+near(s.t,s.k),c0=cross(r.t)+cross(s.t),o0:[number,number]=[r.t.ln[r.k]!,s.t.ln[s.k]!];
  r.t.ln[r.k]=(ps-r.v0)/r.d;s.t.ln[s.k]=(pr-s.v0)/s.d;re(r.t);re(s.t);
  if(near(r.t,r.k)+near(s.t,s.k)>n0||cross(r.t)+cross(s.t)>=c0){[r.t.ln[r.k],s.t.ln[s.k]]=o0;re(r.t);re(s.t)}
 }
}
// How often two right-angled lines cross (touching ends don't count).
function xings(p: Pt[], q: Pt[]) {
 let n=0;
 for(let i=1;i<p.length;i++)for(let j=1;j<q.length;j++){
  const a=p[i-1]!,b=p[i]!,c=q[j-1]!,d=q[j]!,ah=Math.abs(a[1]-b[1])<.5;if(ah===(Math.abs(c[1]-d[1])<.5))continue;
  const [h0,h1,v0,v1]=ah?[a,b,c,d]:[c,d,a,b],x=v0[0],y=h0[1];
  if(x>Math.min(h0[0],h1[0])&&x<Math.max(h0[0],h1[0])&&y>Math.min(v0[1],v1[1])&&y<Math.max(v0[1],v1[1]))n++;
 }
 return n;
}
// Where a link's tag goes on its line (pts): the middle of a long level piece, else a row's centre on an upright one,
// preferring rows where it doesn't cover a bar (free). hit(x,y) scores what a tag there would cover (other tags,
// arrowheads, line starts; 0 for nothing). A level piece first tries further along itself and an upright one slides
// along itself to the nearest clear place; the line's clearest place wins, then the usual preferences.
export function tagAt(pts: Pt[], w: number, RH: number, kinds: string[], free: (r: number, x: number, w: number) => boolean, hit: (x: number, y: number) => number): Pt {
 let best=pts[0]!,bs=-Infinity;
 for(let i=0;i<pts.length-1;i++){
  const [x0,y0]=pts[i]!,[x1,y1]=pts[i+1]!,h=Math.abs(y1-y0)<.5,len=Math.abs(x1-x0)+Math.abs(y1-y0);
  let s:number,pt:Pt=[(x0+x1)/2,(y0+y1)/2],hv=hit(pt[0],pt[1]);
  const clearer=(p:Pt)=>{const v=hit(p[0],p[1]);if(v<hv){hv=v;pt=p}};
  if(h){s=len>=w+18?len+1e4:len*.3;if(len>=w+18){const a=Math.min(x0,x1)+w/2+9,b=Math.max(x0,x1)-w/2-9;for(const t of [.3,.7,.15,.85])if(hv)clearer([a+(b-a)*t,y0])}}
  else{const lo=Math.min(y0,y1)+11,hi=Math.max(y0,y1)-11,mid=(y0+y1)/2;let c:number|null=null;
   let cr=9;for(let r=Math.max(0,Math.ceil((lo-RH/2)/RH)-1);r<kinds.length;r++){const cy=r*RH+RH/2;if(cy<lo)continue;if(cy>hi)break;const rk=(free(r,x0,w)?0:kinds[r]==='obj'||kinds[r]==='feat'?2:1)+(hit(x0,cy)?3:0);if(c===null||rk<cr||(rk===cr&&Math.abs(cy-mid)<Math.abs(c-mid))){c=cy;cr=rk}}
   s=c===null?len*.2:len-cr*20;if(c!==null){pt=[x0,c];hv=hit(x0,c)}
   const y0p=pt[1];for(let d=2;hv&&d<=hi-lo;d+=2)for(const y of [y0p-d,y0p+d])if(y>=lo&&y<=hi)clearer([x0,y])}
  s-=2e4*hv;
  if(s>bs){bs=s;best=pt}
 }
 return best;
}
