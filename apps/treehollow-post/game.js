// 樹洞郵局試玩: the real printed parts in 3D, the balls running along the channels they were drawn with.
{
const $=id=>document.getElementById(id),T=THREE;T.ColorManagement.legacyMode=false; // hex colours are sRGB
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const R=18.5,PITCH=44,SOFT=11,SEAT=32,FLOOR=24,LOAD=26,NEST=48,BR=6;        // mm, as in the model
const ang=p=>(-90+60*p)*Math.PI/180;
let card=0,free=null,stack=[],pick=-1,tries=0,busy=false,shown=null,solved=new Set(),uid=1,peeked=false;

/* ---------- the way a ball goes ---------- */
const ease=x=>{const m=Math.min(Math.max(x,0),SOFT);return m*m/2+SOFT*Math.max(x-SOFT,0)};
const turned=z=>Math.PI*(ease(z)-ease(z-(PITCH-SOFT)))/(SOFT*(PITCH-SOFT)),MID=R*Math.cos(Math.PI/6);
function inside(k,top,z){ // place in the segment's own axes of the ball that entered door `top`, at height z
  const u=turned(z);
  if(k>4){const way=k==5?-1:1,a=ang(top)+way*(u/3-Math.PI/3),r=R+2*Math.sin(u);return [r*Math.cos(a),r*Math.sin(a)]}
  for(const a of SWAPS[k])if(top==a||top==a+1){const over=top==a+1,m=ang(a)+Math.PI/6;
    const r=over?MID+10*Math.sin(u):MID-6.2*Math.sin(u),t=over?-R/2*Math.cos(u):R/2*(.95*Math.cos(u)+.05*Math.cos(3*u));
    return [r*Math.cos(m)-t*Math.sin(m),r*Math.sin(m)+t*Math.cos(m)]}
  return [R*Math.cos(ang(top)),R*Math.sin(ang(top))];
}
function route(ball){ // points from the disc to the nest, z up
  const n=stack.length,zc=SEAT+PITCH*n,a=ang(ball),pt=[];let p=ball;
  const at=(r,z,b=a)=>pt.push([r*Math.cos(b),r*Math.sin(b),z]);
  at(LOAD,zc+FLOOR+BR);at(LOAD,zc+20);at(LOAD-1.2,zc+16);at(R+2.4,zc+9);at(R+.5,zc+4);
  for(let i=n-1;i>=0;i--){const {k,t}=stack[i],z0=SEAT+PITCH*i,c=Math.cos(t*Math.PI/3),s=Math.sin(t*Math.PI/3),own=(p-t+6)%6;
    for(let z=PITCH;z>0;z-=2){const [x,y]=inside(k,own,z);pt.push([x*c-y*s,x*s+y*c,z0+z])}
    p=through(k,t,p)}
  const b=ang(p);at(R,SEAT,b);at(R,24,b);at(R+.4,LAND+BR+.6,b);for(const [r,z] of FALL)at(r,z+BR,b);
  return {pt,door:p};
}
const LAND=11.6,FALL=[[22,11.06],[26,10.43],[32,8.35],[38,6.17],[43,4.54],[48,3.2]]; // floor of the root, measured on the part
function timing(pt){ // slide down with rolling inertia and a little drag
  const s=[0],t=[0];let v=60;
  for(let i=1;i<pt.length;i++){const d=Math.hypot(pt[i][0]-pt[i-1][0],pt[i][1]-pt[i-1][1],pt[i][2]-pt[i-1][2]),sin=(pt[i-1][2]-pt[i][2])/Math.max(d,1e-6);
    v=Math.max(70,v+(9810*5/7*sin*.62-v*4.2)*(d/Math.max(v,70)));v=Math.min(v,900);s.push(s[i-1]+d);t.push(t[i-1]+d/v)}
  return {t,end:t[t.length-1]};
}

/* ---------- scene ---------- */
const canvas=$('view'),stage=canvas.parentElement,gl=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'low-power'});
gl.outputEncoding=T.sRGBEncoding;gl.shadowMap.enabled=true;gl.shadowMap.type=T.PCFSoftShadowMap;gl.toneMapping=T.ACESFilmicToneMapping;gl.toneMappingExposure=.96;
const scene=new T.Scene(),cam=new T.PerspectiveCamera(28,1,50,4000),world=new T.Group();world.rotation.x=-Math.PI/2;scene.add(world); // z up inside
const sky=new T.HemisphereLight('#fbffe9','#64835a',.92);scene.add(sky);
const sun=new T.DirectionalLight('#fff3d2',1.8);sun.position.set(190,420,260);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.radius=5;sun.shadow.bias=-.0006;sun.shadow.normalBias=.5;
Object.assign(sun.shadow.camera,{left:-190,right:190,top:330,bottom:-130,near:100,far:1000});scene.add(sun);
const rim=new T.DirectionalLight('#cfe8ff',.9);rim.position.set(-260,180,-240);scene.add(rim);
{ // moss under the tower
  const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d'),q=g.createRadialGradient(256,256,30,256,256,254);
  q.addColorStop(0,'#86a765');q.addColorStop(.62,'#6f9457');q.addColorStop(.86,'rgba(92,130,80,.75)');q.addColorStop(1,'rgba(80,115,75,0)');g.fillStyle=q;g.fillRect(0,0,512,512);
  let s=7;const rnd=()=>(s=s*16807%2147483647)/2147483647;for(let i=0;i<1500;i++){const a=rnd()*6.283,r=Math.sqrt(rnd())*225;g.fillStyle=['rgba(160,190,110,.35)','rgba(60,95,55,.28)','rgba(200,210,140,.28)'][i%3];g.beginPath();g.ellipse(256+r*Math.cos(a),256+r*Math.sin(a),1+rnd()*2.6,1+rnd()*2.2,a,0,7);g.fill()}
  const tex=new T.CanvasTexture(c);tex.encoding=T.sRGBEncoding;const m=new T.Mesh(new T.CircleGeometry(230,64),new T.MeshStandardMaterial({map:tex,transparent:true,roughness:1}));m.position.z=-.2;m.receiveShadow=true;world.add(m);
  const mat=c=>new T.MeshStandardMaterial({color:c,roughness:.8}),cap=mat('#c9503f'),stem=mat('#efe6d2'),stone=mat('#8d968c');
  for(const [x,y,h] of [[-98,34,20],[-112,20,13],[104,46,17]]){const g=new T.Group(),st=new T.Mesh(new T.CylinderGeometry(h*.16,h*.24,h,12),stem),cp=new T.Mesh(new T.SphereGeometry(h*.52,20,10,0,7,0,1.6),cap);st.position.y=h/2;cp.position.y=h*.86;g.add(st,cp);g.rotation.x=Math.PI/2;g.position.set(x,y,0);world.add(g)}
  for(const [x,y,r] of [[92,-52,9],[106,-40,6],[-88,-58,7.5]]){const m=new T.Mesh(new T.IcosahedronGeometry(r,1),stone);m.scale.z=.6;m.position.set(x,y,r*.35);world.add(m)}
  world.traverse(o=>{if(o.isMesh&&o.geometry.type!='CircleGeometry')o.castShadow=o.receiveShadow=true});
}
const geo={},tint={},thumb={};let roots,crown,dial;const balls=BALL.map(c=>{const m=new T.Mesh(new T.SphereGeometry(BR,28,20),new T.MeshStandardMaterial({color:c,roughness:.28}));m.castShadow=true;m.visible=false;world.add(m);return m});
function unpack(p,scale){ // 16-bit points to a creased, smooth-shaded mesh
  const raw=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer,P=new Int16Array(raw(p.p)),I=new Uint16Array(raw(p.i)),n=I.length/3,F=new Float32Array(n*3),near=Array.from({length:P.length/3},()=>[]);
  for(let f=0;f<n;f++){const [a,b,c]=[I[3*f]*3,I[3*f+1]*3,I[3*f+2]*3],u=[0,1,2].map(i=>P[b+i]-P[a+i]),v=[0,1,2].map(i=>P[c+i]-P[a+i]);
    F[3*f]=u[1]*v[2]-u[2]*v[1];F[3*f+1]=u[2]*v[0]-u[0]*v[2];F[3*f+2]=u[0]*v[1]-u[1]*v[0];for(let i=0;i<3;i++)near[I[3*f+i]].push(f)}
  const pos=new Float32Array(n*9),nor=new Float32Array(n*9);
  for(let f=0;f<n;f++){const fl=Math.hypot(F[3*f],F[3*f+1],F[3*f+2])||1;for(let i=0;i<3;i++){const vi=I[3*f+i];let x=0,y=0,z=0;
    for(const g of near[vi]){const d=(F[3*f]*F[3*g]+F[3*f+1]*F[3*g+1]+F[3*f+2]*F[3*g+2]),gl=Math.hypot(F[3*g],F[3*g+1],F[3*g+2])||1;if(d>.76*fl*gl){x+=F[3*g];y+=F[3*g+1];z+=F[3*g+2]}}
    const l=Math.hypot(x,y,z)||1,o=9*f+3*i;nor[o]=x/l;nor[o+1]=y/l;nor[o+2]=z/l;for(let j=0;j<3;j++)pos[o+j]=P[3*vi+j]/scale}}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('normal',new T.BufferAttribute(nor,3));return g;
}
const mesh=(name,color)=>{const m=new T.Mesh(geo[name],new T.MeshStandardMaterial({color:color||tint[name],roughness:.62}));m.castShadow=m.receiveShadow=true;return m};

