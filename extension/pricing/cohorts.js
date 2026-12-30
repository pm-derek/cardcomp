// Cohorts view of the Pricing page (Derek, 2026-12-29: "what happened to the cohorted user acquisition sort of view with all the pivot tables?").
// Weeks down, days since listed across, split any way. Looking only: it reads two private files and never changes, saves or sends a price.
{
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const usd=(v,d=0)=>(v<0?'-$':'$')+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}),pct=v=>v==null?'':Math.round(v*100)+'%';
let NOW=0;const BL=[[0,1,'Under $1'],[1,5,'$1 to $5'],[5,25,'$5 to $25'],[25,50,'$25 to $50'],[50,100,'$50 to $100'],[100,1e9,'$100 and up']],bd=p=>BL.findIndex(b=>p<b[1]);
const LN={E:'English',J:'Japanese',C:'Chinese and Korean'},DN={l:'Cheapest on Direct',b:'Beaten on Direct',n:'No Direct price',u:'Not recorded'};
let HASF=false,day0=new Date(2026,9,12);const dl=d=>{const x=new Date(day0);x.setDate(x.getDate()+d);return x.toLocaleDateString('en-US',{month:'short',day:'numeric'})};
const DX=[3,7,14,21,30,45,60];let SK,CP,SETS,RARS,SEL;
let S={metric:'s',open:{},sel:null,n:40};
const curPos=k=>!(k.dl>0)?'n':k.dl>=k.p-.0051?'l':'b';
const med=a=>{if(!a.length)return null;a.sort((x,y)=>x[0]-y[0]);const t=a.reduce((s,x)=>s+x[1],0);let n=0;for(const x of a){n+=x[1];if(n>=t/2)return x[0]}};
const DIM={f:['Two weeks at a time',c=>c.w<0?-1:Math.floor(c.w/2),v=>v<0?'Older stock, no list date':dl(v*14)+' to '+dl(Math.min(NOW,v*14+13)),(a,b)=>b-a],w:['Week listed',c=>c.w,v=>v<0?'Older stock, no list date':'Week of '+dl(v*7),(a,b)=>b-a],b:['Price when listed',c=>c.b,v=>BL[v][2],(a,b)=>a-b],l:['Language',c=>c.k.l,v=>LN[v]],d:['Direct when listed',c=>c.d,v=>DN[v],(a,b)=>'lbnu'.indexOf(a)-'lbnu'.indexOf(b)],r:['Rarity',c=>RARS[c.k.r],v=>v],s:['Set',c=>SETS[c.k.s],v=>v],q:['Whatnot seller',c=>SEL[c.q]||'No cost recorded',v=>v]};

let LOST=0;

/** The newest price read laid over the daily rows: price, market, Direct, cheapest listing, copies. Not on Live any more = none to sell. */
function overlay(PC){const c=n=>PC.cols.indexOf(n),[a,q,p,m,d,l]=['sku','qty','price','market','directLow','low'].map(c),by=new Map(PC.rows.map(r=>[String(r[a]),r]));
 SK.forEach(k=>{const r=by.get(k.id);if(r){k.q=r[q];k.p=r[p];k.m=r[m]||0;k.dl=r[d]||0;k.lo=r[l]||0}else if(k.l!='C')k.q=0})}
