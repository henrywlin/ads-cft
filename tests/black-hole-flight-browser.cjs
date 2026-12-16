// Level 2's level 1 features, flown in a real browser: the typed briefing and
// Dirac's radio, frame rate and clock rate, ship labels and click-to-target,
// a blast seen only when its light arrives, and the three missions.
const assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const engine=process.argv[2]||'chromium',url=process.env.ADS_URL||'http://127.0.0.1:8081/';
const hooks=`
window.__flightQa={
 typing:()=>({typing:introTyping,revealed:introRevealed,total:introLetters.length}),
 view:()=>({labels:labels.map(l=>({id:l.ship.id,left:l.left,top:l.top,right:l.right,bottom:l.bottom})),directs:renderer.images.filter(i=>i.direct&&i.screen).map(i=>({id:i.ship.id,screen:i.screen})),marker:aimMarker&&{x:aimMarker.x,y:aimMarker.y},aim:aim&&{ship:aim.ship.id,phi:aim.phi,bounces:aim.bounces,direction:aim.direction.slice(),delay:aim.delay},selected:selectedShip?.id??null,bursts:bursts.filter(b=>!b.player).length,radio:[$('diracRadioTitle').textContent,$('diracRadioText').textContent],readout:$('missionProgress').textContent,outfit:$('shipOutfit').hidden?'':$('shipOutfit').textContent,notice:$('notice').textContent,accel}),
 quiet(){for(const s of allShips)s.nextFire=1e9;beams=[];for(const m of blackHoleMissions)program.offered.add(m.id)},
 offer(id){offerMission(id)},
 place(r){const x=[0,0,r],m=movingFrame(x,[0,0,0]);player={x,v:0,t:player.t,tau:player.tau,U:m.U,R:m.E[0],V:m.E[1],F:times(m.E[2],-1)};dirty=true},
 destroy(id){const ship=fleet.find(s=>s.id===id);ship.deathTime=player.t;ship.deathPoint=shipAt(ship,player.t).x;dirty=true;return ship.lightDelay},
 // Run the clock while the rocket holds station, until a condition is met.
 coast(limit,until=()=>false){const end=player.t+limit;while(player.t<end&&!gameOver&&!until()){const before=structuredClone(player);player.t+=.004;advanceBeams(before,player)}dirty=true;return {time:player.t,over:gameOver}},
 einstein:()=>program.mission('einstein-shot').status==='complete',
};`;
(async()=>{const browser=await(engine==='webkit'?webkit:chromium).launch(engine==='webkit'?{headless:true}:{headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});try{
 const p=await browser.newPage({viewport:{width:1400,height:850}}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(60000);
 await p.route('**/black-hole-game.js?*',async route=>{const response=await route.fetch();await route.fulfill({response,body:await response.text()+hooks})});
 const state=()=>p.evaluate(()=>window.adsFlight.getState()),view=()=>p.evaluate(()=>window.__flightQa.view()),missionState=async id=>(await state()).flightProgram.missions.find(m=>m.id===id);
 // A dialog's close event releases every held key; let it run before flying on.
 const settle=async()=>{await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));await p.waitForTimeout(100)},accept=async()=>{await p.locator('#missionAccept').click();await settle();await p.keyboard.press('Enter');await p.locator('#space').focus()};
 await p.goto(url+'?level=2&v=38',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.adsFlight?.getState().renderer.ready);

 // Briefing: four paragraphs that type out. Enter first completes the text,
 // then moves on.
 await p.locator('#launchButton').click();let s=await state();assert.equal(s.storyVisible,true);assert.equal(s.storyParagraphs,4);
 for(let page=1;page<=4;page++){
  await p.waitForFunction(page=>window.adsFlight.getState().storyParagraph===page,page);const typing=await p.evaluate(()=>window.__flightQa.typing());
  assert.ok(typing.typing&&typing.revealed<typing.total,`paragraph ${page} types out`);assert.equal(await p.locator('#introContinue').textContent(),'SHOW TEXT');
  await p.keyboard.press('Enter');const shown=await p.evaluate(()=>window.__flightQa.typing());assert.ok(!shown.typing&&shown.revealed===shown.total);assert.equal((await state()).storyParagraph,page);
  assert.equal(await p.locator('#introContinue').textContent(),page===4?'BEGIN FLIGHT →':'NEXT →');await p.keyboard.press('Enter');
 }
 // Flight opens at rest, already falling, with Dirac on the radio.
 s=await state();assert.equal(s.storyVisible,false);assert.equal(s.radioVisible,true);assert.ok(Math.abs(s.telemetry.r-1.8)<.01&&s.telemetry.beta<.02,'starts at rest at 1.8 L');
 assert.equal((await view()).radio[0],'Free fall');await p.keyboard.press('Enter');assert.equal((await state()).radioVisible,false);
 await p.evaluate(()=>window.__flightQa.quiet());

 // Level 1's pace: 1.5 ship seconds per second at 30 s per L, on a canvas of
 // level 1's software-GL size or larger, with a live frame-rate readout.
 const before=await state(),started=Date.now();await p.waitForTimeout(2000);const after=await state(),rate=(after.properTime-before.properTime)*30/((Date.now()-started)/1000);
 assert.ok(rate>.9&&rate<1.65,`clock runs at ${rate.toFixed(2)}x`);assert.ok(after.renderer.width*after.renderer.height>=40000,`${after.renderer.width}x${after.renderer.height}`);assert.ok(after.fps>8,`${after.fps.toFixed(1)} fps`);assert.ok(after.renderer.frames>before.renderer.frames);
 assert.ok(Math.abs(Number(await p.locator('#fps').textContent())-(await state()).fps)<4,'the FPS readout follows the measured rate');

 // Ship labels, and a click that turns the nose onto that ship's direct image.
 await p.waitForFunction(()=>window.__flightQa.view().labels.length>2);let v=await view();
 const label=v.labels.find(l=>v.directs.some(d=>d.id===l.id));assert.ok(label,'a labelled ship with a direct image');
 const box=await p.locator('#space').boundingBox();await p.mouse.click(box.x+(label.left+label.right)/2,box.y+(label.top+label.bottom)/2);
 await p.waitForFunction(id=>window.adsFlight.getState().selectedImageShip===id,label.id);
 await p.waitForFunction(id=>{const d=window.__flightQa.view().directs.find(d=>d.id===id);return d&&Math.hypot(d.screen[0]-.5,d.screen[1]-.5)<.03},label.id);
 assert.match((await view()).notice,/DIRECT IMAGE/);

 // A destroyed ship stays in view until light from the hit arrives.
 await p.evaluate(()=>window.adsFlight.setPause(true));const delay=await p.evaluate(id=>window.__flightQa.destroy(id),label.id);assert.ok(delay>.05,`light delay ${delay}`);
 await p.evaluate(()=>window.adsFlight.setPause(false));await p.waitForTimeout(400);s=await state();assert.equal(s.removedShips,0,'still visible: its light is on the way');assert.equal((await view()).bursts,0);
 await p.evaluate(wait=>window.__flightQa.coast(wait),delay+.1);await p.waitForFunction(()=>window.adsFlight.getState().removedShips===1);assert.equal((await view()).bursts,1);assert.equal((await state()).selectedImageShip,null);

 // Missions. An offer pauses the flight; accepting brings Dirac's advice.
 await p.evaluate(()=>window.__flightQa.offer('hover'));await p.waitForSelector('#missionOfferDialog[open]');assert.equal(await p.locator('#missionOfferTitle').textContent(),'Hover');
 const held=(await state()).properTime;await p.waitForTimeout(200);assert.equal((await state()).properTime,held);
 await p.locator('#missionAccept').click();v=await view();assert.equal(v.radio[0],'Hover');assert.match(v.radio[1],/brake/);assert.match(v.readout,/^HOVER · r /);await settle();await p.keyboard.press('Enter');assert.equal((await state()).radioVisible,false);
 // Hover: braking holds station once the throttle beats local gravity.
 await p.locator('#space').focus();for(let i=0;i<4;i++)await p.keyboard.press('u');assert.ok((await view()).accel>1.8);
 await p.evaluate(()=>window.__flightQa.place(.55));await p.keyboard.down('Space');await p.waitForFunction(()=>window.adsFlight.getState().rewards.includes('hover'),null,{timeout:30000});await p.keyboard.up('Space');
 const hover=await missionState('hover');assert.equal(hover.status,'complete');assert.ok(Math.abs(hover.result.radius-.55)<.02&&hover.result.speed<.05);
 v=await view();assert.equal(v.outfit,'HOVER COILS');assert.equal(v.radio[0],'Commendation');assert.match(v.readout,/HOVER · COMPLETE/);s=await state();assert.ok(s.telemetry.clock<.9,'the clock runs slow down there');

 // Photon-Sphere Skim: already below 0.60 L, back the rocket out past 1.50 L.
 await p.evaluate(()=>window.__flightQa.offer('photon-skim'));await accept();
 await p.keyboard.down('s');await p.waitForFunction(()=>{const s=window.adsFlight.getState();return s.gameOver||s.rewards.includes('photon-skim')},null,{timeout:90000});await p.keyboard.up('s');assert.equal((await state()).gameOver,false,'the burn carries the rocket back out');
 const skim=await missionState('photon-skim');assert.ok(skim.deepest<.6&&skim.radius>1.5);assert.equal((await view()).outfit,'PHOTON SKIMMER · HOVER COILS');

 // Einstein Shot: the lens sight marks a firing direction; T lines the nose
 // up on it, and the pulse goes more than half way round the hole to its ship.
 await p.evaluate(()=>window.__flightQa.place(1.8));await p.evaluate(()=>window.__flightQa.offer('einstein-shot'));await accept();
 await p.waitForFunction(()=>window.adsFlight.getState().lensAim&&window.__flightQa.view().marker);s=await state();assert.ok(s.lensAim.turn>.5&&s.lensAim.turn<1);
 await p.evaluate(()=>window.adsFlight.setPause(true));const shots=(await state()).shots,aim=(await view()).aim;assert.equal(aim.bounces,0);
 await p.evaluate(()=>{window.adsFlight.setPause(false);window.adsFlight.lockAim();window.adsFlight.fire();window.adsFlight.setPause(true)});assert.equal((await state()).shots,shots+1);assert.match((await view()).notice,/LENS AIM LOCKED/);
 const flown=await p.evaluate(limit=>window.__flightQa.coast(limit,window.__flightQa.einstein),aim.delay+1);assert.ok(!flown.over);
 await p.evaluate(()=>window.adsFlight.setPause(false));await p.waitForFunction(()=>window.adsFlight.getState().rewards.includes('einstein-shot'));
 const shot=await missionState('einstein-shot');assert.equal(shot.status,'complete');assert.equal(shot.result.ship,aim.ship);assert.ok(shot.result.turn>.5);s=await state();assert.ok(s.kills>=1);
 assert.equal((await view()).outfit,'PHOTON SKIMMER · HOVER COILS · LENS SIGHT');assert.deepEqual(errors,[]);
 console.log(JSON.stringify({pass:true,engine,clockRate:+rate.toFixed(2),fps:+after.fps.toFixed(1),canvas:`${after.renderer.width}x${after.renderer.height}`,lightDelaySeconds:+(delay*30).toFixed(1),lensedTurn:+shot.result.turn.toFixed(2),checks:'typed briefing, radio, start at rest, clock and frame rate, labels, click-to-target, delayed blast, mission offers, Hover, Photon-Sphere Skim, Einstein Shot, rewards'}));await p.close();
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
