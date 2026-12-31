// Pricing page (Derek, 2026-12-29: "make sure that whatever comes up next is intuitive for me to use"): what should change, one price plan
// per language, and a list to send. It never talks to TCGplayer: pcPlan hands a list to the Price update page, ptPlan to CN / KR.
// Every percent, floor and step comes from the private repo (price-curve/console.json, rules.json). None of those numbers belong here.
{
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),set=(e,h)=>{if(e._h!==h){e._h=h;e.innerHTML=h}};
const usd=(v,d=2)=>(v<0?'-$':'$')+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}),pl=(n,w)=>n+' '+w+(n==1?'':'s'),c2=x=>Math.round(x*100)/100,cl=x=>JSON.parse(JSON.stringify(x));
const when=t=>new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'});
const LN={E:'English',J:'Japanese',C:'Chinese and Korean'},LK=['E','J','C'],DN={l:'Cheapest on Direct',b:'Beaten on Direct',n:'No Direct price',c:'Photo listing'};
// the rows of each language's table: name, the keys they are saved under in rules.json, price ranges they cover
const RW={E:[['$5 to $25',['o|2|E']],['$25 to $50',['o|3|E']],['$50 and up',['o|4|E','o|5|E']],['Cheapest on Direct',['l|5+|E']]],J:[['$5 to $25',['o|2|J']],['$25 to $50',['o|3|J']],['$50 and up',['o|4|J','o|5|J']]],C:[['Any price',[]]]};
const LEAD=3,store=(k,d)=>{try{return JSON.parse(localStorage[k]||'null')??d}catch(e){return d}},keep=(k,v)=>{try{localStorage[k]=JSON.stringify(v);return true}catch(e){return false}};
let K,L,NOW=0,day0,READ=0,PREAD=0,SK=[],CC=[],CP=[],RND=[],HL={},TWO={},SENT=new Set(),RULES={},CN=null,PLAN={},SHA='',lg='E',tab=0,HD=[],DAYS={},RD;const MOST=10;

// ---- the plan: rules.json <-> one table per language
const okRules=r=>Object.fromEntries(Object.entries(r||{}).filter(([k])=>/^[lo]\|(5\+|[2-5])\|[EJ]?$/.test(k)));
const atDay=(st,a)=>{let v=st[0][1];st.forEach(([d,p])=>{if(a>=d)v=p});return v};
/** The day each column starts, his to change (Derek, 2026-12-29: "it needs to be customizable ... It should be ranges, right? Day 0 to day 3, day 4 to day 7").
 * The first is day 0 and the last the day his lowest price starts; a step the rules hold and no column shows gets a column of its own. */
const okDays=a=>Array.isArray(a)&&a.length>1&&a.length<=MOST&&a[0]===0&&a[a.length-1]===K.oldDay&&a.every((d,j)=>Number.isInteger(d)&&(!j||d>a[j-1]));
const daysFrom=l=>{const o=RD&&okDays(RD[l])?RD[l]:L.days;if(l=='C')return o.slice();const x=[...new Set([...o,...RW[l].flatMap(r=>r[1]).flatMap(k=>RULES[k]?RULES[k].st.map(s=>s[0]).filter(d=>d<K.oldDay):[])])].sort((a,b)=>a-b);return x.length<=MOST?x:o.slice()};
/** A row's numbers, one per column. No rule of its own yet: the next wider one, else the usual schedule. */
function rowFrom(key,D){const [p,b,l]=key.split('|'),r=[key,[p,b,''].join('|'),[p,'5+',l].join('|'),p+'|5+|'].map(k=>RULES[k]).find(Boolean),u=K.today[p][+b>=4?1:0],st=r?r.st:u,n=D.length-1;
 return D.map((d,j)=>j<n?atDay(st,d):r&&r.mt?r.mf:Math.round(K.old*100))}
/** One switch for the whole plan (Derek, 2026-12-30: "Add X% to every single percentage in the price tool"). BASE is the plan he set, PLAN what
 * counts: BASE plus DX points, inside each box's limits. The daily list only ever sees PLAN, as ordinary rules, so 0 brings back exactly what he had.
 * DW = 1 leaves the cheapest-on-Direct row out. */
let BASE={},DX=0,DW=0,DIAL=null;const DMAX=20;
const dxOf=(l,i)=>DW&&l=='E'&&i==LEAD?0:DX;
const derive=(B,D,x)=>Object.fromEntries(LK.map(l=>[l,B[l].map((p,i)=>p.map((v,j)=>{const last=j==D[l].length-1,f=Math.round((l=='C'||last?K.old:K.floor)*100);return Math.max(f,Math.min(last?100:L.most,v+x(l,i)))}))]));
const redo=()=>{PLAN=derive(BASE,DAYS,dxOf)};
const okDial=d=>d&&Number.isInteger(d.x)&&d.x&&Math.abs(d.x)<=DMAX&&d.base&&LK.every(l=>Array.isArray(d.base[l])&&d.base[l].length==PLAN[l].length&&d.base[l].every((p,i)=>Array.isArray(p)&&p.length==PLAN[l][i].length&&p.every((v,j)=>Number.isInteger(v)&&v>0&&v<200&&(!j||v<=p[j-1]))));
const planFrom=()=>{LK.forEach(l=>DAYS[l]=daysFrom(l));PLAN={E:RW.E.map(r=>rowFrom(r[1][0],DAYS.E)),J:RW.J.map(r=>rowFrom(r[1][0],DAYS.J)),C:[CN?CN.slice():DAYS.C.map(d=>L.C[0][L.days.reduce((o,x,i)=>d>=x?i:o,0)])]};
 BASE=cl(PLAN);DX=0;DW=0;const d=DIAL&&DIAL.x?DIAL:store('pcDial',null);if(!d||!d.x)return 0; // an older page saves the numbers without the switch: this computer still knows it
 if(okDial(d)){DX=d.x;DW=d.w?1:0;if(JSON.stringify(derive(d.base,DAYS,dxOf))==JSON.stringify(PLAN)){BASE=cl(d.base);return 0}}DX=0;DW=0;keep('pcDial',null);return 1};
const snap=()=>({...cl(PLAN),D:cl(DAYS),B:cl(BASE),X:DX,WH:DX?DW:0}),same=()=>JSON.stringify(snap())==JSON.stringify(SV);
const ruleFrom=(v,D)=>{const st=[];D.slice(0,-1).forEach((d,j)=>{if(!st.length||v[j]<st[st.length-1][1])st.push([d,v[j]])});return{st,mt:1,md:K.oldDay,mf:v[v.length-1]}};
/** Lowest and highest number a box takes: the daily list refuses anything under its floors, and one odd number stops the whole file. */
const lim=(l,j)=>{const last=j==DAYS[l].length-1,f=Math.round((l=='C'||last?K.old:K.floor)*100);return[f,last?100:L.most]};

// ---- what should change
const curPos=k=>k.l=='C'?'c':!(k.dl>0)?'n':k.dl>=k.p-.0051?'l':'b',isOld=k=>k.y>=K.oldDay&&k.a>=K.oldDay;
const rowI=k=>k.l=='C'?0:k.l=='E'&&k.pos=='l'?LEAD:(k.m||k.p)<25?0:(k.m||k.p)<50?1:2;
const stage=k=>{const a=k.l=='C'||isOld(k)?k.a:Math.min(k.a,K.oldDay-1);return DAYS[k.l].reduce((o,d,i)=>a>=d?i:o,0)};
const nine=t=>{const f=Math.floor(t+1e-9)-.01;return f>0&&t-f<=t*K.charm+1e-9?c2(f):t},up2=t=>Math.ceil(t*100-1e-6)/100,small=(p,t)=>Math.abs(p-t)<Math.max(K.least[0],p*K.least[1])-1e-9;
/** Why a card stays as it is whatever the plan says, or ''. */
const why=k=>!(k.m>0)?'No market price to compare with':k.rev?'You set this price yourself':SENT.has(k.id)?`Changed in the last ${K.gap} days`:k.lo>=k.m*L.wrong[0]||k.p>k.m*L.wrong[0]&&k.lo>=k.m*L.wrong[1]?'Market price looks wrong for this card. Check it by hand':k.m0>0&&Math.abs(k.m/k.m0-1)>=.1?'Its market just moved 10% or more, so it waits a day':'';
/** New price for a card ({t} and what stopped it), or {s}: the plain reason it stays. */
function calc(k){return k.l=='C'?calcC(k):calcE(k)}
function calcE(k){let s=why(k);if(s)return{s};const p=k.p,m=k.m,j=k.j,v=PLAN[k.l][k.r],last=v.length-1,old=j==last,lead=k.pos=='l',fee=x=>K.snaps.some(q=>q[2]==x);
 // under the floor: back up to it, in any row
 if(p<m*K.old-.005){if(k.lo>0&&k.lo<m*.75)return{s:'Under your floor, but others sell it far cheaper'};let t=Math.min(up2(m*(isOld(k)?K.old:K.floor)),c2(p*(1+K.step)));const q=K.snaps.find(q=>p<q[0]&&t>=q[0]);if(q)t=q[2];return t>p+.004?{t,up:'back up to your floor',flr:K.old}:{s:`Held just under $5 or $50, where fees leave you more`}}
 if(HASF&&k.cf==null||k.a<0)return{s:'No list date, so its age is unknown. Check these by hand'};if(k.set<=K.newSet)return{s:'New set, it follows its own steps on the Price update page'};if(!(k.lo>0))return{s:'Nobody else sells it'};
 if(k.l=='J'&&lead)return{s:'Cheapest on TCGplayer Direct, so it is left to sell'};
 const base=Math.max(v[old?last-1:j],!old&&k.era||0)/100,n=k.a<K.copiesTo?K.copies[Math.min(K.copies.length,Math.max(1,k.q))-1]:1;const g=/^(Moderately|Heavily|Damaged)/.test(k.c);let t=m*Math.min(base*n,Math.max(K.top,base)),top_=0;
 if(g&&!old){t=m*atDay(K.today.p[0],k.a)/100*n;if(t>p||small(p,t))return{s:'Played copy, never raised'}}
 else if(lead&&k.a<30){ // the lowest Direct copy is left to sell: one raise in its first days, and down only when it is over the usual room
  const room=m*Math.max(base,K.today.l[m>=50?1:0][0][1]/100)*n;if(p<=room+.005){t=Math.min(nine(t),c2(p*(1+K.step)),m*K.top);t=c2(t);if(k.y<=3&&t>p&&p<=L.raise.to&&t<=L.raise.to&&!small(p,t))return{t,up:'new and the cheapest on Direct'};return{s:'Cheapest on TCGplayer Direct and under 30 days, so it is left to sell'}}t=room;top_=1}
 let by=top_?'room':'plan'; // what set the price: his plan, the cheapest listing, or a lower Direct seller. Shown on the card, never used in the math
 if(old){if(k.lo<t-.004)by='low';t=Math.max(v[last]/100*m,Math.min(t,k.lo))}
 const beat=!lead&&!g&&k.dl>0&&k.dl<p;if(beat)t=Math.min(t,p);
 if(t>p){const H=HL[k.l+k.r]||{};if(!Object.keys(HL).length)return{s:'Waiting for the daily sales numbers'};if(H.v=='slow')return{s:`${LN[k.l]} cards are selling slowly, so nothing goes up`};if(k.a>=30)return{s:'Unsold 30+ days, so it never goes up'};if(k.a>=L.raise.before)return{s:'Close to its next drop, so it is not raised'};if(lead)return{s:'Already at the right price'};if(p>L.raise.to)return{s:`Over $${L.raise.to}, raise it by hand`};
  t=Math.min(m*v[j+1]/100,p*(1+K.step),k.lo*L.raise.near,m*K.top);const q=K.snaps.find(q=>p<q[0]&&t>=q[2]);t=q?q[2]:nine(t);if(t>L.raise.to)return{s:`Over $${L.raise.to}, raise it by hand`};t=c2(t);return t<=p||small(p,t)?{s:q?'Held just under $5 or $50, where fees leave you more':'Already at the right price'}:{t,fee:q?1:0}}
 // down: never past the cheapest other listing while it is young, one step at a time, never under the floor
 const flo=m*(old?v[last]/100:K.floor),cap=p*(1-K.step);if(!old){if(Math.min(p,k.lo*n)>t+.004)by='low';t=Math.max(t,Math.min(p,k.lo*n))}let uc=0;
 if(beat){const und=c2(k.dl-.01),hi=m>=50?1:0,room=m*atDay(K.today.l[hi],k.a)/100;
  // beaten on Direct: 1 cent under the other seller, when that is dearer than the plan and still inside the usual Direct room, or a little cheaper
  if(!old&&und>=t&&und<=room+.005&&und<p){t=und;uc=1;by='dir'}
  // that seller asks more than the usual Direct room: the top of the room is under them already, so no further down than that (Derek, 2026-12-30). As in curve_rule.py
  else if(!old&&und>room+.005&&room>t&&und<p){t=room;uc=3;by='dir'}else if(und<t){const x=Math.max(und,Math.min(p,t,m*(k.a<30?Math.max(K.floor,K.follow*(k.era||100)/100):old?v[last]/100:K.floor)));if(x<t-.004){t=x;uc=x==und?1:2;by='dir'}}}
 t=Math.max(t,Math.min(p,flo));const goal=t;
 // one step would stop just above the lowest Direct price it is on its way under: finish it when a little more does it, else wait (Derek, 2026-12-30). As in curve_rule.py
 if(beat&&k.l=='E'&&K.reach&&goal<cap-.005&&k.dl-.0051<cap&&cap<=k.dl*K.just&&goal<=k.dl-.005){const und=c2(k.dl-.01);if(und>=Math.max(p*(1-K.reach)+.005,flo))return{t:und,by:'dir',uc:1};if(!old&&k.a<K.wait&&!K.snaps.some(q=>p>=q[0]&&p<=q[1]))return{s:`A drop would stop just above the lowest Direct price, so it waits until day ${K.wait}`}}
 t=Math.max(t,cap);
 const least=Math.max(flo,cap,old||uc?0:Math.min(p,k.lo*n));
 if(!lead&&uc!=1&&!(uc==3&&t<k.dl)){for(const[lo,hi,to]of[...K.snaps,...(!old&&m<50?[[50,K.own50,49.99]]:[])])if(t>=lo-1e-9&&t<=hi+1e-9){if(to>=cap-.004&&to>=m*K.snapFloor&&to<p)return{t:to,fee:1,by};if(hi+.01<p)t=Math.max(t,K.snaps.some(q=>q[1]==hi)?hi+.01:t)}}
 if(!uc||uc==3){const x=nine(t);if(x>=least-.004&&(lead||!K.snaps.some(q=>uc==3&&t<k.dl?Math.abs(x-q[2])<.005:x>=q[0]&&x<=q[1])))t=x}t=up2(t);if(t>=p-.004||uc!=1&&uc!=3&&small(p,t))return{s:beat?'Another seller is lower on Direct':'Already at the right price'};return{t,by,far:uc==2,room:uc==3?1:0,part:goal<cap-.005,uc:goal<cap-.005?0:uc}}