/* ---------- moving things ---------- */
const tweens=new Set();let need=true;const wake=()=>{need=true};
function go(ms,fn){return new Promise(ok=>{if(calm||ms<=0){fn(1);wake();return ok()}const t0=performance.now(),w={f(now){const u=Math.min(1,(now-t0)/ms);fn(u);if(u==1){tweens.delete(w);ok()}}};tweens.add(w);wake()})}
const smooth=u=>u*u*(3-2*u),view={yaw:.42,pitch:.2,wantYaw:.42,wantPitch:.2,h:200,wantH:200,look:.5,wantLook:.5};
const topZ=()=>SEAT+PITCH*stack.length;
function place(){ stack.forEach((s,i)=>{s.z=SEAT+PITCH*i}); view.wantH=topZ()+58 }
async function settle(ms=260){ // everything glides to where it belongs
  place();const from=stack.map(s=>[s.m.position.z,s.m.rotation.z]),zc=crown.position.z,to=topZ();
  await go(ms,u=>{u=smooth(u);stack.forEach((s,i)=>{const a=from[i];s.m.position.z=a[0]+(s.z-a[0])*u;s.m.rotation.z=a[1]+(s.turnTo-a[1])*u});top(zc+(to-zc)*u)});
}
const held=Math.PI/6;let dialAt=held;
function top(z){crown.position.z=z;dial.position.z=z+FLOOR;dial.rotation.z=dialAt;if(!shown)balls.forEach((b,i)=>{b.visible=true;b.position.set(LOAD*Math.cos(ang(i)+dialAt),LOAD*Math.sin(ang(i)+dialAt),z+FLOOR+BR-.7)})}
function reload(){ if(!shown)return;shown=null;dialAt=held;top(crown.position.z);draw() }

