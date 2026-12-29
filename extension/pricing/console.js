// Pricing page (Derek, 2026-12-28): weekly cohorts of your listings, a list % you can change per slice, and your own price-drop rules.
// It never talks to TCGplayer: changes wait on a list, and pcPlan hands that list to the Price update page, which checks and sends it.
// Floors, steps and the usual schedule come from the private repo (price-curve/console.json). None of those numbers belong in this file.
{
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const usd=(v,d=0)=>(v<0?'-$':'$')+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}),pct=v=>v==null?'':Math.round(v*100)+'%';
let NOW=0,K=null;const BL=[[0,1,'Under $1'],[1,5,'$1 to $5'],[5,25,'$5 to $25'],[25,50,'$25 to $50'],[50,100,'$50 to $100'],[100,1e9,'$100 and up']],bd=p=>BL.findIndex(b=>p<b[1]);
const LN={E:'English',J:'Japanese',C:'Chinese / Korean'},DN={l:'Lowest Direct',b:'Beaten on Direct',n:'No Direct price',u:'Not recorded'};
let HASF=false,day0=new Date(2026,9,12);const dl=d=>{const x=new Date(day0);x.setDate(x.getDate()+d);return x.toLocaleDateString('en-US',{month:'short',day:'numeric'})};
const DX=[3,7,14,21,30,45,60];let SK,CP,SETS,RARS,SEL,RND=null;
let S={metric:'s',open:{},sel:null,edits:{},pos:'o',rules:{},done:{},n:40};
const okRules=r=>Object.fromEntries(Object.entries(r||{}).filter(([k])=>/^[lo]\|(5\+|[2-5])\|[EJ]?$/.test(k)));
/** The waiting list lives on this computer until a price update has gone out with it. */
function pull(){try{const o=JSON.parse(localStorage.pcList||'{}');S.edits=o.edits||{};S.rules=okRules(o.rules);S.done=okRules(o.done)}catch(e){}}
const keep=()=>{try{localStorage.pcList=JSON.stringify({edits:S.edits,rules:S.rules,done:S.done})}catch(e){toast('This computer couldn\'t save your waiting list',0)}};
const curPos=k=>!(k.dl>0)?'n':k.dl>=k.p-.0051?'l':'b';
const med=a=>{if(!a.length)return null;a.sort((x,y)=>x[0]-y[0]);const t=a.reduce((s,x)=>s+x[1],0);let n=0;for(const x of a){n+=x[1];if(n>=t/2)return x[0]}};
const DIM={f:['Two weeks at a time',c=>c.w<0?-1:Math.floor(c.w/2),v=>v<0?'Older stock, no list date':dl(v*14)+' to '+dl(Math.min(NOW,v*14+13)),(a,b)=>b-a],w:['Week listed',c=>c.w,v=>v<0?'Older stock, no list date':'Week of '+dl(v*7),(a,b)=>b-a],b:['Price when listed',c=>c.b,v=>BL[v][2],(a,b)=>a-b],l:['Language',c=>c.k.l,v=>LN[v]],d:['Direct when listed',c=>c.d,v=>DN[v],(a,b)=>'lbnu'.indexOf(a)-'lbnu'.indexOf(b)],r:['Rarity',c=>RARS[c.k.r],v=>v],s:['Set',c=>SETS[c.k.s],v=>v],q:['Whatnot seller',c=>SEL[c.q]||'No cost recorded',v=>v]};

let LOST=0,READ=0;
/** The newest price read laid over the daily rows: price, market, Direct, cheapest listing, copies. Not on Live any more = none to sell. */
function overlay(PC){const c=n=>PC.cols.indexOf(n),[a,q,p,m,d,l]=['sku','qty','price','market','directLow','low'].map(c),by=new Map(PC.rows.map(r=>[String(r[a]),r]));
 SK.forEach(k=>{const r=by.get(k.id);if(r){k.q=r[q];k.p=r[p];k.m=r[m]||0;k.dl=r[d]||0;k.lo=r[l]||0}else if(k.l!='C')k.q=0})}
function boot(D,PC){
 NOW=D.now;day0=new Date(D.day0+'T00:00');LOST=D.lost||0;RND=D.rounds||[];
 SETS=D.sets;RARS=D.rars;SEL=D.sel;READ=Date.parse(PC.checkedAt);$('at').textContent=when(READ);$('upto').textContent=dl(NOW)+(Date.now()-Date.parse(D.at)>3*864e5?', which is over 3 days old: the daily copy from your Sales Tracker has stopped, so tell Claude':'');
 SK=D.sku.map((s,i)=>({i,n:s[0],c:s[1],s:s[2],r:s[3],l:s[4],p:s[5],m:s[6],dl:s[7],lo:s[8],q:s[9],ls:s[10],rev:s[11],on:s[12],era:s[13],set:s[14],id:s[15],cf:s[16]??null,cl:s[17]??null,a:-1,y:999,o:0}));
 overlay(PC);
 CP=D.rows.map(r=>({k:SK[r[0]],d0:r[1],w:Math.floor(r[1]/7),p0:r[2],b:bd(r[2]),lp:r[3],d:r[4],sd:r[5],pay:r[6],cost:r[7],q:r[8],est:r[9],age:NOW-r[1],n:1}));
 // days without a sale: since the oldest live copy was listed or the last one sold
 CP.forEach(c=>{if(c.sd<0){const k=c.k;k.o++;k.a=Math.max(k.a,c.age);k.y=Math.min(k.y,c.age)}});HASF=SK.some(k=>k.cf!=null);SK.forEach(k=>{k.f=k.cf!=null?k.cf:k.a>=0?NOW-k.a:null;if(k.a<0&&k.cf!=null)k.a=k.y=Math.max(0,NOW-k.cf);if(k.cf!=null){k.a=Math.min(k.a,Math.max(0,NOW-k.cf));k.y=Math.min(k.y,Math.max(0,NOW-(k.cl??k.cf)))}if(k.a>=0&&k.ls>=0)k.a=Math.min(k.a,NOW-k.ls)});
 D.old.forEach(([i,n])=>{const k=SK[i];k.old=1;k.oldq=n;CP.push({k,d0:-1,w:-1,p0:k.p,b:bd(k.p),lp:0,d:curPos(k),sd:-1,pay:0,cost:-1,q:0,age:-1,n})});
 // expected: how many cards of the same price range, Direct position and language, from earlier weeks, had sold by this card's age
 const st={};CP.forEach(c=>{if(c.w<0)return;const j=c.k.l=='J'?'J':'E';c.sk=[j+c.b+c.d];c.sk.forEach(s=>(st[s]=st[s]||[]).push(c))});
 const memo={},F=(s,w,a)=>{const id=s+'|'+w;let m=memo[id];if(!m){const pool=st[s].filter(c=>c.w<w);m=memo[id]={f:[],r:[],lp:med(pool.filter(c=>c.lp).map(c=>[c.lp,1]))};let sv=1;for(let t=0;t<=NOW;t++){let r=0,e=0;for(const c of pool){const x=c.sd>=0?c.sd-c.d0:c.age;if(x>=t){r++;if(c.sd>=0&&x==t)e++}}if(r)sv*=1-e/r;m.f[t]=1-sv;m.r[t]=r}}return m.r[a]>=12?[m.f[a],m.lp]:null};
 CP.forEach(c=>{if(c.w<0||c.d=='u')return;const f=F(c.sk[0],c.w,c.age);if(f){c.e=f[0];if(c.lp&&f[1])c.dl=c.lp-f[1]}});
 const ws=[...new Set(CP.map(c=>c.w))].sort((a,b)=>b-a);
 $('fw').innerHTML='<option value="">All weeks</option>'+ws.map(w=>`<option value="${w}">${DIM.w[2](w)}</option>`).join('');
 $('fb').innerHTML='<option value="5+">$5 and up</option><option value="">All prices</option>'+BL.map((b,i)=>`<option value="${i}">${b[2]}</option>`).join('');
 const o=Object.entries(DIM).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('');$('ra').innerHTML=o;$('rb').innerHTML=o;$('ra').value='w';$('rb').value='b';
 $('load').hidden=true;$('flt').hidden=false;
 $('always').textContent=`Rules are for bringing prices down. A rule's first number is also the most a new ${newTo()} Pokemon card can start at when you upload it, from the next price read on.${K.tick?` Drops on cards over $${K.over} each wait for your tick on the Price update page.`:''} Other uploads get their first price from your Pull Sheet and the List at table. Your floors, the fee steps, the biggest step (${Math.round(K.step*100)}%) and ${K.gap} days between steps always hold. This preview is a guide. Get today's prices on the Price update page works out the exact drops, and they go out only when you press Send there.`;
 notes();resent();adopt();tab(1)}
const bandOk=(b,p)=>{const f=$('fb').value;return f==''||(f=='5+'?b>=2:b==+f)};
const flt=()=>CP.filter(c=>($('fw').value==''||c.w==+$('fw').value)&&bandOk(c.b)&&($('fl').value==''||c.k.l==$('fl').value)&&($('fd').value==''||c.d==$('fd').value));

function stats(a){
 const o={n:0,s:0,un:0,lp:[],l0:[],dl:[],eO:0,eE:0,eV:0,eN:0,cost:0,pay:0,est:0,cn:0,dx:DX.map(()=>[0,0,0,0,0]),ag:new Float64Array(NOW+2),ac:new Float64Array(NOW+2),es:new Float64Array(NOW+2),ep:new Float64Array(NOW+2),ec:new Float64Array(NOW+2)};
 for(const c of a){o.n+=c.n;const live=c.sd<0,k=c.k;
  if(live){o.un+=(k.l=='C'?c.p0:k.p)*c.n;if(k.m>0&&k.p>0&&k.l!='C')o.lp.push([k.p/k.m,c.n])}else o.s++;
  if(c.w<0)continue;if(c.lp)o.l0.push([c.lp,1]);if(c.dl!=null)o.dl.push([c.dl,1]);
  if(c.e!=null){o.eN++;o.eE+=c.e;o.eV+=c.e*(1-c.e);if(!live)o.eO++}
  if(c.cost>=0){o.cn++;o.cost+=c.cost;if(!live){o.pay+=c.pay;if(c.est)o.est+=c.pay}}
  const g=c.sd>=0?c.sd-c.d0:-1,x=g>=0?g:c.age;o.ag[x]++;if(g>=0)o.es[g]++;
  DX.forEach((x,i)=>{if(c.age>=x){const t=o.dx[i],by=g>=0&&g<=x;t[0]++;if(by)t[1]++;if(c.cost>=0){t[4]++;t[2]+=c.cost;if(by)t[3]+=c.pay}}})}
 // each day asks: of the cards still unsold and watched that long, what sold? Chaining the days keeps a later column from being lower than an earlier one
 {const n=new Float64Array(NOW+2);for(let t=NOW;t>=0;t--)n[t]=n[t+1]+o.ag[t];let v=1;for(let t=0;t<=60;t++){if(n[t])v*=1-o.es[t]/n[t];const i=DX.indexOf(t);if(i>=0)o.dx[i][5]=1-v}}
 o.one=a.length&&a.every(c=>c.w==a[0].w);o.old=a.length&&a.every(c=>c.w<0);o.fresh=a.some(c=>c.w>=8)&&a.every(c=>c.w>=8);o.list=med(o.lp);o.l0m=med(o.l0);o.dlm=med(o.dl);o.z=o.eV>0?(o.eO-o.eE)/Math.sqrt(o.eV):0;return o}
function read(o){
 if(o.old)return['No list date, so no pace','dim'];if(o.eN<30||o.eE<5)return['Too few to call','dim'];
 const g=Math.round((o.eO-o.eE)/o.eN*100),l=Math.round((o.dlm||0)*100);
 if(Math.abs(o.z)<3||Math.abs(g)<5)return['On pace','dim'];
 if(o.z>0)return l<=-2?[`${g} pts faster, listed ${-l} pts cheaper`,'dim']:[`${g} pts faster, not cheaper`,'up'];
 return l>=2?[`${-g} pts slower, listed ${l} pts higher`,'wn']:[`${-g} pts slower, not dearer`,'wn']}
const heat=(v,m)=>v==null?'':`style="background:rgba(109,181,255,${(.05+.5*Math.min(1,v/m)).toFixed(2)})"`;
const ek=o=>JSON.stringify(o);
function scopeOf(path){const s={w:$('fw').value,b:$('fb').value,l:$('fl').value,d:$('fd').value};path.forEach(([d,v])=>{s[d]=String(v)});return s}
const inScope=(c,s)=>Object.entries(s).every(([d,v])=>v===''||(d=='b'&&v=='5+'?c.b>=2:String(DIM[d][1](c))==v));
const sname=s=>Object.entries(s).filter(([d,v])=>v!=='').map(([d,v])=>d=='b'&&v=='5+'?'$5 and up':DIM[d][2]('fwb'.includes(d)?+v:v)).join(', ')||'Everything';
let ED=null; // the row whose % is open for editing
function rowHtml(lab,a,path,cls,exp){
 const o=stats(a),k=path.map(p=>p[0]+':'+encodeURIComponent(p[1])).join('/'),rd=read(o),sc=ek(scopeOf(path)),ed=S.edits[sc],cash=S.metric=='c';
 const sold=o.n?o.s/o.n:0,ex=o.eN?o.eE/o.eN:null,base=o.list==null?'':Math.round(o.list*100);
 const now=cash?(o.cn>=10?o.pay/o.cost:null):(o.old?null:sold);let open=o.one&&!o.old; // the first day a week hasn't fully reached shows where it stands so far
 const cells=DX.map((x,i)=>{const t=o.dx[i],ok=!o.one||t[0]>=o.n*.8,v=!ok?null:cash?(t[4]>=10?t[3]/t[2]:null):(t[0]>=5?t[5]:null);
  if(!ok&&open){open=false;return now==null?'<td class="h"></td>':`<td class="h sf" data-tip="Not at day ${x} yet. ${pct(now)} so far.">${pct(now)}</td>`}
  return `<td class="h" ${heat(v,cash?1.3:1)} ${v==null?'':`data-tip="${cash?`${usd(t[3])} back on ${usd(t[2])} paid by day ${x}. Only the ${t[4]} cards that old with a cost`:o.one?`${pct(v)} sold by day ${x}. ${t[0]} cards are that old`:`About ${pct(v)} by day ${x}, an estimate that joins newer and older weeks. Counting only the ${t[0]} cards that old: ${pct(t[1]/t[0])}`}"`}>${pct(v)}</td>`}).join('');
 const lt=ed?ed.y:base,low=(path.find(p=>p[0]=='b')||[0,$('fb').value])[1],edit=base===''?'':low!==''&&low!='5+'&&+low<2?`<span class="dim" data-tip="Under $5 your Pull Sheet sets the price.">${base}%</span>`:ED==sc?`<span class="ed"><button data-n="-1" aria-label="1% lower">−</button><input inputmode="numeric" maxlength="3" aria-label="New list percent, ${esc(lab)}" data-e='${esc(sc)}' data-b="${base}" value="${lt}"><button data-n="1" aria-label="1% higher">+</button></span>`:`<button class="pc ${ed?'on':''}" data-p='${esc(sc)}' data-tip="${o.l0m?`First listed at ${pct(o.l0m)} of market. `:''}Click to change it.">${ed?base+'→'+ed.y:base}%</button>`;
 return `<tr tabindex="-1" data-k="${esc(k)}" class="${cls}${S.sel==k&&cls!='tot'?' sel':''}"><td>${exp==null?esc(lab):`<button tabindex="-1" class="x ${exp?'':'no'}" data-x="${esc(k)}" ${exp?`aria-expanded="${!!S.open[k]}"`:''}>${esc(lab)}</button>`}</td><td><button tabindex="-1" class="ln" data-c="${esc(k)}" data-tip="See these cards">${o.n.toLocaleString()}</button></td>
 <td class="l">${o.old?'':`<span class="bar" data-tip="${pct(sold)} sold so far.${ex==null?'':` Earlier cards like these: ${pct(ex)} at the same age.`}"><i style="width:${sold*100}%"></i>${ex==null?'':`<u style="left:${Math.min(99,ex*100)}%"></u>`}</span><span class="big">${pct(sold)}</span>`}</td>${cells}
 <td data-tip="${o.cn?`${usd(o.pay)} back on ${usd(o.cost)} paid. Cost known for ${o.cn} of ${o.n} cards.${o.est?` Includes about ${usd(o.est)} for Direct sales not settled yet (estimate).`:''}`:'No cost recorded'}">${o.cn>=10?pct(o.pay/o.cost):''}</td><td>${usd(o.un)}</td><td>${edit}</td><td class="t l ${rd[1]}">${rd[0]=='On pace'||/^Too few|^No list/.test(rd[0])?`<span class="dim" style="opacity:.7">${rd[0]}</span>`:rd[0]}</td></tr>`}