/** Chinese and Korean copies: % of what copies in the same language sell for. Down only: these are the ones to sell out. */
function calcC(k){if(SENT.has(k.id))return{s:`Changed in the last ${K.gap} days`};if(!(k.m>0))return{s:'No recent sales to compare with'};if(k.look)return{s:'Needs your look: '+k.look};
 const p=k.p,flo=k.m*K.old,cap=p*.7;if(p<=flo+.005)return{s:'At your floor or under it, so it is left to sell'};let t=k.m*PLAN.C[0][k.j]/100;if(t>=p)return{s:'Already at the right price'};if(k.lo>0)t=Math.max(t,Math.min(p,k.lo*L.underLow));t=Math.max(t,flo,cap);
 const part=t<=cap+.005,x=nine(t);t=up2(x>=flo-.004&&x>=cap-.004?x:t);
 // the fee steps hold here too: just under $5 or $50, or else no further than 1 cent under the cheapest other copy
 for(const[lo,hi,to]of[K.snaps[0],[50,K.own50,49.99]])if(t>=lo&&t<=hi&&p>to){if(to>=flo-.004&&to>=cap-.004)return small(p,to)?{s:'Already at the right price'}:{t:to,fee:1};const u=c2(k.lo-.01);t=u>t&&u<p?u:t}return t>=p||small(p,t)?{s:'Already at the right price'}:{t,part}}
/** His own price for one card, typed in a list. It lasts until this page is closed, and keeps the floor, the biggest step and the fee steps. */
const MY=new Map(),mine=k=>MY.has(k.id)&&MY.get(k.id)!=k.p&&!noMy(k)?{t:MY.get(k.id),mine:1}:null;
const noMy=k=>k.l=='C'?'Type your own price for this one on the CN / KR page':!(k.m>0)?'No market price to check yours against':k.rev?'You set this price yourself in a review':SENT.has(k.id)?`Changed in the last ${K.gap} days, so it waits`:'';
const myLim=k=>[up2(Math.max(k.m*K.old,k.p*(1-K.step))),Math.floor(Math.min(k.p*(1+K.step),Math.max(k.m*K.top,k.p))*100+1e-6)/100];
function setMy(k,s){s=s.replace(/[$,\s]/g,'');if(!s||+s==k.p){MY.delete(k.id);return''}let v=/^\d+(\.\d{1,2})?$/.test(s)?c2(+s):NaN;const no=noMy(k),[lo,hi]=no?[]:myLim(k);if(no)return no;if(lo>hi)return'This price is too far from its market for this page. Change it on TCGplayer';
 const q=!(k.dl>0&&k.dl>=v-.0051)&&K.snaps.find(q=>v>=q[0]&&v<=q[1]),w=q?q[2]:v;if(q&&w<lo&&v>=lo)return`${usd(v)} pays you less than ${usd(w)} would, after fees, and ${usd(w)} is too low for this card. Use over ${usd(q[1])}`;if(!(w>=lo&&w<=hi))return`Use ${usd(lo)} to ${usd(hi)} for this card. That keeps your floor and moves it ${Math.round(K.step*100)}% at most`;MY.set(k.id,w);return w==v?'':`Set to ${usd(w)}, because fees take more just above it`}
const allOf=l=>l=='C'?CC:SK.filter(k=>k.l==l&&k.q>0&&k.p>=K.min);
function work(l){const u=[],d=[],s=[];allOf(l).forEach((k,i)=>{k.ix=LK.indexOf(l)*1e5+i;k.pos=curPos(k);k.r=rowI(k);k.j=stage(k);const b=calc(k),x=mine(k)||b;x.k=b.k=k;x.b=b;x.t?((b.t||x.t)>k.p?u:d).push(x):s.push(x)});const sz=x=>Math.abs((x.b.t||x.t)-x.k.p)*x.k.q,by=(a,b)=>sz(b)-sz(a);return{u:u.sort(by),d:d.sort(by),s}}

// ---- the page
let W,WA,off=new Set(),on=new Set(),view='a',cell='',old30=false,df='',q='';
const big=x=>Math.max(x.k.m,x.k.p)>K.over,young=x=>x.k.pos=='n'&&x.t<x.k.p&&x.k.a<30&&(HL[x.k.l+x.k.r]||{}).v!='slow',ask=x=>!x.mine&&(big(x)||young(x)),key=x=>x.k.id+'@'+x.t,inn=x=>ask(x)?on.has(key(x)):!off.has(key(x)),sum=l=>l.reduce((a,x)=>a+(x.t-x.k.p)*x.k.q,0);
const money=g=>{const u=sum(g.filter(x=>x.t>x.k.p)),d=sum(g.filter(x=>x.t<x.k.p));return[u&&'adds '+usd(u,0),d&&'takes off '+usd(-d,0)].filter(Boolean).join(', ')};
const split=g=>{const u=g.filter(x=>x.t>x.k.p).length,d=g.length-u;return[u&&pl(u,'raise'),d&&pl(d,'drop')].filter(Boolean).join(' and ')||'0 prices'};
const cn=j=>HD[j].split(',')[0].replace('Day','day'),rn=(l,i)=>LN[l]+' '+RW[l][i][0];
const head=()=>{const D=DAYS[lg],n=D.length-1;HD=D.map((d,j)=>j==n?`Day ${d}+, lowest it goes`:D[j+1]-1==d?`Day ${d}`:`Day ${d} to ${D[j+1]-1}`)};
function planT(){head();const D=DAYS[lg],n=D.length-1;$('plan').innerHTML='<thead><tr><th>Card price</th>'+HD.map((h,j)=>`<th>${j==n?h.replace(', ',',<br>'):`Day ${D[j]} to ${j==n-1?D[n]-1:`<input class="e" inputmode="numeric" maxlength="2" data-e="${j}" aria-label="Last day of ${h}" value="${D[j+1]-1}">`}<br>${D[j+1]-D[j]>1&&n<MOST-1?`<button class="ln sm" data-sp="${j}" aria-label="Split ${h} in two">Split</button>`:''}${j?` <button class="ln sm" data-rm="${j}" aria-label="Remove ${h}">Remove</button>`:''}`}</th>`).join('')+'<th style="text-align:left">Is the start right?</th></tr></thead><tbody>'+RW[lg].map((r,i)=>`<tr><td>${r[0]}</td>`+PLAN[lg][i].map((v,j)=>`<td><input class="n" inputmode="numeric" maxlength="4" data-r="${i}" data-j="${j}" aria-label="${rn(lg,i)}, ${HD[j]}, percent"><small id="c${i}${j}"></small></td>`).join('')+`<td class="say" id="s${i}"></td></tr>`).join('')+'</tbody>'}
/** The cheapest Direct copy sells fast at almost any price tried (Derek asked about that box, 2026-12-29), so speed is no reason to raise that row. */
const ldr=i=>lg=='E'&&i==LEAD;
/** What the last month of new cards says about a row's first number. */
function verdict(i){const h=HL[lg+i],p=PLAN[lg][i][0];if(lg=='C'||!h||h.v=='few')return'<b>Not enough sales yet</b><span class="dim">Leave it for now.</span>';if(h.v=='slow')return'<b class="dn">Selling slowly</b><span class="dim">Too few sales to suggest a number.</span>';
 const s=`${h.s}% sold in 3 days`;if(ldr(i)&&h.v!='ok')return`<b>Leave it</b><span class="dim">${s}. Being the cheapest sells these, more than the exact %.</span>`;if(h.v=='fast')return p>=h.go?`<b>Trying ${p}%</b><span class="dim">Sold too fast at ${h.at}%: ${s}. Give it about 30 new cards.</span>`:`<b class="dn">Too low</b><span class="dim">${s} at ${h.at}%.</span>`;
 return Math.abs(p-h.at)<=3?`<b>About right</b><span class="dim">${s}.</span>`:`<b>Trying ${p}%</b><span class="dim">Sold fine at ${h.at}%. Give it about 30 new cards.</span>`}
const weeks=(l,i)=>{const g=new Map();CP.forEach(c=>{if(c.d0<0||c.k.l!=l||l!='C'&&(c.p0<5||!c.lp||c.d=='u'))return;if(l=='E'&&(c.d=='l'?LEAD:c.p0<25?0:c.p0<50?1:2)!=i)return;const w=Math.floor(c.d0/7);(g.get(w)||g.set(w,[]).get(w)).push(c)});
 const by=(a,n)=>a.filter(c=>NOW-c.d0>=n).length>=a.length*.7?[a.filter(c=>c.sd>=0&&c.sd-c.d0<=n-1).length,a.length]:null;
 return[...g].filter(([,a])=>a.length>=5).sort((a,b)=>b[0]-a[0]).slice(0,9).map(([w,a])=>{const p=a.map(c=>c.lp).sort((x,y)=>x-y);return{w,n:a.length,at:Math.round(p[p.length>>1]*100),a:by(a,4),b:by(a,14)}})};