/* ---------- sound: a small wooden tock at each joint ---------- */
let audio=null,loud=true;
function tock(v=1,f=1500){ if(!audio||!loud)return;const n=audio.sampleRate*.05,b=audio.createBuffer(1,n,audio.sampleRate),d=b.getChannelData(0);for(let i=0;i<n;i++)d[i]=(Math.random()*2-1)*Math.exp(-i/n*9);
  const s=audio.createBufferSource(),q=audio.createBiquadFilter(),g=audio.createGain();q.type='bandpass';q.frequency.value=f*(.85+Math.random()*.3);q.Q.value=5;g.gain.value=.5*v;s.buffer=b;s.connect(q).connect(g).connect(audio.destination);s.start() }

async function send(){
  if(busy)return; const c=now(); if(!c.free&&stack.length<c.use.length){say(`還有 ${c.use.length-stack.length} 節沒疊上去，要全部用到。`,'bad');return}
  try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();audio.resume()}catch{}
  reload();busy=true;pick=-1;glow();tries++;draw();say('信件出發了');
  const runs=[0,1,2,3,4,5].map(i=>{const r=route(i),w=timing(r.pt);return {...r,...w,lag:i*.02+((i*37)%11)*.004,seg:-1}}),slow=2.1,dur=Math.max(...runs.map(r=>r.end+r.lag))*slow*1000,z=crown.position.z;
  view.wantLook=.62;await go(260,u=>{dialAt=held*(1-smooth(u));top(z)});shown='falling';view.wantLook=.2;view.wantPitch=Math.max(view.wantPitch,.74);
  await go(dur,u=>{const t=u*dur/1000/slow;runs.forEach((r,i)=>{const x=t-r.lag;let j=1;while(j<r.t.length-1&&r.t[j]<x)j++;const f=Math.min(1,Math.max(0,(x-r.t[j-1])/(r.t[j]-r.t[j-1]||1))),a=r.pt[j-1],b=r.pt[j];
    balls[i].position.set(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f);const s=Math.floor((balls[i].position.z-SEAT)/PITCH);if(s!=r.seg){if(r.seg!=-1)tock(.5);r.seg=s;if(s<0)tock(.8,900)}})});
  await go(420,u=>runs.forEach((r,i)=>{const a=ang(r.door),d=NEST+3.4*Math.exp(-4*u)*Math.sin(15*u);balls[i].position.set(d*Math.cos(a),d*Math.sin(a),FALL[5][1]+BR+Math.abs(d-NEST)*.2)}));
  shown=runs.map(r=>r.door);busy=false;const wrong=shown.filter((d,i)=>d!=c.target[i]).length;
  if(!wrong&&peeked)say('全部送達。這座是照解答疊的，清空後自己再試一次？','good');else if(!wrong){ if(!free){solved.add(card);keep()} say(`全部送達！用了 ${stack.length} 節，第 ${tries} 次投信就成功。`.replace(/第 1 次投信就成功/,'一次就成功').replace(/，第 (\d+) 次投信就成功/,'，投了 $1 次信'),'good');[0,90,180].forEach((d,i)=>setTimeout(()=>tock(.9,1200+i*420),d)) }
  else say(wrong==6?'六封都送錯了。換個順序或轉個方向再試。':`${6-wrong} 封送對，${wrong} 封送錯。`,'bad');
  draw();
}