function grp(a,d){const g=new Map();a.forEach(c=>{const v=DIM[d][1](c);g.has(v)?g.get(v).push(c):g.set(v,[c])});let r=[...g];const f=DIM[d][3];r.sort(f?(x,y)=>f(x[0],y[0]):(x,y)=>y[1].length-x[1].length);if(S.sort){const q=new Map(r.map(x=>[x[0],SO[S.sort][1](stats(x[1]))]));r.sort((x,y)=>(q.get(y[0])??-1)-(q.get(x[0])??-1));if(S.up)r.reverse()}r.cut=0;if(r.length>25&&!f){const n=r.length-25;r=r.slice(0,25);r.cut=n}return r}
const SO={n:['Cards',o=>o.n],s:['Sold so far',o=>o.old?-1:o.s/o.n],c:['Cash back now',o=>o.cn>=10?o.pay/o.cost:-1],u:['Still for sale',o=>o.un],l:['List % of market',o=>o.list??-1]},th=(k,c='')=>`<th${c} aria-sort="${S.sort==k?(S.up?'ascending':'descending'):'none'}"><button class="so" data-so="${k}" aria-pressed="${S.sort==k}">${SO[k][0]}${S.sort==k?(S.up?' ↑':' ↓'):''}</button></th>`;
function pivot(){
 const a=flt(),A=$('ra').value,B=$('rb').value;
 let h=`<thead><tr><th>${DIM[A][0]}</th>${th('n')}${th('s',' class="l"')}${DX.map((x,i)=>`<th class="h">Day ${x}</th>`).join('')}${th('c')}${th('u')}${th('l')}<th class="l">Pace against earlier weeks</th></tr></thead><tbody>`;
 if(!a.length){$('piv').innerHTML=h+'<tr><td colspan="14" class="none">No cards match these filters. Set one of them back to All.</td></tr></tbody>';$('key').textContent='';cards();today();views();trend();charts();return}
 const G=grp(a,A);for(const [v,g] of G){const p=[[A,v]],k=A+':'+encodeURIComponent(v),can=A!=B;h+=rowHtml(DIM[A][2](v),g,p,'',can);
  if(can&&S.open[k])for(const [u,gg] of grp(g,B))h+=rowHtml(DIM[B][2](u),gg,[...p,[B,u]],'sub',null)}
 if(G.cut)h+=`<tr class="sub"><td colspan="14" class="dim">${G.cut} smaller rows are not listed. They are in the total.</td></tr>`;
 $('piv').innerHTML=h+rowHtml('All of these',a,[],'tot',null)+'</tbody>';
 $('key').innerHTML=`Click a row to split it, its card count to see the cards, or its list % to change it. Outlined cells aren't at that day yet and show where they stand. The white mark on a bar is where earlier weeks' cards of the same price range and Direct position stood at the same age. Percentages are share of ${S.metric=='c'?'what you paid that came back after fees and postage':'cards sold'}, counted from the day listed.`;
 cards();today();views();trend();charts();if(ED){const i=document.querySelector('[data-e]');if(i){i.focus();i.select()}}}

// ---- what needs you: three facts at most, each opens the view behind it
const FLT=['fw','fb','fl','fd','ra','rb'];
const getV=()=>({f:FLT.map(i=>$(i).value),m:S.metric}),setV=v=>{FLT.forEach((i,n)=>$(i).value=v.f[n]);S.metric=v.m;S.sort=null;S.sel=null;S.open={};ED=null;$('m1').setAttribute('aria-pressed',v.m=='s');$('m2').setAttribute('aria-pressed',v.m=='c');pivot()};
let TD=null;
function today(){
 if(!TD){const A=CP.filter(c=>c.b>=2),W=Math.max(...CP.map(c=>c.w)),out=[];
  // 1. a slice selling slower than earlier weeks
  let worst=null;for(const [w,g] of grp(A.filter(c=>c.w>=W-4),'w'))for(const [b,q] of grp(g,'b')){const o=stats(q),r=read(o);if(r[1]=='wn'&&(!worst||o.un>worst.u))worst={w,b,u:o.un,t:r[0]}}
  out.push(worst?[`${BL[worst.b][2]} is slow`,`Week of ${dl(worst.w*7)}: ${worst.t}. ${usd(worst.u)} unsold.`,{f:[String(worst.w),String(worst.b),'','','d','r'],m:'s'}]:['No slice is behind','No price range from the last five weeks is clearly slower than earlier cards like it.',null]);
  // 2. cards 30+ days without a sale and still over market
  const old=new Set();A.forEach(c=>{const k=c.k;if(c.sd<0&&c.w>=0&&k.a>=30&&k.m>0&&k.p>=K.min&&k.p>k.m*1.02&&k.l!='C')old.add(k)});let v=0,o75=0,cn=0;old.forEach(k=>{v+=k.p*k.q;if(k.m>75)o75++;if(byTo(k,100).t)cn++});
  out.push(old.size?[`${old.size} stale cards over market`,`30+ days without a sale, still above market. ${usd(v)} listed${o75?`, ${o75} of them over $75`:''}. ${cn} can come down now.`,'old']:['No stale cards over market','Nothing past 30 days is listed above market.',null]);TD_old=[...old];
  // 3. the most money waiting in one price range
  const g=grp(A.filter(c=>c.sd<0),'b').map(([b,q])=>[b,stats(q).un,q.length]).sort((a,b)=>b[1]-a[1]),t=g.reduce((n,x)=>n+x[1],0);
  out.push([`${usd(g[0][1])} waits in ${BL[g[0][0]][2]}`,`${Math.round(g[0][1]/t*100)}% of your unsold value in ${g[0][2]} cards.`,{f:['',String(g[0][0]),'','','w','d'],m:'s'}]);TD=out}
 $('today').innerHTML=TD.map((x,i)=>`<button data-t="${i}" ${x[2]?'':'class="ok" disabled'}><b>${esc(x[0])}</b><span>${esc(x[1])}</span></button>`).join('')}
let TD_old=[];
$('today').onclick=e=>{const b=e.target.closest('[data-t]');if(!b)return;const a=TD[b.dataset.t][2];if(a=='old'){S.sel='@old';S.n=60;cards();$('cards').focus()}else if(a){setV(a);$('views').scrollIntoView({block:'start'})}};
// ---- saved views
const lastW=()=>String(Math.max(...CP.map(c=>c.w))-1);
const PV=()=>[['Weeks',{f:['','5+','','','w','b'],m:'s'}],['$50 to $100 across weeks',{f:['','4','','','w','d'],m:'s'}],['Last week by price',{f:[lastW(),'5+','','','b','d'],m:'s'}],['English against Japanese',{f:['','5+','','','l','b'],m:'s'}],['Sellers by cash back',{f:['','5+','','','q','b'],m:'c'}]];
let MV=[];try{MV=JSON.parse(localStorage.pcViews||'[]')}catch(e){}
const keepV=()=>{try{localStorage.pcViews=JSON.stringify(MV)}catch(e){}},same=v=>JSON.stringify(v)==JSON.stringify(getV());
function views(){const all=PV(),hit=[...all,...MV].some(x=>same(x[1]));
 $('views').innerHTML=all.map(([n,v],i)=>`<span><button data-v="${i}" class="${same(v)?'on':''}">${n}</button></span>`).join('')+MV.map(([n,v],i)=>`<span><button data-v="${all.length+i}" class="${same(v)?'on':''}">${esc(n)}</button><button class="rm" data-rm="${i}" aria-label="Remove ${esc(n)}">✕</button></span>`).join('')+(hit?'':'<span><button id="sv" style="color:var(--blue)">+ Save this view</button></span>')}
$('views').onclick=e=>{const v=e.target.dataset.v,r=e.target.dataset.rm;if(v!=null)setV([...PV(),...MV][v][1]);else if(r!=null){MV.splice(r,1);keepV();views()}else if(e.target.id=='sv'){const s=scopeOf([]),n=(sname(s)=='Everything'?'':sname(s)+', ')+'by '+DIM[$('ra').value][0].toLowerCase();MV.push([n,getV()]);keepV();views()}};
// ---- speeding up or slowing down: this slice, week by week, at one age every week has reached
function trend(){const a=CP.filter(c=>c.w>=0&&bandOk(c.b)&&($('fl').value==''||c.k.l==$('fl').value)&&($('fd').value==''||c.d==$('fd').value)),D=7,p=[];
 for(let w=0;w<=Math.max(...a.map(c=>c.w));w++){const g=a.filter(c=>c.w==w),r=g.filter(c=>c.age>=D);p.push(g.length>=8&&r.length>=g.length*.8?[w,r.filter(c=>c.sd>=0&&c.sd-c.d0<=D).length/r.length,r.length]:[w,null,g.length])}
 const ok=p.filter(x=>x[1]!=null);if(ok.length<4){$('trend').hidden=true;return}$('trend').hidden=false;
 const L=ok.slice(-3),E=ok.slice(0,-3).slice(-3),av=q=>q.reduce((t,x)=>t+x[1]*x[2],0)/q.reduce((t,x)=>t+x[2],0),d=Math.round((av(L)-av(E))*100),n=Math.min(L.reduce((t,x)=>t+x[2],0),E.reduce((t,x)=>t+x[2],0)),se=100*Math.sqrt(av(L)*(1-av(L))/L.reduce((t,x)=>t+x[2],0)+av(E)*(1-av(E))/E.reduce((t,x)=>t+x[2],0)),big=Math.abs(d)>=2.5*se&&n>=30;
 const lm=q=>med(a.filter(c=>c.lp&&q.some(x=>x[0]==c.w)).map(c=>[c.lp,1])),l1=lm(L),l0=lm(E),ld=l1&&l0?Math.round((l1-l0)*100):0;const nm=sname({b:$('fb').value,l:$('fl').value,d:$('fd').value});
 const W=Math.max(280,$('trend').clientWidth-($('trend').clientWidth<800?34:302)),H=78,bw=W/p.length;
 $('trend').innerHTML=`<div><b>${big?(d>0?'Selling faster':'Selling slower'):'About the same speed'}</b><span class="dim sm">${esc(nm)}: ${pct(av(L))} sold by day 7 in the last ${L.length} full weeks, ${pct(av(E))} in the ${E.length} before.${ld<=-2?` They were also listed ${-ld} pts cheaper.`:ld>=2?` They were listed ${ld} pts higher.`:''}</span></div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Percent sold by day 7, by week listed">`+p.map(([w,v,c],i)=>{const h=v==null?0:v*52,x=i*bw;return (v==null?`<text x="${x+bw/2}" y="54" text-anchor="middle">·</text>`:`<rect x="${x+4}" y="${60-h}" width="${bw-8}" height="${Math.max(2,h)}" rx="4" fill="#6db5ff" fill-opacity="${L.some(x=>x[0]==w)?1:.5}" data-tip="Week of ${dl(w*7)}: ${pct(v)} of ${c} cards sold by day 7"/><text x="${x+bw/2}" y="${56-h}" text-anchor="middle" style="fill:var(--ink)">${pct(v)}</text>`)+`<text x="${x+bw/2}" y="76" text-anchor="middle">${bw<46&&(p.length-1-i)%2?"":dl(w*7)}</text>`}).join('')+'</svg>'}
/** The stale list: tick cards, type a %, see each new price, put them on the waiting list. */
const ST={to:100,off:new Set(),on:0};
function staleList(){const e=S.edits[STALE];if(!ST.on){ST.on=1;ST.off=new Set();if(e){ST.to=e.to;TD_old.forEach(k=>{if(!e.ids.includes(k.id))ST.off.add(k.id)})}}
 const a=TD_old.slice().sort((x,y)=>y.p-x.p).map(k=>({k,x:byTo(k,ST.to)})).sort((p,q)=>!!q.x.t-!!p.x.t),can=a.filter(r=>r.x.t),on=can.filter(r=>!ST.off.has(r.k.id)),d=on.reduce((t,r)=>t+(r.x.t-r.k.p)*r.k.q,0),big=on.filter(r=>Math.max(r.k.m,r.k.p)>K.over).length,mo=on.filter(r=>r.x.more).length;
 $('cards').hidden=false;$('ch').textContent='30+ days without a sale, still over market';$('cs').textContent=`${a.length} cards, ${a.reduce((t,r)=>t+r.k.q,0)} copies. Tick the ones to lower.`;
 $('act').hidden=false;if(document.activeElement!=$('sto'))$('sto').value=ST.to;$('sadd').disabled=!on.length||$('sto').classList.contains('bad');$('sadd').textContent=e?'Update the waiting list':`Add ${on.length} to the waiting list`;$('srm').hidden=!e;
 $('ssay').textContent=`${on.length} go down, ${usd(d)} listed value.`+(a.length-can.length?` ${a.length-can.length} can't move, the list says why.`:'')+(mo?` ${mo} stop${mo>1?'':'s'} part way: one step is ${Math.round(K.step*100)}% at most.`:'')+(big?` ${big} over $${K.over} still need${big>1?'':'s'} a tick before sending.`:'');
 $('ct').innerHTML=`<thead><tr><th><input type="checkbox" id="sall" aria-label="All cards" ${on.length&&on.length==can.length?'checked':''}> Card</th><th>Now</th><th>New</th><th>Unsold</th></tr></thead><tbody>`+a.map(({k,x})=>`<tr><td><label class="pk"><input type="checkbox" data-st="${esc(k.id)}" ${x.t?ST.off.has(k.id)?'':'checked':'disabled'}><span>${esc(k.n)} <span class="dim sm" style="display:block">${esc(k.c)} · ${esc(SETS[k.s])}${k.q>1?` · ${k.q} copies`:''}</span></span></label></td><td data-tip="Market ${usd(k.m,2)}">${usd(k.p,2)}<div class="dim">${pct(k.p/k.m)}</div></td><td ${x.t?`class="dn"${x.more?` data-tip="One step is ${Math.round(K.step*100)}% at most. The rest can follow in ${K.gap} days"`:x.t>k.m*ST.to/100+.011&&!isOld(k)&&k.lo>k.m*ST.to/100?' data-tip="Stops at the cheapest listing"':''}`:'class="t dim" style="white-space:normal;max-width:130px"'}>${x.t?`${usd(x.t,2)}<div class="dim">${pct(x.t/k.m)}</div>`:esc(x.h)}</td><td>${k.a} days</td></tr>`).join('')+'</tbody>';$('more').hidden=true}
