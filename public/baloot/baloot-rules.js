/* ==========================================================
   قوانين البلوت (بلوت المجلس)
   كل شي يخص القوانين والحساب هنا: ترتيب الورق وقيمه، اللعب المسموح،
   المشاريع، حساب النقاط، القيد، والسوا.
   التكتيكات (طريقة لعب الكمبيوتر) في ملف baloot-tactics.js
   ========================================================== */
const RK=['7','8','9','10','J','Q','K','A'],SU=['♠','♥','♦','♣'],DEF=['أنت','سعد','فهد','ناصر'];
const sunStr=[0,1,2,6,3,4,5,7],trStr=[0,1,6,4,7,2,3,5],sunVal=[0,0,0,10,2,3,4,11],trVal=[0,0,14,10,20,3,4,11];
const TARGET=152,ABORT={};
const su=c=>c>>3,rk=c=>c&7;
const isTr=c=>R.mode==='hokum'&&su(c)===R.trump;
const val=c=>isTr(c)?trVal[rk(c)]:sunVal[rk(c)];
const str=c=>isTr(c)?trStr[rk(c)]:sunStr[rk(c)];
const power=(c,led)=>isTr(c)?100+trStr[rk(c)]:su(c)===led?sunStr[rk(c)]:-1;
function winnerIdx(t){const led=su(t[0].c);let w=0;for(let i=1;i<t.length;i++)if(power(t[i].c,led)>power(t[w].c,led))w=i;return w}

/* ---------- rules ---------- */
function legal(p){const h=R.hands[p],t=R.trick;if(!t.length){if(R.lock&&R.mode==='hokum'&&h.some(c=>!isTr(c)))return h.filter(c=>!isTr(c));return h.slice()}
  const led=su(t[0].c),follow=h.filter(c=>su(c)===led),w=winnerIdx(t),top=power(t[w].c,led);
  if(follow.length){if(R.mode==='hokum'&&led===R.trump&&t[w].p%2!==p%2){const hi=follow.filter(c=>power(c,led)>top);return hi.length?hi:follow}return follow}
  if(R.mode!=='hokum')return h.slice();
  if(t[w].p%2===p%2&&w===0&&t.length===2&&!isTr(t[0].c)&&rk(t[0].c)!==7&&!R.ekka){const tr=h.filter(isTr);if(tr.length)return tr}
  if(t[w].p%2===p%2)return h.slice();
  const tr=h.filter(isTr);if(!tr.length)return h.slice();
  const over=tr.filter(c=>power(c,led)>top);return over.length?over:(isTr(t[w].c)?h.slice():tr)}
function projectsOf(hand,sun){const out=[],used=new Set();
  for(const r of [7,3,4,5,6]){const f=hand.filter(c=>rk(c)===r);if(f.length===4){f.forEach(c=>used.add(c));
    out.push(Object.assign(r===7&&sun?{n:'أربعمية',rank:4,v:40,top:7}:{n:'مية',rank:3,v:sun?20:10,top:r},{cards:f.slice()}))}}
  for(let s=0;s<4;s++){let run=[];const flush=()=>{while(run.length>=3){const k=Math.min(run.length,5);
      out.push(Object.assign(k===5?{n:'مية',rank:3,v:sun?20:10,top:run[0]}:k===4?{n:'خمسين',rank:2,v:sun?10:5,top:run[0]}:{n:'سرا',rank:1,v:sun?4:2,top:run[0]},{cards:run.slice(0,k).map(x=>s*8+x)}));run=run.slice(k)}run=[]};
    for(let r=7;r>=0;r--){const c=s*8+r;if(hand.includes(c)&&!used.has(c))run.push(r);else flush()}flush()}
  return out}
function bestProj(){let best=null;R.proj.forEach((ps,p)=>ps.forEach(x=>{const o=(p-R.first+4)%4;
    if(!best||x.rank>best.x.rank||(x.rank===best.x.rank&&(x.top>best.x.top||(x.top===best.x.top&&o<best.o))))best={x,p,o}}));return best}
