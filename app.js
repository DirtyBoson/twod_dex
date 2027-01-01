'use strict';
const $=id=>document.getElementById(id);
const DEMO=window.DEMO||null;
const TABS=['Normal','Shiny'];
const STATUS=[ // what each choice writes into column J
  {v:'0',c:'home',t:'In HOME'},{v:'g',c:'home',t:'In HOME, from GO'},
  {v:'x',c:'go',t:'In GO, missing in HOME'},{v:'xx',c:'ready',t:'In GO, ready to move'},
  {v:'xxx',c:'susan',t:"In Susan's GO"},{v:'1',c:'miss',t:'Missing'}];
const CLS={home:'In HOME',go:'In GO, missing in HOME',ready:'In GO, ready to move',susan:"In Susan's GO",miss:'Missing'};
const GAMES=["Let's Go",'Sword/Shield','BDSP','Legends: Arceus','Scarlet','Violet','Legends: Z-A','Other'];
const TAG={"Let's Go":'LG','Sword/Shield':'SwSh',BDSP:'BDSP','Legends: Arceus':'LA',Scarlet:'S',Violet:'V','Legends: Z-A':'ZA',Other:'game'};
const DEXES=["Let's Go",'Sword/Shield','BDSP','Legends: Arceus','Scarlet/Violet','Legends: Z-A'];
const SPR='https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/';

const store={get(k,d){try{const v=localStorage.getItem('ld.'+k);return v?JSON.parse(v):d}catch(e){return d}},
  set(k,v){if(DEMO)return true;try{localStorage.setItem('ld.'+k,JSON.stringify(v));return true}catch(e){return false}}};
const cfg=Object.assign({url:'',key:'',first:[1,1],gaps:[true,true]},DEMO?{}:store.get('cfg',{}));
let rows=[],server=[{},{}],pending={};
let dex=0,view='boxes',box=0,sel=null,limit=100,busy=false,again=false,timer,undoList=null,toastTimer;

