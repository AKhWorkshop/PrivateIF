/* ==========================================================
   تكتيكات الكمبيوتر في البلوت (بلوت المجلس)
   - BIDDING: كيف يقرر الكمبيوتر يشتري صن أو حكم.
   - TACTICS: قائمة تكتيكات اللعب. الكمبيوتر يجربها بالترتيب،
     وأول تكتيك يرجع ورقة هو اللي يلعبها.
   لإضافة تكتيك جديد: أضف عنصر في TACTICS بنفس الشكل،
   وحطه في المكان اللي يناسب أولويته (الأعلى ينفذ أول).
   when: 'lead' لما الكمبيوتر يفتح الأكلة، 'follow' لما يلعب بعد غيره.
   ========================================================== */

/* ---------- BIDDING: الشراء ---------- */
function sunScore(cs){let s=0;for(const c of cs){const r=rk(c);if(r===7)s+=3;else if(r===3)s+=cs.includes((c&~7)+7)?1.5:.5;else if(r===6)s+=.5}return s}
function hokScore(cs,t){let s=0,n=0,j=false,nine=false;for(const c of cs){const r=rk(c);
  if(su(c)===t){n++;if(r===4){s+=4;j=true}else if(r===2){s+=3;nine=true}else if(r===7)s+=2;else if(r===3)s+=1.5;else if(r>=5)s+=1;else s+=.7}
  else if(r===7)s+=1.5}
  return(j||(nine&&n>=3))?s:0}
/* a hokum the bot dares to buy: from 1500 test rounds, a jack with only one or two trumps, or three trumps without the
   jack, lost a third of the time. So: the jack (or four trumps or more), and three trumps unless the hand is very strong */
/* when the bot may buy hokum in suit t (the majlis rules), counting the table card for the taker:
   1. the jack + another trump that is not the 9 + an ace with its 10 in another suit
   2. the jack + the 9 + one more trump + an ace
   3. the 9 + بلوت (king and queen of trump) + two aces, or an ace with its 10
   4. the 9 + three more trumps
   5. the jack inside a run (سرا or longer) of the trump suit, or four jacks */
function hokOk(h,t){const has=c=>h.includes(c),T=r=>t*8+r,J=has(T(4)),N=has(T(2)),trs=h.filter(c=>su(c)===t),
    aces=[0,1,2,3].filter(x=>x!==t&&has(x*8+7)),aceTen=aces.some(x=>has(x*8+3));
  if(J&&trs.some(c=>c!==T(4)&&c!==T(2))&&aceTen)return true;
  if(J&&N&&trs.length>=3&&aces.length)return true;
  if(N&&has(T(6))&&has(T(5))&&(aces.length>=2||aceTen))return true;
  if(N&&trs.length>=4)return true;
  if(J&&projectsOf(h,false).some(x=>x.cards.includes(T(4))))return true;
  return false}
function botBid(p,phase,ctx,ash){const h=R.hands[p],withPub=h.concat(ctx.pub);
  if(phase==='over')return{t:sunScore(withPub)>=9?'sun':'pass'};
  if(phase===1){if(ash&&rk(ctx.pub)<3&&sunScore(h)>=6.5)return{t:'ashkal'};if(sunScore(withPub)>=8)return{t:'sun'};if(hokOk(withPub,su(ctx.pub)))return{t:'hokum',suit:su(ctx.pub)};return{t:'pass'}}
  if(ash&&rk(ctx.pub)<3&&sunScore(h)>=6.5)return{t:'ashkal'};
  if(sunScore(withPub)>=7.5)return{t:'sun'};
  let bs=-1,bv=0;for(let s=0;s<4;s++)if(s!==su(ctx.pub)&&hokOk(withPub,s)){const v=hokScore(withPub,s);if(v>bv){bv=v;bs=s}}
  return bs>=0?{t:'hokum',suit:bs}:{t:'pass'}}