function scoreRound(){const sun=R.mode==='sun',bt=R.buyer%2,ot=1-bt,tot=sun?26:16,cp=[0,0],pj=[0,0],bal=[0,0];let note='';
  const kab=R.tw[0]===8?0:R.tw[1]===8?1:-1;
  if(kab>=0){cp[kab]=sun?44:25;note='كبوت!'}
  else{cp[ot]=sun?(R.ab[ot]===65?13:Math.round(R.ab[ot]/10)*2):Math.round(R.ab[ot]/10);cp[bt]=tot-cp[ot]}
  const best=bestProj();
  if(best){const t=best.p%2;R.proj.forEach((ps,p)=>{if(p%2===t)ps.forEach(x=>pj[t]+=x.v)})}
  if(R.baloot>=0)bal[R.baloot%2]=2;
  const sum=i=>cp[i]+pj[i]+bal[i];
  const rawp=i=>R.ab[i]+pj[i]*(sun?5:10)+bal[i]*10;
  let pjMoved=false;if(kab<0&&rawp(bt)<rawp(ot)){cp[ot]=tot;cp[bt]=0;pjMoved=pj[bt]>0;pj[ot]+=pj[bt];pj[bt]=0;note='المشتري خسر الجولة'}
  let pjLost=false;if(kab>=0){pjLost=pj[1-kab]>0;pj[1-kab]=0}
  /* doubled: the winner takes everything. The team that made the last call (دبل/ثري/فور/قهوة) must beat the other;
     a tie goes against it. Projects count double (not more for ثري and فور); بلوت stays 2. */
  if((R.mult||1)>1){const m=R.mult===5?4:R.mult,lt=R.lastDbl,pjAll=[0,0];if(best){const t=best.p%2;R.proj.forEach((ps,p)=>{if(p%2===t)ps.forEach(x=>pjAll[t]+=x.v)})}
    const raw2=i=>R.ab[i]+pjAll[i]*(sun?5:10)+bal[i]*10;const win=kab>=0?kab:raw2(lt)>raw2(1-lt)?lt:1-lt;
    const c2=[0,0],p2=[0,0];c2[win]=Math.max(tot*m,kab>=0?(sun?44:25):0);p2[win]=(pjAll[0]+pjAll[1])*2;
    return{cp:c2,pj:p2,bal,total:[c2[0]+p2[0]+bal[0],c2[1]+p2[1]+bal[1]],note:(R.qahwa?'قهوة! ':DBW[R.mult]+': ')+(win===0?'كسبتوها كاملة':'كسبوها كاملة'),best,pjMoved:false,pjLost:false,bt,qahwa:R.qahwa?win:null}}
  return{cp,pj,bal,total:[sum(0),sum(1)],note,best,pjMoved,pjLost,bt}}
/* lt: the team that broke the rule (0 = yours); the other team takes the round */
function penalty(note,lt=0){const m=R.mult>1?Math.min(R.mult,4):1,tot=(R.mode==='sun'?26:16)*m,wt=1-lt;let pj=0;[0,1,2,3].forEach(p=>{if(p%2===wt)R.proj[p].forEach(x=>pj+=x.v)});
  const two=(a,b)=>wt===1?[a,b]:[b,a];
  return{cp:two(0,tot),pj:two(0,pj),bal:[0,0],total:two(0,tot+pj),note:note||'انكشفت الورقة اللي كانت عندك وانقفطت الجولة'}}
/* sawa: can team of p win every remaining trick whatever the opponents do? (full search, all hands known) */
/* sawa: one hand, 100%: every card of p beats every card left with the other three, whatever order p plays them in */
function sweepRule(p){const h=R.hands[p],out=[];R.hands.forEach((x,q)=>{if(q!==p)out.push(...x)});if(!h.length)return false;
  for(let x=0;x<4;x++){const m=h.filter(c=>su(c)===x),o=out.filter(c=>su(c)===x);if(m.length&&o.length&&Math.min(...m.map(str))<Math.max(...o.map(str)))return false}
  if(R.mode==='hokum'&&h.some(c=>!isTr(c))&&out.some(isTr))return false;
  return true}
function canSweep(p){return sweepRule(p)}
/* signals: a King discarded on partner's winning trick (our team bought) asks for the other suit of the same colour */
const PAIR=[3,2,1,0];