/* ---------- data ---------- */
const norm=s=>String(s==null?'':s).trim().toLowerCase();
const cls=s=>{s=norm(s);if(s==='xxx')return'susan';if(s==='xx')return'ready';if(s==='x')return'go';if(['0','g','v','sv','za'].includes(s))return'home';return'miss'};
const rec=(d,k)=>pending[d+'|'+k]||server[d][k]||{s:'1',g:'',n:'',t:0};
function setRows(list){
  // list: [slot,name,dex,form,gender,swsh,bdsp,pla,sv,key]
  const fem=new Set(list.filter(r=>r[4]==='-f'&&r[2]!==869).map(r=>r[1]+'|'+r[3]));
  let gen=0,last=0;
  const starts=[1,152,252,387,494,650,722,810,906];
  rows=list.map((r,i)=>{
    const slot=+r[0];
    if(i===0)gen=1;
    else if(Math.floor((slot-1)/30)!==Math.floor((last-1)/30)&&(slot-1)%30===0){
      const g=starts.indexOf(+r[2]);if(g>gen-1)gen=g+1;                 // a generation begins in a new box
      else if(+r[2]===899)gen=8.5;}
    last=slot;
    const xd=(window.GAMEDEX||{})[String(r[9])]||['','',0]; // Let's Go and Z-A are not in the sheet
    let form=r[3];if(typeof form==='number')form=Math.round(form*100)+'%';
    const gd=r[4]==='-f'&&r[2]!==869?'female':fem.has(r[1]+'|'+r[3])&&!r[4]?'male':'';
    return{i,slot,name:String(r[1]),dex:r[2],form:String(form||'').trim(),gd,av:[xd[0],...r.slice(5,9).map(x=>x==null?'':String(x)),xd[1]],zaBase:!!xd[2],key:String(r[9]),gen};
  });
  rows.forEach(r=>{r.label=[r.form,r.gd].filter(Boolean).join(', ');r.find=norm(r.name+' '+r.label+' '+r.dex)
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')});
  // r.at: place counted from 0, 30 per page, [boxes filled without gaps, boxes as in the sheet].
  // Costume Pikachu are not in the HOME boxes, so they get a first page of their own and leave no box behind.
  const costume=rows.filter(isCostume),boxed=rows.filter(r=>!isCostume(r)),lead=costume.length?30:0,sheetBox=r=>Math.floor((r.slot-1)/30);
  const used=new Set(boxed.map(sheetBox)),gone=[...new Set(costume.map(sheetBox))].filter(b=>!used.has(b));
  costume.forEach((r,i)=>r.at=[i,i]);
  boxed.forEach((r,i)=>r.at=[lead+i,lead+r.slot-1-30*gone.filter(b=>b<sheetBox(r)).length]);
}
const isCostume=r=>/^pikachu-\d/.test(r.key);
const REGION={1:['Kanto',1,151],2:['Johto',152,251],3:['Hoenn',252,386],4:['Sinnoh',387,493],5:['Unova',494,649],6:['Kalos',650,721],7:['Alola',722,809],8:['Galar',810,898],8.5:['Hisui',899,905],9:['Paldea',906,9999]};
function boxName(list){ // "1-25 Kanto". Regional forms keep an old number, so they don't count towards the range
  if(!list.length)return'Empty box';if(isCostume(list[0]))return'Pikachu costumes';
  const native=r=>r.dex>=REGION[r.gen][1]&&r.dex<=REGION[r.gen][2];if(list.some(native))list=list.filter(native);
  return[...new Set(list.map(r=>r.gen))].map(g=>{
    const name=REGION[g][0],l=list.filter(r=>r.gen===g).map(r=>+r.dex).filter(Boolean);
    if(!l.length)return name;const a=Math.min(...l),b=Math.max(...l);return(a===b?a:a+'-'+b)+' '+name}).join(', ')}
const genName=g=>g===8.5?'Hisui':'Gen '+g;
function pos(r,d=dex){const s=r.at[cfg.gaps[d]?1:0],p=s%30;return{b:Math.floor(s/30),row:Math.floor(p/6)+1,col:p%6+1,p}}
const nBoxes=()=>rows.length?pos(rows[rows.length-1]).b+1:0;
function byBox(){const by=Array.from({length:nBoxes()},()=>[]);rows.forEach(r=>by[pos(r).b].push(r));return by}
const fromGo=s=>norm(s)==='g';
const goMark=()=>el('span',{class:'gomark','aria-hidden':'true'},'G');
const spriteFor=(r,d=dex)=>{const s=(window.SPRITES||{})[r.key];return s?SPR+(d?s[1]:s[0])+'.png':''};

function serebii(r){ // built from the key, because a dex number in the sheet can be wrong
  const name=r.key.toLowerCase().replace(/(-\d+)?(-[a-f])?$/,''),section=(window.GEN8ONLY||[]).includes(name)?'swsh':'sv';
  const page=name.replace(/\s/g,'').replace('♀','f').replace('♂','m').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  return`https://www.serebii.net/pokedex-${section}/${page}/`}

/* ---------- small DOM helpers (sheet text is never used as HTML) ---------- */
function el(tag,props,...kids){const e=document.createElement(tag);for(const k in props||{}){if(k==='class')e.className=props[k];else if(k in e&&!k.startsWith('aria'))e[k]=props[k];else e.setAttribute(k,props[k])}
  e.append(...kids.filter(x=>x!=null&&x!==''));return e}
function pic(r,fallback){const src=spriteFor(r);const f=()=>el('span',{class:'fb'},fallback||r.name);
  if(!src)return f();const i=el('img',{alt:'',loading:'lazy',crossOrigin:'anonymous'});i.onerror=()=>i.replaceWith(f());i.src=src;return i}

/* ---------- editing ---------- */
function edit(changes,text){
  undoList=changes.map(c=>({d:c.d,k:c.k,old:{...rec(c.d,c.k)}}));
  const t=Date.now();
  changes.forEach(c=>{pending[c.d+'|'+c.k]={...rec(c.d,c.k),...c.set,t}});
  store.set('pending',pending);draw();toast(text);later();
}
function undo(){if(!undoList)return;const t=Date.now();undoList.forEach(u=>{pending[u.d+'|'+u.k]={...u.old,t}});undoList=null;store.set('pending',pending);$('toast').hidden=true;draw();later()}
function toast(text){$('toast').firstElementChild.textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,5000)}
function later(){clearTimeout(timer);timer=setTimeout(sync,1200)}

/* ---------- sync ---------- */
async function call(body){
  const r=await fetch(cfg.url,{method:'POST',body:JSON.stringify({key:cfg.key,...body})});
  let j;try{j=await r.json()}catch(e){throw new Error('The script did not answer correctly. Check the URL and that access is set to "Anyone".')}
  if(j.error)throw new Error(j.error);return j;
}
function state(t){$('state').textContent=t}
function showState(){const n=Object.keys(pending).length;
  if(DEMO)return state('Preview, changes are not saved');
  if(!cfg.url)return state('Not connected');
  const at=store.get('at',0);state(n?n+(n===1?' change':' changes')+' waiting to sync':at?'Synced '+new Date(at).toLocaleString([],{dateStyle:'short',timeStyle:'short'}):'')}
async function sync(){
  if(DEMO||!cfg.url)return showState();
  if(busy){again=true;return}
  busy=true;state('Syncing…');let err=null;
  try{
    const sent=Object.entries(pending).map(([id,v])=>{const p=id.indexOf('|');return{id,d:+id.slice(0,p),k:id.slice(p+1),...v}});
    if(sent.length){
      const a=await call({action:'save',edits:sent.map(({d,k,s,g,n,t})=>({d,k,s,g,n,t}))});
      sent.forEach(e=>{if(pending[e.id]&&pending[e.id].t===e.t){server[e.d][e.k]={s:e.s,g:e.g,n:e.n,t:e.t};delete pending[e.id]}});
      store.set('pending',pending);
      if(a.unknown&&a.unknown.length)err='Not found in the sheet: '+a.unknown.join(', ');
    }
    const d=await call({action:'load'});
    setRows(d.rows);server=d.status.map(list=>{const o={};list.forEach(x=>o[x[0]]={s:String(x[1]),g:x[2],n:x[3],t:x[4]});return o});
    store.set('data',{rows:d.rows,server});store.set('at',Date.now());
    draw();
  }catch(e){err=navigator.onLine===false||e instanceof TypeError?'Offline, changes are kept on this device':e.message}
  busy=false;if(err)state(err);else showState();
  if(again){again=false;later()}
  return err;
}

/* ---------- drawing ---------- */
function draw(){
  document.querySelectorAll('[data-dex]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.dex===dex));
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));
  ['boxes','list','stats','settings'].forEach(v=>$('v-'+v).hidden=v!==view);
  const have=rows.filter(r=>cls(rec(dex,r.key).s)==='home').length;
  $('count').textContent=rows.length?`${have} of ${rows.length} in HOME (${(100*have/rows.length).toFixed(1)}%)`:'No data yet';
  $('fill').style.width=rows.length?100*have/rows.length+'%':0;
  if(view==='boxes')drawBoxes();if(view==='list')drawList();if(view==='stats')drawStats();
  drawDetail();if(!busy)showState();
}
const perView=()=>innerWidth>=1400?2:1;
function drawBoxes(){
  const n=nBoxes(),w=$('boxes');w.replaceChildren();
  if(!n){w.append(el('p',{},'Connect your Google Sheet in Settings to see your boxes.'));$('jump').replaceChildren();return}
  box=Math.max(0,Math.min(box,n-1));
  const by=byBox();
  $('jump').replaceChildren(...by.map((b,i)=>el('option',{value:i,selected:i===box},boxName(b))));
  $('jump').value=box;$('prev').disabled=box===0;$('next').disabled=box===n-1;
  const show=Math.min(perView(),n-box);w.style.setProperty('--n',perView());
  for(let i=box;i<box+show;i++){
    const g=el('div',{class:'grid'}),slots=Array(30).fill(null);by[i].forEach(r=>slots[pos(r).p]=r);
    slots.forEach(r=>{
      if(!r)return g.append(el('div',{class:'empty'}));
      const a=rec(dex,r.key),c=cls(a.s);
      const b=el('button',{class:'slot s-'+c,'aria-pressed':String(sel===r.key),title:`#${r.dex} ${r.name}${r.label?' ('+r.label+')':''}`,'aria-label':`${r.name} ${r.label}, ${CLS[c]}${fromGo(a.s)?', from GO':''}${a.g?', currently in '+a.g:''}`},pic(r));
      if(fromGo(a.s))b.append(goMark());
      if(a.g)b.append(el('span',{class:'tag'},TAG[a.g]||a.g));
      b.onclick=()=>pick(r.key);g.append(b)});
    const got=by[i].filter(r=>cls(rec(dex,r.key).s)==='home').length;
    const sec=el('div',{},el('div',{class:'boxhead'},el('h2',{},boxName(by[i])),el('span',{},`${got} of ${by[i].length} in HOME`)),g);
    const left=by[i].filter(r=>cls(rec(dex,r.key).s)!=='home');
    if(left.length)sec.append(el('button',{class:'boxact',onclick:()=>edit(left.map(r=>({d:dex,k:r.key,set:{s:'0'}})),`${left.length} marked as in HOME`)},`Mark the other ${left.length} as in HOME`));
    w.append(sec);
  }
}
function filtered(){
  const q=norm($('q').value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/^#0*/,''),s=$('fs').value,g=$('fg').value,a=$('fa').value;
  return rows.filter(r=>{const x=rec(dex,r.key),c=cls(x.s);
    if(q&&!(/^\d+$/.test(q)?String(r.dex)===q:q.split(/\s+/).every(w=>r.find.includes(w))))return false;
    if(s==='game'?!x.g:s==='anygo'?!['go','ready','susan'].includes(c):s==='nothome'?c==='home':s&&c!==s)return false;
    if(g&&String(r.gen)!==g)return false;if(a==='zabase'?!r.zaBase:a!==''&&!r.av[+a])return false;return true});
}
function drawList(){
  const f=filtered(),names=byBox().map(boxName);$('found').textContent=`${f.length} found`;
  $('results').replaceChildren(...f.slice(0,limit).map(r=>{const p=pos(r),x=rec(dex,r.key),c=cls(x.s);
    return el('li',{},el('button',{'aria-pressed':String(sel===r.key),onclick:()=>pick(r.key)},
      el('span',{class:'ic s-'+c},pic(r,'#'+r.dex),fromGo(x.s)?goMark():null),
      el('span',{class:'nm'},`#${r.dex} ${r.name}`,el('small',{},[r.label,CLS[c]+(fromGo(x.s)?', from GO':''),x.g&&'now in '+x.g].filter(Boolean).join(' · '))),
      el('span',{class:'ps'},names[p.b],el('small',{},`row ${p.row}, col ${p.col}`))))}));
  $('more').hidden=f.length<=limit;
}
function drawStats(){
  const gens=[...new Set(rows.map(r=>r.gen))],tb=el('tbody');
  const line=(name,l)=>{const c={home:0,go:0,ready:0,susan:0,miss:0};l.forEach(r=>c[cls(rec(dex,r.key).s)]++);
    return el('tr',{},el('th',{scope:'row'},name),el('td',{},`${c.home} / ${l.length}`),el('td',{},String(c.go+c.ready)),el('td',{},String(c.susan)),el('td',{},String(c.miss)))};
  gens.forEach(g=>tb.append(line(genName(g),rows.filter(r=>r.gen===g))));tb.append(line('Total',rows));
  const out=rows.filter(r=>rec(dex,r.key).g).length;
  $('v-stats').replaceChildren(el('h2',{},TABS[dex]+' living dex'),el('table',{},el('thead',{},el('tr',{},...['','In HOME','In GO','Susan','Missing'].map(t=>el('th',{scope:'col'},t)))),tb),el('p',{class:'muted'},`${out} marked as currently in a game.`));
}
function pick(k){sel=k;draw();if(k&&innerWidth<900){const b=document.querySelector('.slot[aria-pressed=true],#results [aria-pressed=true]');if(b)b.scrollIntoView({block:'start'})}}
function drawDetail(){
  const r=rows.find(x=>x.key===sel),a=$('detail');
  const on=!!r&&(view==='boxes'||view==='list');a.hidden=!on;document.body.classList.toggle('open',on);if(!on)return;
  if(a.contains(document.activeElement)&&document.activeElement.id==='note'&&a.dataset.k===dex+sel)return;
  a.dataset.k=dex+sel;
  const x=rec(dex,r.key),p=pos(r),c=cls(x.s),raw=norm(x.s);
  const who=r.name+(r.gd?' '+r.gd:'');
  const note=el('input',{id:'note',value:x.n||'',maxLength:200,placeholder:'e.g. on my team in Violet'});
  note.onchange=()=>edit([{d:dex,k:r.key,set:{n:note.value.trim()}}],'Note saved');
  const game=el('select',{id:'game'},el('option',{value:''},'Not in a game'),...GAMES.map(g=>el('option',{value:g},g)));
  if(x.g&&!GAMES.includes(x.g))game.append(el('option',{value:x.g},x.g));game.value=x.g||'';
  game.onchange=()=>edit([{d:dex,k:r.key,set:{g:game.value}}],game.value?`${who} is now in ${game.value}`:`${who} is not in a game`);
  const av=r.av.map((v,i)=>v?`${DEXES[i]} (${v})`:'').filter(Boolean).join(', ');
  a.replaceChildren(
    el('div',{class:'dh'},pic(r),el('div',{},el('h2',{},r.name),el('p',{},`#${r.dex}${r.label?' · '+r.label:''}${dex?' · shiny':''}`)),el('button',{class:'plain','aria-label':'Close',onclick:()=>pick(null)},'Close')),
    el('div',{class:'pos'},`${boxName(byBox()[p.b])}, row ${p.row}, column ${p.col}`),
    el('div',{class:'opts',role:'group','aria-label':'Status'},...STATUS.map(s=>el('button',{'aria-pressed':String(raw===s.v||(s.v==='0'&&['v','sv','za'].includes(raw))||(s.v==='1'&&c==='miss')),onclick:()=>edit([{d:dex,k:r.key,set:{s:s.v}}],`${who}: ${s.t}`)},s.t))),
    el('a',{class:'web',href:serebii(r),target:'_blank',rel:'noopener'},'Serebii page'),
    el('label',{htmlFor:'game'},'Currently in a game'),game,
    el('label',{htmlFor:'note'},'Note'),note,
    el('p',{class:'dex'},av?'Regional dex: '+av:'Not in any of the Switch regional dexes.'));
}

/* ---------- events ---------- */
document.querySelectorAll('[data-dex]').forEach(b=>b.onclick=()=>{const r=rows.find(x=>x.key===sel);dex=+b.dataset.dex;store.set('dex',dex);if(r)box=pos(r).b;draw()});
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{const r=rows.find(x=>x.key===sel);view=b.dataset.view;if(view==='boxes'&&r)box=pos(r).b;draw();scrollTo(0,0)});
const go=n=>{box=Math.max(0,Math.min(nBoxes()-1,box+n));sel=null;draw()};
$('prev').onclick=()=>go(-1);$('next').onclick=()=>go(1);$('jump').onchange=e=>{box=+e.target.value;sel=null;draw()};
let sx=0,sy=0;$('boxes').addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY},{passive:true});
$('boxes').addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;if(Math.abs(dx)>60&&Math.abs(dx)>2*Math.abs(dy))go(dx<0?1:-1)},{passive:true});
addEventListener('keydown',e=>{if(view!=='boxes'||/INPUT|SELECT/.test(e.target.tagName))return;if(e.key==='ArrowLeft')go(-1);if(e.key==='ArrowRight')go(1)});
$('q').oninput=$('fs').onchange=$('fg').onchange=$('fa').onchange=()=>{limit=100;drawList()};
$('more').onclick=()=>{limit+=200;drawList()};
$('toast').lastElementChild.onclick=undo;$('sync').onclick=()=>cfg.url||DEMO?sync():(view='settings',draw());
$('save').onclick=async()=>{
  const u=$('url').value.trim(),k=$('key').value,m=$('msg');m.className='err';
  if(DEMO)return m.textContent='This is only a preview. Connecting works in the installed app.';
  if(!/^https:\/\/script\.google\.com\/macros\/.+\/exec$/.test(u))return m.textContent='The URL should start with https://script.google.com/macros/ and end with /exec';
  if(!k)return m.textContent='Enter the secret key you set in the script.';
  cfg.url=u;cfg.key=k;store.set('cfg',cfg);m.className='';m.textContent='Connecting…';
  const er=await sync();m.className=er?'err':'';m.textContent=er||`Connected, ${rows.length} Pokémon loaded.`};