/* ---------- أدوات مساعدة ---------- */
const mate=p=>(p+2)%4;
const knownIn=(q,c)=>R.known&&R.known[q].has(c)&&R.hands[q].includes(c);
function isBoss(c,p){const led=su(c);for(let r=0;r<8;r++){const o=led*8+r;if(o!==c&&!R.played.has(o)&&!R.hands[p].includes(o)&&!knownIn(mate(p),o)&&str(o)>str(c))return false}return true}
/* a suit the partner is known to hold the top of (from a revealed project) */
function mateSuit(p){const m=mate(p);if(!R.known)return null;let best=null;
  for(let x=0;x<4;x++){if(R.mode==='hokum'&&x===R.trump)continue;const mk=[...R.known[m]].filter(c=>su(c)===x&&R.hands[m].includes(c));if(!mk.length)continue;
    const top=Math.max(...mk.map(str));let ok=true;for(let r=0;r<8;r++){const o=x*8+r;if(!R.played.has(o)&&!R.hands[p].includes(o)&&!R.hands[m].includes(o)&&str(o)>top){ok=false;break}}
    if(ok&&(!best||mk.length>best.n))best={x,n:mk.length}}return best&&best.x}
/* what the partner's unrevealed project tells us: its name and (if asked) its top card, never its suit.
   Find the suit where that top card must be, and only go there if it is now the highest card left. */
function mateGuess(p){const m=mate(p),info=R.pinfo&&R.pinfo[m];if(!info||!info.length)return null;const who=R.who||{};
  const gone=c=>R.hands[p].includes(c)||(who[c]!=null&&who[c]!==m)||R.trick.some(x=>x.c===c&&x.p!==m);
  const cands=[];
  for(const it of info){if(it.top==null)continue;const T=it.top,lens=it.n==='سرا'?[3]:it.n==='خمسين'?[4]:it.n==='مية'?[5,0]:[0];
    for(let x=0;x<4;x++){if(R.mode==='hokum'&&x===R.trump)continue;if(R.void[m].has(x))continue;const c=x*8+T;if(R.played.has(c)||gone(c))continue;
      let fits=false,sure=false,ev=0;
      for(const L of lens){if(L===0){fits=true;if(lens.length===1)sure=true;continue}if(T-L+1<0)continue;let ok=true,e=0;
        for(let k=0;k<L;k++){const o=x*8+T-k;if(gone(o)){ok=false;break}if(who[o]===m)e++}if(ok){fits=true;ev=Math.max(ev,e)}}
      if(!fits)continue;
      let boss=true;for(let r=0;r<8;r++){const o=x*8+r;if(o!==c&&!R.played.has(o)&&!R.hands[p].includes(o)&&str(o)>str(c)){boss=false;break}}
      if(boss)cands.push({x,sc:sure?5:ev*2})}}
  if(!cands.length)return null;cands.sort((a,b)=>b.sc-a.sc);
  const xs=[...new Set(cands.map(c=>c.x))];
  if(xs.length===1||cands[0].sc>0&&cands[0].sc>(cands.find(c=>c.x!==cands[0].x)||{sc:-1}).sc||cands[0].sc>=5)return cands[0].x;return null}
/* would p's hand, without card a, be a sure sawa once p gets the lead? */
function sweepWithout(p,a){const h=R.hands[p],i=h.indexOf(a);h.splice(i,1);const tr=R.trick.map(x=>x.c);let ok;
  try{const out=[];R.hands.forEach((x,q)=>{if(q!==p)out.push(...x)});
    ok=h.length>0&&[0,1,2,3].every(x=>{const m=h.filter(c=>su(c)===x),o=out.filter(c=>su(c)===x);return!m.length||!o.length||Math.min(...m.map(str))>Math.max(...o.map(str))});
    if(ok&&R.mode==='hokum'&&h.some(c=>!isTr(c))&&out.some(isTr))ok=false}finally{h.splice(i,0,a)}return ok}