function boot(D,PC){
 NOW=D.now;day0=new Date(D.day0+'T00:00');LOST=D.lost||0;
 SETS=D.sets;RARS=D.rars;SEL=D.sel;$('at').textContent=when(Date.parse(PC.checkedAt));$('upto').textContent=dl(NOW)+(Date.now()-Date.parse(D.at)>3*864e5?', which is over 3 days old: the daily copy from your Sales Tracker has stopped, so tell Claude':'');
 SK=D.sku.map((s,i)=>({i,n:s[0],c:s[1],s:s[2],r:s[3],l:s[4],p:s[5],m:s[6],dl:s[7],lo:s[8],q:s[9],id:s[15]}));
 overlay(PC);
 CP=D.rows.map(r=>({k:SK[r[0]],d0:r[1],w:Math.floor(r[1]/7),p0:r[2],b:bd(r[2]),lp:r[3],d:r[4],sd:r[5],pay:r[6],cost:r[7],q:r[8],est:r[9],age:NOW-r[1],n:1}));
 D.old.forEach(([i,n])=>{const k=SK[i];CP.push({k,d0:-1,w:-1,p0:k.p,b:bd(k.p),lp:0,d:curPos(k),sd:-1,pay:0,cost:-1,q:0,age:-1,n})});
 // expected: how many cards of the same price range, Direct position and language, from earlier weeks, had sold by this card's age
 const st={};CP.forEach(c=>{if(c.w<0)return;const j=c.k.l=='J'?'J':'E';c.sk=[j+c.b+c.d];c.sk.forEach(s=>(st[s]=st[s]||[]).push(c))});
 const memo={},F=(s,w,a)=>{const id=s+'|'+w;let m=memo[id];if(!m){const pool=st[s].filter(c=>c.w<w);m=memo[id]={f:[],r:[],lp:med(pool.filter(c=>c.lp).map(c=>[c.lp,1]))};let sv=1;for(let t=0;t<=NOW;t++){let r=0,e=0;for(const c of pool){const x=c.sd>=0?c.sd-c.d0:c.age;if(x>=t){r++;if(c.sd>=0&&x==t)e++}}if(r)sv*=1-e/r;m.f[t]=1-sv;m.r[t]=r}}return m.r[a]>=12?[m.f[a],m.lp]:null};
 CP.forEach(c=>{if(c.w<0||c.d=='u')return;const f=F(c.sk[0],c.w,c.age);if(f){c.e=f[0];if(c.lp&&f[1])c.dl=c.lp-f[1]}});
 const ws=[...new Set(CP.map(c=>c.w))].sort((a,b)=>b-a);
 $('fw').innerHTML='<option value="">All weeks</option>'+ws.map(w=>`<option value="${w}">${DIM.w[2](w)}</option>`).join('');
 $('fb').innerHTML='<option value="5+">$5 and up</option><option value="">All prices</option>'+BL.map((b,i)=>`<option value="${i}">${b[2]}</option>`).join('');
 const o=Object.entries(DIM).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('');$('ra').innerHTML=o;$('rb').innerHTML=o;$('ra').value='w';$('rb').value='b';
 $('load').hidden=true;$('page').hidden=false;
 notes();pivot()}
const bandOk=(b,p)=>{const f=$('fb').value;return f==''||(f=='5+'?b>=2:b==+f)};
const flt=()=>CP.filter(c=>($('fw').value==''||c.w==+$('fw').value)&&bandOk(c.b)&&($('fl').value==''||c.k.l==$('fl').value)&&($('fd').value==''||c.d==$('fd').value));