const dl=d=>{const x=new Date(day0);x.setDate(x.getDate()+d);return x.toLocaleDateString('en-US',{month:'short',day:'numeric'})},pc=([a,b])=>Math.round(a/b*100);
function speed(){const w=weeks('E',0).filter(x=>x.a&&x.n>=30);
 if(lg=='E')return w.length>1?`Of your English $5 to $25 cards listed the week of ${dl(w[0].w*7)}, ${pc(w[0].a)}% sold within 3 days, against ${pc(w[1].a)}% the week before. One week can be luck, so look at a few before you change a number.`:'Not enough weeks to compare yet.';
 if(lg=='J')return TWO.J&&TWO.E?`With no Direct price, ${TWO.J[0]} of ${TWO.J[1]} Japanese cards sold within 2 weeks, against ${TWO.E[0]} of ${TWO.E[1]} English. ${TWO.J[1]<60?'That is a small sample, so treat it as a hint.':''}`:'Not enough Japanese sales yet.';
 const a=CP.filter(c=>c.k.l=='C'&&c.d0>=0&&NOW-c.d0>=14);return a.length?`${a.filter(c=>c.sd>=0&&c.sd-c.d0<14).length} of ${a.length} Chinese and Korean cards sold within 2 weeks of the day you won them. That includes the wait before listing, so they sell faster than this looks.`:'Not enough sales yet.'}
function drawDial(){const cap=LK.reduce((n,l)=>n+PLAN[l].reduce((m,p,i)=>m+p.filter((v,j)=>v!=BASE[l][i][j]+dxOf(l,i)).length,0),0),e=$('dx');if(e!=document.activeElement)e.value=(DX>0?'+':'')+DX;$('dial').classList.toggle('on',!!DX);
 $('dw0').setAttribute('aria-pressed',!DW);$('dw1').setAttribute('aria-pressed',!!DW);$('dz').hidden=!DX;
 $('ds').textContent=DX?`Every number in all three languages is ${Math.abs(DX)} points ${DX>0?'above':'below'} your own plan${DW?', except cheapest on Direct':''}.${cap?` ${pl(cap,'number')} stopped at a limit.`:''} ${DX>0?`New cards with no Direct price start higher, fewer listed cards drop, and few go up. Cards past day ${K.oldDay} stop coming down at ${PLAN.E[0][PLAN.E[0].length-1]}%.`:'New cards start lower and listed cards drop further, never under your floor.'}`:'Adds the same number of points to every % in all three languages. 0 is your own plan.'}
function draw(){const ae=document.activeElement,cid=ae&&ae.closest&&ae.closest('#plan td')?.querySelector('.n');WA=Object.fromEntries(LK.map(l=>[l,work(l)]));W=WA[lg];const{u,d,s}=W,all=[...u,...d],n=all.length,tot=n+s.length,sv=saved();
 set($('lang'),LK.map(l=>{const c=WA[l].u.length+WA[l].d.length;return`<button class="btn" data-l="${l}" aria-pressed="${l==lg}">${LN[l]} <span class="dim">${c?c+' to change':'all set'}</span></button>`}).join(''));
 set($('unit'),(lg=='C'?'What a card should cost, as % of its going rate, by days since you listed it. The going rate comes from recent sales in the same language, because the English market price is not theirs.':lg=='J'?'What a card should cost, as % of market, by days without a sale. You upload Japanese cards by hand, so use the first number yourself when you list one.':'What a card should cost, as % of market, by days without a sale. New uploads start at the first number from the next price read on, and listed cards move to match.')+' Click any number to change it, a % or the day a range ends.');
 set($('head'),n?`${n} of your ${tot} ${LN[lg]} cards${lg=='C'?'':' $5 and up'} should change price`:tot?`Your ${LN[lg]} prices match your plan`:`No ${LN[lg]} cards for sale`);
 [['u',u,u.length?`Raising them all adds ${usd(sum(u),0)}`:'Nothing to raise'],['d',d,d.length?`Dropping them all takes off ${usd(-sum(d),0)}`:'Nothing to drop'],['s',s,'Already right, or a reason to wait']].forEach(([o,l,t])=>{$('n'+o).textContent=l.length;$('x'+o).textContent=t;$('tiles').querySelector(`[data-o=${o}]`).disabled=!l.length});
 const dc={l:0,b:0,n:0};[...all,...s].forEach(x=>dc[x.k.pos]++);$('look').textContent=lg=='C'?'':'No Direct price: TCGplayer shows none for this card. It can still sell through Direct.';set($('dir'),lg=='C'?'':Object.keys(dc).filter(p=>dc[p]).map(p=>`<button class="ln" data-p="${p}"><b>${dc[p]}</b> ${DN[p]}</button>`).join(''));
 const ti=RW[lg].findIndex((r,i)=>{const h=HL[lg+i];return h&&!ldr(i)&&h.v=='fast'&&PLAN[lg][i][0]<h.go&&h.go<=L.most});const lk=lg=='C'?s.filter(x=>x.k.look||!(x.k.m>0)).length:0;$('tip').hidden=ti<0&&!lk;if(lk)set($('tip'),`<span><b>${pl(lk,'card')} ${lk==1?'needs':'need'} your eye.</b> No recent sales to go by, or something looks odd.</span><a class="btn g" href="photo.html">Open CN / KR</a>`);if(ti>=0){const h=HL[lg+ti];set($('tip'),`<span><b>New ${RW[lg][ti][0]} cards sell too fast.</b> ${h.s}% sold in 3 days. Try starting them at ${h.go}%, not ${PLAN[lg][ti][0]}%.</span><button class="btn g" data-s="${ti}">Start at ${h.go}%</button>`)}
 drawDial();
 PLAN[lg].forEach((p,i)=>{p.forEach((v,j)=>{const e=document.querySelector(`[data-r="${i}"][data-j="${j}"]`);if(e!=document.activeElement)e.value=v+'%';e.classList.toggle('ch',v!=sv[lg][i][j]);const c=all.filter(x=>x.k.r==i&&x.k.j==j).length;set($('c'+i+j),c?`<button class="ln sm" data-c="${i}${j}">${pl(c,'card')}${c==1?' moves':' move'}</button>`:'')});set($('s'+i),verdict(i))});
 set($('tabs'),lg=='E'?RW.E.map((r,i)=>`<button class="btn" data-t="${i}" aria-pressed="${i==tab}">${r[0]}</button>`).join(''):'');set($('wsay'),esc(speed()));
 const bar=x=>!x?'<span class="dim">Too early</span>':`<span class="bar"><i style="width:${pc(x)}%"></i></span>${pc(x)}%`,wk=weeks(lg,tab);
 set($('wk'),wk.length?'<thead><tr><th>Week listed</th><th>Copies</th><th>Started at</th><th>Sold in 3 days</th><th>Sold in 2 weeks</th></tr></thead><tbody>'+wk.map(w=>`<tr><td>${dl(w.w*7)}</td><td>${w.n}</td><td>${w.at?w.at+'%':'not recorded'}</td><td>${bar(w.a)}</td><td>${bar(w.b)}</td></tr>`).join('')+'</tbody>':'<tbody><tr><td class="dim">No week with 5 cards yet.</td></tr></tbody>');
 paintLog();const ev=every(),g=ev.filter(inn),wt=ev.filter(x=>ask(x)&&!inn(x)).length;set($('ft'),ev.length?`<b>${split(g)} ready</b> <span class="dim">in all languages${wt?`, ${wt} more need your tick`:''}</span>`:'<span class="dim">Nothing to send.</span>');$('fb').hidden=!ev.length;$('foot').hidden=false;if(cid&&!ae.isConnected&&cid.isConnected)(cid.parentNode.querySelector('button')||cid).focus()}

// ---- changing a number: saved to the private repo by itself, so the daily list and new uploads follow it too
let DIRTY=false,SAVING=null,timer=0,ERR='',SV;
const saved=()=>SV;
const say=(t,bad)=>{const e=$('sv');e.className=bad?'er':'dim';e.textContent=t;if(bad){const b=document.createElement('button');b.className='ln';b.style.marginLeft='10px';b.textContent='Try again';b.onclick=()=>flush();e.append(b)}};
const touch=()=>{DIRTY=!same();clearTimeout(timer);ERR='';if(DIRTY){say('Saving…');timer=setTimeout(flush,2500)}else say('Saved')};
/** Saves the rows that differ. True once nothing is left to save. */
async function flush(){clearTimeout(timer);while(SAVING)await SAVING;if(!DIRTY)return true;say('Saving…');const want=snap();
 SAVING=(async()=>{const to=cl(RULES);['E','J'].forEach(l=>RW[l].forEach((r,i)=>{if(JSON.stringify([want[l][i],want.D[l]])!=JSON.stringify([SV[l][i],SV.D[l]]))r[1].forEach(k=>to[k]=ruleFrom(want[l][i],want.D[l]))}));await saveRules(to,want.C[0],want.D,want.X?{x:want.X,w:want.WH,base:want.B}:null);SV=want})();
 try{await SAVING;ERR=''}catch(e){ERR=e.message}SAVING=null;DIRTY=!same();
 if(ERR){say('Not saved: '+ERR+'.',1);return false}if(DIRTY)return flush();say('Saved');draw();return true}
