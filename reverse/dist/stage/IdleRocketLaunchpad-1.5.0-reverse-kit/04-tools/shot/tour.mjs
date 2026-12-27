// Reproducible screenshot tour: serves the recovered public web app on 127.0.0.1:18765,
// drives it in headless Chrome (external network blocked), and writes the final gallery.
import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, devOpen, dumpText, modalInfo, nav } from './lib.mjs';
import fs from 'node:fs';
const OUT = process.env.IRL_SHOTS || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots';
fs.mkdirSync(OUT, { recursive: true });
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const snap = async (name) => { await sleep(250); await shot(b, name.replace(/\.png$/, ''), OUT); console.log('== ' + name); };
const clickVis = async (txt) => {
  const r = await b.eval(`(() => { const els=[...document.querySelectorAll('body *')].filter(e=>{ if((e.innerText||'').trim() !== ${JSON.stringify(txt)}) return false; const r=e.getBoundingClientRect(); return r.width>8 && r.height>8 && r.y > -2 && r.y < innerHeight-2 && r.x > -2 && r.x < innerWidth-2; }); els.sort((a,c)=>{const ra=a.getBoundingClientRect(), rc=c.getBoundingClientRect(); return ra.width*ra.height-rc.width*rc.height;}); const e=els[0]; if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,tag:e.tagName,cls:String(e.className).slice(0,24)}; })()`);
  if (!r) { console.error('clickVis not found', txt); return null; }
  await b.mouseClick(r.x, r.y); return r;
};
try {
  await boot(b, { cashX: 0, gems: 0 });
  await sleep(1100);
  await snap('03-fresh-main.png');
  // DEV panel (kept in the store build as long as __OC_STORE_BUILD is false at boot)
  await b.eval(`(() => { const c=document.getElementById('devChip'); if(c) c.style.visibility='visible'; })()`);
  await devOpen(b, true); await sleep(700); await snap('04-dev-panel.png');
  await devOpen(b, false); await sleep(300);
  await b.eval(`(() => { const c=document.getElementById('devChip'); if(c) c.style.visibility='hidden'; })()`);
  // fund the fixture save with the built-in DEV tools ($750 -> $74.78M, 0 -> 300 gems)
  for (let i = 0; i < 5; i++) await dev(b, '#devCashX');
  for (let i = 0; i < 3; i++) await dev(b, '#devGems');
  await buildAll(b); await sleep(2200);
  await b.eval(`(() => { const c=document.getElementById('devChip'); if(c) c.style.visibility='hidden'; })()`);
  // A transient onboarding bubble pops over the BOOSTS button; a short trip to another screen lets it expire.
  await nav(b, 'SHOP'); await sleep(1200); await nav(b, 'LAUNCH'); await sleep(2000);
  for (const [label, name] of [['^FACTORY','06-tab-factory.png'],['^TOWER','07-tab-tower.png'],['^CARGO','08-tab-cargo.png'],['^LANDING PAD','09-tab-landing-pad.png']]) {
    await clickC(b, '#tabs button', label); await sleep(1400); await snap(name);
  }
  await clickC(b, '#tabs button', '^FACTORY'); await sleep(1800); await snap('05-main-all-built.png');
  // MILESTONES
  await clickText(b, 'MILESTONES'); await sleep(1800); await snap('10-milestones.png');
  await nav(b, 'LAUNCH'); await sleep(900);
  // MAP (same globe also opens from the site-name banner at the top)
  await nav(b, 'MAP'); await sleep(1200); await snap('11-world-map.png');
  // RESEARCH
  await nav(b, 'R&D'); await sleep(1000); await snap('12-rd-rocket.png');
  await clickVis('INFRASTRUCTURE'); await sleep(1800); await snap('13-rd-infrastructure.png');
  // CONTROL CENTER + free crew pack
  await nav(b, 'CONTROL CENTER'); await sleep(1000); await snap('14-control-center.png');
  await clickText(b, '^OPEN$'); await sleep(1600); await snap('15-crew-pack-open.png');
  await clickSel(b, '.oc-btn.primary.rz'); await sleep(1100);
  console.log('after pack OK, modal text head:', (await modalInfo(b)).slice(0, 120) || 'none', '| toast/tail:', (await dumpText(b, 3000)).slice(-110));
  // SHOP: top and lower half (CARDS / GEMS / CASH)
  await nav(b, 'SHOP'); await sleep(1300); await snap('16-shop-top.png');
  await b.eval(`(() => { const b=[...document.querySelectorAll('button.sh-jump')].find(x=>/GEMS/.test(x.innerText)); if(b) b.click(); return !!b; })()`); await sleep(1800); await snap('17-shop-cards-gems-cash.png');
  // BOOSTS modal
  await nav(b, 'LAUNCH'); await sleep(1000);
  await clickSel(b, '#adBoost'); await sleep(1600); await snap('18-boosts.png');
  await clickSel(b, '.oc-modal.bx-modal .mx'); await sleep(900);
  // RACE modal
  await clickSel(b, '#raceKey'); await sleep(1600); await snap('19-space-race.png');
  await clickSel(b, '.oc-modal .mx'); await sleep(900);
  // PROFILE
  await clickSel(b, '#avatarBtn'); await sleep(1600); await snap('20-profile.png');
  await nav(b, 'LAUNCH'); await sleep(900);
  // MANUAL FLIGHT: rest state, ignition (hold), heat tip popup
  await dev(b, '#devFlight'); await sleep(1400); await snap('21-flight-ready.png');
  await sleep(4200); // let the flight intro settle
  await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 215, y: 420, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(3600); await snap('22-flight-ignition.png');
  await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 215, y: 420, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(4500); await snap('23-flight-heat-tip.png');
  const errs = b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-6);
  console.log('errors:', errs.length ? errs.join('\n').slice(0, 1000) : 'none');
  console.log('final screen text tail:', (await dumpText(b, 2000)).slice(-260));
} catch (e) { console.error('TOUR FAILED:', e.message); process.exitCode = 1; } finally { await b.close(); }