function stats(a){
 const o={n:0,dn:0,s:0,un:0,lp:[],l0:[],dl:[],eO:0,eE:0,eV:0,eN:0,cost:0,pay:0,est:0,cn:0,dx:DX.map(()=>[0,0,0,0,0]),ag:new Float64Array(NOW+2),ac:new Float64Array(NOW+2),es:new Float64Array(NOW+2),ep:new Float64Array(NOW+2),ec:new Float64Array(NOW+2)};
 for(const c of a){o.n+=c.n;if(c.w>=0)o.dn++;const live=c.sd<0,k=c.k;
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
function scopeOf(path){const s={w:$('fw').value,b:$('fb').value,l:$('fl').value,d:$('fd').value};path.forEach(([d,v])=>{s[d]=String(v)});return s}
const inScope=(c,s)=>Object.entries(s).every(([d,v])=>v===''||(d=='b'&&v=='5+'?c.b>=2:String(DIM[d][1](c))==v));
const sname=s=>Object.entries(s).filter(([d,v])=>v!=='').map(([d,v])=>d=='b'&&v=='5+'?'$5 and up':DIM[d][2]('fwb'.includes(d)?+v:v)).join(', ')||'Everything';
function rowHtml(lab,a,path,cls,exp){
 const o=stats(a),k=path.map(p=>p[0]+':'+encodeURIComponent(p[1])).join('/'),rd=read(o),cash=S.metric=='c';
 const sold=o.dn?o.s/o.dn:0,ex=o.eN?o.eE/o.eN:null,base=o.list==null?'':Math.round(o.list*100);
 const now=cash?(o.cn>=10?o.pay/o.cost:null):(o.old?null:sold);let open=o.one&&!o.old; // the first day a week hasn't fully reached shows where it stands so far
 const cells=DX.map((x,i)=>{const t=o.dx[i],ok=!o.one||t[0]>=o.n*.8,v=!ok?null:cash?(t[4]>=10?t[3]/t[2]:null):(t[0]>=5?t[5]:null);
  if(!ok&&open){open=false;return now==null?'<td class="h"></td>':`<td class="h sf" data-tip="Not at day ${x} yet. ${pct(now)} so far.">${pct(now)}</td>`}
  return `<td class="h" ${heat(v,cash?1.3:1)} ${v==null?'':`data-tip="${cash?`${usd(t[3])} back on ${usd(t[2])} paid by day ${x}. Only the ${t[4]} cards that old with a cost`:o.one?`${pct(v)} sold by day ${x}. ${t[0]} cards are that old`:`About ${pct(v)} by day ${x}, an estimate that joins newer and older weeks. Counting only the ${t[0]} cards that old: ${pct(t[1]/t[0])}`}"`}>${pct(v)}</td>`}).join('');
 const lt=base===''?'':`<span ${o.l0m?`data-tip="First listed at ${pct(o.l0m)} of market."`:''}>${base}%</span>`;
 return `<tr data-k="${esc(k)}" class="${cls}${S.sel==k&&cls!='tot'?' sel':''}"><td>${exp==null?esc(lab):`<button class="x ${exp?'':'no'}" data-x="${esc(k)}" ${exp?`aria-expanded="${!!S.open[k]}"`:''}>${esc(lab)}</button>`}</td><td><button class="ln" data-c="${esc(k)}" data-tip="See these cards">${o.n.toLocaleString()}</button></td>
 <td class="l">${o.old?'':`<span class="bar" data-tip="${pct(sold)} sold so far.${ex==null?'':` Earlier cards like these: ${pct(ex)} at the same age.`}"><i style="width:${sold*100}%"></i>${ex==null?'':`<u style="left:${Math.min(99,ex*100)}%"></u>`}</span><span class="big">${pct(sold)}</span>`}</td>${cells}
 <td data-tip="${o.cn?`${usd(o.pay)} back on ${usd(o.cost)} paid. Cost known for ${o.cn} of ${o.n} cards.${o.est?` Includes about ${usd(o.est)} for Direct sales not settled yet (estimate).`:''}`:'No cost recorded'}">${o.cn>=10?pct(o.pay/o.cost):''}</td><td>${usd(o.un)}</td><td>${lt}</td><td class="t l ${rd[1]}">${rd[0]=='On pace'||/^Too few|^No list/.test(rd[0])?`<span class="dim" style="opacity:.7">${rd[0]}</span>`:rd[0]}</td></tr>`}
function grp(a,d){const g=new Map();a.forEach(c=>{const v=DIM[d][1](c);g.has(v)?g.get(v).push(c):g.set(v,[c])});let r=[...g],cut=0;const f=DIM[d][3];r.sort(f?(x,y)=>f(x[0],y[0]):(x,y)=>y[1].length-x[1].length);if(r.length>25&&!f){cut=r.length-25;r=r.slice(0,25)}
 if(S.sort){const q=new Map(r.map(x=>[x[0],SO[S.sort][1](stats(x[1]))])),s=S.up?-1:1;r.sort((x,y)=>{const a=q.get(x[0]),b=q.get(y[0]);return a==null||b==null?(a==null)-(b==null):s*(b-a)})}r.cut=cut;return r}
const SO={n:['Cards',o=>o.n],s:['Sold so far',o=>o.dn?o.s/o.dn:null],c:['Cash back now',o=>o.cn>=10?o.pay/o.cost:null],u:['Still for sale',o=>o.un],l:['List % of market',o=>o.list]},th=(k,c='')=>`<th${c} aria-sort="${S.sort==k?(S.up?'ascending':'descending'):'none'}"><button class="so" data-so="${k}" aria-pressed="${S.sort==k}">${SO[k][0]}${S.sort==k?(S.up?' ↑':' ↓'):''}</button></th>`;
function pivot(){
 const a=flt(),A=$('ra').value,B=$('rb').value;
 let h=`<thead><tr><th>${DIM[A][0]}</th>${th('n')}${th('s',' class="l"')}${DX.map((x,i)=>`<th class="h">Day ${x}</th>`).join('')}${th('c')}${th('u')}${th('l')}<th class="l">Pace against earlier weeks</th></tr></thead><tbody>`;
 if(!a.length){$('piv').innerHTML=h+'<tr><td colspan="14" class="none">No cards match these filters. Set one of them back to All.</td></tr></tbody>';$('key').textContent='';cards();views();trend();charts();return}
 const G=grp(a,A);for(const [v,g] of G){const p=[[A,v]],k=A+':'+encodeURIComponent(v),can=A!=B;h+=rowHtml(DIM[A][2](v),g,p,'',can);
  if(can&&S.open[k])for(const [u,gg] of grp(g,B))h+=rowHtml(DIM[B][2](u),gg,[...p,[B,u]],'sub',null)}
 if(G.cut)h+=`<tr class="sub"><td colspan="14" class="dim">${G.cut} smaller rows are not listed. They are in the total.</td></tr>`;
 $('piv').innerHTML=h+rowHtml('All of these',a,[],'tot',null)+'</tbody>';
 $('key').innerHTML=`Click a row's name to split it, or its card count to see the cards. Outlined cells aren't at that day yet and show where they stand. The white mark on a bar is where earlier weeks' cards of the same price range and Direct position stood at the same age. Percentages are share of ${S.metric=='c'?'what you paid that came back after fees and postage':'cards sold'}, counted from the day listed.`;
 cards();views();trend();charts()}

const FLT=['fw','fb','fl','fd','ra','rb'];
const getV=()=>({f:FLT.map(i=>$(i).value),m:S.metric,...(S.sort?{s:S.sort,u:!!S.up}:{})}),setV=v=>{FLT.forEach((i,n)=>$(i).value=v.f[n]);S.metric=v.m;S.sort=v.s||null;S.up=!!v.u;S.sel=null;S.open={};$('m1').setAttribute('aria-pressed',v.m=='s');$('m2').setAttribute('aria-pressed',v.m=='c');pivot()};
// ---- saved views
const lastW=()=>String(Math.max(...CP.map(c=>c.w))-1);
const PV=()=>[['Weeks',{f:['','5+','','','w','b'],m:'s'}],['$50 to $100 across weeks',{f:['','4','','','w','d'],m:'s'}],['Last week by price',{f:[lastW(),'5+','','','b','d'],m:'s'}],['English against Japanese',{f:['','5+','','','l','b'],m:'s'}],['Sellers by cash back',{f:['','5+','','','q','b'],m:'c',s:'c',u:false}]];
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
function cards(){
  if(S.sel==null){$('cards').hidden=true;return}
 const path=S.sel?S.sel.split('/').map(x=>x.split(':').map(decodeURIComponent)):[],s=scopeOf(path),a=CP.filter(c=>inScope(c,s)).sort((x,y)=>(x.sd>=0)-(y.sd>=0)||(y.k.p||y.p0)-(x.k.p||x.p0));
 $('cards').hidden=false;$('ch').textContent=sname(s);const un=a.filter(c=>c.sd<0).reduce((t,c)=>t+c.n,0);$('cs').textContent=`${un.toLocaleString()} still for sale, ${a.filter(c=>c.sd>=0).length.toLocaleString()} sold. Unsold first, priciest at the top.`;
 $('ct').innerHTML='<thead><tr><th>Card</th><th>Now</th><th>% of market</th><th class="l">Status</th></tr></thead><tbody>'+a.slice(0,S.n).map(c=>{const k=c.k,lv=c.sd<0,cn=k.l=='C';return `<tr><td>${esc(k.n)} <div class="dim sm">${esc(k.c)} · ${esc(cn?'Chinese and Korean':SETS[k.s])}${c.w<0?'':` · listed ${dl(c.d0)} at ${usd(c.p0,2)}`}${c.cost>=0?`, paid ${usd(c.cost,2)}`:''}</div></td><td${lv&&!k.p?' data-tip="The price it was listed at. Photo listings have no newer read here."':''}>${usd(lv&&k.p?k.p:c.p0,2)}</td><td data-tip="${lv&&k.m?'Market '+usd(k.m,2):''}">${lv&&k.m?pct(k.p/k.m):''}</td><td class="t l">${lv?(c.w<0?'For sale':c.age+' days, unsold'):`<span class="up">Sold on day ${c.sd-c.d0}</span>${c.cost>=0?`, ${usd(c.pay-c.cost,2)} ${c.est?'(est.) ':''}profit`:''}`}</td></tr>`}).join('')+'</tbody>';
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
// ---- events
FLT.forEach(i=>$(i).onchange=()=>{S.sel=null;S.open={};pivot()});
const met=m=>{S.metric=m;$('m1').setAttribute('aria-pressed',m=='s');$('m2').setAttribute('aria-pressed',m=='c');pivot()};$('m1').onclick=()=>met('s');$('m2').onclick=()=>met('c');
const again=(a,k)=>{const b=[...document.querySelectorAll(`#piv [data-${a}]`)].find(x=>x.dataset[a]==k);if(b)b.focus()};
const shut=()=>{const k=S.sel;S.sel=null;pivot();if(k!=null)again('c',k)};$('cx').onclick=shut;
$('piv').onclick=e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.so){if(S.sort!=d.so){S.sort=d.so;S.up=false}else if(!S.up)S.up=true;else S.sort=null;pivot();again('so',d.so)}
 else if(d.c!=null){S.sel=d.c;S.n=40;pivot();$('cards').focus()}
 else if(d.x!=null&&!b.classList.contains('no')){S.open[d.x]=!S.open[d.x];pivot();again('x',d.x)}};
$('more').onclick=()=>{S.n+=60;cards()};
addEventListener('keydown',e=>{if(e.key!='Escape')return;if(!$('tip').hidden)tipAt();if(S.sel!=null)shut()});
const tipAt=(t,x,y)=>{const p=$('tip');if(!t||!t.dataset.tip){p.hidden=true;return}p.hidden=false;p.textContent=t.dataset.tip;const w=p.offsetWidth,h=p.offsetHeight;p.style.left=Math.max(8,Math.min(innerWidth-w-8,x+14))+'px';p.style.top=(y+18+h>innerHeight-8?Math.max(8,y-h-12):y+18)+'px'},tipOf=e=>e.target.closest&&e.target.closest('[data-tip]');
addEventListener('pointermove',e=>{if(e.pointerType=='mouse')tipAt(tipOf(e),e.clientX,e.clientY)});addEventListener('click',e=>tipAt(tipOf(e),e.clientX,e.clientY));
addEventListener('focusin',e=>{const t=tipOf(e);if(t&&t.matches(':focus-visible')){const r=t.getBoundingClientRect();tipAt(t,r.left,r.bottom-10)}else if(!t)tipAt()});addEventListener('scroll',()=>tipAt(),true);
let rz;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(()=>{if(SK){charts();trend()}},150)});