addEventListener('beforeunload',e=>{if(DIRTY||SAVING)e.preventDefault()});
const LOG=()=>store('pcLog',[]);
function setN(i,j,v){const o=PLAN[lg][i][j];if(v==o)return;const p=BASE[lg][i],was=p.slice(),w0=PLAN[lg][i].slice(),a=[W.u.length,W.d.length],b=v-dxOf(lg,i),[lo,hi]=lim(lg,j);if(b<lo||b>hi)return toast(`With the switch at ${dsay(DX)}, this box takes ${Math.max(lo,Math.min(hi,lo+dxOf(lg,i)))}% to ${Math.max(lo,Math.min(hi,hi+dxOf(lg,i)))}%.`);p[j]=b;p.forEach((x,n)=>{if(n<j&&x<b||n>j&&x>b)p[n]=b});redo();
 const mv=PLAN[lg][i].map((x,n)=>n!=j&&x!=w0[n]?cn(n):'').filter(Boolean);
 const g=LOG();g.unshift({at:Date.now(),l:lg,i,d:DAYS[lg].slice(),was,now:p.slice(),say:`${rn(lg,i)}, ${cn(j)}: ${o}% to ${v}%${mv.length?`. Also moved ${mv.join(' and ')}, because a price can't rise as a card gets older`:''}`});keep('pcLog',g.slice(0,60));touch();draw();
 toast(`${rn(lg,i)} changed.${mv.length?` Also moved ${mv.join(' and ')}.`:''} ${moved(a)}`,()=>undo(g[0].at))}
/** The switch: x points on every number, w = 1 all but the cheapest-on-Direct row. */
const cntAll=()=>LK.reduce((s,l)=>[s[0]+WA[l].u.length,s[1]+WA[l].d.length],[0,0]);
function setDial(x,w){x=Math.max(-DMAX,Math.min(DMAX,x));if(x==DX&&w==DW)return;if(!x&&!DX){DW=w;return draw()} // which rows, with nothing added yet: no change to save or undo
 let a=cntAll();const was=[DX,DW],g=LOG(),h=g[0]&&g[0].i==-2&&Date.now()-g[0].at<6e4&&still(g[0])?g.shift():null,w0=h?h.was:was,at=Date.now();if(h&&h.a)a=h.a;DX=x;DW=w;redo();
 const back=!x&&!w0[0]||x==w0[0]&&w==w0[1];if(!back)g.unshift({at,l:'X',i:-2,a,was:w0,now:[x,w],say:`Every %: ${dsay(...w0)} to ${dsay(x,w)}`});keep('pcLog',g.slice(0,60));
 touch();draw();toast(`${x?`Every % is now ${Math.abs(x)} ${x>0?'higher':'lower'}${w?', except cheapest on Direct':''}`:'Back to your own numbers'}. ${moved(a,cntAll())}`,back?null:()=>undo(at))}
const dsay=(x,w)=>(x>0?'+':'')+x+(x&&w?' without cheapest on Direct':'');
/** Which of his changes can be undone: the plan still stands as that change left it. */
const still=x=>x.i==-2?x.now[0]===DX&&x.now[1]===DW:x.i<0?JSON.stringify([BASE[x.l],DAYS[x.l]])==JSON.stringify([x.now,x.d]):!!BASE[x.l][x.i]&&JSON.stringify([BASE[x.l][x.i],DAYS[x.l]])==JSON.stringify([x.now,x.d||L.days]);
function undo(at){const g=LOG(),x=g.find(y=>y.at==at);if(!x)return;if(!still(x))return toast('That was changed again since. Undo the newer change first.');if(x.i==-2)[DX,DW]=x.was;else if(x.i<0){BASE[x.l]=cl(x.was);DAYS[x.l]=x.d0.slice()}else BASE[x.l][x.i]=x.was.slice();redo();keep('pcLog',g.filter(y=>y.at!=at));if(x.i!=-2)lg=x.l;planT();touch();draw();toast('Undone. The old numbers are back.')}
/** New columns. from[j] = the old column whose numbers column j starts with. */
function setDays(D,from,what){const a=[W.u.length,W.d.length],d0=DAYS[lg].slice(),was=cl(BASE[lg]);DAYS[lg]=D;BASE[lg]=was.map(p=>from.map(j=>p[j]));redo();const g=LOG();g.unshift({at:Date.now(),l:lg,i:-1,d0,d:D.slice(),was,now:cl(BASE[lg]),say:`${LN[lg]}, ${what}`});keep('pcLog',g.slice(0,60));planT();touch();draw();
 toast(`${what[0].toUpperCase()+what.slice(1)}. ${moved(a)}`,()=>undo(g[0].at))}
const moved=(a,b=[W.u.length,W.d.length])=>{const f=(n,w)=>n?`${Math.abs(n)} ${n>0?'more':'fewer'} ${w}${Math.abs(n)==1?'':'s'}`:'';return([f(b[0]-a[0],'raise'),f(b[1]-a[1],'drop')].filter(Boolean).join(', ')||'No listed card moves')+'. Nothing sent.'};
function endDay(e){if(!e.isConnected)return;const j=+e.dataset.e,D=DAYS[lg].slice(),s=e.value.trim(),v=/^\d+$/.test(s)?+s:NaN,hi=D[j+2]-2,old=D[j+1]-1;if(v===old||s=='')return void(e.value=old);if(!(v>=D[j]&&v<=hi)){e.value=old;return toast(`This range can end on day ${D[j]} to ${hi}. Remove the next range to go further.`)}
 const h=cn(j);D[j+1]=v+1;setDays(D,D.map((_,n)=>n),`${h} now ends on day ${v}`)}

// ---- history: plan changes, what was sent from here, what Daily prices sent
const HIST=()=>store('pcHist',[]),hset=h=>{keep('pcHist',h.slice(0,60));resent()},fresh=t=>Date.now()-t<K.gap*864e5;
/** Cards that moved in the last days: sent from here, by Daily prices, on CN / KR, or from another computer. */
let PTS=[];
const resent=()=>{SENT=new Set();HIST().forEach(h=>{if(fresh(h.at))h.rows.forEach(r=>SENT.add(r[0]))});RND.forEach(r=>{if(fresh(Date.parse(r.at)))r.sent.forEach(x=>SENT.add(x[0]))});PTS.forEach(r=>{if(fresh(Date.parse(r.at)))(r.rows||[]).forEach(x=>SENT.add(x[0]))});
 ['puUndoCurve','puUndo','ptUndo'].forEach(n=>{const u=store(n,null);if(u&&fresh(Date.parse(u.at)))(u.rows||[]).forEach(r=>SENT.add(r[0]))})};
/** What the Price update page sent from here since goes into the history. A put back marks the update it undid. */
function adopt(){const h=HIST(),have=new Set(h.map(x=>x.id));let n=0;store('pcSent',[]).forEach(x=>{if(!x||have.has(x.id))return;n++;h.push({id:x.id,at:x.at,kind:x.kind,of:x.of||0,say:x.say||[],down:x.down,d:x.d,held:x.held||0,rows:x.rows});
 if(x.kind=='back'){const o=h.find(y=>y.id==x.of),g=new Set(x.rows.map(r=>r[0]));if(o){const r=o.rows.filter(y=>!g.has(y[0]));if(r.length&&r.length<o.rows.length)o.rows=r;else o.back=x.at}}});if(n)hset(h.sort((a,b)=>b.at-a.at))}
const minesAt=()=>new Set(HIST().map(h=>Math.floor(h.at/6e5))),elsewhere=r=>{const m=Math.floor(Date.parse(r.at)/6e5),s=minesAt();return r.kind=='curve'||r.kind=='console'&&!s.has(m)&&!s.has(m-1)};
/** What Daily prices, and this page on another computer, took off in the last 7 days. A sold-out card counts one copy. */
const other=()=>{const by=new Map(SK.map(k=>[k.id,k]));return RND.filter(r=>Date.now()-Date.parse(r.at)<7*864e5&&elsewhere(r)).reduce((s,r)=>s+r.sent.reduce((a,[i,p,n])=>a+Math.max(0,p-n)*Math.max(1,(by.get(i)||{q:1}).q),0),0)+PTS.filter(r=>Date.now()-Date.parse(r.at)<7*864e5).reduce((s,r)=>s+(r.rows||[]).reduce((a,x)=>a+(Math.max(0,x[1]-x[2])||0),0),0)};
const backs=h=>{const by=new Map(SK.map(k=>[k.id,k]));return h.rows.map(([i,a,b])=>({k:by.get(i),from:b,to:a})).filter(r=>r.k&&r.k.q>0&&r.k.m>0&&Math.abs(r.k.p-r.from)<.005)};
function paintLog(){const top={},A=[...LOG().map(x=>{const k=x.l+x.i,first=!top[k];top[k]=1;return{at:x.at,h:esc(x.say),s:'Plan change',b:first&&still(x)?`<button class="btn" data-u="${x.at}">Undo</button>`:''}}),
 ...HIST().filter(h=>/^(save|back)$/.test(h.kind)).map(h=>{const n=h.kind=='save'&&!h.back?backs(h).length:0;return{at:h.at,h:`${h.kind=='back'?'Put back':'Sent'} ${pl(h.rows.length,'price')}, ${usd(h.d,0)} listed value`,s:h.back?'Old prices put back '+when(h.back):h.say.map(esc).join(', '),b:n?`<button class="btn" data-b="${esc(h.id)}">Put ${n==h.rows.length?'':n+' '}old prices back</button>`:''}}),
 ...RND.filter(elsewhere).map(r=>({at:Date.parse(r.at),h:`Sent ${pl(r.sent.length,'price')}`,s:r.kind=='curve'?'Daily prices. Put them back on the Price update page.':'From another computer',b:''}))].sort((a,b)=>b.at-a.at).slice(0,12);
 set($('log'),A.length?A.map(x=>`<li><span>${x.h}<br><span class="dim">${when(x.at)}. ${x.s}</span></span>${x.b}</li>`).join(''):'<li class="dim">Nothing yet. Every change you make shows here, and you can undo it.</li>')}
let tt;function toast(t,f){clearTimeout(tt);$('toast').innerHTML=`<span>${esc(t)}</span>`+(f?'<button class="ln">Undo</button>':'');if(f)$('toast').querySelector('button').onclick=f;($('dlg').open?$('dlg'):document.body).append($('toast'));$('toast').hidden=false;tt=setTimeout(()=>$('toast').hidden=true,7000)}

// ---- the review list
const days=k=>k.a<0?'Age unknown':pl(k.a,'day')+(k.l=='C'?' listed':' unsold');
// what to know beside each card (Derek, 2026-12-30): what it sells for, the lowest on Direct, what others ask, what he paid. One is
// gold, the one to go by: Direct when the new price follows it, else recent sales when it sells, the listings when several sellers
// agree, else none. The cut-offs are private (console.json, facts); without them only Direct can be gold.
let PID={},FX=new Map(),PHB=new Map();
const med=a=>{const s=a.slice().sort((x,y)=>x-y),h=s.length>>1;return s.length%2?s[h]:c2((s[h-1]+s[h])/2)},dshort=t=>new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric'});
/** {low, three, last, mid: {v, s (small words)}, lead, why} of one card, or {wait} / {none}. */
function facts(x){const k=x.k,o=look(k);if(k.l!='C'&&k.dl>0)o.dir={v:k.dl};if(x.t&&x.b.by=='dir'&&o.dir){o.lead='dir';o.why=''}return o}
function look(k){const o={mkt:k.l!='C'&&k.m>0?{v:k.m}:null},F=K.facts;
 if(k.l=='C'){const h=PHB.get(k.id);if(!h)return o;const l=(h.lows||[]).filter(v=>v>0);o.low=h.low>0?{v:h.low}:null;o.three=l.length>=3?{v:med(l.slice(0,3))}:null;o.last=h.last?{v:h.last[0],s:dshort(h.last[1]+'T12:00')}:null;o.mid=h.rateFrom=='sales'&&h.rate>0?{v:h.rate,n:Math.min(3,h.sold)}:null;
  if(h.rate==null&&h.sellers==null){o.why='No numbers for this one: look at it on the CN / KR page';return o}
  if(F&&o.mid){const hm=(h.pages||[])[0];o.lead='mid';o.why=hm&&!(hm.n>=2)?'Recent sales, from its other TCGplayer page too':'What it has been selling for'}else if(F&&h.sellers>=F.sellers&&o.three){o.lead='three';o.why=`${h.sellers} other sellers, few sales`}else o.why='Too few sales or sellers to be a strong guide';return o}
 const f=FX.get(k.id);if(!f)return Object.assign(o,(PID[k.id]||[]).length?{wait:1}:{why:'Not matched to a TCGplayer page, so only market is known'});
 if(f.none)return Object.assign(o,{why:'Not matched to a TCGplayer page, so only market is known'});
 const a=f.asks,s=f.sales,own=x=>Math.abs(x[2]-k.p)<.005;if(a&&a.length){o.low={v:a[0][0],s:a.some(x=>x[0]==a[0][0]&&own(x))?'maybe yours':''};if(a.length>=3)o.three={v:med(a.slice(0,3).map(x=>x[0]))}}
 if(s&&s.length){o.last={v:s[0][0],s:dshort(s[0][1])};o.mid={v:med(s.map(x=>x[0])),n:s.length,cut:f.cut}}
 if(!a||!s){o.why='TCGplayer didn\'t answer for all of these. Close and open the list to try again';o.bad=1}
 else if(F){const rec=s.filter(x=>Date.now()-x[1]<=F.days*864e5).length,near=a.length?new Set(a.filter(x=>x[1]&&x[0]<=a[0][0]*F.near&&!own(x)).map(x=>x[1])).size:0;
  if(rec>=F.sales){o.lead='mid';o.why=`Sells often: ${rec>=5?'5+':rec} sales in ${F.days} days`}else if(near>=F.sellers&&o.three){o.lead='three';o.why=`Few recent sales, but ${near} other sellers ask about the same`}else o.why='Too few sales or sellers to be a strong guide'}
 return o}
// what a sale leaves after TCGplayer's fees and postage: netRegular and netDirect in index.html, and console-check compares them
const keeps=(s,d)=>d?s<2.5?s/2:s-1.12-Math.min(.0895*s,75)-.025*s-.15-.008*s:s-Math.min(.1075*s,75)-.025*(s+(s<5?1.49:0))*1.07-.3-(s>=50?6.18:.97)-(s>=250?4:0)+(s<5?1.49:0);
/** What he paid for the copies still for sale: {v, n known, of}. A copy with no recorded cost is never counted as free. */
let PAID=new Map();const paid=k=>{const c=PAID.get(k.id);return k.l!='C'&&c&&c.length?{v:c.reduce((a,b)=>a+b,0)/c.length,n:c.length,of:Math.max(k.q,c.length)}:null};
/** The card's own TCGplayer page. A product id counts only once TCGplayer said it holds this SKU; until then a search, so it can't open a wrong card. */
function link(k){const h=PHB.get(k.id),f=FX.get(k.id),pid=k.l=='C'?h&&h.pid:f&&f.pid,q=new URLSearchParams();if(!/^\d+$/.test(pid||'')){q.set('q',k.n.replace(/\s*\(.*?\)/g,''));return['https://www.tcgplayer.com/search/all/product?'+q,'Search TCGplayer']}
 if(k.l=='C')q.set('ListingType','custom');else{const m=/^(Near Mint|Lightly Played|Moderately Played|Heavily Played|Damaged)\s*(.*)$/.exec(k.cr||'');if(m){q.set('Condition',m[1]);const v=f.print||m[2];if(v)q.set('Printing',v)}q.set('Language',k.l=='J'?'Japanese':'English')}q.set('page','1');return[`https://www.tcgplayer.com/product/${pid}?${q}`,'Open on TCGplayer']}
/** What set this card's new price, from the rule that ran (Derek, 2026-12-30: "when we are pricing based off of direct and when ... overall market"): [chip, sentence]. */
function basis(x){const k=x.k,m=k.m,at=v=>Math.round(v/m*100)+'%',st=`One change stops at ${Math.round(K.step*100)}%`,d=x.t-k.dl,v=PLAN[k.l][k.r]||[],pl_=v[k.j],D_=DAYS[k.l],when=`day ${D_[k.j]}`+(D_[k.j+1]?` to ${D_[k.j+1]-1}`:' on');if(!x.t)return null;
 if(x.mine)return['Your own price',x.b.t?`Your plan says ${usd(x.b.t)}.`:'Your plan leaves this card as it is.'];if(k.l=='C')return['Priced off their own sales',x.part?'First step of a bigger drop.':'What Chinese and Korean copies sell for, by your plan.'];
 if(x.by=='dir')return['Priced off Direct',x.fee?`Another seller is lower on Direct. It stops at ${usd(x.t)}, where fees leave you more.`:x.part&&x.far?`Moving toward the lowest Direct seller, but it won't go under, because that is below your limit for this card. ${st}.`:x.part?`Going under the lowest Direct seller. ${st}, so ${d>.004?`it stays ${usd(d+.0001)} over for now`:'this is the first step'}.`:x.uc==1?'1 cent under the lowest Direct seller.':x.room?`The lowest Direct seller asks ${at(x.k.dl)} of market. Yours stops at ${at(x.t)}, which is under them.`:`Follows a lower Direct seller, but stops at ${at(x.t)} of market.`];
 const F_=x.t<k.p&&k.pos=='b'?` The lowest Direct price is too high to follow.`:'';return['Priced off market',(x.flr?'Back up to your floor.':x.fee?`Held at ${usd(x.t)}, where fees leave you more.`:x.up?'New and the cheapest on Direct, so it starts higher.':x.by=='room'?`You're the cheapest on Direct, but over the most you ask for that. ${x.part?`First step down. ${st}.`:`It goes to ${at(x.t)} of market.`}`:x.t>k.p?`It is at ${at(k.p)} and your plan says ${pl_}% for ${when}, so it goes up, in small steps.`:x.part?`First step of a bigger drop. ${st}.`:x.by=='low'?k.lo<x.t-.02?`As low as your floor lets it go. The cheapest listing is ${usd(k.lo)}.`:`Matches the cheapest listing. Your plan says ${pl_}% for ${when}.`:Math.abs(x.t/m*100-pl_)<1.5?`Your plan: ${pl_}% of market for ${when}.`:k.j==v.length-1?`Nobody is cheaper, so it holds at ${at(x.t)} of market instead of ${pl_}%.`:k.era>pl_?`${at(x.t)} of market. Your plan says ${pl_}% for ${when}, and older sets hold a little higher.`:k.q>1?`${at(x.t)} of market. Your plan says ${pl_}% for ${when}, a little more with ${k.q} copies.`:`${at(x.t)} of market, near the ${pl_}% your plan says for ${when}.`)+F_]}
// tap a number to price a card off it (Derek, 2026-12-30). Only the tiles of the strategy the card is on: the lowest Direct copy is held,
// a beaten one only follows Direct, and the market numbers work when there is no Direct price or it is under his floor. It fills the
// box like typing does: same floor, step and fee steps, and he still sends.
const outDir=k=>k.pos=='b'&&k.dl-.01<k.m*K.old-.004;
const canTap=k=>k.l!='C'&&k.pos!='l'&&!noMy(k)&&!why(k)&&myLim(k)[0]<=myLim(k)[1];
/** The price a tap would fill in for `want`: {t, cap: 'floor' | 'step' | 'top' | 'fee' | ''}, or null when there is nothing to offer. */
function aim(k,want,dir){const[lo,hi]=myLim(k),flo=up2(k.m*K.old);let t=c2(want),cap='';if(t<lo){cap=lo<=flo+.004?'floor':'step';t=lo}else if(t>hi){cap=hi<c2(k.p*(1+K.step))-.011?'top':'step';t=hi}
 if(!dir&&small(k.p,c2(want)))return null; // too small to matter, and it would hold the card for days
 if(dir&&t>=k.dl-.0051&&t<=k.dl*K.just)return null; // a step that stops just above the Direct seller: he chose to wait instead
 const q=!(k.dl>0&&k.dl>=t-.0051)&&K.snaps.find(q=>t>=q[0]&&t<=q[1]);if(q){if(q[2]<lo)return null;t=q[2];cap='fee'}return Math.abs(t-k.p)<.005||!dir&&small(k.p,t)?null:{t,cap}}
/** What each tile fills in: {dir} or {mid, mkt, three}, only those that have an answer. */
function taps(k){const T={};if(!canTap(k))return T;const put=(n,w,h,dir)=>{const a=aim(k,w,dir);if(a)T[n]={...a,h}};if(k.pos=='b'&&!outDir(k)){const u=c2(k.dl-.01);if(calc(k).t==u)T.dir={t:u,cap:'',h:'Use'};else put('dir',u,'Use',1);return T}
 put('mkt',k.m,'Use');const o=look(k),f=FX.get(k.id);if(o.lead=='mid')put('mid',o.mid.v,'Use');
 if(f&&!f.none&&f.asks&&K.facts){const a=f.asks.slice(),i=a.findIndex(x=>Math.abs(x[2]-k.p)<.005);if(i>=0)a.splice(i,1);if(a.length>1){const odd=a[0][0]*K.facts.near<a[1][0];put('three',a[odd?1:0][0],'Match');if(odd&&T.three)T.three.odd=1}}return T}
const TW={dir:'1 cent under the lowest Direct seller',mid:'what it sells for',mkt:'market',three:'the cheapest other listing'};
/** A tap on a tile: his own price for this card, or his plan again when that is the same number. */
function useTile(id,n){const k=byId(id),a=k&&taps(k)[n];if(!a)return toast('That number changed. Look again.');const x=every().find(x=>x.k.id==id);
 if(x&&x.b.t&&Math.abs(x.b.t-a.t)<.005){MY.delete(id);draw();const y=every().find(x=>x.k.id==id);if(y)tick(y,true)}else{const s=setMy(k,String(a.t));if(s)return toast(s+'.');off.delete(id+'@'+MY.get(id))}
 const w=a.odd?'the second cheapest listing, because the cheapest is far below it':TW[n],P=paid(k),net=P?keeps(a.t,k.l=='E'&&k.dl>0&&a.t<=k.dl+.004&&/^(NM|LP)/.test(k.c))-P.v:0;
 draw();whole(`[data-ti="${n}"][data-id="${CSS.escape(id)}"]`);const s=Math.round(K.step*100)+'%';toast(`${k.n}: ${usd(a.t)}, ${{'':w,floor:'your floor, because '+w+' is lower',step:`the first step to ${w}. One change stops at ${s}`,top:`the most this page allows, because ${w} is higher`,fee:'where fees leave you more'}[a.cap]}.${net<0?` Loses about ${usd(-net)} after fees.`:''} Ticked for your next update.`)}
function fxIn(x){const k=x.k,o=facts(x),t=x.t||k.p,L=o.lead&&o[o.lead],d=L?Math.round((t/L.v-1)*100):0,w=o.wait,W=x.t?'New price':'Your price',P=paid(k),no=w?'…':'–',[u,ut]=link(k);
 const tt=canTap(k),T=tt?taps(k):{},tag=(n,z)=>T[n]?z?'</button>':`<button type="button" data-ti="${n}" data-id="${esc(k.id)}" aria-pressed="${!!x.t&&Math.abs(x.t-T[n].t)<.005}"`:z?'</span>':'<span',tl=n=>{const a=T[n];return a?`<i class="go">${x.t&&Math.abs(x.t-a.t)<.005?'In the box':`${{'':a.h,floor:'Floor:',step:'First step:',top:'Most:',fee:'Use'}[a.cap]} ${usd(a.t)}`}</i>`:''};
 const box=(n,h,v,a,b,c='')=>`${tag(n)} class="f${tt?' tl':''}${o.lead==n?' lead':''}${v?'':' no'}"><i class="h">${h}</i><b>${v?usd(v.v):no}</b><i>${a||'&nbsp;'}</i><i class="${c}"${n=='paid'&&c?` title="After fees and postage, as a ${fd?'Direct':'regular'} sale"`:''}>${b||'&nbsp;'}</i>${tl(n)}${tag(n,1)}`,m=o.mid,g=o.three||o.low;
 const dr=k.pos=='l'&&k.l!='C'&&k.dl>0,fd=k.l=='E'&&k.dl>0&&t<=k.dl+.004&&/^(NM|LP)/.test(k.c),net=P?keeps(t,fd)-P.v:0;
 const B=basis(x)||(k.l=='C'||noMy(k)?null:['No change','Your plan leaves this card as it is.']);return(B?`<span class="by${B[0]=='No change'?' nc':B[0].endsWith('Direct')?' dr':''}"><b>${B[0]}</b>${esc(B[1])}${x.mine?` <button type="button" class="ln" data-un="${esc(k.id)}">${x.b.t?'Use that':'Undo'}</button>`:''}</span>`:'')+box('mid','Sells for',m,m?m.n>1?`Median, ${m.n} sales`:m.cut?'1 recent sale':'Only 1 sale':w?'':'No sales found',o.last?`Last ${usd(o.last.v)}, ${o.last.s}`:'')
 +box('dir','Lowest on Direct',o.dir,o.dir?dr?'Yours':'Another seller':'None right now',o.dir&&!dr?t<o.dir.v-.004?`You: ${usd(o.dir.v-t)} under`:t>o.dir.v+.004?`You: ${usd(t-o.dir.v)} over`:'Same price as you':'',!o.dir||dr||t>o.dir.v-.004&&t<o.dir.v+.004?'':t<o.dir.v?'up':'dn').replace('<b>…','<b>–')
 +box('mkt','Market',o.mkt,o.mkt?`${W==='New price'?'New':'Yours'} is ${pc([t,o.mkt.v])}%`:k.l=='C'?'Not theirs':'Unknown')
 +box('three',g&&!o.three?'Cheapest listed':'Others ask',g,o.three?'Median, 3 lowest':g?'Under 3 listed':w?'':'None found',o.three?`Lowest ${usd(o.low.v)}${o.low.s?', yours?':''}`:g&&o.low.s?'Maybe yours':'')
 +box('paid','You paid',P,P?P.of>1?P.n<P.of?`Known for ${P.n} of ${P.of}`:`Average of ${P.of}`:'':k.l=='C'?'Not shown here':'Not recorded',P?`${net<0?'Loses':'Makes'} ~${usd(Math.abs(net))}${P.of>1?' each':''}`:'',P?net<0?'dn':'up':'').replace('<b>…','<b>–')
 +`<span class="fw"><span>${w?'Reading TCGplayer…':(L&&o.lead!='dir'?`${W} is <b>${d?`${Math.abs(d)}% ${d>0?'above':'below'}`:'level with'}</b> gold. `:'')+(o.why?esc(o.why)+'.':'')}</span><span>${SHORT?`<button type="button" class="ln" data-xp="${esc(k.id)}">Less</button> `:''}<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${ut} ↗</a></span></span>`}
/** The same numbers in one line, for the short list. */
function fxShort(x){const o=facts(x),B=basis(x),n=(k,h,v)=>v?`<span class="${o.lead==k?'gd':''}">${h} <b>${usd(v.v)}</b></span>`:o.wait&&k!='dir'?`<span>${h} …</span>`:'';
 return`<span class="sl">${B?`<b class="${B[0].endsWith('Direct')?'dr':''}">${B[0]}</b>`:''}${n('mid','Sells for',o.mid)}${n('dir',x.k.pos=='l'?'Direct (yours)':'Direct',o.dir)}${n('mkt','Market',o.mkt)}${n('three',o.three?'Others ask':'Cheapest',o.three||o.low)}<button type="button" class="ln" data-xp="${esc(x.k.id)}" aria-label="Details for ${esc(x.k.n)}">Details</button></span>`}
let SHORT=store('pcShort',0)==1;const XP=new Set(),fxOf=x=>SHORT&&!XP.has(x.k.id)?fxShort(x):fxIn(x);
let EYE=null,ASKING=false,BADS=0;const VIEW=new Set();
/** Reads the cards in view, one at a time, and draws each one's numbers in the room it already has. Scrolled past = not asked for. */
function watch(){if(EYE)EYE.disconnect();VIEW.clear();EYE=new IntersectionObserver(es=>{es.forEach(e=>e.isIntersecting?VIEW.add(e.target.dataset.fx):VIEW.delete(e.target.dataset.fx));pump()},{root:$('dw').querySelector('.db'),rootMargin:'150px'});$('dw').querySelectorAll('.fx').forEach(e=>EYE.observe(e))}
function pump(){if(ASKING||BADS>2||!$('dlg').open)return;const i=[...VIEW].find(i=>!FX.has(i)&&(PID[i]||[]).length);if(!i)return;ASKING=true;
 const got=f=>{ASKING=false;BADS=f.errs.length&&!f.none?BADS+1:0;FX.set(i,f);drawFx(i);if(BADS>2)VIEW.forEach(v=>{if(!FX.has(v)&&(PID[v]||[]).length){FX.set(v,{errs:['paused']});drawFx(v)}});pump()};
 try{chrome.runtime.sendMessage({type:'cardcomp-pf-get',sku:i,pids:PID[i]},r=>{const bad=chrome.runtime.lastError;got(!bad&&r&&Array.isArray(r.errs)?r:{errs:['no answer']})})}catch(e){got({errs:['no answer']})}}
// the numbers sit inside the row's label: a click on them must not tick or untick the card
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('.fx')&&!e.target.closest('.fx a,.fx button'))e.preventDefault()});
function drawFx(i){if(PD)return later(()=>drawFx(i));const e=$('dw').querySelector(`[data-fx="${CSS.escape(i)}"]`),x=e&&raw().find(x=>x.k.id==i);if(x)e.innerHTML=fxOf(x)}
const row=(x,b)=>{const k=x.k;return`<label class="r">${b?`<input type="checkbox" data-k="${esc(key(x))}" ${inn(x)?'checked':''}>`:'<span></span>'}<span>${esc(k.n)} <span class="dim">${esc(k.c)}</span> ${x.b.t?'':`<span class="dc ${k.pos}">${DN[k.pos]}</span>`}<small>${anyL()&&k.l!='E'?LN[k.l].replace(' and ',' or ')+', ':''}${days(k)}${k.l!='C'&&!k.m?', market unknown':''}${k.q>1?', '+k.q+' copies':''}${x.b.s&&(view=='p'||view=='q')?', '+esc(x.b.s[0].toLowerCase()+x.b.s.slice(1)):''}</small></span><span class="dim">${x.t&&pc([k.p,k.m])!=pc([x.t,k.m])?pc([k.p,k.m])+'% to '+pc([x.t,k.m])+'%':k.m?pc([k.p,k.m])+'%':''}</span><span>${usd(k.p)}${noMy(k)?x.t?` to <b class="${x.t>k.p?'up':'dn'}">${usd(x.t)}</b>`:'':` to <input class="my ${x.t?x.t>k.p?'up':'dn':''}" inputmode="decimal" maxlength="9" data-m="${esc(k.id)}" aria-label="New price for ${esc(k.n)}" placeholder="same" value="${x.t?x.t.toFixed(2):''}">`}</span><span class="fx" data-fx="${esc(k.id)}">${fxOf(x)}</span></label>`};
const every=()=>LK.flatMap(l=>[...WA[l].u,...WA[l].d]);
const anyL=()=>view=='a'||view=='q',raw=()=>view=='q'?LK.flatMap(l=>[...WA[l].u,...WA[l].d,...WA[l].s]):view=='a'?every():view=='c'?[...W.u,...W.d].filter(x=>''+x.k.r+x.k.j==cell):view=='u'?[...W.u,...W.d.filter(x=>PIN.has(x.k.id))]:view=='d'?[...W.d,...W.u.filter(x=>PIN.has(x.k.id))].filter(x=>!old30||x.k.a>=30):view=='s'?[...W.s,...W.u.concat(W.d).filter(x=>!x.b.t)].sort((a,b)=>a.k.ix-b.k.ix):view=='p'?[...W.u,...W.d,...W.s]:[...W.u,...W.d];
const shown=()=>raw().filter(x=>(!df||(anyL()?x.k.l:x.k.pos)==df)&&(!q||(x.k.n+' '+x.k.c).toLowerCase().includes(q)));
const LIM={value:.08,cards:.4,week:.08,read:24};
/** Why this list can't go out, or ''. The Price update page checks each card again against Live (PU_CON there). */
function stop(l){if(ERR)return'Your plan isn\'t saved yet: '+ERR+'.';const h=(Date.now()-(l=='C'?Math.min(PREAD,READ):READ))/36e5;if(!(h<=LIM.read))return'Your prices were last read over a day ago. Press "Check now" on the Price check page, then open this page again.';return''}
/** What all ticked drops take off, in every language together: one update, and with the last 7 days. */
function most(g){const live=[...SK,...CC].filter(k=>k.q>0&&k.p>0),tot=live.reduce((t,k)=>t+k.p*k.q,0),dn=g.filter(x=>x.t<x.k.p),v=-sum(dn),wk=HIST().filter(h=>Date.now()-h.at<7*864e5).reduce((t,h)=>t+(h.down||0),0)+other();
 if(v>tot*LIM.value)return`These drops take ${usd(v,0)} off your listed value. One update stops at ${LIM.value*100}%, ${usd(tot*LIM.value,0)}. Untick some.`;if(v>0&&v+wk>tot*LIM.week)return`With the last 7 days, drops take ${usd(v+wk,0)} off your listed value. A week stops at ${LIM.week*100}%, ${usd(tot*LIM.week,0)}. Untick some or wait.`;if(dn.length>live.length*LIM.cards)return'Too many of your cards would drop at once. Untick some.';return''}
