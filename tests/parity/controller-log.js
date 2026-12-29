globalThis.window=globalThis;require('../../web/flight-core.js');require('../../web/controller.js');require('../../web/traffic.js');const fs=require('fs'),D=TRAFFIC,FT=30.48,RT={A:['NATOR','JIMMI','STEPP'],B:['JIMMI','STEPP'],C:['STEPP']};let out=[],n=0;
let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
for(const set of 'ABC')for(const pilot of ['good','lapse','deaf','wrong','unable','asks','random']){const s=D.start,o=new Core.Aircraft({...s,cas:285}),ex=set==='A'?380:360,c=new Controller(D.own,RT[set].map(q=>({x:D.fixes[q][0],y:D.fixes[q][1]})),ex,{heading:s.hdg,level:s.fl,speed:285});
out.push(['N',ex,s.hdg,s.fl,285,...RT[set].flatMap(q=>D.fixes[q])].join(' '));let todo=[],pv=o.cas,k=0,un=0;
for(let i=0;i<420*60;i++){const t=i/60;if(i%60===0){const kk=t/D.step,L=Object.entries(D.sets[set].traffic).map(([cs,a])=>{const m=Math.min(Math.floor(kk),a.p.length-2),f=kk-m,p=a.p[m],q=a.p[m+1];return{cs,x:p[0]+(q[0]-p[0])*f,y:p[1]+(q[1]-p[1])*f,fl:p[2]+(q[2]-p[2])*f,vx:(q[0]-p[0])/6,vy:(q[1]-p[1])/6,vfl:(q[2]-p[2])/6}});
 if(pilot==='asks'&&(t===100||t===200)){c.request(t===100?1:-1);out.push('R '+(t===100?1:-1))}
 const S={x:o.x,y:o.y,fl:o.fl,hdg:o.heading,cas:o.cas,mach:o.mach,v:o.v,vfl:o.vs/FT,acc:o.cas-pv};pv=o.cas;const mv=pilot==='deaf'||pilot==='random';out.push(['S',t,mv?1:0,S.x,S.y,S.fl,S.hdg,S.cas,S.mach,S.v,S.vfl,S.acc,...L.flatMap(a=>[a.cs,a.x,a.y,a.fl,a.vx,a.vy,a.vfl])].join(' '));
 const r=c.step(t,S,L,mv);out.push('O '+(r?[r.cs,r.kind,r.value,r.reason,r.text].join('|'):'-'));if(r){n++;k++;if(pilot==='unable'&&un++<2)todo.push([t+4,()=>{c.unable();out.push('U')}]);else if(r.cs===D.own&&pilot!=='deaf'&&!(pilot==='lapse'&&k===2)&&!(pilot==='random'&&rnd()<.5))todo.push([t+5,()=>{o.sel[r.kind]=r.value+(pilot==='wrong'&&r.kind==='level'?10:0)}])}}
 todo=todo.filter(q=>q[0]>t||(q[1](),false));o.step(1/60)}}
fs.writeFileSync(__dirname+'/cp.txt',out.join('\n'));console.log('orders',n);