const cost=c=>val(c)*10+str(c)+(isTr(c)?60:0);
const minBy=(a,f)=>a.reduce((b,c)=>f(c)<f(b)?c:b),maxBy=(a,f)=>a.reduce((b,c)=>f(c)>f(b)?c:b);
/* could an opponent of p still hold a trump? no if both showed they are out, or every trump is played, in p's hand or known with the partner */
const trumpsOut=p=>R.mode==='hokum'&&[(p+1)%4,(p+3)%4].some(q=>!R.void[q].has(R.trump))&&[...Array(8).keys()].some(r=>{const o=R.trump*8+r;return!R.played.has(o)&&!R.hands[p].includes(o)&&!knownIn(mate(p),o)});

/* ---------- TACTICS: اللعب ---------- */
const TACTICS=[
  {id:'defend-open',when:'lead',sure:1,name:'الخصم مشتري واللعب عنده أول أكلة: يفتح بإكته. وإذا ما عنده إكة ومعه عشرة مع قطع، يلعب أصغر قطعة من شكلها عشان تنزل الإكة وتتحرر العشرة',
   play(p,x){if(R.buyer%2===p%2||R.played.size||R.tw[0]+R.tw[1])return null;const h=R.hands[p],ok=c=>!isTr(c);
     const aces=x.L.filter(c=>ok(c)&&rk(c)===7);if(aces.length)return maxBy(aces,c=>h.filter(o=>su(o)===su(c)).length*2+(h.includes(su(c)*8+3)?1:0));
     for(const c of x.L.filter(c=>ok(c)&&rk(c)===3)){const rest=x.L.filter(o=>su(o)===su(c)&&o!==c);if(rest.length>=2)return minBy(rest,str)}return null}},
  {id:'answer-signal',when:'lead',sure:1,name:'يرجع لخويه بالشكل اللي طلبه بإشارة الشايب',
   play(p,x){if(R.want[p]==null)return null;const ws=R.want[p];delete R.want[p];const cs=x.L.filter(c=>su(c)===ws&&!isTr(c));return cs.length?minBy(cs,str):null}},
  {id:'buyer-trump',when:'lead',sure:1,name:'فريقه المشتري بالحكم: يفتح بحكم دايمًا ما دام عند الخصم حكم. إذا خويه هو المشتري يلعب أقوى حكم عنده. إذا هو المشتري يلعب الولد على طول إذا عنده، وإلا الحكم المضمون، وإلا أصغر حكم',
   play(p,x){if(R.mode!=='hokum'||R.buyer%2!==p%2||!x.tr.length)return null;const opp=[(p+1)%4,(p+3)%4];
     if(!trumpsOut(p))return null;
     if(R.buyer!==p)return maxBy(x.tr,str);
     const J=R.trump*8+4;if(x.tr.includes(J))return J;
     const b=x.tr.filter(c=>isBoss(c,p));return b.length?maxBy(b,str):minBy(x.tr,str)}},
  {id:'run-mate-project',when:'lead',sure:1,name:'يلعب لخويه في شكل مشروعه المكشوف إذا خويه عنده أعلى ورقة فيه',
   play(p,x){const ms=mateSuit(p);if(ms==null)return null;const cs=x.L.filter(c=>su(c)===ms);return cs.length?minBy(cs,str):null}},
  {id:'go-to-mate-top',when:'lead',sure:1,name:'خويه أعلن مشروع وقال أكبر ورقة فيه (بدون الشكل): يعرف الشكل من اللعب ويجيه فورًا إذا ورقته صارت الأعلى',
   play(p,x){const ms=mateGuess(p);if(ms==null)return null;const cs=x.L.filter(c=>su(c)===ms);return cs.length?minBy(cs,str):null}},
  {id:'mate-bought-trump',when:'lead',name:'خويه مشتري حكم: يلعب أكبر حكم معه',
   play(p,x){return x.tr.length&&R.buyer!==p&&R.buyer%2===p%2&&trumpsOut(p)?maxBy(x.tr,str):null}},
  {id:'pull-trumps',when:'lead',name:'هو المشتري بالحكم: يسحب الحكم بالورقة المضمونة',
   play(p,x){if(!x.tr.length||R.buyer%2!==p%2)return null;const b=x.tr.filter(c=>isBoss(c,p));return b.length&&trumpsOut(p)?maxBy(b,str):null}},
  {id:'cash-bosses',when:'lead',name:'يلعب الأوراق المضمونة، والإكة اللي معها عشرة أو شايب أولًا',
   play(p,x){const boss=x.nt.filter(c=>isBoss(c,p));if(!boss.length)return null;const h=R.hands[p],back=c=>(h.includes((c&~7)+3)?2:0)+(h.includes((c&~7)+6)?1:0);return maxBy(boss,c=>val(c)*10+back(c))}},
  {id:'safe-low-lead',when:'lead',name:'يفتح بأصغر ورقة، ويتجنب شكل يقدر يقطعه فيه الخصم',
   play(p,x){const opp=[(p+1)%4,(p+3)%4],safe=x.nt.filter(c=>!(R.mode==='hokum'&&opp.some(q=>R.void[q].has(su(c))&&R.hands[q].some(isTr))));return minBy(safe.length?safe:x.nt.length?x.nt:x.L,cost)}},

  {id:'take-with-ace',when:'follow',sure:1,name:'الخصم مشتري (صن أو حكم) وجات فرصة ياخذ بإكة الشكل: ياخذ على طول لأنها مو مضمونة بعدين',
   play(p,x){if(R.buyer%2===p%2)return null;const a=x.led*8+7;if(isTr(a)||!x.L.includes(a)||power(a,x.led)<=x.top)return null;
     const w=x.t[x.w];if(w.p%2===p%2&&(x.t.length===3||isBoss(w.c,p)))return null;return a}},
  {id:'send-ace',when:'follow',sure:1,name:'خويه فاتح وماخذ وهو فاضي من الشكل: يرمي له إكة بس إذا باقي ورقه كله مضمون (سوا)، وبعدها لما ياخذ اللعب يقول سوا. الصن دايمًا، والحكم إذا احنا المشترين',
   play(p,x){if(x.t[0].p!==mate(p)||x.t[x.w].p!==mate(p)||x.L.some(c=>su(c)===x.led))return null;if(R.mode==='hokum'&&R.buyer%2!==p%2)return null;
     if(x.t.length<3&&!isBoss(x.t[x.w].c,p))return null;const h=R.hands[p];
     for(let s=0;s<4;s++){if(R.mode==='hokum'&&s===R.trump)continue;const a=s*8+7;if(!x.L.includes(a)||!h.some(c=>c!==a&&su(c)===s))continue;
       if(sweepWithout(p,a)){R.aceSawa=p;return a}}return null}},
  {id:'send-signal',when:'follow',name:'خويه ماخذ وهو فاضي من الشكل: يرمي شايب يطلب الشكل الثاني من نفس اللون',
   play(p,x){if(!(x.t[x.w].p%2===p%2&&R.buyer%2===p%2&&!x.L.some(c=>su(c)===x.led)))return null;const h=R.hands[p];
     for(let s=0;s<4;s++){if(R.mode==='hokum'&&s===R.trump)continue;const mine=h.filter(c=>su(c)===s);if(mine.length<2||!mine.some(c=>isBoss(c,p)))continue;for(const k of [PAIR[s]*8+6,PAIR[s]*8+5])if(x.L.includes(k)&&!isBoss(k,p))return k}return null}},
  {id:'feed-mate',when:'follow',name:'خويه ماخذ الأكلة: يدسّم بأعلى ورقة ما تاخذ لحالها وما يرمي الإكة، وإذا الأكلة مو مضمونة يرمي أقل ورقة',
   play(p,x){if(x.t[x.w].p%2!==p%2)return null;if(x.t.length===3||isBoss(x.t[x.w].c,p)){const nt=x.L.filter(c=>!isTr(c)),keep=nt.filter(c=>!isBoss(c,p)&&rk(c)!==7);const pool=keep.length?keep:nt.length?nt:x.L;return keep.length?maxBy(pool,c=>val(c)*10-str(c)):minBy(pool,cost)}return minBy(x.L,cost)}},
  {id:'win-trick',when:'follow',name:'يقدر ياخذ الأكلة: آخر واحد ياخذها بأعلى نقاط، وغيره ياخذها بالأقوى بدون ما يضيّع حكم',
   play(p,x){if(!x.win.length)return null;const nt=x.win.filter(c=>!isTr(c));if(x.t.length===3)return nt.length?maxBy(nt,val):minBy(x.win,str);return nt.length?maxBy(nt,str):minBy(x.win,str)}},
  {id:'lowest',when:'follow',name:'ما يقدر ياخذ: يرمي أقل ورقة',
   play(p,x){return minBy(x.L,cost)}},
];