function open(v){BADS=0;FX.forEach((f,i)=>{if(f.errs&&f.errs.length&&!f.none)FX.delete(i)});view=v;old30=false;df='';q='';XP.clear();PIN=new Set();PIN=new Set(raw().map(x=>x.k.id));OPEN=new Set();const f=secs()[0];if(f)OPEN.add(f.id);body();if(!$('dlg').open)$('dlg').showModal()}
/** The first reason one of the two sends can't go: photo listings go from CN / KR, the rest from Price update. */
const two=g=>[g.filter(x=>x.k.l!='C'),g.filter(x=>x.k.l=='C')],halt=g=>{const[a,b]=two(g);return a.length&&stop('E')||b.length&&stop('C')||most(g)};
function foot(){watch();const f=$('dw').querySelector('.df');if(!f)return;const l=shown(),g=l.filter(inn),b=halt(g);if(!$('go'))f.innerHTML='<span></span><button class="btn g" id="go">Go to Send</button>';const o=f.firstChild,c=b?'er':'dim';o.className=c;$('go').disabled=!g.length||!!b;o.textContent=`${b||`${g.length} of ${l.length} ticked${g.length?`: ${money(g)}`:''}${view=='u'&&g.every(x=>x.t>x.k.p)?'. No drops will be sent':view=='d'&&g.every(x=>x.t<x.k.p)?'. No raises will be sent':''}. ${two(g).every(x=>x.length)?'Chinese and Korean go second, on their own page. ':''}You press Send on the next page.`}`}
// The list is in sections that fold, with a bar to jump between them (Derek, 2026-12-30: "the scroll is just way too long"). A folded
// section still says how many of its cards are ticked, so nothing goes out that its heading didn't count.
let OPEN=new Set(),PIN=new Set();   // PIN: the cards this list opened with. A typed price can't make one of them leave it
const groups=()=>{const g={up:[],dd:[],dn:[],bg:[],yg:[],my:[]};shown().forEach(x=>{const b=x.b;g[!b.t?'my':big(b)?'bg':young(b)?'yg':b.t>x.k.p?'up':b.by=='dir'?'dd':'dn'].push(x)});return g};
const BANDS=[[75,'$75 and up'],[50,'$50 to $75'],[25,'$25 to $50'],[0,'Under $25']];
/** The open list's sections, in order: {id, h heading, c short name for the bar, s one line, l cards, k can be ticked}. */
function secs(){if(view=='p'||view=='q'){const l=shown().sort((a,b)=>b.k.p-a.k.p||a.k.ix-b.k.ix);return BANDS.map(([lo,h],i)=>({id:'b'+i,h,c:h,l:l.filter(x=>x.k.p>=lo&&(!i||x.k.p<BANDS[i-1][0]))})).filter(s=>s.l.length)}
 if(view=='s'){const m={};shown().forEach(x=>(m[x.b.s]=m[x.b.s]||[]).push(x));return Object.entries(m).sort((a,c)=>c[1].length-a[1].length).map(([w,l])=>({id:'s'+w,h:w,l}))}
 const G=groups();return[['up','Going up, priced off market','Going up'],['dd','Coming down, priced off Direct','Down, off Direct','Another seller is lower on Direct. Compare these with the lowest Direct price.'],['dn','Coming down, priced off market','Down, off market','These follow your % of market plan. Compare these with what the card sells for.'],['bg',`Over $${K.over}, tick the ones you want`,`Over $${K.over}`],['yg','Under 30 days and above your plan','Under 30 days','Left unticked, because you want higher prices on newer cards. Tick the ones you want to drop now.'],['my','Added by you','Added by you','Your plan leaves these as they are. You typed a price.']].map(([id,h,c,s])=>({id,h,c,s,l:G[id],k:1})).filter(s=>s.l.length)}