/* ---------- actions ---------- */
const won=()=>Array.isArray(shown)&&shown.every((d,i)=>d==now().target[i])&&(now().free||stack.length==now().use.length);
const now=()=>free?{chapter:0,title:'隨機投遞單',hint:`樹幹節自己挑。最少 ${free.min} 節就能送完。`,use:STOCK,target:free.target,free:1,odds:'720 種投遞單中的一種'}:(d=>({chapter:d[0],title:d[1],hint:d[2],use:d[7]?STOCK:d[3],target:[...d[4]].map(Number),free:d[7],odds:d[7]?'最少 5 節':d[5]==1?'怎麼轉都對':d[5]==d[6]?'怎麼疊都對':`${d[5]} 種疊法，${d[6]<3?'只有 ':''}${d[6]} 種對`}))(DECK[card]);
const left=()=>{const l=now().use.slice();for(const s of stack)l.splice(l.indexOf(s.k),1);return l};
function add(k,t=0){const s={k,t,id:uid++,turnTo:t*Math.PI/3,m:mesh('trunk'+k)};s.m.position.z=topZ()+130;s.m.rotation.z=s.turnTo;s.m.userData.s=s;world.add(s.m);stack.push(s);return s}
async function put(k){ if(busy||stack.length>=7)return;busy=true;reload();const s=add(k);pick=stack.length-1;place();s.m.position.z=topZ()+70;glow();draw();const z=crown.position.z,to=topZ();
  if(z<to+60)await go(200,u=>top(z+(to+88-z)*smooth(u)));const zs=s.m.position.z=to+30;await go(230,u=>{s.m.position.z=zs+(s.z-zs)*smooth(u);top(to+88-(20)*smooth(u))});tock(.8,800);busy=false;await settle(200);tock(.6,1000);save() }
async function spin(i,d){ if(busy)return;busy=true;reload();const s=stack[i],a=s.turnTo;s.t=(s.t+d+6)%6;s.turnTo=a+d*Math.PI/3;pick=i;glow();draw();
  const up=stack.slice(i),z0=up.map(q=>q.m.position.z),zc=topZ();await go(130,u=>{up.forEach((q,j)=>q.m.position.z=z0[j]+7*smooth(u));top(zc+7*smooth(u))});
  await go(190,u=>s.m.rotation.z=a+(s.turnTo-a)*smooth(u));await go(120,u=>{up.forEach((q,j)=>q.m.position.z=z0[j]+7*(1-smooth(u)));top(zc+7*(1-smooth(u)))});tock(.5,1000);busy=false;save() }
async function move(i,d){const j=i+d;if(busy||j<0||j>=stack.length)return;busy=true;reload();[stack[i],stack[j]]=[stack[j],stack[i]];pick=j;glow();draw();
  const s=stack[j],r=s.m.position.x;await go(150,u=>s.m.position.x=80*smooth(u));await settle(240);await go(150,u=>s.m.position.x=80*(1-smooth(u)));tock(.7,850);busy=false;save()}