$('sto').oninput=()=>{const v=$('sto').value.trim(),lo=Math.round(K.old*100),ok=/^\d+$/.test(v)&&+v>=lo&&+v<=130;$('sto').classList.toggle('bad',!ok);if(ok){ST.to=+v;staleList()}else{$('ssay').textContent=`Type a whole number from ${lo} to 130.`;$('sadd').disabled=true}};
$('ct').onchange=e=>{const i=e.target.dataset.st;if(e.target.id=='sall')TD_old.forEach(k=>e.target.checked?ST.off.delete(k.id):ST.off.add(k.id));else if(i)e.target.checked?ST.off.delete(i):ST.off.add(i);else return;const y=$('cards').scrollTop;staleList();$('cards').scrollTop=y;const f=i?[...$('ct').querySelectorAll('[data-st]')].find(x=>x.dataset.st==i):$('sall');if(f)f.focus({preventScroll:true})};
$('sadd').onclick=()=>{const k=TD_old.filter(k=>!ST.off.has(k.id)&&byTo(k,ST.to).t);if(!k.length)return;mark();const b={};k.forEach(x=>{b[x.id]=[x.p,x.m]});S.edits[STALE]={to:ST.to,ids:k.map(x=>x.id),at:Date.now(),b};keep();tray();staleList();toast(`${k.length} card${k.length==1?'':'s'} on your waiting list. Nothing is sent until you create a price update`,1)};
$('srm').onclick=()=>{mark();delete S.edits[STALE];keep();tray();ST.on=0;staleList();toast('Taken off the waiting list',1)};
function cards(){
 if(S.sel!='@old'){ST.on=0;$('act').hidden=true}if(S.sel=='@old')return staleList();
 if(S.sel==null){$('cards').hidden=true;return}
 const path=S.sel?S.sel.split('/').map(x=>x.split(':').map(decodeURIComponent)):[],s=scopeOf(path),a=CP.filter(c=>inScope(c,s)).sort((x,y)=>(x.sd>=0)-(y.sd>=0)||(y.k.p||y.p0)-(x.k.p||x.p0));
 $('cards').hidden=false;$('ch').textContent=sname(s);const un=a.filter(c=>c.sd<0).reduce((t,c)=>t+c.n,0);$('cs').textContent=`${un.toLocaleString()} still for sale, ${a.filter(c=>c.sd>=0).length.toLocaleString()} sold. Unsold first, priciest at the top.`;
 $('ct').innerHTML='<thead><tr><th>Card</th><th>Now</th><th>% of market</th><th class="l">Status</th></tr></thead><tbody>'+a.slice(0,S.n).map(c=>{const k=c.k,lv=c.sd<0,cn=k.l=='C';return `<tr><td>${esc(k.n)} <div class="dim sm">${esc(k.c)} · ${esc(cn?'Chinese / Korean':SETS[k.s])}${c.w<0?'':` · listed ${dl(c.d0)} at ${usd(c.p0,2)}`}${c.cost>=0?`, paid ${usd(c.cost,2)}`:''}</div></td><td>${lv?(k.p?usd(k.p,2):''):usd(c.p0,2)}</td><td data-tip="${lv&&k.m?'Market '+usd(k.m,2):''}">${lv&&k.m?pct(k.p/k.m):''}</td><td class="t l">${lv?(c.w<0?'For sale':c.age+' days, unsold'):`<span class="up">Sold on day ${c.sd-c.d0}</span>${c.cost>=0?`, ${usd(c.pay-c.cost,2)} ${c.est?'(est.) ':''}profit`:''}`}</td></tr>`}).join('')+'</tbody>';
 $('more').hidden=a.length<=S.n;$('more').textContent=`Show more (${a.length-S.n} left)`}

// ---- charts for the slice on screen. Everything counts from the day listed; a week is drawn only as far as its cards are old enough.
const CC={d7:'#3987e5',d14:'#c98500',now:'#6db5ff',old:'#5a6573',grid:'#262d36',ax:'#3a434f'};
const soldBy=(c,x)=>c.sd>=0&&c.sd-c.d0<=x;
const chartRows=()=>CP.filter(c=>c.w>=0&&bandOk(c.b)&&($('fl').value==''||c.k.l==$('fl').value)&&($('fd').value==''||c.d==$('fd').value));
// 80% range of a share (Wilson), so ten cards don't look as sure as two hundred
const wil=(s,n,z=1.28)=>{const p=s/n,d=1+z*z/n,m=(p+z*z/2/n)/d,h=z*Math.sqrt(p*(1-p)/n+z*z/4/n/n)/d;return[m-h,m+h]};
/** Curves to the last day at least 80% of the week has reached, on those cards only: the base never changes, so a curve never dips. */
function curveRows(a,cash){const g=new Map();a.forEach(c=>(g.get(c.w)||g.set(c.w,[]).get(c.w)).push(c));
 return[...g].sort((x,y)=>x[0]-y[0]).map(([w,r])=>{if(cash)r=r.filter(c=>c.cost>0);const n0=r.length;if(n0<10)return null;
  const ag=r.map(c=>c.age).sort((x,y)=>y-x),T=Math.min(60,ag[Math.ceil(n0*.8)-1]);r=r.filter(c=>c.age>=T);const base=cash?r.reduce((t,c)=>t+c.cost,0):r.length,p=[];let v=0;
  for(let d=0;d<=T;d++){r.forEach(c=>{if(c.sd>=0&&c.sd-c.d0==d)v+=cash?c.pay:1});p.push(v/base)}
  return{w,n:r.length,n0,T,p,base,est:cash?r.reduce((t,c)=>t+(c.est?c.pay:0),0)/base:0}}).filter(Boolean)}
/** Same week, same price range, same Direct position: the dearer half against the cheaper half. The middle card of an odd group is left out. */
function halves(a,x){const g=new Map();a.forEach(c=>{if(c.age<x||!c.lp||c.d=='u')return;const k=c.w+'|'+c.b+'|'+c.d+'|'+(c.k.l=='J');(g.get(k)||g.set(k,[]).get(k)).push(c)});
 const o={};g.forEach(r=>{if(r.length<6)return;r.sort((p,q)=>p.lp-q.lp);const h=r.length>>1;[r.slice(0,h),r.slice(-h)].forEach((s,i)=>{const t=(o[r[0].d]=o[r[0].d]||[{s:0,n:0,l:[]},{s:0,n:0,l:[]}])[i];s.forEach(c=>{t.n++;t.s+=soldBy(c,x);t.l.push([c.lp,1])})})});
 return'lbn'.split('').filter(d=>o[d]&&o[d][0].n>=20).map(d=>({d,lo:{...o[d][0],lp:med(o[d][0].l)},hi:{...o[d][1],lp:med(o[d][1].l)}}))}
const T_=(x,y,t,o='')=>`<text x="${x}" y="${y}" ${o}>${t}</text>`,none=(id,H,t)=>{$(id).setAttribute('height',H);$(id).innerHTML=T_(12,H/2,t)};
function chartCurves(a,cash){const r=curveRows(a,cash).filter(x=>x.T>=3);$('c2h').textContent=cash?'Cash back by day':'% sold by day';$('c2p').textContent=(cash?'Payout after fees and postage, as a share of what those cards cost. ':'')+'The three newest weeks with 3 or more days on sale are blue, earlier ones gray. A line stops where the week isn\'t old enough yet.'+(r.some(x=>x.est>.05)?' Includes estimated Direct payouts not settled yet.':'');
 if(!r.length)return none('c2',120,cash?'Fewer than 10 cards with a known cost in any week here.':'Fewer than 10 cards in any week here.');
 const W=$('c2').clientWidth||640,H=356,L=44,R=112,mx=cash?Math.max(1.2,...r.map(x=>x.p[x.T])):1,X=d=>L+d/60*(W-L-R),Y=p=>12+(1-p/mx)*(H-60);let h='';$('c2').setAttribute('height',H);
 for(let p=0;p<=mx+.001;p+=.25)h+=`<line x1="${L}" x2="${W-R}" y1="${Y(p)}" y2="${Y(p)}" stroke="${cash&&p==1?'var(--ink)':p?CC.grid:CC.ax}" ${cash&&p==1?'stroke-dasharray="5 5"':''}/>`+T_(L-7,Y(p)+4,Math.round(p*100)+'%','text-anchor="end"');
 if(cash)h+=T_(W-R,Y(1)-6,'Paid back','text-anchor="end"');[0,7,14,30,45,60].forEach(d=>h+=T_(X(d),H-22,d,'text-anchor="middle"'));
 const ends=[];r.forEach((x,i)=>{const j=r.length-1-i,on=j<3,c=on?[CC.now,'#3987e5','#2f659f'][j]:CC.old;h+=`<path d="M${x.p.map((v,d)=>X(d)+' '+Y(v)).join('L')}" fill="none" stroke="${c}" stroke-width="${j?2:3}" stroke-opacity="${on?1:.6}"/>`;if(on){h+=`<circle cx="${X(x.T)}" cy="${Y(x.p[x.T])}" r="4.5" fill="${c}" stroke="#14181d" stroke-width="2"/>`;ends.push([X(x.T)+9,Y(x.p[x.T])+4,`${dl(x.w*7)}: ${pct(x.p[x.T])}`])}});
 ends.sort((p,q)=>p[1]-q[1]);ends.forEach((e,i)=>{if(i&&e[1]-ends[i-1][1]<16)e[1]=ends[i-1][1]+16;h+=T_(e[0],e[1],e[2],'style="fill:var(--ink);paint-order:stroke;stroke:#14181d;stroke-width:4px"')});
 h+=`<g id="c2x"></g><rect id="c2o" x="${L}" y="0" width="${W-L-R}" height="${H-40}" fill="transparent"/>`+T_(W-R,H-3,'days since listed','text-anchor="end"');$('c2').innerHTML=h;
 $('c2o').onmousemove=e=>{const b=$('c2').getBoundingClientRect(),d=Math.max(0,Math.min(60,Math.round((e.clientX-b.left-L)/(W-L-R)*60)));$('c2x').innerHTML=`<line x1="${X(d)}" x2="${X(d)}" y1="12" y2="${H-48}" stroke="var(--faint)"/>`;$('c2o').dataset.tip=`Day ${d}. `+([...r].reverse().filter(x=>x.T>=d).slice(0,6).map(x=>`${dl(x.w*7)}: ${pct(x.p[d])}`).join(', ')||'No week is that old')};$('c2o').onmouseleave=()=>$('c2x').innerHTML=''}
function chartHalves(a){const r=halves(a,14);$('c3').parentNode.hidden=!r.length;if(!r.length)return none('c3',90,'Not enough matched cards in this slice to compare prices.');
 const W=$('c3').clientWidth||640,L=Math.min(150,W*.3),R=20,rh=62,H=r.length*rh+30,X=p=>L+p*(W-L-R);let h='';$('c3').setAttribute('height',H);
 [0,.25,.5,.75,1].forEach(p=>h+=`<line x1="${X(p)}" x2="${X(p)}" y1="4" y2="${H-26}" stroke="${CC.grid}"/>`+T_(X(p),H-8,p*100+'%','text-anchor="middle"'));
 r.forEach((q,i)=>{const y=i*rh+32,a=q.lo.s/q.lo.n,b=q.hi.s/q.hi.n;h+=T_(0,y+4,DN[q.d],'style="fill:var(--ink)"')+`<line x1="${X(a)}" x2="${X(b)}" y1="${y}" y2="${y}" stroke="${CC.old}" stroke-width="3"/>`;
  [[q.lo,a,CC.d7,'Cheaper'],[q.hi,b,CC.d14,'Dearer']].forEach(([v,p,c,n],j)=>{const w=wil(v.s,v.n);h+=`<circle cx="${X(p)}" cy="${y}" r="7" fill="${c}" stroke="#14181d" stroke-width="2" data-tip="${n} half: ${v.s} of ${v.n} sold by day 14, listed at ${pct(v.lp)} of market. Likely range ${pct(w[0])} to ${pct(w[1])}."/>`+T_(X(p),y+(j?23:-13),`${pct(v.lp)} of market`,`text-anchor="${p>.88?'end':'middle'}"`)})});
 $('c3').innerHTML=h}
function charts(){const a=chartRows();$('csl').textContent=sname({b:$('fb').value,l:$('fl').value,d:$('fd').value});chartCurves(a,S.metric=='c');chartHalves(a)}
// ---- prices
const isOld=k=>(k.y>=K.oldDay&&k.a>=K.oldDay); // every copy past the old-stock day and none sold since. No list date never counts as old
function snap(p,k,least=0){const q=snap0(p,k);return q>=least-.004||(K.snaps.some(s=>q==s[2])&&q>=k.m*K.snapFloor)?q:Math.ceil(Math.max(p,least)*100-1e-6)/100}
function snap0(p,k){const lowD=curPos(k)=='l';if(!lowD){const s=K.snaps.find(s=>p>=s[0]&&p<=s[1]);if(s)return s[2]}const c=Math.floor(p+1e-9)-.01;return p-c>0&&p-c<=p*K.charm+1e-9?c:Math.round(p*100)/100}
let SENT=new Set(); // cards a save moved in the last 6 days: the same change can't stack
const why=k=>k.l=='C'?'photo listing, has its own page':!(k.m>0)?'no market price':k.rev?'price you or the review set':SENT.has(k.id)?'changed less than 6 days ago':'';
function byPct(k,x,y){const h=why(k);if(h)return{h};if(k.set<=K.newSet)return{h:'new set, has its own steps'};if(k.p<K.min)return{h:'under $5, your Pull Sheet prices these'};const o=isOld(k),fl=Math.max(k.m*(o?K.old:K.floor),!o&&k.lo>0?k.lo:0);let t=k.p*y/x;t=y<x?Math.max(t,Math.min(k.p,fl)):Math.min(t,Math.max(k.p,k.m*K.top));t=y<x?snap(t,k,Math.min(k.p,fl)):snap(t,k);if(y>x&&!(k.dl>0&&t<=k.dl+.005)){const s=K.snaps.find(s=>t>=s[0]&&t<=s[1]);if(s)t=s[2]}if(y<x&&t<k.p*(1-LIM.cut))return{h:'a cut over 15%'};if((y<x&&t>=k.p-.004)||(y>x&&t<=k.p+.004))return{h:y<x?'already at your floor or the cheapest listing':'at the highest % allowed, or a fee step'};return{t}}
const STALE='{"pick":"stale"}',cardsOf=(sc,e)=>{if(!e||!e.ids)return skusOf(JSON.parse(sc));const i=new Set(e.ids);return SK.filter(k=>i.has(k.id)&&k.q>0&&k.p>0)},nameOf=(sc,e)=>e&&e.ids?'Stale cards you ticked':sname(JSON.parse(sc));
/** Down to y% of market: the same floors, steps and biggest step as a rule. {t,more} = new price, more: the rest needs a later step. */
function byTo(k,y){const h=why(k);if(h)return{h};if(k.a<30)return{h:'sold or restocked since, so not stale any more'};if(k.set<=K.newSet)return{h:'new set, has its own steps'};if(k.p<K.min)return{h:'under $5, your Pull Sheet prices these'};const w=k.m*y/100;if(w>=k.p-.004)return{h:'already at or under that %'};
 const o=isOld(k),fl=Math.min(k.p,Math.max(k.m*(o?K.old:K.floor),!o&&k.lo>0?k.lo:0));let t=Math.max(w,fl);if(t>=k.p-.004)return{h:!o&&k.lo>=k.p-.011?'you are already the cheapest listing':'already at your floor'};
 const c=k.p*(1-K.step),more=t<c-.005,raw=Math.max(t,c);t=snap(raw,k,fl);if(t<k.p*(1-LIM.cut)){const s=K.snaps.find(s=>raw>=s[0]&&raw<=s[1]);t=s?s[1]+.01:Math.ceil(raw*100-1e-6)/100}
 if(k.p-t<Math.max(K.least[0],k.p*K.least[1])&&!K.snaps.some(s=>s[2]==t))return{h:'would only go to $'+t.toFixed(2)+', too small a change'};if(t>=k.p-.004)return{h:'nothing left after rounding'};return t<k.p*(1-LIM.cut)?{h:'a cut over 15%'}:{t,more}}
function skusOf(s){const m=new Set();CP.forEach(c=>{if(c.sd<0&&inScope(c,s))m.add(c.k)});return[...m].filter(k=>k.q>0&&k.p>0||k.l=='C')}
// ---- price rules: one per box, the narrowest that fits a card wins; no rule = today's
const cl=r=>JSON.parse(JSON.stringify(r)),flr=a=>Math.round((a>=K.oldDay?K.old:K.floor)*100);
const tdRule=(pos,hi)=>({st:cl(K.today[pos][hi?1:0]),mt:1,md:K.oldDay,mf:Math.round(K.old*100)});
const chain=(pos,b,l)=>[...new Set([[b,l],[b,''],['5+',l],['5+','']].map(x=>[pos,...x].join('|')))];
const mb=k=>Math.max(k.p>=K.min?2:0,bd(k.m||k.p)),kpos=k=>curPos(k)=='l'?'l':'o';
const dn=d=>Math.round((new Date(d+'T00:00')-day0)/864e5),iso=n=>{const x=new Date(day0);x.setDate(x.getDate()+n);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')},nowISO=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Los_Angeles'});
const shape=r=>({st:cl(r.st),mt:r.mt,md:r.md,mf:r.mf}),depth=r=>r?1+depth(r.prev):0,KEEPS=6;
/** The version of rule r that card k follows, by the day its oldest copy for sale was listed (covered() in curve_rule.py), or undefined. */
const inR=(r,f)=>!r.from||f!=null&&(f>=dn(r.from)||(r.wk||[]).some(w=>f-dn(w)>=0&&f-dn(w)<7));
const covers=(r,k)=>{while(r&&!inR(r,k.f))r=r.prev;return r};
const whoSay=r=>!r.from?'':` Only cards listed from ${dl(dn(r.from))} on${(r.wk||[]).length?` and ${r.wk.length} earlier week${r.wk.length>1?'s':''}`:''}. ${r.prev?'The others keep the rule before it.':'The others follow the wider rule.'}`;
/** The rule as saved once he has said who follows it: 'all', 'new' (listed from today on) or 'pick' (those and the weeks wk). */
function withWho(key,r,who){const o=shape(r);if(who.w=='all')return o;o.from=nowISO();if(who.w=='pick'&&who.wk.length)o.wk=who.wk.slice().sort();
 const live=SK.filter(k=>k.q>0&&k.p>0&&k.f!=null),prune=(v,seen)=>{if(!v)return;const mine=live.filter(k=>!seen(k)&&inR(v,k.f)).length,rest=v.from?prune(v.prev,k=>seen(k)||inR(v,k.f)):undefined;if(!mine&&!(v.from&&v.from<o.from&&dn(v.from)>NOW-4))return rest;const c=cl(v);delete c.prev;if(rest)c.prev=rest;return c};
 const pv=prune(S.done[key],k=>inR(o,k.f));if(pv)o.prev=pv;return o}