const isOpen=s=>!!q||OPEN.has(s.id),tickSay=l=>{const g=l.filter(inn);return`${g.length} of ${l.length} ticked${g.length?', '+money(g):''}`};
function rowsOf(){const S=secs();if(!S.length)return'<p class="dim" style="padding:18px 0">No cards here.</p>';
 return S.map((s,i)=>{const o=isOpen(s),n=S[i+1];return`<section class="sec" data-sec="${esc(s.id)}"><h3><button class="fold" data-fo="${esc(s.id)}" aria-expanded="${o}"${q?' disabled':''}><i>${o?'▾':'▸'}</i> ${esc(s.h)} (${s.l.length})</button>${s.k?`<span class="dim" data-tk="${s.id}">${tickSay(s.l)}</span>`:''}${s.k&&s.l.length>1&&o?`<button class="ln" data-all="${s.id}">${s.l.every(inn)?'Untick all':'Tick all'}</button>`:''}</h3>${o?`${s.s?`<p class="dim">${s.s}</p>`:''}${s.l.map(x=>row(x,s.k)).join('')}${n&&!q&&s.l.length>3?`<button class="btn nx" data-nx="${esc(n.id)}" data-fr="${esc(s.id)}">Fold this, go to: ${esc(n.h)} (${n.l.length})</button>`:''}`:''}</section>`}).join('')}
