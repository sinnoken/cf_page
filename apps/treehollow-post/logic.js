// The puzzle itself. Doors 0..5 run counter-clockwise from above, 0 at the front star. Turns are 60 degree steps.
const BALL=['#d8483e','#ef8a2f','#f0c22e','#4f9d52','#3d7fc6','#8b5cb5'],BNAME=['紅','橙','黃','綠','藍','紫'];
const DOOR=['橡實','葉子','蘑菇','月亮','腳印','兔子'];
const SEG={1:['單結','#c8773f'],2:['鄰結','#7d8f56'],3:['對結','#d9a441'],4:['滿結','#a8503f'],5:['右旋','#5f8a8b'],6:['左旋','#8a6d8f']};
const CH=[0,['學徒郵差','#5f7f40'],['見習郵差','#3f7065'],['老郵差','#875b34'],['郵局局長','#8a4636'],['傳說郵差','#4a3f6b']];
const STOCK=[1,2,2,3,4,5,6];
const SWAPS={1:[0],2:[0,2],3:[0,3],4:[0,2,4]};            // a pair starts at each of these doors
const exitOf=(k,p)=>{ if(k==5)return (p+1)%6; if(k==6)return (p+5)%6; for(const a of SWAPS[k]){if(p==a)return a+1;if(p==a+1)return a} return p };
const through=(k,t,p)=>(exitOf(k,(p-t+6)%6)+t)%6;       // a ball enters door p on top and leaves by this one
const result=stack=>[0,1,2,3,4,5].map(p=>{for(let i=stack.length-1;i>=0;i--)p=through(stack[i].k,stack[i].t,p);return p});
// Search from the top piece down. Returns the shortest stack that reaches the target (or one that uses exactly `must`).
function search(target,must){
  const kinds=[1,2,3,4,5,6],have=must?kinds.map(k=>must.filter(x=>x==k).length):[1,2,1,1,1,1],goal=target.join('');
  let level=new Map([['0,0,0,0,0,0|012345',null]]),seen=[level];
  for(let n=0;n<=(must?must.length:5);n++){
    for(const key of level.keys()) if(key.endsWith('|'+goal)&&(!must||n==must.length)){ const out=[];let k=key,d=n;while(d>0){const f=seen[d].get(k);out.push({k:f[1],t:f[2]});k=f[0];d--} return out } // bottom first
    const next=new Map();
    for(const key of level.keys()){ const [u,p]=key.split('|'),used=u.split(',').map(Number);
      kinds.forEach((k,i)=>{ if(used[i]>=have[i])return; const v=used.slice();v[i]++; const turns=k==3?3:k==4?2:k>4?1:6;
        for(let t=0;t<turns;t++){const q=[...p].map(c=>through(k,t,+c)).join(''),kk=v+'|'+q; if(!next.has(kk))next.set(kk,[key,k,t])} }) }
    seen.push(level=next);
  }
  return null;
}
if(typeof module!=='undefined')module.exports={search,result,through,exitOf,STOCK};