function ruleOf(k,R=S.rules){const p=kpos(k);for(const key of chain(p,mb(k),k.l)){const v=covers(R[key],k);if(v)return{key,r:v}}return{key:'',r:tdRule(p,k.m>=50)}}
function inherit(key){const [p,b,l]=key.split('|');for(const x of chain(p,b,l))if(x!=key&&S.rules[x])return{key:x,r:S.rules[x]};return{key:'',r:tdRule(p,b!='5+'&&+b>=4)}}
const atDay=(r,a)=>{let v=r.st[0][1];r.st.forEach(([d,p])=>{if(a>=d)v=p});return v};
// K.tick (console.json): cards over K.over are on the daily curve too, each on his tick
const newTo=()=>K.tick?'$'+K.min+'+':'$'+K.min+' to $'+K.over;
const held=k=>why(k)||(HASF&&k.cf==null?'not on the daily curve, so no rule moves them':'')||(k.set<=K.newSet?'new set, has its own steps':k.m>K.over&&!K.tick?'over $'+K.over+', reviewed one by one':k.lo>=k.m*K.thin&&k.y<K.oldDay?'cheapest listing far over market, reviewed one by one':!(k.lo>0)?'nobody else lists it, reviewed one by one':/^(Moderately|Heavily|Damaged)/.test(k.c)&&k.y<K.oldDay?'played copy, has its own steps':'');
/** Price of card k under rule r, d days from now, from price p. {} = stays, {h} = held, {t,more} = new price, more: one step wasn't enough. */
function byRule(k,r,d=0,p=k.p){const h=held(k);if(h)return{h};let a=k.a+d;if(k.y+d<K.oldDay)a=Math.min(a,K.oldDay-1);
 const c=atDay(r,a),x=a<K.oldDay?Math.max(c,k.era):c,n=a<K.copiesTo?K.copies[Math.min(K.copies.length,Math.max(1,k.q))-1]:1,f=k.m*Math.max(flr(a),a>=Math.max(K.oldDay,r.md)&&r.mt?r.mf:0)/100;
 let t=Math.min(p,k.m*Math.min(Math.max(K.top,x/100),x/100*n));if(a<K.oldDay&&k.lo>0)t=Math.max(t,Math.min(p,k.lo));
 if(r.mt&&a>=Math.max(K.oldDay,r.md)&&k.lo>0&&k.lo<t-.01)t=k.lo;t=Math.max(t,Math.min(p,f));
 if(t>=p-.004)return{};const cut=1-K.step,more=t<p*cut-.005;t=snap(Math.max(t,p*cut),k,Math.min(p,a<K.oldDay&&k.lo>0?Math.max(f,k.lo):f));return t<p-.004&&t>=p*(1-LIM.cut)&&(p-t>=Math.max(K.least[0],p*K.least[1])||K.snaps.some(s=>s[2]==t))?{t,more}:{}}
/** 30 days ahead if nothing sells: the biggest step and the days between are the live rule's, a step cut short goes on the next day. */
function ahead(list,rf){const day=Array.from({length:31},()=>[]),end=new Map(),h={};list.forEach(k=>{const r=rf(k),w=held(k);if(w){h[w]=(h[w]||0)+1;return}let p=k.p,next=0;for(let d=0;d<=30;d++){if(d<next)continue;const x=byRule(k,r,d,p);if(x.t){day[d].push([k,p,x.t]);p=x.t;next=x.more?d+1:d+K.gap}}if(p<k.p)end.set(k,p)});return{day,end,h}}
const boxCards=key=>{const [p,b,l]=key.split('|');return SK.filter(k=>k.q>0&&k.p>0&&k.l!='C'&&kpos(k)==p&&(b=='5+'?mb(k)>=2:mb(k)==+b)&&(!l||k.l==l))};
const kname=key=>{if(!key)return "The usual rule";const [p,b,l]=key.split('|');return (p=='l'?'Lowest Direct':'Everyone else')+', '+(b=='5+'?'$5 and up':BL[b][2])+(l?', '+LN[l]:'')};
const rsay=r=>`Start at ${r.st[0][1]}%`+r.st.slice(1).map(q=>`, ${q[1]}% from day ${q[0]}`).join('')+(r.mt?`, cheapest listing from day ${r.md} (${r.mf}% at least)`:'');
function run(list,f){const o={m:[],h:{},d:0};list.forEach(k=>{const r=f(k);if(r.t){o.m.push([k,r.t]);o.d+=(r.t-k.p)*k.q}else if(r.h)o.h[r.h]=(o.h[r.h]||0)+1});return o}
// ---- one plan: a card gets one new price. The narrower change wins; changes that disagree wait for a tick
const wide=s=>Object.entries(s).reduce((n,[d,v])=>n+(v===''?0:d=='b'&&v=='5+'?.5:1),0);
const newRules=()=>[...new Set([...Object.keys(S.rules),...Object.keys(S.done)])].filter(k=>JSON.stringify(S.rules[k])!=JSON.stringify(S.done[k]));
function changes(){
 const by=new Map(),two=new Set(),mvd=new Set(),say=[],own=new Map(),E=Object.entries(S.edits).map(([sc,e])=>({sc,s:JSON.parse(sc),e,m:[],h:{},d:0}));
 E.forEach(x=>{const w=x.e.ids?9:wide(x.s);cardsOf(x.sc,x.e).forEach(k=>{const o=own.get(k);if(!o||w>o.w){if(o)o.l.forEach(q=>{q.h['follow a narrower change']=(q.h['follow a narrower change']||0)+1});own.set(k,{w,l:[x]})}else if(w==o.w)o.l.push(x);else x.h['follow a narrower change']=(x.h['follow a narrower change']||0)+1})});
 own.forEach((o,k)=>{const r=o.l.map(x=>[x,x.e.b&&!x.e.b[k.id]?{h:'listed after you added this'}:x.e.ids?byTo(k,x.e.to):byPct(k,x.e.x,x.e.y)]),ok=r.filter(q=>q[1].t).sort((p,q)=>Math.abs(p[1].t-k.p)-Math.abs(q[1].t-k.p));
  if(!ok.length){const h=r[0][1].h;r[0][0].h[h]=(r[0][0].h[h]||0)+1;return}
  if(r.some(q=>(q[1].t||k.p).toFixed(2)!=ok[0][1].t.toFixed(2)))two.add(k);const [x,{t}]=ok[0];by.set(k,t);{const b=x.e.b&&x.e.b[k.id];if(b&&(Math.abs(b[0]-k.p)>.004||(b[1]>0&&Math.abs(k.m/b[1]-1)>=.1)))mvd.add(k)}x.m.push([k,t]);x.d+=(t-k.p)*k.q});
 // a rule is only saved here: Daily prices works out the exact cards from it, so there is one engine for the drops
 const nr=newRules();nr.forEach(key=>say.push(['Price curve: '+kname(key),S.rules[key]?rsay(S.rules[key]):'back to the wider rule',{m:[],h:{},d:0},['rules',key]]));
 E.forEach(x=>say.push([nameOf(x.sc,x.e),x.e.ids?`bring to ${x.e.to}% of market`:`list at ${x.e.x}% → ${x.e.y}%`,x,['edits',x.sc],x.e.at]));
 return{by,say,two,mvd,rules:nr.length}}
function tray(){const n=Object.keys(S.edits).length+newRules().length;$('tray').hidden=!n;if(!n)return;const p=planOf(),go=sendOf(p),w=p.rows.length-go.length,d=go.reduce((t,r)=>t+(r.to-r.from)*r.k.q,0);$('ts').innerHTML=`<b>${n} change${n>1?'s':''} waiting</b> · ${go.length} price${go.length==1?'':'s'} ready${w?` · ${w} need your tick`:''} · listed value <span class="${d<0?'dn':'up'}">${d<0?'':'+'}${usd(d)}</span>`}
const mv=(m,n,fr)=>'<thead><tr><th>Card</th><th>Days unsold</th><th>Copies</th><th>Market</th><th>Now</th><th>New</th><th>% of market</th></tr></thead><tbody>'+m.sort((x,y)=>Math.abs(y[1]-y[0].p)*y[0].q-Math.abs(x[1]-x[0].p)*x[0].q).slice(0,n).map(([k,t])=>[k,t,fr?fr.get(k):k.p]).map(([k,t,p])=>`<tr><td>${esc(k.n)} <span class="dim">${esc(k.c)}</span></td><td>${k.a<0?'':k.a}</td><td>${k.q}</td><td>${usd(k.m,2)}</td><td>${usd(p,2)}</td><td class="${t<p?'dn':'up'}">${usd(t,2)}</td><td>${pct(p/k.m)} → ${pct(t/k.m)}</td></tr>`).join('')+'</tbody>';
let PLN=null;
// ---- the price update. The limits are the ones update-core.js checks again before anything goes: PU_CON there
const LIM={value:.08,cards:.4,week:.08,cut:.15,read:24};
const live=()=>SK.filter(k=>k.q>0&&k.p>0),listed=()=>live().reduce((t,k)=>t+k.p*k.q,0);
const HOLD={
 mvd:['Moved while it waited','Its price changed, or its market moved 10% or more, after you put this on the list. Ticking sends the change on top of that.',r=>r.mvd],
 big:['Expensive cards','Tick the ones you want.',r=>Math.max(r.k.m,r.from)>K.over],
 ld:['Would stop being the lowest Direct price','Going up puts another Direct seller in front.',r=>r.to>r.from&&curPos(r.k)=='l'&&r.to>r.k.dl+.005],
 cut:['Cut of 10% or more','Bigger than a normal step.',r=>r.to<=r.from*.905],
  st:['Raise on a card that is not selling','30 or more days without a sale, and this makes it dearer.',r=>r.to>r.from&&r.k.a>=30],
  und:['No list date','Nobody knows how long these have waited, so they are left alone by default.',r=>r.k.a<0],
  two:['Two of your changes disagree','The typed % is used, or the smaller move if you typed two.',r=>r.two]};
const HIST=()=>{try{return JSON.parse(localStorage.pcHist||'[]')}catch(e){return[]}},hset=h=>{try{localStorage.pcHist=JSON.stringify(h.slice(0,60))}catch(e){}resent()};
const dayOf=t=>Math.floor((new Date(t).setHours(12)-day0)/864e5),fresh=t=>Date.now()-t<K.gap*864e5;
/** Cards that moved in the last days: sent from here, by Daily prices, or from another computer. */
const resent=()=>{SENT=new Set();if(!K)return;HIST().forEach(h=>{if(fresh(h.at))h.rows.forEach(r=>SENT.add(r[0]))});(RND||[]).forEach(r=>{if(fresh(Date.parse(r.at)))r.sent.forEach(x=>SENT.add(x[0]))});
 ['puUndoCurve','puUndo'].forEach(n=>{try{const u=JSON.parse(localStorage[n]||'null');if(u&&fresh(Date.parse(u.at)))u.rows.forEach(r=>SENT.add(r[0]))}catch(e){}})};
/** What the Price update page sent from here since: into History, and off the waiting list. A change typed again since stays. */
function adopt(){let l=[];try{l=JSON.parse(localStorage.pcSent||'[]')}catch(e){}const h=HIST(),have=new Set(h.map(x=>x.id));let n=0;
 l.forEach(x=>{if(!x||have.has(x.id))return;n++;h.push({id:x.id,at:x.at,kind:x.kind,of:x.of||0,say:x.say||[],down:x.down,d:x.d,held:x.held||0,rows:x.rows});{const w=new Set(x.rows.map(r=>r[0]));x.keys=(x.keys||[]).filter(q=>!q[2]||q[2].some(i=>w.has(i)))}(x.keys||[]).forEach(([k,at])=>{if(S.edits[k]&&S.edits[k].at==at)delete S.edits[k]});
  if(x.kind=='back'){const o=h.find(y=>y.id==x.of),g=new Set(x.rows.map(r=>r[0]));if(o){const r=o.rows.filter(y=>!g.has(y[0]));if(r.length&&r.length<o.rows.length)o.rows=r;else o.back=x.at}}});
 if(n){h.sort((a,b)=>b.at-a.at);V.hist=[];V.fut=[];keep();hset(h)}}
const ok1=r=>r.k.id+'@'+r.to.toFixed(2); // a tick belongs to one card at one price
const marks=r=>Object.keys(HOLD).filter(h=>HOLD[h][2](r));
function planOf(){const c=changes();return{kind:'save',tick:{},one:{},say:c.say.map(([a,t,x,ref,at])=>[a,t,x.m.length,x.d,x.h,ref,at]),rows:[...c.by].map(([k,t])=>{const r={k,from:k.p,to:t,two:c.two.has(k),mvd:c.mvd.has(k)};r.h=marks(r);return r}),rules:c.rules}}
/** What Daily prices, and this page on another computer, took off in the last 7 days. A sold-out card counts one copy. */
const other=()=>{const by=new Map(SK.map(k=>[k.id,k])),mine=new Set(HIST().map(h=>Math.floor(h.at/6e5)));return(RND||[]).filter(r=>{const t=Date.parse(r.at),m=Math.floor(t/6e5);return Date.now()-t<7*864e5&&(r.kind=='curve'||r.kind=='console'&&!mine.has(m)&&!mine.has(m-1))}).reduce((s,r)=>s+r.sent.reduce((a,[i,p,q])=>a+Math.max(0,p-q)*Math.max(1,(by.get(i)||{q:1}).q),0),0)};
const under=()=>(localStorage.pcList||'')+(localStorage.pcHist||'').length;
/** What a rule would do to the cards that follow it, now: cards, their listed value, and about how many drop at the next daily prices. */
const eff1=a=>a.reduce((o,[k,v])=>{o.n++;o.v+=k.p*k.q;const t=byRule(k,v).t;if(t){o.dn++;o.d+=(t-k.p)*k.q}return o},{n:0,v:0,dn:0,d:0});
const effS=o=>o.n?`${o.n} card${o.n==1?'':'s'}, ${usd(o.v)} listed. ${o.dn?`About ${o.dn} drop${o.dn==1?'s':''} at the next daily prices, ${usd(o.d)}.`:'None drop at the next daily prices.'}`:'No cards for sale yet.';
const asks=p=>p.kind=='save'?p.say.filter(x=>x[5]&&x[5][0]=='rules'&&S.rules[x[5][1]]).map(x=>x[5][1]):[],unsaid=p=>asks(p).filter(k=>!p.who[k]||p.who[k].w=='pick'&&!p.who[k].wk.length);
function askWho(p,key){const w=p.who[key]||{wk:[]},r=shape(S.rules[key]),t0=dn(nowISO()),by=new Map(),oth=Object.assign({},S.rules);asks(p).forEach(k=>{if(k!=key&&p.who[k]&&p.who[k].w)oth[k]=withWho(k,S.rules[k],p.who[k])});
 // the other waiting rules count as he has answered them, and this one as each answer would save it
 const on=SK.filter(k=>k.q>0&&k.p>0&&k.m>0&&k.l!='C'&&k.f!=null&&!(HASF&&k.cf==null)&&mb(k)>=2),fol=who=>{const v=withWho(key,r,who),R=Object.assign({},oth,{[key]:v});return on.filter(k=>ruleOf(k,R).r===v).map(k=>[k,v])},L=fol({w:'all',wk:[]}),nw=fol({w:'new',wk:[]});
 L.forEach(x=>{if(x[0].f<t0){const m=Math.floor(x[0].f/7);(by.get(m)||by.set(m,[]).get(m)).push(x)}});const wks=[...by].sort((a,b)=>b[0]-a[0]),i=esc(key),opt=(v,n,s)=>`<label class="hold"><input type="radio" name="who${i}" data-who="${v}" data-key="${i}"${w.w==v?' checked':''}><span><b>${n}</b><small>${s}</small></span></label>`;
 const yr=m=>{const x=new Date(iso(m*7)+'T00:00');return x.getFullYear()==new Date().getFullYear()?'':', '+x.getFullYear()},pk=fol({w:'pick',wk:w.wk});
 return`<div class="who" role="radiogroup" aria-label="Who follows ${esc(kname(key))}"><b>Which cards follow this rule?</b>`
 +opt('new','Only cards I list from today on',`${nw.length?effS(eff1(nw)):'Nothing listed today yet.'} This rule doesn't touch cards already listed.`)
 +opt('all','Those and every card listed now',effS(eff1(L)))
 +opt('pick','Those and the weeks I pick',w.w=='pick'?w.wk.length?effS(eff1(pk)):'Tick at least one week.':`${wks.length} week${wks.length==1?'':'s'} to choose from.`)
 +(w.w=='pick'?`<div class="wks"><button class="ln" data-wall="${i}">${w.wk.length==wks.length?'Untick all':'Tick all'}</button>`+wks.map(([m,a])=>{const o=eff1(a);return`<label class="one"><input type="checkbox" data-wk="${iso(m*7)}" data-key="${i}"${w.wk.includes(iso(m*7))?' checked':''}><span>Week of ${dl(m*7)}${yr(m)} <span class="dim">${o.n} card${o.n==1?'':'s'}, ${usd(o.v)}</span></span><span class="${o.dn?'dn':'dim'}">${o.dn?`${o.dn} drop, ${usd(o.d)}`:'no drop yet'}</span></label>`}).join('')+'</div>':'')+'</div>'}