/** The bar over the list. It is there from the start and never changes height. */
function jump(){const S=secs(),e=$('jump');if(!e)return;const any=S.some(isOpen);set(e,(S.length>1&&view!='s'?S.map(s=>`<button class="btn" data-go="${esc(s.id)}" aria-pressed="${isOpen(s)}">${esc(s.c)} <b>${s.l.length}</b></button>`).join(''):'')+(S.length>1?`<button class="ln" data-fa="${any?0:1}"${q?' disabled':''}>${any?'Fold all':'Open all'}</button>`:'')+`<button class="ln" data-sh>${SHORT?'Full cards':'Short list'}</button>`)}
/** Folds or opens, then puts that section's heading at the top of the list. */
function toSec(id,f){f();again();jump();const b=$('dw').querySelector('.db'),e=[...b.querySelectorAll('.sec')].find(e=>e.dataset.sec==id);if(e){b.scrollTop+=e.getBoundingClientRect().top-b.getBoundingClientRect().top;e.querySelector('.fold').focus({preventScroll:true})}}
const tick=(x,y)=>{const a=ask(x),s=a?on:off;(a?y:!y)?s.add(key(x)):s.delete(key(x))};
function body(){const l=raw(),bg=l.filter(x=>x.t&&ask(x)).length,n=l.length,read=/[spq]/.test(view),c={l:0,b:0,n:0};l.forEach(x=>c[x.k.pos]++);if(anyL()){delete c.l;delete c.b;delete c.n;LK.forEach(k=>c[k]=l.filter(x=>x.k.l==k).length)}
 const h=view=='q'?`Your ${n} cards for sale, $5 and up`:view=='s'?`${pl(l.filter(x=>!x.t).length,'card')} stay as they are`:view=='p'?`Your ${n} ${LN[lg]} cards`:view=='u'?`${pl(n,'card')} priced too low`:view=='d'?`${pl(n,'card')} priced too high`:view=='c'?`${pl(n,'price change')}: ${RW[lg][cell[0]][0]}, ${cn(cell[1])}`:`Review ${pl(n,'price change')}`;
 const sub=view=='q'?'Type a new price for a card and it joins your next update. Chinese and Korean prices are typed on the CN / KR page.':view=='s'?'Open a reason to see its cards.':view=='p'&&lg=='C'?'Every Chinese and Korean card for sale. Type your own price for these on the CN / KR page.':view=='p'?'Cheapest on Direct means no other Direct seller is lower. A card with no Direct price can still sell through Direct. Type a new price for any card and it joins your next update.':'Untick any card you want to leave as it is, or type your own price.'+(bg?` ${bg} ${bg==1?'goes':'go'} only if you tick ${bg==1?'it':'them'}.`:'');
 const chips=lg=='C'&&!anyL()?'':`<div class="chips" role="group" aria-label="${anyL()?'Language':'Direct'}">`+[['',`All ${n}`],...Object.keys(c).filter(p=>c[p]).map(p=>[p,`${anyL()?LN[p]:DN[p]} ${c[p]}`])].map(([p,t])=>`<button class="btn" data-d="${p}" aria-pressed="${p==df}">${t}</button>`).join('')+(view=='d'?`<button class="btn" data-f aria-pressed="${old30}">Only unsold 30+ days</button>`:'')+'</div>';
 $('dw').innerHTML=`<div class="dh"><div class="dt"><h2 id="dt">${h}</h2><button class="btn" data-x>Close</button></div><p class="dim">${sub} The <b class="gd">gold</b> number is the best one to check a price against. Others' prices include shipping.</p><div class="ff">${chips}${n>8?`<input class="find" id="find" placeholder="Find a card" aria-label="Find a card" value="${esc(q)}">`:''}</div><div class="jp" id="jump" role="group" aria-label="Sections"></div></div><div class="db" tabindex="-1">${rowsOf()}</div>`+(read?'':'<div class="df"></div>');jump();foot()}
let BUSY=false;
/** Hands the ticked cards to the page that sends them. Nothing goes out here. */
async function go(){if(BUSY)return;const g=shown().filter(inn),b=$('go');if(!g.length||halt(g))return foot();BUSY=true;b.disabled=true;b.textContent='Saving your plan…';const ok=await flush();BUSY=false;b.textContent='Go to Send';if(!ok)return foot();
 const fl=x=>x.flr||(K.snaps.some(s=>s[2]==x.t)?K.snapFloor:x.mine||x.k.j==DAYS[x.k.l].length-1?K.old:K.floor);
 const[a,c]=two(g);try{localStorage.removeItem('ptPlan')}catch(e){}
 if(c.length&&!keep('ptPlan',{v:1,at:Date.now(),rows:c.map(x=>[x.k.id,x.k.p,x.t])}))return toast('This computer couldn\'t hand the list over.');if(!a.length){location.href='photo.html#plan';return}
 if(!keep('pcPlan',{v:1,id:'p'+Date.now(),at:Date.now(),kind:'save',of:0,other:other(),keys:[],say:['E','J'].map(l=>[l,a.filter(x=>x.k.l==l)]).filter(x=>x[1].length).map(([l,x])=>`${LN[l]}: ${split(x)}`),held:raw().filter(x=>x.k.l!='C').length-a.length,rows:a.map(x=>[x.k.id,x.k.p,x.t,x.k.m,fl(x),big(x)?1:0]),over:K.over}))return toast('This computer couldn\'t hand the list over.');location.href='update.html#console'}
function putBack(id){const h=HIST().find(x=>x.id==id);if(!h)return;const r=backs(h);if(!r.length)return toast('None of these cards still has that price.');try{localStorage.removeItem('ptPlan')}catch(e){}keep('pcPlan',{v:1,id:'p'+Date.now(),at:Date.now(),kind:'back',of:h.id,other:other(),keys:[],say:['Old prices from before '+when(h.at)],held:h.rows.length-r.length,rows:r.map(x=>[x.k.id,c2(x.from),c2(x.to),x.k.m,K.old,Math.max(x.k.m,x.from)>K.over?1:0]),over:K.over});location.href='update.html#console'}

document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled||!L)return;const d=b.dataset;if(!settle()&&!('x'in d))return;if(d.dd)setDial(DX+ +d.dd,DW);else if(d.dw)setDial(DX,+d.dw);else if(b.id=='dz')setDial(0,DW);else if(d.ti)useTile(d.id,d.ti);else if(d.c){cell=d.c;open('c')}else if(d.o)open(d.o);else if(d.p!=null){open(d.p?'p':'q');df=d.p;body();if(!df)$('find').focus()}else if('x'in d)$('dlg').close();else if(b.id=='go')go();else if(d.s)setN(+d.s,0,HL[lg+d.s].go);else if(d.l){lg=d.l;planT();draw()}else if(d.t){tab=+d.t;draw()}else if(d.u)undo(+d.u);else if(d.b)putBack(d.b);else if(d.sp){const j=+d.sp,D=DAYS[lg].slice(),m=Math.ceil((D[j]+D[j+1])/2);setDays([...D.slice(0,j+1),m,...D.slice(j+1)],[...D.map((_,n)=>n).slice(0,j+1),...D.map((_,n)=>n).slice(j)],`${cn(j)} split in two`)}else if(d.rm){const j=+d.rm;setDays(DAYS[lg].filter((_,n)=>n!=j),DAYS[lg].map((_,n)=>n).filter(n=>n!=j),`${cn(j)} removed, the range before it now covers those days`)}else if(d.all){const c=groups()[d.all],y=!c.every(inn);c.forEach(x=>tick(x,y));again(`[data-all="${d.all}"]`);draw()}else if(d.fo!=null)toSec(d.fo,()=>OPEN.has(d.fo)?OPEN.delete(d.fo):OPEN.add(d.fo));else if(d.go!=null)toSec(d.go,()=>OPEN.add(d.go));else if(d.nx!=null)toSec(d.nx,()=>{OPEN.delete(d.fr);OPEN.add(d.nx)});else if(d.fa!=null){OPEN=new Set(+d.fa?secs().map(s=>s.id):[]);again();jump();$('dw').querySelector('.db').scrollTop=0;$('jump').querySelector('[data-fa]').focus()}else if('sh'in d){SHORT=!SHORT;keep('pcShort',SHORT?1:0);XP.clear();hold(()=>again());jump();$('jump').querySelector('[data-sh]').focus()}else if(d.xp!=null){XP.has(d.xp)?XP.delete(d.xp):XP.add(d.xp);drawFx(d.xp);watch();foc(`[data-xp="${CSS.escape(d.xp)}"]`)}else if(d.un!=null){MY.delete(d.un);draw();const k=byId(d.un);whole(`[data-m="${CSS.escape(d.un)}"]`);toast(`${k.n} follows your plan again.`)}else if('f'in d){old30=!old30;first();body();$('dw').querySelector('[data-f]')?.focus()}else if('d'in d){df=d.d;first();body();$('dw').querySelector(`[data-d="${df}"]`)?.focus()}});
/** After a filter: when none of the open sections is left, the first one opens. */
function first(){const S=secs();if(S.length&&!S.some(s=>OPEN.has(s.id)))OPEN.add(S[0].id)}
/** Draws the open list again where it was, with the focus on the same control. */
const keyOf=e=>{if(!e||!$('dw').contains(e))return'';if(e.id)return'#'+e.id;if(e.dataset.ti)return`[data-ti="${e.dataset.ti}"][data-id="${CSS.escape(e.dataset.id)}"]`;for(const n of['m','k','xp','un','all','fo','nx','go','fa','sh','d','f'])if(e.dataset[n]!=null)return`[data-${n}="${CSS.escape(e.dataset[n])}"]`;return''};
const foc=s=>{const e=s&&$('dw').querySelector(s);if(e)e.focus({preventScroll:true});return!!e};
const again=s=>{const b=$('dw').querySelector('.db'),y=b.scrollTop,a=s||keyOf(document.activeElement);b.innerHTML=rowsOf();b.scrollTop=y;foot();foc(a)};
/** The same, with the title and the counts over the list. */
const whole=s=>{const y=$('dw').querySelector('.db').scrollTop,a=s||keyOf(document.activeElement);body();$('dw').querySelector('.db').scrollTop=y;foc(a)};
/** Runs f, which changes how tall cards are, and keeps the card at the top of the list where it is. */
function hold(f){const b=$('dw').querySelector('.db'),t=b.getBoundingClientRect().top+50,e=[...b.querySelectorAll('.fx')].find(e=>e.parentNode.getBoundingClientRect().bottom>t),i=e&&e.dataset.fx,y=e&&e.parentNode.getBoundingClientRect().top;f();const n=i&&b.querySelector(`[data-fx="${CSS.escape(i)}"]`);if(n&&b.scrollTop>0)b.scrollTop+=n.parentNode.getBoundingClientRect().top-y}
const byId=i=>SK.find(k=>k.id==i);
let PD=false;['pointerdown','pointerup','pointercancel'].forEach(n=>addEventListener(n,()=>PD=n=='pointerdown',true));
/** What he typed counts once the press that left the box is over: drawing the list again in between would lose the click. */
const later=f=>PD?addEventListener('pointerup',()=>setTimeout(f,0),{once:true}):setTimeout(f,0);
/** Takes every number still open in a box before a button acts. False when a typed price was refused. */
const settle=()=>{document.querySelectorAll('input.n').forEach(commit);const e=[...document.querySelectorAll('input.e')].find(e=>e.value!=e.defaultValue);if(e)endDay(e);const z=$('dx');if(z==document.activeElement||z.value!=(DX>0?'+':'')+DX)endDial();const m=[...document.querySelectorAll('input.my')].find(e=>e.value!=e.defaultValue);return!m||myPrice(m)!==false};
function myPrice(e){if(!e.isConnected||e.value==e.defaultValue)return;const k=byId(e.dataset.m);if(!k)return;const s=setMy(k,e.value);if(s&&!/^Set to/.test(s)){e.value=e.defaultValue;toast(s+'.');return false}if(MY.has(k.id))off.delete(k.id+'@'+MY.get(k.id));draw();whole(keyOf(document.activeElement)||`[data-m="${CSS.escape(k.id)}"]`);const x=every().find(x=>x.k.id==k.id);toast((s||(MY.has(k.id)?`${k.n}: ${usd(MY.get(k.id))}, ticked for your next update`:`${k.n} follows your plan again`))+'.')}
document.addEventListener('focusin',e=>{if(e.target.matches('input.n')){e.target.value=e.target.value.replace('%','');e.target.select()}});
document.addEventListener('keydown',e=>{const t=e.target;if(t.matches&&t.matches('input.e,input.my,#dx')&&(e.key=='Enter'||e.key=='Escape')){e.preventDefault();if(e.key=='Escape')t.value=t.id=='dx'?(DX>0?'+':'')+DX:t.defaultValue;t.blur();return}if(!t.matches||!t.matches('input.n'))return;if(e.key=='Escape')t.value=PLAN[lg][t.dataset.r][t.dataset.j];if(e.key=='Escape')t.blur();else if(e.key=='Enter'){commit(t);t.value=t.value.replace('%','');t.select()}});
document.addEventListener('focusout',e=>{const t=e.target;if(t.matches('input.n')&&t.isConnected)setTimeout(()=>commit(t),0);else if(t.matches('input.e'))setTimeout(()=>endDay(t),0);else if(t.id=='dx')setTimeout(endDial,0);else if(t.matches('input.my'))later(()=>myPrice(t))});
function endDial(){const e=$('dx'),s=e.value.trim().replace(/[%\s]/g,''),v=/^[+-]?\d+$/.test(s)?+s:NaN;if(Math.abs(v)<=DMAX)setDial(v,DW);else if(s!='')toast(`Use a whole number from -${DMAX} to +${DMAX}.`);e.value=(DX>0?'+':'')+DX}
function commit(t){if(!t.isConnected)return;const r=+t.dataset.r,j=+t.dataset.j,s=t.value.trim().replace('%',''),v=/^\d+$/.test(s)?+s:NaN,[lo,hi]=lim(lg,j);if(v>=lo&&v<=hi)setN(r,j,v);else if(s!='')toast(`Use a whole number from ${lo} to ${hi}. ${lo}% is your floor for this box.`);t.value=PLAN[lg][r][j]+'%'}
document.addEventListener('input',e=>{if(e.target.id=='find'){q=e.target.value.trim().toLowerCase();$('dw').querySelector('.db').innerHTML=rowsOf();jump();foot()}});
document.addEventListener('change',e=>{const k=e.target.dataset?.k;if(!k)return;const x=every().find(x=>key(x)==k);if(!x)return;tick(x,e.target.checked);secs().forEach(s=>{const e=s.k&&$('dw').querySelector(`[data-tk="${s.id}"]`);if(e){e.textContent=tickSay(s.l);const a=$('dw').querySelector(`[data-all="${s.id}"]`);if(a)a.textContent=s.l.every(inn)?'Untick all':'Tick all'}});foot();draw()});