function boxSettings(){
  cfg.gaps=[0,1].map(i=>$('g'+i).checked);store.set('cfg',cfg);draw()}
['g0','g1'].forEach(i=>$(i).onchange=boxSettings);
$('dl').onclick=async()=>{
  if(!('caches'in window))return $('dlmsg').textContent='Not available in this browser.';
  if(!rows.length)return $('dlmsg').textContent='Connect the sheet first.';
  $('dl').disabled=true;const c=await caches.open('sprites'),todo=[...new Set(rows.flatMap(r=>[spriteFor(r,0),spriteFor(r,1)]).filter(Boolean))],all=todo.length;let ok=0,bad=0;
  const work=async()=>{while(todo.length){const u=todo.pop();try{if(!await c.match(u)){const r=await fetch(u);if(!r.ok)throw 0;await c.put(u,r)}ok++}catch(e){bad++}$('dlmsg').textContent=`${ok} of ${all}`}};
  await Promise.all(Array.from({length:6},work));$('dl').disabled=false;$('dlmsg').textContent=bad?`${ok} saved, ${bad} failed. Try again later.`:`All ${ok} saved`};
let was=perView();addEventListener('resize',()=>{if(perView()!==was){was=perView();draw()}});
addEventListener('online',sync);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-store.get('at',0)>60000)sync()});