function openPlan(p){PLN=p;p.who=p.who||{};p.snap=under();p.tick=p.tick||{};p.one=p.one||{};p.rows.forEach(r=>r.h=r.h||[]);paintPlan();if(!$('dlg').open)$('dlg').showModal()}
const sendOf=p=>p.rows.filter(r=>r.h.every(h=>h=='big'?p.one[ok1(r)]:p.tick[h]));
function checks(p,go){ // [state, text]: 'no' blocks the save, 'wt' only says so
 const L=[],hrs=(Date.now()-READ)/36e5,all=live(),tot=listed(),down=go.filter(r=>r.to<r.from),usdD=down.reduce((t,r)=>t+(r.from-r.to)*r.k.q,0),wk=HIST().filter(h=>Date.now()-h.at<7*864e5).reduce((t,h)=>t+h.down,0)+other();
 L.push(hrs>LIM.read?['no','Your prices were last read over a day ago. Press "Check now" on the Price check page, then open this page again.']:['ok',`Prices were read ${when(READ)}. Every card is checked against Live again on the next screen.`]);
{const o=Math.min(...Object.values(S.edits).map(e=>e.at||Infinity));if(p.kind=='save'&&Date.now()-o>7*864e5)L.push(['wt',`Your oldest change has waited since ${when(o)}. Check it still makes sense.`])}
 if(usdD>tot*LIM.value)L.push(['no',`This takes ${usd(usdD)} (${(usdD/tot*100).toFixed(1)}%) off your listed value. One price update stops at ${LIM.value*100}%. Pick a smaller slice.`]);
 else if(usdD+wk>tot*LIM.week)L.push(['no',`With the last 7 days' price drops, Daily prices included, this takes ${usd(usdD+wk)} off your listed value. A week stops at ${LIM.week*100}%.`]);
 else L.push(['ok',`Cuts take ${(usdD/tot*100).toFixed(1)}% off your listed value${wk?`, ${((usdD+wk)/tot*100).toFixed(1)}% this week`:''}. The limit is ${LIM.value*100}%.`]);
 if(down.length>all.length*LIM.cards)L.push(['no',`${down.length} of ${all.length} cards go down. One price update stops at ${LIM.cards*100}%.`]);
 return L}
function paintPlan(){const p=PLN;const go=sendOf(p),L=checks(p,go),bad=L.filter(x=>x[0]=='no'),d=go.reduce((t,r)=>t+(r.to-r.from)*r.k.q,0),up=go.filter(r=>r.to>r.from).length,rs=a=>a.reduce((t,r)=>t+(r.to-r.from)*r.k.q,0);
 $('dh').textContent=p.kind=='back'?'Put the old prices back':'Create price update';
 const side=go.filter(r=>r.k.o+(r.k.oldq||0)>1).length;
 $('db').innerHTML=(p.rows.length?`<div class="bigs"><div><b>${go.length}</b><span>prices go out</span></div><div><b class="${d<0?'dn':'up'}">${d<0?'':'+'}${usd(d)}</b><span>listed value</span></div><div><b>${go.length-up} / ${up}</b><span>down / up</span></div><div><b>${p.rows.length-go.length}</b><span>waiting for your tick or left out</span></div></div>`:'')
 +'<div>'+p.say.map(([n,t,c,x,h,ref,at],i)=>`<div class="chg"><div><b>${esc(n)}</b>: ${esc(t)}${at?`, added ${when(at)}`:''}. ${ref&&ref[0]=='rules'?'Daily prices works out its drops.':`${c} card${c==1?'':'s'}, ${usd(x)}.`}${Object.keys(h||{}).length?` <span class="dim">Left alone: ${Object.entries(h).map(([w,q])=>q+' '+esc(w)).join(', ')}.</span>`:''}</div>${ref?`<button class="ln" data-rmc="${i}" aria-label="Remove this change">Remove</button>`:''}</div>${ref&&ref[0]=='rules'&&p.kind=='save'?S.rules[ref[1]]?askWho(p,ref[1]):'<p class="dim sm">This covers every card that followed it.</p>':''}`).join('')+'</div>'
 +(bad.length?'<ul class="chk">'+L.map(([a,t])=>`<li class="${a}"><span>${t}</span></li>`).join('')+'</ul>':`<details${p.open?' open':''} id="pd"><summary>${L.length} checks passed${L.some(x=>x[0]=='wt')?', 1 to read':''}</summary><ul class="chk">`+L.map(([a,t])=>`<li class="${a}"><span>${t}</span></li>`).join('')+'</ul></details>')
 +Object.entries(HOLD).map(([h,[n,w]])=>{const a=p.rows.filter(r=>r.h.includes(h));if(h=='big'&&a.length){a.sort((x,y)=>y.k.p-x.k.p);return`<details class="bd" id="bd"${p.bo?' open':''}><summary><b>${n}: ${a.length} card${a.length==1?'':'s'}</b> <span class="dim sm">${w} ${a.filter(r=>p.one[ok1(r)]).length} ticked.</span></summary>`+a.map(r=>`<label class="one"><input type="checkbox" data-one="${esc(ok1(r))}"${p.one[ok1(r)]?' checked':''}><span>${esc(r.k.n)} <span class="dim">${esc(r.k.c)}</span></span><span style="font-family:var(--mono)">${usd(r.from,2)} → ${usd(r.to,2)}</span></label>`).join('')+'</details>'}return a.length?`<label class="hold"><input type="checkbox" data-h="${h}"${p.tick[h]?' checked':''}><span><b>${n}: ${a.length} card${a.length==1?'':'s'}, ${usd(rs(a))}</b><small>${w} ${p.tick[h]?'Included.':'Not sent unless you tick this.'}</small></span></label>`:''}).join('')
 +(go.length?`<div class="wrap"><table>${mv(go.map(r=>[r.k,r.to]),60,p.kind=='back'?new Map(go.map(r=>[r.k,r.from])):null)}</table></div>`+(go.length>60?`<p class="dim sm">The 60 biggest of ${go.length}.</p>`:''):'')
 +(up&&p.kind!='back'?'<p class="sm dim">A raise isn\'t for good: Daily prices can bring these cards down again from 6 days on, when their age calls for it.</p>':'')
 +(side?`<p class="sm dim">${side} of these have copies from more than one week or lot. One price covers every copy, so those move too.</p>`:'')
 +(p.rules?'<p class="sm dim">The price curve rule is saved when you press the button below, whether or not you send these prices. It moves nothing by itself: press Get today\'s prices on the Price update page to see its drops.'+(p.kind=='save'&&Object.keys(S.rules).some(k=>S.rules[k]&&(K.tick||k.split('|')[1]!='5'))?' From the next price read, new '+newTo()+' Pokemon uploads in this box start at its first number at most.':'')+'</p>':'')
  +'';
 $('go').textContent=go.length?`Go to Send: ${go.length} price${go.length==1?'':'s'}`:p.rules?(p.kind=='back'?'Put the rule back':'Save the rule'):'Nothing to send';const ask=unsaid(p).length;$('go').disabled=BUSY||!(go.length||p.rules)||!!bad.length||!!ask;$('go').hidden=false;$('no').textContent='Close';
 $('dm').textContent=bad.length?'Fix the red line first. Nothing is sent.':ask?'Choose which cards follow your new rule first.':go.length?'Nothing is sent yet. The next screen checks Live and Staged, then you press Send.':''}
$('db').onchange=e=>{const t=e.target;if(t.dataset.key!=null){const k=t.dataset.key,w=PLN.who[k]=PLN.who[k]||{wk:[]},y=$('db').scrollTop,s=t.dataset.who?`[data-who=${t.dataset.who}]`:`[data-wk="${t.dataset.wk}"]`;if(t.dataset.who)w.w=t.dataset.who;else w.wk=t.checked?[...w.wk,t.dataset.wk]:w.wk.filter(x=>x!=t.dataset.wk);PLN.open=$('pd')&&$('pd').open;PLN.bo=$('bd')&&$('bd').open;paintPlan();$('db').scrollTop=y;const f=[...$('db').querySelectorAll(s)].find(x=>x.dataset.key==k);if(f)f.focus({preventScroll:true});return}if(t.dataset.one)PLN.one[t.dataset.one]=t.checked;else if(t.dataset.h)PLN.tick[t.dataset.h]=t.checked;PLN.open=$('pd')&&$('pd').open;PLN.bo=$('bd')&&$('bd').open;const h=t.dataset.h,o=t.dataset.one,y=$('db').scrollTop;paintPlan();$('db').scrollTop=y;(o?[...$('db').querySelectorAll('[data-one]')].find(x=>x.dataset.one==o):h?$('db').querySelector(`[data-h=${h}]`):$('go')).focus({preventScroll:true})};
$('db').onclick=e=>{const wa=e.target.dataset.wall;if(wa!=null&&!BUSY){const w=PLN.who[wa],a=[...$('db').querySelectorAll('[data-wk]')].filter(x=>x.dataset.key==wa).map(x=>x.dataset.wk);w.wk=w.wk.length==a.length?[]:a;paintPlan();return}const i=e.target.dataset.rmc;if(i==null||BUSY)return;mark();const [w,k]=PLN.say[i][5];if(w=='rules'){if(S.done[k])S.rules[k]=cl(S.done[k]);else delete S.rules[k]}else delete S.edits[k];keep();draw();const p=planOf();if(p.say.length)openPlan(Object.assign(p,{one:PLN.one,bo:PLN.bo,who:PLN.who}));else $('dlg').close()};
$('rev').onclick=()=>openPlan(planOf());$('clr').onclick=()=>{mark();S.edits={};S.rules=cl(S.done);keep();draw();toast('Waiting list emptied',1)};
/** The changes that have a card going out: [scope, when added, its cards]. The others stay on the waiting list. */
const keysOf=(p,go)=>{const g=new Set(go.map(r=>r.k.id));return Object.entries(S.edits).map(([k,e])=>[k,e.at,cardsOf(k,e).map(x=>x.id).filter(i=>g.has(i))]).filter(x=>x[2].length)};
let BUSY=false;$('no').onclick=()=>$('dlg').close();
$('go').onclick=async()=>{const p=PLN,go=sendOf(p);if(BUSY)return;
 if(under()!=p.snap||unsaid(p).length||checks(p,go).some(x=>x[0]=='no')){resent();$('go').hidden=true;$('dm').textContent='Something changed while this was open, so nothing was sent. Close this and open it again.';return}
 BUSY=true;$('go').disabled=true;let stay='';
 try{
  if(p.rules){$('dm').textContent='Saving your rule…';
   const to=p.kind=='back'?cl(S.done):cl(S.rules),rb=[];asks(p).forEach(k=>{to[k]=withWho(k,S.rules[k],p.who[k]);if(depth(to[k])>KEEPS+1)throw new Error('the rule for '+kname(k)+' already has '+KEEPS+' earlier versions in use. Choose every card, or tick more weeks')});if(p.kind=='back')p.rb.forEach(([k,was])=>{if(was)to[k]=was;else delete to[k]});
   new Set([...Object.keys(S.done),...Object.keys(to)]).forEach(k=>{if(JSON.stringify(S.done[k])!=JSON.stringify(to[k]))rb.push([k,S.done[k]||null,to[k]||null])});
   await saveRules(to);
   const h=HIST(),o=h.find(x=>x.id==p.of);if(p.kind=='back'&&o)o.back=Date.now();
   h.unshift({id:'r'+Date.now(),at:Date.now(),kind:p.kind=='back'?'ruleback':'rule',rb,say:rb.map(([k,,n])=>kname(k)+': '+(n?rsay(n)+'.'+whoSay(n):'back to the wider rule')),down:0,d:0,held:0,rows:[]});
   if(p.kind=='back')rb.forEach(([k,,n])=>{if(n)S.rules[k]=cl(n);else delete S.rules[k]});else S.rules=cl(to);S.done=to;V.hist=[];V.fut=[];keep();hset(h)}
  if(go.length){const id='p'+Date.now();
   localStorage.pcPlan=JSON.stringify({v:1,id,at:Date.now(),kind:p.kind=='back'?'back':'save',of:p.of||0,other:other(),keys:p.kind=='back'?[]:keysOf(p,go),say:p.say.map(([a,t])=>a+': '+t),held:p.rows.length-go.length,
    rows:go.map(r=>[r.k.id,+r.from.toFixed(2),+r.to.toFixed(2),r.k.m,K.snaps.some(s=>s[2]==r.to)?K.snapFloor:isOld(r.k)?K.old:K.floor,Math.max(r.k.m,r.from)>K.over?1:0]),over:K.over});
   location.href='update.html#console';return}
 }catch(e){stay=e.message}
 BUSY=false;draw();if(stay){$('go').disabled=false;$('dm').textContent='Stopped, nothing was sent: '+stay+'.'}else{$('dlg').close();toast(p.kind=='back'?'The earlier rule is back':'Rule saved. Get today\'s prices on the Price update page shows its drops',0)}};
// ---- history and how a change did
function effect(rows,day){ // cards it moved against cards it didn't, same price range, Direct position when listed and age
 const hit=new Set(rows.map(r=>r[0])),g={},ab=a=>a<14?0:a<30?1:a<K.oldDay?2:3;
 CP.forEach(c=>{if(c.w<0||c.d0>day||(c.sd>=0&&c.sd<=day)||c.k.l=='C')return;const k=c.b+c.d+ab(day-c.d0),o=g[k]=g[k]||[0,0,0,0],i=hit.has(c.k.id)?0:2;o[i]++;if(c.sd>day)o[i+1]++});
 let n=0,s=0,e=0,v=0,cn=0;Object.values(g).forEach(([a,b,c,d])=>{if(!a||c<10)return;const r=(d+.5)/(c+1);n+=a;s+=b;e+=a*r;v+=a*r*(1-r)*(1+a/c);cn+=c});
 return{n,s,e,z:v?(s-e)/Math.sqrt(v):0,cn,days:NOW-day}}
function effText(x){const P=v=>(x.n?v/x.n*100:0).toFixed(0)+'%';if(!x.n)return['No similar cards to compare with.','dim'];const base=`${x.s} of ${x.n} copies sold in ${x.days} days (${P(x.s)}). Similar cards it didn't touch: ${P(x.e)}.`;
 if(x.days<7)return[base+' Too early to call, look again after day 7.','dim'];if(x.n<30||x.s+x.e<10)return[base+' Too few to call.','dim'];if(Math.abs(x.z)<2)return[base+' No clear difference.','dim'];return[base+(x.s>x.e?' Selling faster.':' Selling slower.'),x.s>x.e?'up':'wn']}