/* ---------- مستويات الذكاء ---------- */
/* easy: يغلط أحيانًا. medium: التكتيكات بس. pro: التكتيكات المضمونة، وبعدها يحسب كل ورقة
   بمحاكاة: يوزع الورق المخفي عشوائي عشرات المرات (حسب اللي يعرفه: مين فاضي من أي شكل
   والمشاريع المكشوفة) ويكمل الجولة لكل احتمال، ويختار الورقة اللي تجيب أكثر أبناط لفريقه. */
let SIM=false;
function lvl(p){if(S.lvAll)return S.lvAll[p];return p===2?(S.aiMate||'pro'):p%2?(S.aiOpp||'medium'):'medium'}
/* hard rules every level follows (the simulation of the pro level cannot overrule them):
   1. an opponent holds the trick: never give him a 10 or an ace that does not win it. A 10 that is lost anyway
      is kept for the partner's trick, where its 10 points stay with us.
   2. the partner holds the trick with a trump and I can't follow: don't trump over him, unless the opponent after me
      is out of the suit and could still beat the partner's trump.
   3. the other team bought hokum: never open with a trump (unless only trumps are left). */
function hardRules(p,L){const t=R.trick,keep=f=>{const k=L.filter(f);return k.length?k:L};
  if(!t.length){if(R.mode==='hokum'&&(R.buyer%2!==p%2||!trumpsOut(p)))L=keep(c=>!isTr(c));return L}
  const led=su(t[0].c),w=winnerIdx(t),top=power(t[w].c,led);
  if(t[w].p%2!==p%2)L=keep(c=>isTr(c)||(rk(c)!==3&&rk(c)!==7)||power(c,led)>top);
  else if(t[w].p===mate(p)&&R.mode==='hokum'&&led!==R.trump&&!L.some(c=>su(c)===led)){
    /* the partner holds the trick (with any card) and I'm out of the suit: no trumping. Only exception: I'm third,
       the opponent after me is out of the suit too and may trump, and the partner's card is not sure to hold */
    const nx=(p+1)%4,danger=t.length===2&&R.void[nx].has(led)&&!R.void[nx].has(R.trump)&&!(isTr(t[w].c)&&isBoss(t[w].c,p));if(!danger)L=keep(c=>!isTr(c))}
  return L}