/* ---------- start ---------- */
const opt=(id,l)=>$(id).replaceChildren(...l.map(([v,t])=>el('option',{value:v},t)));
opt('fs',[['','Any status'],['nothome','Not in HOME'],['miss','Missing'],['anygo','In GO, any'],['go','In GO, missing in HOME'],['ready','In GO, ready to move'],['susan',"In Susan's GO"],['home','In HOME'],['game','Currently in a game']]);
opt('fg',[['','Any generation'],...[1,2,3,4,5,6,7,8,8.5,9].map(g=>[g,genName(g)])]);
opt('fa',[['','In any dex'],...DEXES.map((d,i)=>[i,d+' dex']),['zabase','Legends: Z-A, no DLC']]);
$('legend').append(...Object.entries(CLS).map(([c,t])=>el('span',{},el('i',{class:'s-'+c}),t)),el('span',{},goMark(),'In HOME, from GO'));
$('url').value=cfg.url;$('key').value=cfg.key;[0,1].forEach(i=>{$('g'+i).checked=cfg.gaps[i]});
const saved=DEMO||store.get('data',null);if(!DEMO){pending=store.get('pending',{});dex=store.get('dex',0)}
if(saved){setRows(saved.rows);server=saved.server}
if(!DEMO&&!cfg.url)view='settings';
draw();
if(!DEMO){if('serviceWorker'in navigator){const sw=navigator.serviceWorker,had=!!sw.controller; // show an update as soon as it is ready
  sw.register('sw.js',{updateViaCache:'none'}).then(g=>document.addEventListener('visibilitychange',()=>{if(!document.hidden)g.update().catch(()=>{})})).catch(()=>{});
  sw.addEventListener('controllerchange',()=>{if(had&&!/INPUT|SELECT/.test(document.activeElement.tagName))location.reload()})}
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();sync()}