const when=t=>new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'});
function hist(){const by=new Map(SK.map(k=>[k.id,k])),H=HIST();
 const tbl=r=>`<div class="wrap" style="max-height:300px;overflow:auto"><table><thead><tr><th>Card</th><th>Before</th><th>After</th><th>On Live at the read</th></tr></thead><tbody>${r.slice(0,100).map(([i,a,b])=>{const k=by.get(i);return`<tr><td>${esc(k?k.n:'Card '+i)}</td><td>${usd(a,2)}</td><td class="${b<a?'dn':'up'}">${usd(b,2)}</td><td>${!k||!k.q?'none left':usd(k.p,2)}</td></tr>`}).join('')}</tbody></table></div>`;
 const day=(at,n)=>{const e=effect(n,dayOf(at));return e.days<1?['The result shows here from day 7.','dim']:effText(e)},NM={save:'Price update',back:'Put back',rule:'Rule saved',ruleback:'Rule put back'};
 const mine=new Set(H.map(h=>Math.floor(h.at/6e5))),oth=(RND||[]).filter(r=>r.kind=='curve'||r.kind=='console'&&!mine.has(Math.floor(Date.parse(r.at)/6e5))&&!mine.has(Math.floor(Date.parse(r.at)/6e5)-1)).slice().reverse();
 $('hist').innerHTML=H.map((h,i)=>{const [t,c]=h.kind=='save'&&!h.back?day(h.at,h.rows):['','dim'];return`<div class="card"><h2>${NM[h.kind]||'Price update'}, ${when(h.at)}</h2><p>${h.say.map(esc).join('<br>')}</p>${h.rows.length?`<p class="dim">${h.rows.length} prices, ${usd(h.d)} listed value${h.held?`, ${h.held} left out`:''}.</p>`:''}${h.back?`<p class="dim">Put back ${when(h.back)}.</p>`:''}${t?`<p class="${c}">${t}</p>`:''}${h.back||!/^(save|rule)$/.test(h.kind)?'':`<button data-back="${i}">Put back</button>`}${h.rows.length?`<details><summary>Cards</summary>${tbl(h.rows)}</details>`:''}</div>`}).join('')
 +oth.map(r=>{const [t,c]=day(Date.parse(r.at),r.sent);return`<div class="card"><h2>${r.kind=='curve'?'Daily prices':'Price update from another computer'}, ${when(Date.parse(r.at))}</h2><p class="dim">${r.sent.length} prices. Put these back on the Price update page.</p><p class="${c}">${t}</p><details><summary>Cards</summary>${tbl(r.sent)}</details></div>`}).join('')||'<p class="dim">No price update from this page yet.</p>'}
$('hist').onclick=e=>{const b=e.target.closest('[data-back]');if(!b)return;const h=HIST()[+b.dataset.back],by=new Map(SK.map(k=>[k.id,k]));
 if(h.kind=='rule'){const off=h.rb.find(([k,,now])=>JSON.stringify(S.done[k]||null)!=JSON.stringify(now)||JSON.stringify(S.rules[k]||null)!=JSON.stringify(now));if(off)return toast('That rule was changed again since. Edit it on the Price curve tab.',0);
  return openPlan({kind:'back',of:h.id,rules:1,rb:h.rb,say:[['Undo of the rule from '+when(h.at),'the rule before it comes back. Prices already sent stay',0,0]],rows:[]})}
 // only cards still at the price that update set. Sold out or repriced since are skipped, never overwritten
 openPlan({kind:'back',of:h.id,rules:0,say:[['Undo of '+when(h.at),'cards sold out or repriced since are skipped',h.rows.length,-h.d]],rows:h.rows.map(([i,a,b])=>({k:by.get(i),from:b,to:a})).filter(r=>r.k&&r.k.q>0&&Math.abs(r.k.p-r.from)<.005)})};

// ---- curve
const V={pos:'o',b:'2',l:'',day:0,hist:[],fut:[],drag:null,lab:null};
const ck=()=>[V.pos,V.b,V.l].join('|'),cur=()=>S.rules[ck()]||inherit(ck()).r;
const shot=()=>JSON.stringify({r:S.rules,e:S.edits,v:[V.pos,V.b,V.l]});
function mark(){const x=shot();if(V.hist[V.hist.length-1]!=x)V.hist.push(x);if(V.hist.length>80)V.hist.shift();V.fut=[]}
function go(a,b){const now=shot();let x;do x=a.pop();while(x&&x==now);if(!x)return;b.push(now);const o=JSON.parse(x);S.rules=o.r;S.edits=o.e;ST.on=0;[V.pos,V.b,V.l]=o.v;keep();draw()}
/** Every edit comes through here: the box gets its own copy of the rule it followed, then the change. */
function edit(f,quiet){const k=ck();if(!S.rules[k]||JSON.stringify(S.rules[k])==JSON.stringify(S.done[k]))S.rules[k]=shape(cur());f(S.rules[k]);if(!quiet)tidy();keep()}
function tidy(){const k=ck(),r=S.rules[k];if(!r)return;r.st=r.st.map(([d,p])=>[Math.max(0,Math.min(75,d)),p]).sort((a,b)=>a[0]-b[0]||b[1]-a[1]);r.st[0][0]=0;
 r.st=r.st.filter((x,i)=>!i||x[0]!=r.st[i-1][0]);r.st.forEach((x,i)=>{x[1]=Math.min(160,Math.max(flr(x[0]),i?Math.min(x[1],r.st[i-1][1]):x[1]))});r.st=r.st.filter((x,i)=>!i||x[1]<r.st[i-1][1]);
 r.md=Math.round(Math.max(K.oldDay,Math.min(75,r.md)));r.mf=Math.round(Math.max(flr(75),Math.min(100,r.mf)));if(S.done[k]&&!r.re&&sameR(r,S.done[k]))S.rules[k]=cl(S.done[k]);else{const i=inherit(k).r;if(!i.from&&!r.re&&sameR(r,i))delete S.rules[k]}}
const sameR=(a,b)=>JSON.stringify([a.st,a.mt,a.mt&&a.md,a.mt&&a.mf])==JSON.stringify([b.st,b.mt,b.mt&&b.md,b.mt&&b.mf]);
const every=(a,d,p,z)=>{const st=[];for(let i=0,v=a;i<40;i++,v-=p){st.push([i*d,Math.max(z,v)]);if(v<=z)break}return st};
function presets(){const t=tdRule(V.pos,V.b!='5+'&&+V.b>=4),a=t.st[0][1],z=t.st[1][1];return[["The usual rule",t],['Hold longer',{st:[[0,a],[K.oldDay-1,z]],mt:1,md:60,mf:Math.min(100,flr(75)+5)}],['Steady steps',{st:every(a,10,5,z),mt:1,md:K.oldDay,mf:flr(75)}],['Sell faster',{st:every(a-5,7,5,Math.max(flr(0),z-8)),mt:1,md:K.oldDay,mf:flr(75)}]]}
const spark=r=>{const X=d=>d/77*120,Y=p=>2+(140-Math.min(140,p))/52*26;return `<svg viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true"><path d="${line(r,X,Y)}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`};
/** The line as it really acts: never under the floor for its day. */
function line(r,X,Y){const e=[...new Set([0,K.oldDay,...r.st.map(x=>x[0]),r.md])].filter(d=>d<77).sort((a,b)=>a-b),v=d=>{const c=Math.max(flr(d),atDay(r,d));return r.mt&&d>=Math.max(K.oldDay,r.md)?Math.min(c,Math.max(flr(75),r.mf)):c};let h='',p=null;e.forEach(d=>{const y=v(d);h+=p==null?`M${X(0)} ${Y(y)}`:`L${X(d)} ${Y(p)}L${X(d)} ${Y(y)}`;p=y});return h+`L${X(77)} ${Y(p)}`}
function map(){const cols=['5+','2','3','4','5'];let h='<span class="c"></span>'+cols.map(b=>`<span class="c">${b=='5+'?'$5 and up':BL[b][2]}</span>`).join('');
 [['l','Lowest Direct'],['o','Everyone else']].forEach(([p,n])=>{h+=`<span>${n}</span>`+cols.map(b=>{const k=[p,b,V.l].join('|'),own=S.rules[k],w=own?{key:k,r:own}:inherit(k),a=boxCards(k),hd=a.filter(held).length;
  return `<button class="cell ${own?'own':''}" data-k="${k}" aria-pressed="${k==ck()}" aria-label="${esc(kname(k))}"><b class="m">${b=='5+'?'$5 and up':BL[b][2]}</b><span style="color:${w.key?'var(--gold)':'#a3aebb'}">${spark(w.r)}</span><small>${own?'Own rule':w.key?'Follows '+esc(kname(w.key).split(', ').slice(1).join(', ')):"The usual rule"}</small><small>${a.length-hd} cards${hd?`, ${hd} held`:''}</small></button>`}).join('')});$('map').innerHTML=h}
function curve(){map();const r=cur(),k=ck(),own=!!S.rules[k],inh=inherit(k);
 $('rt').textContent=kname(k);$('src').textContent=own?'Own rule'+(S.rules[k].from?', not for every card':''):inh.key?'Follows '+kname(inh.key):"The usual rule";$('src').className='pill'+(own?' own':'');
 $('reset').hidden=!own;$('reset').textContent=inh.key?'Remove, follow '+kname(inh.key):"Back to the usual rule";
 $('pre').innerHTML=presets().map(([n,x],i)=>`<button class="sb" data-p="${i}" aria-pressed="${sameR(x,r)}" ${sameR(x,r)?'style="border-color:var(--gold);color:var(--gold)"':''}>${n}</button>`).join('');
 $('steps').innerHTML=r.st.map(([d,p],i)=>`<div class="sen">${i?`<button class="ln x2" data-del="${i}" aria-label="Remove the day ${d} step">✕</button>After <input inputmode="numeric" maxlength="2" value="${d}" data-i="${i}" data-j="0" aria-label="Step ${i+1}, days"> days unsold, drop to`:'Start at up to'} <input inputmode="numeric" maxlength="3" value="${p}" data-i="${i}" data-j="1" aria-label="${i?'Step '+(i+1):'Start'}, percent">% of market</div>`).join('');
 $('mt').checked=!!r.mt;$('md').value=r.md;$('mf').value=r.mf;effects()}
function effects(){
 const k=ck(),r=cur(),box=boxCards(k),L=box.filter(x=>x.a>=0),me=ahead(L,x=>ruleOf(x).r),td=ahead(L,x=>tdRule(kpos(x),x.m>=50));V.me=me;
 const eff=S.rules[k]?k:inherit(k).key,sc=x=>x?score(x):-1,nar=L.filter(x=>sc(ruleOf(x).key)>sc(eff)).length,W=[],me0=S.rules[k];if(me0&&me0.from)W.push(whoSay(me0).trim()+' If you change it here, you choose again when you save.');else if(me0&&JSON.stringify(me0)!=JSON.stringify(S.done[k]))W.push('Shown for every card listed now. You choose which weeks follow it when you save.');
 if(S.rules[k]&&V.b=='5+')W.push("Today $50 and up follows a lower line than $5 to $50. This rule puts both on one line.");if(S.rules[k]&&nar)W.push(`${nar} cards here follow a narrower rule instead.`);if(+V.b==5)W.push(K.tick?'Drops on cards over $'+K.over+' each wait for your tick on the Price update page.':'Cards over $'+K.over+' are held for review, so a rule here moves nothing yet.');
 $('warn').textContent=V.stop||W.join(' ');
 const ms=L.filter(x=>x.m>0&&!held(x)).map(x=>[x.m,1]),m=med(ms)||[0,0,14,35,60,140][V.b]||14;
 $('exa').innerHTML=`<b>A ${usd(m)} card here:</b> list up to ${usd(m*r.st[0][1]/100,2)}`+r.st.slice(1).map(q=>`, ${usd(m*Math.max(flr(q[0]),q[1])/100,2)} from day ${q[0]}`).join('')+(r.mt?`, then the cheapest listing from day ${r.md}, ${usd(m*r.mf/100,2)} at least`:'')+'.';
 chart1(L,new Map(me.day[0].map(([c,p,t])=>[c,t])),r);chart2();chart3(me,td,box.length-L.length);rules();$('un').disabled=!V.hist.length;$('re').disabled=!V.fut.length;tray()}
const G={l:46,r:12,lo:86,hi:152,H:340,X:0,Y:0};
function chart1(L,hit,r){const W=$('g1').clientWidth||700,H=G.H;G.W=W;const X=G.X=d=>G.l+d/77*(W-G.l-G.r),Y=G.Y=p=>14+(G.hi-Math.min(G.hi,Math.max(G.lo,p)))/(G.hi-G.lo)*(H-52);
 const foc=document.activeElement&&document.activeElement.dataset?document.activeElement.dataset.h:null;let h=`<path d="M${X(0)} ${Y(flr(0))}H${X(K.oldDay)}V${Y(flr(75))}H${X(77)}V${Y(G.lo)}H${X(0)}Z" fill="#ff7a7a" fill-opacity=".1"/><text x="${X(1)}" y="${Y(flr(0))+17}">Your floor</text>`;
 [90,100,110,120,130,140,150].forEach(p=>h+=`<line x1="${G.l}" x2="${W-G.r}" y1="${Y(p)}" y2="${Y(p)}" stroke="${p==100?'#5a6573':'#232a32'}"/><text x="${G.l-7}" y="${Y(p)+4}" text-anchor="end">${p}%</text>`);
 (W<560?[0,14,30,K.oldDay,60,75]:[0,7,14,21,30,K.oldDay,60,75]).forEach(d=>h+=`<text x="${X(d)}" y="${H-18}" text-anchor="middle">${d}</text>`);h+=`<text x="${W-G.r}" y="${H-3}" text-anchor="end">days without a sale</text>`;
 L.filter(k=>k.m>0).forEach(k=>{const g=hit.get(k),w=held(k);h+=`<circle cx="${X(Math.min(77,k.a))+(k.i%7-3)}" cy="${Y(k.p/k.m*100)}" r="4" fill="${g?'#f5b301':w?'none':'#6db5ff'}" fill-opacity="${g?.9:.45}" stroke="${w?'#667485':'#14181d'}" data-tip="${esc(k.n)}: ${usd(k.p,2)}, ${pct(k.p/k.m)} of market, ${k.a} days. ${g?`Drops to ${usd(g,2)}`:w?'Held: '+esc(w):'Stays'}"/>`});
 const t=tdRule(V.pos,V.b!='5+'&&+V.b>=4);h+=`<path d="${line(t,X,Y)}" fill="none" stroke="#c3ccd6" stroke-width="2" stroke-dasharray="5 5"/><path d="${line(r,X,Y)}" fill="none" stroke="#f5b301" stroke-width="3"/>`;
 const lab=(x,y,s,i)=>{if(r.st.length>4&&V.lab!=i)return'';const e=x>W-140;return `<text x="${x+(e?-12:12)}" y="${y-11}" text-anchor="${e?'end':'start'}" style="fill:var(--ink);font-weight:600;paint-order:stroke;stroke:#14181d;stroke-width:5px">${s}</text>`};
 r.st.forEach(([d,p],i)=>{const x=X(d),y=Y(Math.max(flr(d),p));h+=lab(x,y,i?`Day ${d}: ${p}%`:`Start: ${p}%`,i)+`<g class="hn" data-h="${i}" tabindex="0" role="slider" aria-label="${i?'Step at day '+d:'Start'}" aria-valuemin="${flr(75)}" aria-valuemax="150" aria-valuenow="${p}" aria-valuetext="day ${d}, ${p} percent"><circle cx="${x}" cy="${y}" r="18" fill="transparent"/><circle cx="${x}" cy="${y}" r="8" fill="#f5b301" stroke="#14181d" stroke-width="2"/></g>`});
 if(r.mt){const x=X(r.md),y=Y(Math.min(r.mf,Math.max(flr(r.md),atDay(r,r.md))));h+=`<text x="${W<560?W-G.r:x+13}" y="${y+(W<560?-13:18)}" text-anchor="${W<560?'end':'start'}" style="fill:var(--ink);paint-order:stroke;stroke:#14181d;stroke-width:5px">Day ${r.md}: cheapest listing, ${r.mf}% at least</text><g class="hn" data-h="f" tabindex="0" role="slider" aria-label="Match the cheapest listing" aria-valuemin="${flr(75)}" aria-valuemax="100" aria-valuenow="${r.mf}" aria-valuetext="from day ${r.md}, ${r.mf} percent at least"><circle cx="${x}" cy="${y}" r="18" fill="transparent"/><rect x="${x-7}" y="${y-7}" width="14" height="14" rx="2" transform="rotate(45 ${x} ${y})" fill="#f5b301" stroke="#14181d" stroke-width="2"/></g>`}
 $('g1').innerHTML=h;if(foc!=null){const e=$('g1').querySelector(`[data-h="${foc}"]`);if(e)e.focus({preventScroll:true})}}