function botPlay(p){const L0=legal(p);if(L0.length===1)return L0[0];const L=hardRules(p,L0);if(L.length===1)return L[0];if(SIM)return heur(p,L).c;
  const v=lvl(p);if(v==='easy'&&Math.random()<.35)return L[Math.random()*L.length|0];
  const h=heur(p,L);if(v!=='pro'||h.sure)return h.c;return pimc(p,L,h.c)}
/* the bookkeeping every played card does (also used inside simulations) */
function noteCard(p,card){const t=R.trick;(R.who||(R.who={}))[card]=p;if(!t.length)return null;const led=su(t[0].c);
  if(su(card)!==led)R.void[p].add(led);
  if(su(card)!==led&&!isTr(card)&&rk(card)===7&&t[0].p===mate(p)&&t[winnerIdx(t)].p===mate(p)&&(R.mode==='sun'||R.buyer%2===p%2)){R.want[mate(p)]=su(card);return'إشارة إكة '+SU[su(card)]}
  if(R.buyer%2===p%2&&!isTr(card)&&(rk(card)===6||rk(card)===5)&&su(card)!==led&&t[winnerIdx(t)].p===mate(p)){R.want[mate(p)]=PAIR[su(card)];return'إشارة '+SU[PAIR[su(card)]]}
  return null}
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a}
/* one guess of the hidden hands, consistent with what p knows */
function sampleWorld(R0,p){const qs=[0,1,2,3].filter(q=>q!==p),fixed={},pool=[];
  for(const q of qs){fixed[q]=R0.hands[q].filter(c=>R0.known[q].has(c));R0.hands[q].forEach(c=>{if(!fixed[q].includes(c))pool.push(c)})}
  for(let tries=0;tries<30;tries++){const hs={},cap={};qs.forEach(q=>{hs[q]=fixed[q].slice();cap[q]=R0.hands[q].length-fixed[q].length});
    const strict=tries<25,el=c=>qs.filter(q=>cap[q]>0&&!(strict&&R0.void[q].has(su(c))));
    const order=shuffle(pool.slice()).sort((a,b)=>el(a).length-el(b).length);let ok=true;
    for(const c of order){const e=el(c);if(!e.length){ok=false;break}const q=e[Math.random()*e.length|0];hs[q].push(c);cap[q]--}
    if(ok){const w=structuredClone(R0);qs.forEach(q=>w.hands[q]=hs[q]);return w}}
  return null}