async function take(i){ if(busy)return;busy=true;reload();const [s]=stack.splice(i,1);pick=-1;glow();draw();await go(170,u=>{s.m.position.x=150*smooth(u);s.m.scale.setScalar(1-.6*u)});world.remove(s.m);await settle(230);tock(.6,850);busy=false;save()}
function empty(){peeked=false;for(const s of stack)world.remove(s.m);stack=[];pick=-1;shown=null;dialAt=held;tries=0}
function open(n){ if(busy)return;free=null;card=(n+DECK.length)%DECK.length;empty();place();top(topZ());view.wantLook=.5;view.wantPitch=.2;say(now().use.length>1?'點樹幹節疊上去，再轉方向、換順序。':'點樹幹節疊上去，再轉方向。');draw();save() }
function random(){ if(busy)return;const p=[0,1,2,3,4,5];let min=0;while(min<2){for(let i=5;i>0;i--){const j=Math.random()*(i+1)|0;[p[i],p[j]]=[p[j],p[i]]}min=search(p,null).length}free={target:p,min};empty();place();top(topZ());say('六封信要去這些樹洞。用越少節越好。');draw();save()}
async function solve(){ if(busy)return;const c=now(),a=search(c.target,c.free?null:c.use);empty();peeked=true;a.forEach(s=>add(s.k,s.t));place();stack.forEach(s=>{s.m.position.z=s.z+40});top(topZ()+46);say('這是其中一種解。按投信看看。');draw();await settle(420);tock(.8,850);save()}
function say(t,k=''){const e=$('say');e.textContent=t;e.className=k}
function glow(){stack.forEach((s,i)=>{s.m.material.emissive.set(i==pick?'#6b5410':'#000');});wake()}