/** Moves point i to day d, percent p, kept between its neighbours and over the floor. */
function move(i,d,p){edit(r=>{if(i=='f'){r.md=Math.max(K.oldDay,Math.min(75,d));r.mf=Math.max(flr(75),Math.min(100,p));return}i=+i;const a=r.st[i-1],b=r.st[i+1];d=i?Math.max(a[0]+1,Math.min(b?b[0]-1:75,d)):0;p=Math.max(flr(d),b?b[1]+1:0,Math.min(i?a[1]-1:150,p));r.st[i]=[d,p]},true);V.lab=i=='f'?'f':+i}
function chart2(){const l=V.l,b=V.b,a=CP.filter(c=>c.w>=0&&(V.pos=='l'?c.d=='l':c.d=='b'||c.d=='n')&&(b=='5+'?c.b>=2:c.b==+b)&&(l==''?c.k.l!='C':c.k.l==l)),H=126,X=G.X;let h='';
 const v=[...Array(11)].map((_,i)=>{const s=i*7,e=s+7;let r=0,q=0;a.forEach(c=>{const x=c.sd>=0?c.sd-c.d0:c.age;if(c.age>=e&&x>=s){r++;if(c.sd>=0&&x<e)q++}});return[r,q]}),mx=Math.max(.2,...v.map(x=>x[0]>=10?x[1]/x[0]:0));
 v.forEach(([r,q],i)=>{const x=X(i*7),w=X(7)-X(0),ok=r>=10,p=ok?q/r:0,y=20+(1-p/mx)*(H-42);h+=ok?`<rect x="${x+2}" y="${y}" width="${w-4}" height="${Math.max(1,H-22-y)}" rx="4" fill="#6db5ff" data-tip="Days ${i*7} to ${i*7+6} after listing: ${q} of ${r} unsold cards sold"/><text x="${x+w/2}" y="${y-5}" text-anchor="middle" style="fill:var(--ink)">${w<34&&i%2?'':pct(p)}</text>`:`<text x="${x+w/2}" y="${H-28}" text-anchor="middle">${w<34?"":"few"}</text>`;h+=`<text x="${x+w/2}" y="${H-6}" text-anchor="middle">${w<34?i+1:"wk "+(i+1)}</text>`});
 $('g2').innerHTML=h+`<line x1="${X(0)}" x2="${X(77)}" y1="${H-22}" y2="${H-22}" stroke="#3a434f"/>`}
const sum=(e,f)=>{let n=0;e.forEach((p,k)=>{n+=f(k,p)});return n};
function chart3(me,td,und){const W=$('g3').clientWidth||600,H=190,L=34,bw=(W-L-6)/31,mx=Math.max(4,...me.day.map(x=>x.length),...td.day.map(x=>x.length)),Y=n=>14+(1-n/mx)*(H-52);let h=`<text x="${L-6}" y="${Y(mx)+4}" text-anchor="end">${mx}</text><text x="${L-6}" y="${Y(0)+4}" text-anchor="end">0</text>`;
 for(let d=0;d<=30;d++){const n=me.day[d].length,t=td.day[d].length,x=L+d*bw,u=me.day[d].reduce((s,[k,p,q])=>s+(q-p)*k.q,0);h+=`<g class="day" data-d="${d}" tabindex="0" role="button" aria-label="${dl(NOW+d)}, ${n} cards drop" data-tip="${d?dl(NOW+d):'Today'}: ${n} cards drop, ${usd(u)}. The usual rule: ${t}."><rect x="${x}" y="8" width="${bw}" height="${H-40}" fill="${V.day==d?'#ffffff':'transparent'}" fill-opacity=".07"/><rect x="${x+1.5}" y="${Y(n)}" width="${bw-3}" height="${Math.max(0,Y(0)-Y(n))}" rx="3" fill="#f5b301"/><rect x="${x}" y="${Y(t)-1}" width="${bw}" height="2" fill="#c3ccd6"/></g>`;if(d%7==0)h+=`<text x="${x+bw/2}" y="${H-14}" text-anchor="${d?'middle':'start'}">${d?dl(NOW+d):'Today'}</text>`}
 $('g3').innerHTML=h;
 const row=(n,o)=>{const a=o.day[0],w=[a.length,a.reduce((s,[k,p,t])=>s+(t-p)*k.q,0),o.end.size,sum(o.end,(k,p)=>(p-k.p)*k.q)];return[w,`<tr><td>${n}</td><td>${w[0]}</td><td>${usd(w[1])}</td><td>${w[2]}</td><td>${usd(w[3])}</td></tr>`]},A=row('Your rule',me),B=row("The usual rule",td);
 $('cmp').innerHTML=`<thead><tr><th></th><th>Drop today</th><th>Listed value</th><th>Drop in 30 days</th><th>Listed value</th></tr></thead><tbody>${A[1]}${B[1]}</tbody>`;
 const dn=A[0][2]-B[0][2],du=A[0][3]-B[0][3];$('tl').textContent=(dn||Math.abs(du)>=1?`Against the usual rule, ${dn?Math.abs(dn)+(dn>0?' more':' fewer')+' cards drop':'the same number of cards drop'} and listed value ends ${usd(Math.abs(du))} ${du<0?'lower':'higher'}.`:"Same as the usual rule.")+' Gold is your rule, the white mark is the usual rule\'s. Pick a day to see its cards.'+(und?` ${und} more cards here have no list date, so no rule moves them.`:'');
 const x=me.day[V.day].slice().sort((a,b)=>(a[2]-a[1])*a[0].q-(b[2]-b[1])*b[0].q);$('eh').textContent=(V.day?dl(NOW+V.day):'Today')+`: about ${x.length} card${x.length==1?'':'s'} drop`;const hd=Object.entries(me.h);$('es').textContent=hd.length?'Held, so not here: '+hd.map(([w,n])=>n+' '+w).join('; ')+'.':'';
 $('et').innerHTML=x.length?'<thead><tr><th>Card</th><th>Days unsold</th><th>Copies</th><th>Market</th><th>From</th><th>To</th><th>% of market</th><th class="l">Rule</th></tr></thead><tbody>'+x.slice(0,30).map(([k,p,t])=>`<tr><td>${esc(k.n)} <span class="dim">${esc(k.c)}</span></td><td>${k.a+V.day}</td><td>${k.q}</td><td>${usd(k.m,2)}</td><td>${usd(p,2)}</td><td class="dn">${usd(t,2)}</td><td>${pct(p/k.m)} → ${pct(t/k.m)}</td><td class="t l dim">${esc(kname(ruleOf(k).key))}</td></tr>`).join('')+(x.length>30?`<tr><td class="dim" colspan="8">and ${x.length-30} smaller drops</td></tr>`:'')+'</tbody>':''}
const score=k=>{const [,b,l]=k.split('|');return(b=='5+'?0:2)+(l?1:0)};
function rules(){const n={};SK.forEach(k=>{if(k.q>0&&k.p>0&&k.a>=0&&k.l!='C'&&mb(k)>=2&&!held(k)){const w=ruleOf(k).key;n[w]=(n[w]||0)+1}});
 $('rl').innerHTML=Object.keys(S.rules).sort((a,b)=>score(b)-score(a)||a.localeCompare(b)).map(k=>`<div class="rl"><b>${esc(kname(k))}</b><div><button class="ln" data-go="${k}">Edit</button>${S.done[k]&&JSON.stringify(S.done[k])==JSON.stringify(S.rules[k])?`<button class="ln" data-re="${k}">Change who follows it</button>`:''}<button class="ln" data-rm="${k}">Remove</button></div><span>${esc(rsay(S.rules[k]))}.${esc(whoSay(S.rules[k]))} ${n[k]||0} cards follow it${S.rules[k].prev?', earlier versions included':''}.</span></div>`).join('')+`<div class="rl"><b>The usual rule, for everything else</b><div></div><span>Lowest Direct: ${rsay(tdRule('l',0))} ($50 and up starts at ${tdRule('l',1).st[0][1]}%). Everyone else: ${rsay(tdRule('o',0))} ($50 and up at ${tdRule('o',1).st[0][1]}%). ${n['']||0} cards follow it.</span></div>`;find()}
function find(){const q=$('fc').value.trim().toLowerCase();if(q.length<2){$('fo').innerHTML='';return}const a=SK.filter(k=>k.q>0&&k.l!='C'&&k.p>=5&&k.n.toLowerCase().includes(q)).sort((x,y)=>y.p-x.p).slice(0,5);
 $('fo').innerHTML=a.map(k=>{const w=held(k),r=ruleOf(k);let t;if(k.a<0)t='No list date, so no rule moves it.';else if(w)t='Held: '+w+'.';else{const s=ahead([k],()=>r.r).day,i=s.findIndex(x=>x.length);t=`Follows ${kname(r.key)}. `+(i<0?'No drop in the next 30 days.':`Drops ${i?dl(NOW+i):'today'} to ${usd(s[i][0][2],2)}.`)}return `<div class="rl"><b>${esc(k.n)} <span>${esc(k.c)}</span></b><span style="font-family:var(--mono)">${usd(k.p,2)}</span><span>${k.a<0?'':k.a+(k.a==1?' day':' days')+' unsold. '}${esc(t)}</span></div>`}).join('')||'<p class="dim sm">No card for sale at $5 or more with that name.</p>'}

// ---- events
let T=1;function draw(){T==1?pivot():T==2?curve():hist();tray()}
function tab(n){T=n;[1,2,3].forEach(i=>{$('t'+i).setAttribute('aria-selected',n==i);$('t'+i).tabIndex=n==i?0:-1;$('v'+i).hidden=n!=i});document.querySelectorAll('.co').forEach(e=>e.hidden=n!=1);if(n!=1){S.sel=null;$('cards').hidden=true}$('flt').hidden=n!=1;draw()}
[1,2,3].forEach(i=>$('t'+i).onclick=()=>tab(i));
// another window changed something: use what it saved, never overwrite it
addEventListener('storage',e=>{if(!SK||BUSY)return;if(e.key=='pcSent')adopt();else if(e.key=='pcList')pull();else if(e.key=='pcHist')resent();else return;if($('dlg').open){$('dlg').close();toast('Another tab changed something, so this list was closed. Nothing was sent.',0)}draw()});
addEventListener('pageshow',e=>{if(e.persisted&&SK){pull();adopt();BUSY=false;if($('dlg').open)$('dlg').close();draw()}});
['fw','fb','fl','fd','ra','rb'].forEach(i=>$(i).onchange=()=>{S.sel=null;S.open={};ED=null;draw()});
const met=m=>{S.metric=m;$('m1').setAttribute('aria-pressed',m=='s');$('m2').setAttribute('aria-pressed',m=='c');pivot()};$('m1').onclick=()=>met('s');$('m2').onclick=()=>met('c');


// one undo stack for every change to a percentage
let TO;const toast=(t,u)=>{clearTimeout(TO);$('tm').textContent=t;$('tu').hidden=!u;$('toast').hidden=false;TO=setTimeout(()=>$('toast').hidden=true,6000)};
const push=()=>mark(),undo=()=>{if(!V.hist.length)return toast('Nothing to undo',0);const a=document.activeElement.closest&&document.activeElement.closest('#piv tr'),k=a&&a.dataset.k;ED=null;go(V.hist,V.fut);if(k!=null)refocus(k);toast('Undone',0)};
$('tu').onclick=undo;
const rowOf=k=>[...document.querySelectorAll('#piv tbody tr')].find(r=>r.dataset.k==k),refocus=k=>{const r=rowOf(k);if(r)r.focus()};
const showCards=k=>{S.sel=k;S.n=40;pivot();$('cards').focus()},closeCards=()=>{const k=S.sel;S.sel=null;ST.on=0;$('cards').hidden=true;document.querySelectorAll('tr.sel').forEach(r=>r.classList.remove('sel'));if(k!=null)refocus(k)};$('cx').onclick=closeCards;
const num=i=>/^[+-]\d+$/.test(i.value.trim())?+i.dataset.b+ +i.value:+(i.value.trim()||i.dataset.b);
$('piv').addEventListener('change',e=>{const i=e.target;if(!i.dataset.e||i.dataset.x||!i.isConnected)return;const ok=setPct(i.dataset.e,+i.dataset.b,num(i));i.classList.toggle('bad',!ok);if(ok)tray()});
function setPct(sc,x,y,k){if(!Number.isInteger(y)||Math.abs(y-x)>x*.1+1e-9){toast(`Use ${Math.ceil(x*.9-1e-9)} to ${Math.floor(x*1.1+1e-9)}: one change moves 10% at most`,0);return false}
 if((S.edits[sc]?S.edits[sc].y:x)==y)return true;push();if(y==x)delete S.edits[sc];else{const b={};skusOf(JSON.parse(sc)).forEach(k=>{if(k.p>0)b[k.id]=[k.p,k.m]});S.edits[sc]={x,y,at:Date.now(),b}}keep();const r=S.edits[sc]?run(skusOf(JSON.parse(sc)),q=>byPct(q,x,y)):null,held=r?Object.values(r.h).reduce((a,b)=>a+b,0):0;
 toast(r?`On your waiting list at ${y}%${held?`. ${held} card${held==1?' stays':'s stay'} put, the update says why`:''}`:'Back to '+x+'%',1);return true}
$('piv').onclick=e=>{const so=e.target.dataset.so;if(so){if(S.sort!=so){S.sort=so;S.up=false}else if(!S.up)S.up=true;else S.sort=null;pivot();$('piv').querySelector(`[data-so=${so}]`).focus();return}const q=s=>e.target.closest(s),tr=q('tr'),x=q('[data-x]'),c=q('[data-c]'),p=q('[data-p]'),n=q('[data-n]');
 if(n){const i=n.parentNode.querySelector('input');if(setPct(i.dataset.e,+i.dataset.b,+i.value+ +n.dataset.n)){pivot();tray()}return}
 if(p){ED=p.dataset.p;pivot();return}if(c)return showCards(c.dataset.c);if(q('input'))return;
 const t=x||(tr&&tr.querySelector('.x[aria-expanded]'));if(t&&t.hasAttribute('aria-expanded')){S.open[t.dataset.x]=!S.open[t.dataset.x];pivot();refocus(t.dataset.x)}};
$('piv').addEventListener('keydown',e=>{const tr=e.target.closest('tbody tr');if(!tr)return;const inp=e.target.matches('input');
 if(inp){if(e.key=='Enter'||e.key=='ArrowUp'||e.key=='ArrowDown'){e.preventDefault();const s=e.key=='Enter'?0:e.key=='ArrowUp'?1:-1,k=tr.dataset.k;if(setPct(e.target.dataset.e,+e.target.dataset.b,num(e.target)+s)){if(!s)ED=null;pivot();tray();if(!s)refocus(k)}}else if(e.key=='Escape'){e.stopPropagation();e.target.dataset.x=1;ED=null;pivot();refocus(tr.dataset.k)}return}
 const x=tr.querySelector('.x[aria-expanded]'),go=r=>{if(r){e.preventDefault();r.focus()}};
 if(e.key=='ArrowDown')go(tr.nextElementSibling);else if(e.key=='ArrowUp')go(tr.previousElementSibling);
 else if((e.key=='ArrowRight'||e.key=='ArrowLeft')&&x){const o=e.key=='ArrowRight';if(!!S.open[x.dataset.x]!=o){S.open[x.dataset.x]=o;pivot();refocus(x.dataset.x)}}
 else if(e.key=='Enter'&&e.target==tr){e.preventDefault();showCards(tr.dataset.k)}else if(e.key.toLowerCase()=='e'&&!e.ctrlKey&&!e.metaKey){const b=tr.querySelector('[data-p]');if(b){e.preventDefault();ED=b.dataset.p;pivot()}}});