// ---- loading
let HASF=false;
function boot(D,PC,PH,PA){NOW=D.now;day0=new Date(D.day0+'T00:00');RND=D.rounds||[];HL=(D.health||{}).rows||{};TWO=(D.health||{}).two||{};PTS=PA&&Array.isArray(PA.runs)?PA.runs:[];READ=Date.parse(PC.checkedAt);$('at').textContent=when(READ);
 SK=D.sku.map(s=>({n:s[0],cr:s[1],c:s[1].replace('Near Mint','NM').replace('Lightly Played','LP').replace(' Holofoil',' Holo'),l:s[4],p:s[5],m:s[6],m0:s[6],dl:s[7],lo:s[8],q:s[9],ls:s[10],rev:s[11],era:s[13],set:s[14],id:s[15],cf:s[16]??null,cl:s[17]??null,a:-1,y:999}));HASF=SK.some(k=>k.cf!=null);
 const c=n=>PC.cols.indexOf(n),[a,q,p,m,d,l]=['sku','qty','price','market','directLow','low'].map(c),by=new Map(PC.rows.map(r=>[String(r[a]),r]));SK.forEach(k=>{const r=by.get(k.id);if(r){k.q=r[q];k.p=r[p];k.m=r[m]||0;k.dl=r[d]||0;k.lo=r[l]||0}else if(k.l!='C')k.q=0});
 PAID=new Map();D.rows.forEach(r=>{const k=SK[r[0]];if(r[5]<0&&r[7]>0){const a=PAID.get(k.id)||[];a.push(r[7]);PAID.set(k.id,a)}});CP=D.rows.map(r=>({k:SK[r[0]],d0:r[1],p0:r[2],lp:r[3],d:r[4],sd:r[5]}));
 // days without a sale: since the oldest live copy was listed or the last one sold
 CP.forEach(c=>{if(c.sd<0){const k=c.k,g=NOW-c.d0;k.a=Math.max(k.a,g);k.y=Math.min(k.y,g)}});
 SK.forEach(k=>{if(k.a<0&&k.cf!=null)k.a=k.y=Math.max(0,NOW-k.cf);if(k.cf!=null){k.a=Math.min(k.a,Math.max(0,NOW-k.cf));k.y=Math.min(k.y,Math.max(0,NOW-(k.cl??k.cf)))}if(k.a>=0&&k.ls>=0)k.a=Math.min(k.a,NOW-k.ls)});
 PREAD=PH?Date.parse(PH.readAt):0;CC=!PH?[]:PH.rows.map(x=>{const r=by.get(x.id);if(!r||!(r[q]>0)||!(r[p]>0))return null;const f=(D.cn||{})[x.id],a=f==null?0:Math.max(0,NOW-f);
  return{id:x.id,n:x.n,c:{zh:'Chinese',ko:'Korean'}[x.lang]||'',l:'C',p:r[p],q:r[q],m:x.rate||0,lo:x.low||0,dl:0,a,y:a,look:(x.why||[]).filter(w=>w!='a cut over 30%')[0]||''}}).filter(Boolean);
 const lost=planFrom();SV=snap();resent();adopt();resent();
 const od=store('pcList',null),nw=od?Object.keys(od.edits||{}).length:0;if(od)try{localStorage.removeItem('pcList')}catch(e){}
 const N=[];if(lost)N.push('Your plan was changed without the "every %" switch, so the switch starts at 0 from the numbers you see now.');if(Date.now()-Date.parse(D.at)>3*864e5)N.push('The daily copy of your sales is over 3 days old, so ages may be off. Tell Claude.');if(!PH)N.push('Your Chinese and Korean prices couldn\'t be read, so that tab is empty.');if(nw)N.push(`This page is new. ${pl(nw,'change')} waiting on the old one ${nw==1?'was':'were'} not carried over.`);$('note').hidden=!N.length;$('note').textContent=N.join(' ');
 $('tiles').innerHTML=[['u','Priced too low','up'],['d','Priced too high','dn'],['s','Leave alone','']].map(([o,t,c])=>`<button class="tile" data-o="${o}"><span class="t">${t}</span><b class="${c}" id="n${o}"></b><span class="dim" id="x${o}"></span><span class="go">${o=='s'?'See why':o=='u'?'Review raises':'Review drops'}</span></button>`).join('');
 $('load').hidden=true;$('page').hidden=false;planT();draw()}
// the private repo: read with the key saved on the Home page. The rules file is the only thing this page writes there.
const REPO='https://api.github.com/repos/pm-derek/cardcomp-data/contents/',token=()=>new Promise(r=>chrome.storage.local.get(['ghToken'],x=>r((x||{}).ghToken||'')));
async function gh(path,raw,opt){const t=await token();if(!t)throw new Error('no GitHub key saved on the Home page');const ac=new AbortController(),s=setTimeout(()=>ac.abort(),30000);
 try{return await fetch(REPO+path+(opt?'':'?ref=main'),Object.assign({cache:'no-store',signal:ac.signal},opt,{headers:Object.assign({Authorization:'Bearer '+t,Accept:raw?'application/vnd.github.raw':'application/vnd.github+json'},opt?{'Content-Type':'application/json'}:{})}))}
 catch(e){throw new Error(e.name=='AbortError'?'GitHub gave no answer in 30 s':e.message)}finally{clearTimeout(s)}}
async function rd(path,name){const r=await gh(path,1);if(!r.ok)throw new Error(`${name} couldn't be read (GitHub answered ${r.status})`);return r.json()}
const okCN=(c,D)=>c===undefined||Array.isArray(c)&&c.length==D.length&&c.every((v,j)=>Number.isInteger(v)&&v>=Math.round(K.old*100)&&v<=(j==D.length-1?100:L.most)&&(!j||v<=c[j-1]));
/** Chinese and Korean numbers on his own days are saved as [day, %]: a page from before the day ranges then stops instead of putting them on the wrong days. */
/** The saved rules, the Chinese and Korean row, and their file's version. No file yet = none. */
async function readRules(){const r=await gh('price-curve/rules.json');if(r.status==404)return{rules:{},cn:undefined,days:undefined,dial:null,sha:''};if(!r.ok)throw new Error(`your price plan couldn't be read (GitHub answered ${r.status})`);
 const j=await r.json(),o=JSON.parse(atob(String(j.content||'').replace(/\s/g,'')));if(o.v!==1||!o.rules)throw new Error('your saved price plan looks wrong');const w=Array.isArray(o.cn)&&o.cn.every(Array.isArray);return{rules:okRules(o.rules),cn:w?o.cn.map(x=>x[1]):o.cn,days:w?{...o.days,C:o.cn.map(x=>x[0])}:o.days,dial:o.dial||null,sha:String(j.sha||'')}}
/** The same check the daily engine makes (rules_of): one odd rule there and none of the new ones would count. */
const okRule=r=>{const w=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;return r&&Array.isArray(r.st)&&r.st.length>0&&r.st[0][0]===0&&r.st.every(([d,p],i)=>w(d,0,75)&&w(p,Math.round((d>=K.oldDay?K.old:K.floor)*100),160)&&(!i||d>r.st[i-1][0]&&p<r.st[i-1][1]))&&(r.mt===0||r.mt===1)&&w(r.md,K.oldDay,75)&&w(r.mf,Math.round(K.old*100),100)};
async function saveRules(to,cn,days,dial){const mine=['E','J'].flatMap(l=>RW[l].flatMap(r=>r[1])).filter(k=>JSON.stringify(to[k])!=JSON.stringify(RULES[k]));if(mine.some(k=>!okRule(to[k]))||!okCN(cn,days.C)||!LK.every(l=>okDays(days[l])))throw new Error('a number in your plan can\'t be used');
 const now=await readRules();if(JSON.stringify([now.rules,now.cn,now.days,now.dial])!=JSON.stringify([RULES,CN||undefined,RD,DIAL]))throw new Error('your plan was changed somewhere else. Reload this page and look at it first');
 const body={message:'Price plan from the Pricing page',branch:'main',content:btoa(JSON.stringify({v:1,rules:to,cn:''+days.C==''+L.days?cn:cn.map((x,j)=>[days.C[j],x]),days,...(dial?{dial}:{}),at:new Date().toISOString()}))};if(now.sha)body.sha=now.sha;
 const r=await gh('price-curve/rules.json',0,{method:'PUT',body:JSON.stringify(body)});if(!r.ok)throw new Error(r.status==409||r.status==422?'your plan was changed somewhere else just now. Reload this page':`GitHub answered ${r.status}`);RULES=to;CN=cn.slice();RD=cl(days);DIAL=dial?cl(dial):null;keep('pcDial',DIAL)}
const num=x=>typeof x=='number'&&x>0,okK=k=>k&&k.v===1&&['floor','old','oldDay','snapFloor','charm','top','step','gap','over','min','own50','copiesTo','newSet'].every(x=>num(k[x]))&&k.floor<=1&&k.old<=k.floor&&k.step<.5&&[k.snaps,k.copies,k.least].every(Array.isArray)&&k.today&&['l','o'].every(p=>Array.isArray(k.today[p])&&k.today[p].length==2)
 &&k.plan&&Array.isArray(k.plan.days)&&k.plan.days.length==6&&k.plan.days[0]===0&&k.plan.days[5]==k.oldDay&&num(k.plan.most)&&Array.isArray(k.plan.C)&&k.plan.raise&&['before','near','to'].every(x=>num(k.plan.raise[x]))&&Array.isArray(k.plan.wrong)&&num(k.follow)&&Array.isArray(k.today.p)&&num(k.plan.underLow);
(async()=>{try{const soft=p=>rd(p,'').catch(()=>null);
 const [D,PC,k,r,PH,PA,PI]=await Promise.all([rd('cohorts/cohorts.json','your cards'),rd('pricecheck.json','your newest prices'),rd('price-curve/console.json','your price limits'),readRules(),soft('price-review/photo-prices.json'),soft('price-review/photo-applied.json'),soft('cohorts/pids.json')]);
 if(!okK(k))throw new Error('your price limits file looks wrong, so this page can\'t work out prices');if(!(D.v===1&&Array.isArray(D.rows)&&D.rows.length&&Array.isArray(PC.rows)&&PC.rows.length))throw new Error('the list of your cards is empty');
 K=k;const ok=PH&&PH.v===1&&Array.isArray(PH.rows);L=k.plan;RULES=r.rules;RD=r.days;DIAL=r.dial;if(!okCN(r.cn,RD&&okDays(RD.C)?RD.C:L.days))throw new Error('your saved Chinese and Korean row looks wrong');CN=r.cn||null;PID=PI&&PI.v===1&&PI.ids||{};PHB=new Map(ok?PH.rows.map(x=>[x.id,x]):[]);boot(D,PC,ok?PH:null,PA);say('')}catch(e){L=null;$('load').className='er';$('load').textContent='This page can\'t show your prices: '+e.message+'.'}})();
}