/* ---------- the slip, the tray and the list ---------- */
const PIP={1:[[0,0]],2:[[-1,1],[1,-1]],3:[[-1,1],[0,0],[1,-1]],4:[[-1,-1],[1,-1],[-1,1],[1,1]],5:[[-1,-1],[1,-1],[-1,1],[1,1],[0,0]],6:[[-1,-1],[1,-1],[-1,0],[1,0],[-1,1],[1,1]]};
const chip=k=>`<svg class="chip" viewBox="-4.2 -3.6 8.4 7.2" aria-hidden="true"><rect x="-4.2" y="-3.6" width="8.4" height="7.2" rx="1.5" fill="${SEG[k][1]}"/>${PIP[k].map(([x,y])=>`<circle cx="${x*1.97}" cy="${y*1.94}" r=".74" fill="#fff"/>`).join('')}</svg>`;
const ICON=['<path d="M12 2.2c.7 0 1.200.5 1.200 1.200v1.300c4 .4 6.800 2.400 6.800 5H4c0-2.600 2.800-4.600 6.800-5V3.400c0-.7.5-1.200 1.200-1.200z"/><path d="M5.200 11h13.600c0 5-3.200 8.300-6.800 11-3.600-2.700-6.800-6-6.800-11z"/>','<path d="M12 1.500C18 6 20 11 17.500 15.500c-1.200 2.200-2.900 3.300-4.600 3.800V23h-1.800v-3.700c-1.700-.5-3.400-1.600-4.600-3.800C4 11 6 6 12 1.500z"/><path d="M12 7v11M12 11.500l3.200-2.600M12 14.500l3.600-2.700M12 11.500L8.800 8.900M12 14.500l-3.600-2.700" stroke="#fff" stroke-width="1.100" fill="none"/>','<path d="M12 2.500c6 0 10 4 10 8.500 0 1.300-1 2-2.500 2h-15C3 13 2 12.300 2 11c0-4.500 4-8.500 10-8.500z"/><path d="M8.800 14.500h6.400c-.3 2 .3 3.700 1 5.300.5 1.200-.2 2.200-1.500 2.200H9.300c-1.300 0-2-1-1.500-2.200.7-1.600 1.300-3.300 1-5.300z"/><g fill="#fff"><circle cx="8" cy="8.300" r="1.500"/><circle cx="13" cy="6.300" r="1.300"/><circle cx="16.800" cy="9.300" r="1.300"/></g>','<path d="M15.500 2.300A10 10 0 1 0 21.600 17 8.600 8.600 0 0 1 15.500 2.300z"/>','<ellipse cx="12" cy="16.300" rx="5.600" ry="4.700"/><ellipse cx="4.700" cy="11" rx="2.200" ry="2.900"/><ellipse cx="9.200" cy="6.300" rx="2.200" ry="3"/><ellipse cx="14.800" cy="6.300" rx="2.200" ry="3"/><ellipse cx="19.300" cy="11" rx="2.200" ry="2.900"/>','<ellipse cx="8.300" cy="6.200" rx="2.300" ry="5.200" transform="rotate(-9 8.300 6.200)"/><ellipse cx="15.700" cy="6.200" rx="2.300" ry="5.200" transform="rotate(9 15.700 6.200)"/><ellipse cx="12" cy="15.600" rx="7" ry="6.400"/><g fill="#fff"><circle cx="9.400" cy="14.500" r=".95"/><circle cx="14.600" cy="14.500" r=".95"/></g>'];
const xy=(p,r)=>[r*Math.cos(ang(p)),-r*Math.sin(ang(p))].map(v=>+v.toFixed(2));
function plan(c){ const at=[];c.target.forEach((d,b)=>at[d]=b);const got=[];if(Array.isArray(shown))shown.forEach((d,b)=>got[d]=b);
  return `<g stroke="#ead9c6" stroke-width="14.500" stroke-linecap="round">${at.map((_,k)=>`<path d="M0 0L${xy(k,16.600)}"/>`).join('')}</g><circle r="7.600" fill="#fff" opacity=".7"/><path d="M0-3.600l1.050 2.200 2.400.3-1.750 1.700.4 2.400L0 1.850l-2.100 1.150.4-2.400L-3.450-1.100l2.400-.3z" fill="#96693f"/>`+
  at.map((b,k)=>{const [x,y]=xy(k,16.600),[u,v]=xy(k,25.400),g=got[k],ok=g===b;return `<circle cx="${x}" cy="${y}" r="6.500" fill="#fff"/><circle cx="${x}" cy="${y}" r="5.200" fill="${BALL[b]}"/><text x="${x}" y="${y+2.100}" fill="${b==2?'#3a2c05':'#fff'}">${b+1}</text><svg x="${u-2.700}" y="${v-2.700}" width="5.400" height="5.400" viewBox="0 0 24 24" fill="#2a352c">${ICON[k]}</svg>`+
    (g===undefined?'':ok?`<g transform="translate(${x+4.300} ${y+4.300})"><circle r="2.900" fill="#3f7a2c" stroke="#fff" stroke-width=".7"/><path d="M-1.300.1l.95 1L1.350-1" stroke="#fff" stroke-width=".8" fill="none"/></g>`:`<g transform="translate(${x+4.300} ${y+4.300})"><circle r="3.200" fill="${BALL[g]}" stroke="#fff" stroke-width=".8"/><path d="M-1.300-1.300l2.600 2.600M1.300-1.300l-2.600 2.600" stroke="#fff" stroke-width=".9"/></g>`)}).join('') }