const when=t=>new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'});
function notes(){$('notes').innerHTML=['A cohort is the week cards were <b>listed</b>, because that\'s when the price starts working. Your Sales Tracker groups by the week you <b>bought</b>, so its weeks won\'t line up with these.',
'Cash back counts only cards with a recorded cost. Direct sales not settled yet are in at what Direct usually pays, as an estimate.',
'Pace compares with earlier weeks at the same age, price range and Direct position, and says if these were listed cheaper or higher. It needs 30 cards and a wide gap. Recent weeks include Christmas and some gaps will still be luck, so it shows where to look, not what to do.',
'Each day column counts only the cards old enough for it, so day 60 rests on October\'s cards. In a row that mixes weeks, % sold is an estimate that joins them. Cash back is always a direct count, so it can dip.',
LOST+' cards at $5 and up are not counted: they are in your Pull Sheet but neither on TCGplayer nor in a sale. If they are lost, real cash back is lower.',
'Japanese hand uploads have a list date only from Nov 18. Older stock has none, so it shows a list % but no pace. Magic, Yu-Gi-Oh and other games are left out.'].map(x=>`<li>${x}</li>`).join('');}
// ---- the private repo: read with the key saved on the Home page. Nothing is written there.
const REPO='https://api.github.com/repos/pm-derek/cardcomp-data/contents/';
const token=()=>new Promise(r=>chrome.storage.local.get(['ghToken'],x=>r((x||{}).ghToken||'')));
async function rd(path,name){const t=await token();if(!t)throw new Error('no GitHub key saved on the Home page');const ac=new AbortController(),s=setTimeout(()=>ac.abort(),30000);
 try{const r=await fetch(REPO+path+'?ref=main',{cache:'no-store',signal:ac.signal,headers:{Authorization:'Bearer '+t,Accept:'application/vnd.github.raw'}});if(!r.ok)throw new Error(`${name} couldn't be read (GitHub answered ${r.status})`);return await r.json()}
 catch(e){throw new Error(e.name=='AbortError'?'GitHub gave no answer in 30 s':e.message)}finally{clearTimeout(s)}}
(async()=>{try{const [D,PC]=await Promise.all([rd('cohorts/cohorts.json','your cards'),rd('pricecheck.json','your newest prices')]);
 if(!(D.v===1&&Array.isArray(D.rows)&&D.rows.length&&Array.isArray(PC.rows)&&PC.rows.length))throw new Error('the list of your cards is empty');boot(D,PC)}
 catch(e){$('load').className='wn';$('load').textContent='This page can\'t show your cohorts: '+e.message+'.'}})();
}
