// Draws every orbital map in both levels and compares what reached the canvas
// with positions computed here, independently of the game's map code: ship,
// player and pulse markers, orbit curves, range rings and the hole outline.
// It also requires one uniform scale, so circles are never stretched.
const assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const engine=process.argv[2]||'chromium',url=process.env.ADS_URL||'http://127.0.0.1:8081/';
const MU=.32,HORIZON=.2944666244105347,PHOTON_SPHERE=.48,RADIUS=118,MIDDLE=173,CENTRES=[140,420],AXES=[[0,2],[1,2]],TAU=2*Math.PI;
const compact=r=>r/(Math.hypot(1,r)+1);
const pixel=(x,panel)=>{const k=1/(Math.hypot(1,...x)+1);return [CENTRES[panel]+x[AXES[panel][0]]*k*RADIUS,MIDDLE-x[AXES[panel][1]]*k*RADIUS]};
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
// Level 1. A geodesic is X(s)=A cos s+B sin s; find the point at a global time
// by bisection on its unwrapped phase rather than the game's closed form.
function geodesicPosition(ship,time){
 const at=s=>ship.A.map((a,i)=>a*Math.cos(s)+ship.B[i]*Math.sin(s)),phase=s=>{const X=at(s);return Math.atan2(X[1],X[0])};
 const wrap=a=>((a%TAU)+TAU)%TAU,start=phase(0),target=wrap(time-start);
 const swept=s=>{let total=0,previous=start;const steps=Math.max(1,Math.ceil(s/.005));for(let j=1;j<=steps;j++){const p=phase(s*j/steps);total+=Math.atan2(Math.sin(p-previous),Math.cos(p-previous));previous=p}return total};
 let low=0,high=TAU;for(let i=0;i<44;i++){const mid=(low+high)/2;if(swept(mid)<target)low=mid;else high=mid}
 return at((low+high)/2).slice(2);
}
// A light ray is a straight line X+λK in the embedding space, and the λ that
// reaches a given global time solves a linear equation. Reflection at the
// boundary sends the line through infinity: there -(X+λK) is the event.
function pulsePosition(beam,time){
 const {X,P}=beam,c=Math.cos(time),s=Math.sin(time),lambda=(X[0]*s-X[1]*c)/(P[1]*c-P[0]*s),sign=Math.sign((X[0]+lambda*P[0])*c+(X[1]+lambda*P[1])*s);
 return X.slice(2).map((x,i)=>sign*(x+lambda*P[i+2]));
}
// Level 2. Circular geodesics, and null rays integrated here in Schwarzschild
// time with u=1/r: du/dt=pG, dp/dt=b²(-u+3μu²/2)G, dφ/dt=bG, G=1+u²-μu³.
const circularPosition=(ship,time)=>{const angle=ship.phase+Math.sqrt(1+MU/(2*ship.r**3))*time;return ship.A.map((a,i)=>ship.r*(a*Math.cos(angle)+ship.B[i]*Math.sin(angle)))};
function photonPosition(start,time){
 let y=[start.u,start.p,0];const slope=y=>{const G=1+y[0]*y[0]-MU*y[0]**3;return [y[1]*G,start.b*start.b*(-y[0]+1.5*MU*y[0]*y[0])*G,start.b*G]};
 const steps=Math.max(1,Math.ceil((time-start.t)/.0005)),h=(time-start.t)/steps,add=(a,b,s)=>a.map((v,i)=>v+s*b[i]);
 for(let j=0;j<steps;j++){const a=slope(y),b=slope(add(y,a,h/2)),c=slope(add(y,b,h/2)),d=slope(add(y,c,h));y=y.map((v,i)=>v+h*(a[i]+2*b[i]+2*c[i]+d[i])/6);if(y[0]<0){y[0]=-y[0];y[1]=-y[1]}if(y[0]>1/HORIZON)return null}
 return start.n.map((n,i)=>(n*Math.cos(y[2])+start.e[i]*Math.sin(y[2]))/y[0]);
}
// Everything the map draws, with the transform in force, for one redraw.
const recorder=`(()=>{const proto=CanvasRenderingContext2D.prototype,log=[],paths=new WeakMap(),shapes=new WeakMap();window.__mapLog=log;window.__mapWatch=null;
 const on=c=>c.canvas===window.__mapWatch,matrix=c=>{const m=c.getTransform();return [m.a,m.b,m.c,m.d,m.e,m.f]},wrap=(name,before)=>{const original=proto[name];proto[name]=function(...args){if(on(this))before.call(this,...args);return original.apply(this,args)}};
 const points=c=>{if(!paths.has(c))paths.set(c,[]);return paths.get(c)};
 wrap('beginPath',function(){paths.set(this,[])});wrap('moveTo',function(x,y){points(this).push([x,y,0])});wrap('lineTo',function(x,y){points(this).push([x,y,1])});
 wrap('arc',function(x,y,r){log.push({kind:'arc',at:[x,y],r,m:matrix(this)})});
 wrap('fillRect',function(x,y,w,h){if(w<=4&&h<=4)log.push({kind:'dot',at:[x+w/2,y+h/2],size:w,style:String(this.fillStyle),m:matrix(this)})});
 wrap('fillText',function(text,x,y){log.push({kind:'text',text:String(text),at:[x,y],m:matrix(this)})});
 wrap('stroke',function(path){const list=path?shapes.get(path):points(this);if(list&&list.length>1)log.push({kind:'line',points:list.map(p=>p.slice()),style:String(this.strokeStyle),width:this.lineWidth,dash:this.getLineDash().length>0,m:matrix(this)})});
 for(const name of ['moveTo','lineTo']){const original=Path2D.prototype[name];Path2D.prototype[name]=function(x,y){if(!shapes.has(this))shapes.set(this,[]);shapes.get(this).push([x,y,name==='lineTo'?1:0]);return original.apply(this,arguments)}}
})();`;
const hooks={
 // Fly on with traffic firing until far more than eight pulses are in flight,
 // three of them the player's own, then freeze for the comparison.
 1:`window.__mapQa={state:()=>({time:player.t,over:gameOver,player:player.X.slice(2),ships:fleet.map((s,i)=>({alive:!Number.isFinite(s.deathTime),orbit:i%7===0||!!s.boundaryOrbit,A:s.A.slice(),B:s.B.slice()})),beams:beams.map(b=>({X:b.X.slice(),P:b.P.slice(),t:b.t,owner:b.owner,end:b.impact?.time??null}))}),
  fly(){setPause(true);$('pauseOverlay').hidden=true;let fired=0;while(player.t<2.6&&!gameOver){if(fired<3&&player.t>.05+.3*fired){beams.push(createLaser(player,[...fleet,centralShip]));rotate(player,.5,.3,0);fired++}advance(player,.004,0,false,(segment,endTime)=>{for(const hit of advanceTraffic(trafficFire,beams,endTime,segment))if(hit.ship.isPlayer){gameOver=true;return {stopAt:hit.time}}return null})}},
  redraw(canvas,how){window.__mapLog.length=0;window.__mapWatch=canvas;if(how==='side')drawMap();else if(how==='expanded')drawExpandedMap();else drawFlightMap();window.__mapWatch=null;return window.__mapLog.slice()}};`,
 2:`window.__mapQa={state:()=>({time:player.t,over:gameOver,player:player.x.slice(),ships:fleet.map((s,i)=>({alive:!Number.isFinite(s.deathTime),orbit:i%7===0||s.r>=10,A:s.A.slice(),B:s.B.slice(),r:s.r,phase:s.phase})),beams:beams.map(b=>({owner:b.owner,start:b.start}))}),
  fly(){setPause(true);$('pauseOverlay').hidden=true;const launch=()=>{const b=beams.at(-1);b.start={u:b.u,p:b.p,b:b.b,n:b.n.slice(),e:b.e.slice(),t:b.t}};let fired=0;
   // The rocket holds station while the clock runs, so pulses keep flying.
   while(player.t<1.5&&!gameOver){if(fired<15&&player.t>=.08*fired){if(fired%5===0){const ray=createPhoton(player);Object.assign(ray,{owner:'player',source:null,immune:true,created:player.t});beams.push(ray);rotate(player,.5,.3,0)}else npcFire(fleet[fired]);launch();fired++}const before=structuredClone(player);player.t+=.004;advanceBeams(before,player)}},
  redraw(canvas){window.__mapLog.length=0;window.__mapWatch=canvas;drawMaps();window.__mapWatch=null;return window.__mapLog.slice()}};`,
};
(async()=>{const browser=await(engine==='webkit'?webkit:chromium).launch(engine==='webkit'?{headless:true}:{headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});try{
 const report=[];
 for(const level of [1,2]){
  const page=await browser.newPage({viewport:{width:1500,height:900},reducedMotion:'reduce'}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(60000);
  await page.addInitScript(recorder);
  await page.route(level===1?'**/game.js?*':'**/black-hole-game.js?*',async route=>{const response=await route.fetch();await route.fulfill({response,body:await response.text()+'\n'+hooks[level]})});
  await page.goto(`${url}?level=${level}&v=38`,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.adsFlight?.getState().renderer.ready);
  await page.locator('#launchButton').click();for(let i=0;i<6;i++)await page.keyboard.press('Enter');
  await page.waitForFunction(()=>!window.adsFlight.getState().storyVisible);await page.keyboard.press('Enter');
  await page.waitForTimeout(400);await page.evaluate(()=>window.__mapQa.fly());
  for(const viewport of [{width:1500,height:900},{width:1920,height:1080},{width:844,height:390},{width:390,height:844}]){
   await page.setViewportSize(viewport);await page.waitForTimeout(250);
   for(const how of ['side','flight','expanded']){
    if(how==='flight')await page.evaluate(()=>{if(document.getElementById('flightMap').hidden)document.getElementById('mapOverlayButton').click()});
    if(how==='expanded'){await page.evaluate(()=>{if(!document.getElementById('flightMap').hidden)document.getElementById('mapOverlayButton').click();document.getElementById('expandMapButton').click()});await page.waitForTimeout(150)}
    const id=how==='side'?'map':how==='flight'?'flightMapCanvas':'expandedMap';
    const {log,state,box,buffer}=await page.evaluate(([id,how])=>{const canvas=document.getElementById(id),log=window.__mapQa.redraw(canvas,how),box=canvas.getBoundingClientRect();return {log,state:window.__mapQa.state(),box:[box.width,box.height],buffer:[canvas.width,canvas.height]}},[id,how]);
    if(how==='expanded')await page.keyboard.press('Escape');
    const label=`level ${level} ${how} ${viewport.width}x${viewport.height}`,title=log.find(m=>m.kind==='text'&&m.text==='X/Z PROJECTED');
    assert.ok(title,`${label}: map drawn`);const base=title.m;
    // One uniform scale, shown at the canvas's own aspect: circles stay round.
    assert.ok(log.every(m=>m.m.every((v,i)=>Math.abs(v-base[i])<1e-9)),`${label}: one transform for the whole map`);
    assert.ok(Math.abs(base[1])<1e-9&&Math.abs(base[2])<1e-9,`${label}: no shear`);
    const stretch=(base[3]*box[1]/buffer[1])/(base[0]*box[0]/buffer[0]);assert.ok(Math.abs(stretch-1)<.01,`${label}: map stretched ${stretch.toFixed(3)}x vertically`);
    const dots=log.filter(m=>m.kind==='dot'),arcs=log.filter(m=>m.kind==='arc'),lines=log.filter(m=>m.kind==='line');let worst=0;
    const nearest=(marks,target)=>marks.reduce((best,m)=>Math.min(best,distance(m.at,target)),Infinity);
    const toLine=(line,target)=>{let best=Infinity;for(let i=1;i<line.points.length;i++){if(!line.points[i][2])continue;const a=line.points[i-1],b=line.points[i],dx=b[0]-a[0],dy=b[1]-a[1],f=Math.max(0,Math.min(1,((target[0]-a[0])*dx+(target[1]-a[1])*dy)/(dx*dx+dy*dy||1)));best=Math.min(best,distance([a[0]+f*dx,a[1]+f*dy],target))}return best};
    const live=state.ships.filter(s=>s.alive),position=(ship,time)=>level===1?geodesicPosition(ship,time):circularPosition(ship,time);
    const shipDots=dots.filter(m=>m.size===4);assert.equal(shipDots.length,2*live.length,`${label}: one marker per live ship in each projection`);
    for(const panel of [0,1]){
     for(const ship of live){const error=nearest(shipDots,pixel(position(ship,state.time),panel));worst=Math.max(worst,error);assert.ok(error<.02,`${label}: ship marker ${error.toFixed(3)} px from its position`)}
     // A drawn orbit must pass through where its ship is, now and later.
     for(const ship of live.filter(s=>s.orbit))for(const later of [0,.9,2.3,4.1]){const target=pixel(position(ship,state.time+later),panel),error=lines.filter(l=>l.points.length>80).reduce((best,l)=>Math.min(best,toLine(l,target)),Infinity);worst=Math.max(worst,error);assert.ok(error<.15,`${label}: ship ${error.toFixed(3)} px off its drawn orbit`)}
     for(const r of [4,9]){const own=nearest(arcs.filter(m=>m.r===r),pixel(state.player,panel));worst=Math.max(worst,own);assert.ok(own<.02,`${label}: player marker ${own.toFixed(3)} px off`)}
     const centred=arcs.filter(m=>distance(m.at,[CENTRES[panel],MIDDLE])<1e-9),ring=r=>centred.reduce((best,m)=>Math.min(best,Math.abs(m.r-r)),Infinity);
     for(const r of [1,3,10,Infinity])assert.ok(ring((r===Infinity?1:compact(r))*RADIUS)<1e-6,`${label}: ${r}L ring radius`);
     if(level===2)for(const r of [HORIZON,PHOTON_SPHERE])assert.ok(ring(compact(r)*RADIUS)<1e-6,`${label}: hole outline radius`);
    }
    // Laser pulses. Every pulse in flight has a dot where its light is, and a
    // tail that ends there and starts where the light was that long ago. Your
    // own pulses and the newest eight have the long tail. A spent pulse lingers
    // briefly, then leaves the map.
    assert.ok(!state.over,`${label}: flight still running`);
    const flying=state.beams.filter(b=>level===2||b.end===null),tails=lines.filter(l=>l.width===1.5&&(level===2||l.points.length>4)),heads=dots.filter(m=>m.size===3);
    assert.ok(flying.length>8&&flying.some(b=>b.owner==='player')&&flying.some(b=>b.owner==='traffic'),`${label}: ${flying.length} pulses in flight`);
    assert.equal(heads.length,2*flying.length,`${label}: one marker per pulse in flight, in each projection`);
    const where=level===1?pulsePosition:(beam,time)=>photonPosition(beam.start,time);let drawn=0;
    state.beams.forEach((beam,index)=>{
     const launched=level===1?beam.t:beam.start.t,end=level===1&&beam.end!==null?beam.end:state.time,span=beam.owner!=='traffic'||index>=state.beams.length-8?Math.PI:.5;
     if(state.time-end>.25)return;drawn++;
     const head=where(beam,end),tail=where(beam,Math.max(launched,end-span));assert.ok(head&&tail,`${label}: pulse traced`);
     for(const panel of [0,1]){
      const at=pixel(head,panel),line=tails.reduce((best,l)=>!best||distance(l.points.at(-1),at)<distance(best.points.at(-1),at)?l:best,null);assert.ok(line,`${label}: pulse tail drawn`);
      const error=distance(line.points.at(-1),at),start=distance(line.points[0],pixel(tail,panel));worst=Math.max(worst,error);
      assert.ok(error<.05,`${label}: ${beam.owner} pulse tail ends ${error.toFixed(3)} px from the light`);
      assert.ok(start<(level===1?.05:3),`${label}: ${beam.owner} pulse tail starts ${start.toFixed(2)} px from where the light was`);
      if(end===state.time){const dot=nearest(heads,at);worst=Math.max(worst,dot);assert.ok(dot<.05,`${label}: ${beam.owner} pulse ${dot.toFixed(3)} px from the light's position`)}
     }
    });
    assert.equal(tails.length,2*drawn,`${label}: no tail left behind by a spent pulse`);const pulses=flying.length;
    report.push({label,ships:live.length,pulses,worst,stretch});
   }
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 const worst=Math.max(...report.map(r=>r.worst));
 console.log(JSON.stringify({pass:true,engine,maps:report.length,ships:report[0].ships,pulses:[Math.min(...report.map(r=>r.pulses)),Math.max(...report.map(r=>r.pulses))],worstMarkerPixels:+worst.toFixed(4),worstStretch:+Math.max(...report.map(r=>Math.abs(r.stretch-1))).toFixed(4),checks:'both levels; sidebar, in-flight and expanded maps; four viewports; ship, player and pulse markers and orbit curves against independently computed positions; range rings; hole outline; uniform scale'}));
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