const ic=p=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`,I={l:ic('<path d="M4 9a8.500 8.500 0 1 1-.5 6M4 4v5h5"/>'),r:ic('<path d="M20 9a8.500 8.500 0 1 0 .5 6M20 4v5h-5"/>'),u:ic('<path d="M12 19V5M6 11l6-6 6 6"/>'),d:ic('<path d="M12 5v14M6 13l6 6 6-6"/>'),x:ic('<path d="M6 6l12 12M18 6L6 18"/>')};
function draw(){ const c=now();$('slip').style.setProperty('--c',free?'#2f5a45':CH[c.chapter][1]);
  $('title').innerHTML=`${free?'':card+1+'　'}${c.title}<small>${free?'自由出題':CH[c.chapter][0]+(solved.has(card)?'，已送達':'')}</small>`;$('hint').textContent=c.hint;$('odds').textContent=c.odds;$('plan').innerHTML=plan(c);
  $('plan').setAttribute('aria-label',c.target.map((d,b)=>BNAME[b]+'到'+DOOR[d]).join('，'));
  const l=left(),u=[...new Set(l)];$('tray').innerHTML=u.length?u.map(k=>`<button data-add="${k}" ${stack.length>6?'disabled':''} aria-label="疊上${SEG[k][0]}"><img src="${thumb[k]||''}" alt="">${SEG[k][0]}${l.filter(x=>x==k).length>1?' ×2':''}</button>`).join(''):`<p class="empty" style="flex:1">樹幹節都疊上去了。點一節來轉方向或換順序。</p>`;
  $('stack').innerHTML=stack.map((s,i)=>`<li class="${i==pick?'on':''}"><button class="who" data-pick="${i}" aria-expanded="${i==pick}">${chip(s.k)}<span>${SEG[s.k][0]}</span><small>${s.k>4?'朝哪邊都一樣':'凸點朝'+DOOR[s.t]}</small></button>${i==pick?`<div class="do"><button data-spin="${i},-1" aria-label="往左轉一格">${I.l}</button><button data-spin="${i},1" aria-label="往右轉一格">${I.r}</button><button data-move="${i},1" ${i==stack.length-1?'disabled':''} aria-label="往上移">${I.u}</button><button data-move="${i},-1" ${i?'':'disabled'} aria-label="往下移">${I.d}</button><button data-take="${i}" aria-label="拿掉">${I.x}</button></div>`:''}</li>`).reverse().join('');
  $('send').textContent=won()?(free?'再出一題':'下一張'):Array.isArray(shown)?'再投一次':'投信';wake() }
function menu(){ $('cards').innerHTML=CH.map((h,n)=>n?`<h3>${h[0]}</h3><div class="grid" style="--c:${h[1]}">${DECK.map((d,i)=>d[0]==n?`<button data-card="${i}" class="${solved.has(i)?'ok ':''}${!free&&i==card?'now':''}" aria-label="第 ${i+1} 張，${d[1]}${solved.has(i)?'，已送達':''}">${i+1}</button>`:'').join('')}</div>`:'').join('')+'<button data-close style="width:100%;background:var(--moss)">關閉</button>';$('cards').showModal() }

/* ---------- remember ---------- */
const keep=()=>{try{localStorage.setItem('treehollow',JSON.stringify({solved:[...solved],card}))}catch{}};
const save=()=>{keep();window.claude?.hot?.snapshot?.(()=>({card,free,tries,stack:stack.map(s=>[s.k,s.t])}))};

/* ---------- input ---------- */
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
  if(d.add)put(+d.add);else if(d.spin)spin(...d.spin.split(',').map(Number));else if(d.move)move(...d.move.split(',').map(Number));else if(d.take)take(+d.take);else if(d.pick){pick=pick==+d.pick?-1:+d.pick;glow();draw()}
  else if(d.card){$('cards').close();open(+d.card)}else if('close' in d)$('cards').close();
  else ({prev:()=>open(card-1),next:()=>open(card+1),send:()=>won()?(free?random():open(card+1)):send(),list:menu,rand:random,solve,clear:()=>{if(!busy){empty();place();top(topZ());say('清空了，重新疊一座。');draw();save()}},ghost:()=>{const g=b.getAttribute('aria-pressed')!='true';b.setAttribute('aria-pressed',g);ghost=g;look()},sound:()=>{loud=!loud;b.setAttribute('aria-pressed',loud)}})[b.id]?.() });
let ghost=false;function look(){for(const m of [...stack.map(s=>s.m),crown,roots]){m.material.transparent=ghost;m.material.opacity=ghost?.38:1;m.material.depthWrite=!ghost}wake()}
{ let d=null;canvas.addEventListener('pointerdown',e=>{d={x:e.clientX,y:e.clientY,yaw:view.wantYaw,p:view.wantPitch,far:0};canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing'});
  canvas.addEventListener('pointermove',e=>{if(!d)return;const dx=e.clientX-d.x,dy=e.clientY-d.y;d.far=Math.max(d.far,Math.hypot(dx,dy));view.wantYaw=d.yaw-dx*.0095;if(e.pointerType=='mouse')view.wantPitch=Math.min(1.35,Math.max(.02,d.p+dy*.006));wake()});
  const up=e=>{if(d&&d.far<6&&e.type=='pointerup')tap(e);d=null;canvas.style.cursor=''};canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);
  canvas.addEventListener('keydown',e=>{const k={ArrowLeft:[-.2,0],ArrowRight:[.2,0],ArrowUp:[0,.12],ArrowDown:[0,-.12]}[e.key];if(k){view.wantYaw+=k[0];view.wantPitch=Math.min(1.35,Math.max(.02,view.wantPitch+k[1]));wake();e.preventDefault()}});
  const ray=new T.Raycaster();function tap(e){const b=canvas.getBoundingClientRect();ray.setFromCamera(new T.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),cam);const h=ray.intersectObjects([...stack.map(s=>s.m),crown,dial],false)[0];if(!h)return;if(h.object==dial||h.object==crown)return send();const i=stack.indexOf(h.object.userData.s);pick=pick==i?-1:i;glow();draw()} }

/* ---------- frame ---------- */
let W=0,H=0;const sizer=new ResizeObserver(()=>{const w=stage.clientWidth,h=stage.clientHeight;if(w==W&&h==H)return;W=w;H=h;gl.setPixelRatio(Math.min(devicePixelRatio||1,2));gl.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();wake()});sizer.observe(stage);
function frame(now){ requestAnimationFrame(frame);for(const w of [...tweens])w.f(now);
  let mv=0;for(const [a,b] of [['yaw','wantYaw'],['pitch','wantPitch'],['h','wantH'],['look','wantLook']]){const d=view[b]-view[a];if(Math.abs(d)>1e-3){view[a]+=calm?d:d*.13;mv=1}}
  if(!need&&!mv&&!tweens.size)return;need=false;if(!W)return;
  const f=Math.tan(14*Math.PI/180),tall=view.h*Math.cos(view.pitch)+130*Math.sin(view.pitch),dist=Math.max((tall/2+22)/f,(82)/(f*cam.aspect))+60,cy=view.h*(.5+(.36-.5)*Math.max(0,Math.min(1,(.5-view.look)/.3))*.6);
  cam.position.set(dist*Math.sin(view.yaw)*Math.cos(view.pitch),cy+dist*Math.sin(view.pitch),dist*Math.cos(view.yaw)*Math.cos(view.pitch));cam.lookAt(0,cy-4,0);gl.render(scene,cam) }

/* ---------- start ---------- */
async function parts(){ const r=await fetch('parts.json'),n=1012000,rd=r.body.getReader(),buf=[];let got=0;for(;;){const {done,value}=await rd.read();if(done)break;buf.push(value);got+=value.length;$('wait').style.setProperty('--p',Math.min(96,got/n*96)+'%')}
  return JSON.parse(await new Blob(buf).text()) }
(async()=>{
  try{solved=new Set(JSON.parse(localStorage.getItem('treehollow')||'{}').solved||[])}catch{}
  const d=await parts();for(const [n,p] of Object.entries(d.parts)){geo[n]=unpack(p,d.scale);tint[n]=p.color}
  { // small pictures of the segments for the tray
    const s=new T.Scene();s.add(new T.HemisphereLight('#fff','#8a9a86',1));const l=new T.DirectionalLight('#fff',1.5);l.position.set(60,-120,150);s.add(l);const c=new T.PerspectiveCamera(24,1,10,900);c.up.set(0,0,1);c.position.set(75,-165,95);c.lookAt(0,0,23);
    const g=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});g.setSize(144,144);g.outputEncoding=T.sRGBEncoding;for(let k=1;k<7;k++){const m=new T.Mesh(geo['trunk'+k],new T.MeshStandardMaterial({color:tint['trunk'+k],roughness:.62}));s.add(m);g.render(s,c);thumb[k]=g.domElement.toDataURL();s.remove(m)}g.dispose();g.forceContextLoss?.() }
  roots=mesh('roots');crown=mesh('crown');dial=mesh('dial');world.add(roots,crown,dial);
  const start=s=>{ if(s&&s.stack){card=s.card|0;free=s.free||null;tries=s.tries|0;s.stack.forEach(([k,t])=>add(k,t));place();stack.forEach(q=>q.m.position.z=q.z);top(topZ());say('');draw()} else { open(0); add(1); place(); stack[0].m.position.z=stack[0].z; top(topZ()); pick=0; glow(); say('把單結轉到對的方向，讓黃和綠互換，再按投信。'); draw(); } view.h=view.wantH;$('wait').remove();requestAnimationFrame(frame);window.ready=true };
  const h=window.claude?.hot;h?.ready?h.ready(start):start(h?.data);
})().catch(e=>{$('wait').textContent='零件沒有載入成功，請重新整理頁面。';console.error(e)});
window.game={open,put,spin,send,solve,random,state:()=>({card,free,stack:stack.map(s=>[s.k,s.t]),shown,busy}),view,wake};
}