/* finish the round from here with everyone playing the medium tactics; return our abnat minus theirs */
function rollout(p,c,team){let q=p;
  for(let g=0;g<40;g++){if(c==null)break;noteCard(q,c);R.hands[q].splice(R.hands[q].indexOf(c),1);R.trick.push({p:q,c});
    if(R.trick.length===4){const w=R.trick[winnerIdx(R.trick)].p,last=!R.hands[0].length&&!R.hands[1].length&&!R.hands[2].length&&!R.hands[3].length;
      R.ab[w%2]+=R.trick.reduce((s,x)=>s+val(x.c),0)+(last?10:0);R.tw[w%2]++;R.trick.forEach(x=>R.played.add(x.c));R.trick=[];
      if(last)break;q=w}else q=(q+1)%4;
    const L=hardRules(q,legal(q));if(!L.length)break;c=L.length===1?L[0]:heur(q,L).c}
  return R.ab[team]-R.ab[1-team]+(R.tw[team]===8?60:R.tw[1-team]===8?-60:0)}
function pimc(p,L,hc){const R0=R,team=p%2,N=L.length>5?18:L.length>3?26:34,sc=new Map(L.map(c=>[c,0]));let n=0;SIM=true;
  const t0=performance.now();
  try{for(let s=0;s<N;s++){if(performance.now()-t0>140)break;const w=sampleWorld(R0,p);if(!w)break;for(const c of L){R=structuredClone(w);sc.set(c,sc.get(c)+rollout(p,c,team))}n++}}
  catch(e){n=0}finally{R=R0;SIM=false}
  if(!n)return hc;let best=hc,bv=sc.get(hc)/n+2;for(const c of L){const v=sc.get(c)/n;if(v>bv){bv=v;best=c}}return best}
function heur(p,L){const t=R.trick;let x;
  if(!t.length)x={L,tr:L.filter(isTr),nt:L.filter(c=>!isTr(c))};
  else{const led=su(t[0].c),w=winnerIdx(t),top=power(t[w].c,led);x={L,t,led,w,top,win:L.filter(c=>power(c,led)>top)}}
  const when=t.length?'follow':'lead';
  for(const tc of TACTICS){if(tc.when!==when)continue;const c=tc.play(p,x);if(c!=null&&L.includes(c))return{c,sure:!!tc.sure,id:tc.id}}
  return{c:minBy(L,cost)}}