addEventListener('keydown',e=>{if(e.key=='Escape'&&!$('cards').hidden&&!$('dlg').open)closeCards();if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()=='z'&&T==1&&!$('dlg').open&&!e.target.matches('input,select')){e.preventDefault();undo()}
 if(T==1&&e.key=='ArrowDown'&&e.target==document.body){const r=document.querySelector('#piv tbody tr');if(r){e.preventDefault();r.focus()}}});
$('more').onclick=()=>{S.n+=100;cards()};
// curve: pick a box
$('map').onclick=e=>{const b=e.target.closest('[data-k]');if(b){[V.pos,V.b,V.l]=b.dataset.k.split('|');V.day=0;V.lab=null;V.stop='';curve()}};
$('lg').onclick=e=>{const b=e.target.closest('[data-l]');if(!b)return;V.l=b.dataset.l;V.day=0;[...$('lg').children].forEach(x=>x.setAttribute('aria-pressed',x==b));curve()};
$('un').onclick=()=>go(V.hist,V.fut);$('re').onclick=()=>go(V.fut,V.hist);
addEventListener('keydown',e=>{if(T==2&&!$('dlg').open&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()=='z'&&!/^(INPUT|SELECT)$/.test(e.target.tagName)){e.preventDefault();e.shiftKey?go(V.fut,V.hist):go(V.hist,V.fut)}});
// typing: live while you type, tidied when you leave the box
let pre='';document.querySelector('#v2').addEventListener('focusin',e=>{if(e.target.dataset.j||/^(md|mf)$/.test(e.target.id))pre=shot()});
const typed=()=>{if(pre){V.hist.push(pre);V.fut=[];pre=''}};
$('steps').oninput=e=>{const t=e.target,i=+t.dataset.i,j=+t.dataset.j,v=+t.value,r=cur(),d=j?r.st[i][0]:v,ok=/^\d+$/.test(t.value)&&(j?v>=flr(d)&&v<=160&&(!i||v<r.st[i-1][1])&&(!r.st[i+1]||v>r.st[i+1][1]):v>r.st[i-1][0]&&v<=75&&(!r.st[i+1]||v<r.st[i+1][0]));t.classList.toggle('bad',!ok);
 V.stop=ok?'':j&&v<flr(d)?`${flr(d)}% is your floor ${d<K.oldDay?`until day ${K.oldDay}`:'for old cards'}.`:'Each step needs a later day and a lower % than the one before.';if(!ok){$('warn').textContent=V.stop;return}typed();edit(x=>{x.st[i][j]=v},true);map();effects()};
$('steps').onchange=()=>{V.stop='';if(S.rules[ck()]){tidy();keep()}curve()};
$('steps').onclick=e=>{const d=e.target.dataset.del;if(d!=null){mark();edit(r=>r.st.splice(+d,1));curve()}};
$('add').onclick=()=>{const r=cur(),l=r.st[r.st.length-1],f=flr(l[0]+10);if(l[1]<=f||l[0]>=74){V.stop=`The last step is already at your floor. Double-click the chart to add one earlier.`;$('warn').textContent=V.stop;return}mark();edit(x=>x.st.push([Math.min(75,l[0]+10),Math.max(f,l[1]-5)]));V.stop='';curve()};
$('mt').onchange=()=>{mark();edit(r=>{r.mt=$('mt').checked?1:0});curve()};
['md','mf'].forEach(i=>{$(i).oninput=()=>{const v=+$(i).value,ok=Number.isInteger(v)&&(i=='md'?v>=K.oldDay&&v<=75:v>=flr(75)&&v<=100);$(i).classList.toggle('bad',!ok);V.stop=ok?'':i=='md'?`Not before day ${K.oldDay}: until then you never go under the cheapest listing.`:`Between ${flr(75)}% (your floor) and 100%.`;if(ok){typed();edit(r=>{r[i]=v},true);map();effects()}else $('warn').textContent=V.stop};$(i).onchange=()=>{V.stop='';$(i).classList.remove('bad');if(S.rules[ck()]){tidy();keep()}curve()}});
$('fill').onclick=()=>{const a=cur().st[0][1],[d,p,z]=['g_d','g_p','g_z'].map(i=>+$(i).value);V.stop=!(Number.isInteger(d)&&d>=1&&d<=75&&Number.isInteger(p)&&p>=1)?'Use whole days and points.':!(z>=flr(0)&&z<a)?`Stop between ${flr(0)}% (your floor until day ${K.oldDay}) and ${a-1}%.`:'';if(V.stop){$('warn').textContent=V.stop;return}mark();edit(r=>{r.st=every(a,d,p,z)});curve();toast('Your steps were replaced',1)};
$('pre').onclick=e=>{const b=e.target.closest('[data-p]');if(!b)return;mark();const p=cl(presets()[b.dataset.p][1]);edit(r=>Object.assign(r,p));V.stop='';curve()};
$('reset').onclick=()=>{mark();delete S.rules[ck()];keep();curve()};
$('rl').onclick=e=>{const g=e.target.dataset.go,m=e.target.dataset.rm,q=e.target.dataset.re;if(q){mark();S.rules[q]=Object.assign(shape(S.done[q]),{re:1});keep();curve();openPlan(planOf());return}if(g){[V.pos,V.b,V.l]=g.split('|');[...$('lg').children].forEach(x=>x.setAttribute('aria-pressed',x.dataset.l==V.l));curve();$('map').scrollIntoView({block:'start'})}if(m){mark();delete S.rules[m];keep();curve()}};
$('fc').oninput=find;
// dragging: the svg holds the pointer, so redrawing the points under it is safe
let raf=0;const g1=$('g1'),spot=e=>{const b=g1.getBoundingClientRect();return[Math.round((e.clientX-b.left-G.l)/(G.W-G.l-G.r)*77),Math.round(G.hi-(e.clientY-b.top-14)/(G.H-52)*(G.hi-G.lo))]};
g1.onpointerdown=e=>{const t=e.target.closest('[data-h]');if(!t)return;e.preventDefault();V.drag={h:t.dataset.h,x:e.clientX,y:e.clientY,was:shot(),on:0};V.lab=t.dataset.h=='f'?'f':+t.dataset.h;t.focus({preventScroll:true});g1.setPointerCapture(e.pointerId);g1.classList.add('drag');$('tip').hidden=true};
g1.onpointermove=e=>{const D=V.drag;if(!D)return;if(!D.on&&Math.hypot(e.clientX-D.x,e.clientY-D.y)<3)return;if(!D.on){D.on=1;V.hist.push(D.was);V.fut=[]}const [d,p]=spot(e);cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{if(!V.drag)return;move(D.h,d,p);effects()})};
g1.onpointerup=g1.onpointercancel=e=>{const D=V.drag;if(!D)return;cancelAnimationFrame(raf);if(D.on&&e.type=='pointerup')move(D.h,...spot(e));V.drag=null;g1.classList.remove('drag');if(D.on){tidy();keep();curve()}};
g1.ondblclick=e=>{if(e.target.closest('[data-h]'))return;const [d,p]=spot(e);if(d<1||d>75)return;const r=cur();if(r.st.some(x=>x[0]==d))return;mark();edit(x=>{x.st.push([d,p]);x.st.sort((a,b)=>a[0]-b[0]);const i=x.st.findIndex(q=>q[0]==d),b=x.st[i+1];x.st[i][1]=Math.max(flr(d),b?b[1]+1:0,Math.min(x.st[i-1][1]-1,p))});curve()};
g1.onkeydown=e=>{const t=e.target.closest('[data-h]'),m={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];if(!t)return;const i=t.dataset.h,r=cur();if(e.key=='Delete'&&i!='f'&&+i>0){e.preventDefault();mark();edit(x=>x.st.splice(+i,1));curve();return}if(!m)return;e.preventDefault();mark();const [d,p]=i=='f'?[r.md,r.mf]:r.st[+i];move(i,d+m[0],p+m[1]);tidy();keep();curve();const f=g1.querySelector(`[data-h="${i}"]`);if(f)f.focus({preventScroll:true})};
const pick=e=>{const d=e.target.closest('[data-d]');if(d&&(e.type=='click'||e.key=='Enter'||e.key==' ')){e.preventDefault();V.day=+d.dataset.d;effects()}};$('g3').onclick=pick;$('g3').onkeydown=pick;
const tipAt=(t,x,y)=>{const p=$('tip');if(!t||!t.dataset.tip){p.hidden=true;return}p.hidden=false;p.textContent=t.dataset.tip;const w=p.offsetWidth,h=p.offsetHeight;p.style.left=Math.max(8,Math.min(innerWidth-w-8,x+14))+'px';p.style.top=(y+18+h>innerHeight-8?Math.max(8,y-h-12):y+18)+'px'},tipOf=e=>e.target.closest&&e.target.closest('[data-tip]');
addEventListener('pointermove',e=>{if(e.pointerType=='mouse')tipAt(tipOf(e),e.clientX,e.clientY)});addEventListener('click',e=>tipAt(tipOf(e),e.clientX,e.clientY));
addEventListener('focusin',e=>{const t=tipOf(e);if(t&&t.matches(':focus-visible')){const r=t.getBoundingClientRect();tipAt(t,r.left,r.bottom-10)}else if(!t)tipAt()});addEventListener('scroll',()=>tipAt(),true);addEventListener('keydown',e=>{if(e.key=='Escape')tipAt();if(e.target.role=='tab'&&/^Arrow(Left|Right)$/.test(e.key)){const o=(+e.target.id[1]+(e.key=='ArrowRight'?0:1))%3+1;tab(o);$('t'+o).focus()}});
let rz;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(()=>{if(SK)T==2?effects():T==1&&(charts(),trend())},150)});
function notes(){$('notes').innerHTML=['Keys: up and down move between rows, right and left open and close one, Enter shows its cards, E changes its %, Ctrl+Z undoes, Esc closes.','A cohort is the week cards were <b>listed</b>, because that\'s when the price starts working. Your Sales Tracker groups by the week you <b>bought</b>, so its weeks won\'t line up with these.',
'Cash back counts only cards with a recorded cost. Direct sales not settled yet are in at what Direct usually pays, as an estimate.',
'Pace compares with earlier weeks at the same age, price range and Direct position, and says if these were listed cheaper or higher. It needs 30 cards and a wide gap. Recent weeks include Christmas and some gaps will still be luck, so it shows where to look, not what to do.',
'Each day column counts only the cards old enough for it, so day 60 rests on October\'s cards. In a row that mixes weeks, % sold is an estimate that joins them. Cash back is always a direct count, so it can dip.',
LOST+' cards at $5 and up are not counted: they are in your Pull Sheet but neither on TCGplayer nor in a sale. If they are lost, real cash back is lower.',
'A saved rule takes the place of your List at number for the cards it covers. If you have typed a List at cut, saving a rule can bring those cards back up by that much.',
'The rule preview is a guide to the shape and size of the drops, not the list itself: about half of its drops match Daily prices to the cent. Daily prices also use your price adjust and List at numbers. It leaves out the check that a market price held for two days, and 1 cent under another Direct seller. It holds expensive cards and new sets, as today.',
'Japanese hand uploads have a list date only from Nov 18. Older stock has none, so it shows a list % but no pace. Magic, Yu-Gi-Oh and other games are left out.'].map(x=>`<li>${x}</li>`).join('');}
// ---- the private repo: read with the key saved on the Home page. The rules file is the only thing this page writes there, on your press.
const REPO='https://api.github.com/repos/pm-derek/cardcomp-data/contents/';
const token=()=>new Promise(r=>chrome.storage.local.get(['ghToken'],x=>r((x||{}).ghToken||'')));
async function gh(path,raw,opt){const t=await token();if(!t)throw new Error('no GitHub key saved on the Home page');const ac=new AbortController(),s=setTimeout(()=>ac.abort(),30000);
 try{return await fetch(REPO+path+(opt?'':'?ref=main'),Object.assign({cache:'no-store',signal:ac.signal},opt,{headers:Object.assign({Authorization:'Bearer '+t,Accept:raw?'application/vnd.github.raw':'application/vnd.github+json'},opt?{'Content-Type':'application/json'}:{})}))}
 catch(e){throw new Error(e.name=='AbortError'?'GitHub gave no answer in 30 s':e.message)}finally{clearTimeout(s)}}
async function rd(path,name){const r=await gh(path,1);if(!r.ok)throw new Error(`${name} couldn't be read (GitHub answered ${r.status})`);return r.json()}
let SHA='';
/** The saved rules and their file's version. No file yet = none. */
async function readRules(){const r=await gh('price-curve/rules.json');if(r.status==404){SHA='';return{}}if(!r.ok)throw new Error(`your price rules couldn't be read (GitHub answered ${r.status})`);
 const j=await r.json(),o=JSON.parse(atob(String(j.content||'').replace(/\s/g,'')));if(o.v!==1||!o.rules)throw new Error('your saved price rules look wrong');SHA=String(j.sha||'');return okRules(o.rules)}
/** The same check the daily engine makes (rules_of): one odd rule there and none of the new ones would count. */
const isDay=x=>typeof x=='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&!isNaN(new Date(x+'T00:00Z'))&&new Date(x+'T00:00Z').toISOString().slice(0,10)==x;
const okRule=(r,n=0)=>{if(!r||n>KEEPS)return false;if(r.from==null?r.wk||r.prev:!isDay(r.from)||r.wk&&!(Array.isArray(r.wk)&&r.wk.length<=60&&r.wk.every(x=>isDay(x)&&new Date(x+'T00:00Z').getUTCDay()==1))||r.prev&&!okRule(r.prev,n+1))return false;const w=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;return Array.isArray(r.st)&&r.st.length>0&&r.st.length<=40&&r.st[0][0]===0&&r.st.every(([d,p],i)=>w(d,0,75)&&w(p,flr(d),160)&&(!i||d>r.st[i-1][0]&&p<r.st[i-1][1]))&&(r.mt===0||r.mt===1)&&w(r.md,K.oldDay,75)&&w(r.mf,flr(75),100)};
async function saveRules(to){const odd=Object.keys(to).find(k=>!okRule(to[k]));if(odd)throw new Error('the rule for '+kname(odd)+' has a number that can\'t be used');const now=await readRules();if(JSON.stringify(now)!=JSON.stringify(S.done))throw new Error('your price rules were changed somewhere else. Reload this page and look at them first');
 const body={message:'Price rules from the Pricing page',branch:'main',content:btoa(JSON.stringify({v:1,rules:to,at:new Date().toISOString()}))};if(SHA)body.sha=SHA;
 const r=await gh('price-curve/rules.json',0,{method:'PUT',body:JSON.stringify(body)});if(!r.ok)throw new Error(r.status==409||r.status==422?'your price rules were changed somewhere else just now. Reload this page':`your rule couldn't be saved (GitHub answered ${r.status})`);SHA=String(((await r.json()).content||{}).sha||'')}
const okK=k=>k&&k.v===1&&['floor','old','oldDay','snapFloor','charm','top','step','gap','over','min','copiesTo','newSet','thin'].every(x=>typeof k[x]=='number'&&k[x]>0)&&k.floor<=1&&k.old<=k.floor&&k.step<.5&&[k.snaps,k.copies].every(Array.isArray)&&Array.isArray(k.least)&&k.today&&['l','o'].every(p=>Array.isArray(k.today[p])&&k.today[p].length==2);
(async()=>{try{
 const [D,PC,k,r]=await Promise.all([rd('cohorts/cohorts.json','your cards'),rd('pricecheck.json','your newest prices'),rd('price-curve/console.json','your price limits'),readRules()]);
 if(!okK(k))throw new Error('your price limits file looks wrong, so this page can\'t work out prices');if(!(D.v===1&&Array.isArray(D.rows)&&D.rows.length&&Array.isArray(PC.rows)&&PC.rows.length))throw new Error('the list of your cards is empty');
 K=k;pull();
 // rules saved from another computer come in; one you are still changing here stays on the waiting list
 const was=S.done,loc=S.rules;S.rules=cl(r);new Set([...Object.keys(was),...Object.keys(loc)]).forEach(x=>{if(JSON.stringify(was[x])!=JSON.stringify(loc[x])){if(loc[x])S.rules[x]=loc[x];else delete S.rules[x]}});S.done=r;keep();
 boot(D,PC)}catch(e){$('load').className='wn';$('load').textContent='This page can\'t show your prices: '+e.message+'.'}})();
}
