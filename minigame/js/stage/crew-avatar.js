'use strict';
const theme=require('./ui-theme.js'),C=theme.COLORS,A=theme.AVATAR,T=Math.PI*2,ROLES=['clock','cooling','cores','memory','power','uplink'],RARITY={common:C.ink2,rare:C.blue,epic:C.violet,legendary:C.tok};
let G;
function hash(s){let h=2166136261>>>0;s=String(s||'');for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0;}return h>>>0;}
function traits(c){const h=hash(c&&c.id);return{skin:h%5,hair:(h>>>3)%6,style:(h>>>6)%5,collar:(h>>>9)%4,jaw:(h>>>11)%3,side:(h>>>13)%2,badge:(h>>>16)%3};}
function signature(c){const t=traits(c);return[t.skin,t.hair,t.style,t.collar,t.jaw,t.side,t.badge].join('-');}
function bp(){G.beginPath();}
function mv(x,y){G.moveTo(x,y);}
function ln(x,y){G.lineTo(x,y);}
function qd(a,b,c,d){G.quadraticCurveTo(a,b,c,d);}
function bz(a,b,c,d,e,f){G.bezierCurveTo(a,b,c,d,e,f);}
function ar(x,y,r,a,b){G.beginPath();G.arc(x,y,r,a,b);}
function rr(x,y,w,h,r){bp();mv(x+r,y);ln(x+w-r,y);qd(x+w,y,x+w,y+r);ln(x+w,y+h-r);qd(x+w,y+h,x+w-r,y+h);ln(x+r,y+h);qd(x,y+h,x,y+h-r);ln(x,y+r);qd(x,y,x+r,y);G.closePath();}
function fill(c){G.fillStyle=c;G.fill();}
function stroke(c,w){if(c)G.strokeStyle=c;if(w)G.lineWidth=w;G.stroke();}
function head(t,hair,k,hw,top){
if(t.style===3){bp();mv(20-hw-.9,13.2);qd(20-hw-1.1,6.4,20,6.2);qd(20+hw+1.1,6.4,20+hw+.9,13.2);G.closePath();fill(C.knob);stroke(C.line3,.9*k);bp();mv(20-hw-1.2,12.9);qd(20,14.6,20+hw+1.2,12.9);ln(20+hw+1.4,15.1);qd(20,16.8,20-hw-1.4,15.1);G.closePath();fill(C.steel);stroke(C.line3,.9*k);return;}
if(t.style===4){bp();mv(20-hw-1,14.4);qd(20-hw-1,5.8,20,5.6);qd(20+hw+1,5.8,20+hw+1,14.4);qd(20,15.6,20-hw-1,14.4);G.closePath();fill(hair);stroke(C.line3,.9*k);bp();mv(20-hw-1,13.2);qd(20,14.6,20+hw+1,13.2);stroke(C.line3,.9*k);return;}
const hl=t.style===0?12.2:(t.style===1?11.2:12.8);bp();mv(20-hw-.4,17.4);qd(20-hw-1,top-.8,20,top-.7);qd(20+hw+1,top-.8,20+hw+.4,17.4);qd(20+hw*.72,hl+.4,20+hw*.12,hl);qd(20-hw*.72,hl-.6,20-hw-.4,17.4);G.closePath();fill(hair);stroke(C.line3,.9*k);
if(t.style===1){const d=t.side?1:-1;bp();mv(20+d*hw*.25,top+1.2);qd(20+d*hw*.5,hl-1.4,20+d*hw*.15,hl-.2);stroke(C.line2,.9*k);bp();mv(20+d*hw*.2,top-.2);qd(20+d*(hw+1.2),top+2.2,20+d*(hw+.9),hl+1.6);qd(20+d*hw*.7,hl-.6,20+d*hw*.2,top-.2);G.closePath();fill(hair);}
else if(t.style===2){bp();for(let i=-1;i<=1;i++){const x=20+i*hw*.62;mv(x-hw*.36,hl-.6);qd(x,hl+2.4+(i===0?1:0),x+hw*.36,hl-.6);}fill(hair);}
}
function gear(sys,rc,k,hw){
if(sys==='clock'||sys==='power'){rr(20-hw-1.4,15.2,2*hw+2.8,3.6,1.3);G.save();G.globalAlpha=.72;fill(C.inkDark);G.restore();rr(20-hw-1.4,15.2,2*hw+2.8,3.6,1.3);stroke(rc,1.15*k);bp();mv(20,15.6);ln(20,18.4);mv(20-hw-1.4,17);ln(20-hw-2.2,17);mv(20+hw+1.4,17);ln(20+hw+2.2,17);stroke(C.line3,.8*k);}
if(sys==='cooling'){ar(20,15.8,hw+2.4,Math.PI*1.06,Math.PI*1.94);stroke(rc,1.1*k);ar(20-hw-2.2,17.2,2.4,0,T);fill(C.knob);stroke(C.line3,k);ar(20+hw+2.2,17.2,2.4,0,T);fill(C.knob);stroke(C.line3,k);}
if(sys==='uplink'){bp();mv(20+hw+1.6,16.6);ln(35.2,5.2);stroke(C.ink2,1.1*k);ar(20+hw+1.6,16.6,1.9,0,T);fill(C.knob);stroke(C.line3,.9*k);ar(35.2,5.2,1.8,0,T);fill(C.cardBg);stroke(rc,1.1*k);ar(35.2,5.2,3.6,-1.25,-.35);stroke(C.line3,.8*k);}
}
function badge(v,rc,k){bp();if(v===0){mv(4.4,7.6);ln(4.4,4.4);ln(7.6,4.4);stroke(rc,1.1*k);}else if(v===1){mv(5.6,3.6);ln(7.6,5.6);ln(5.6,7.6);ln(3.6,5.6);G.closePath();fill(rc);}else{ar(4.2,4.2,1,0,T);fill(rc);bp();mv(6.8,4.2);ln(8.8,4.2);mv(4.2,6.8);ln(4.2,8.8);stroke(rc,1.1*k);}}
function draw(g,x,y,s,card){
if(!g||typeof g.beginPath!=='function'||!card||!(s>0))return false;
G=g;const owned=card.owned!==false,rc=RARITY[card.rarity]||C.ink2,sys=ROLES.indexOf(card.sys)>=0?card.sys:'clock',t=traits(card),k=40/s;
G.save();G.translate(x,y);G.scale(s/40,s/40);G.lineJoin='round';G.lineCap='round';
rr(.6,.6,38.8,38.8,3.4);fill(owned?C.cardBg:C.tabOffBg);stroke(owned?rc:C.line,(owned?1.25:1.1)*k);
if(!owned){ar(20,15.2,6.3,0,T);fill(C.line3);bp();mv(3.5,40);qd(4.5,31.2,12.8,28);ln(27.2,28);qd(35.5,31.2,36.5,40);G.closePath();fill(C.line3);G.restore();return true;}
const skin=A.skins[t.skin],hair=A.hairs[t.hair],hw=6.3+(t.jaw===2?.7:(t.jaw===0?-.5:0)),top=8.6,chin=23.2+(t.jaw===0?.2:0);
if(sys==='memory'){ar(20,17.4,15.2,0,T);stroke(C.line3,k);ar(20,17.4,15.2,-2.5,-1.7);stroke(rc,1.2*k);}
bp();mv(2.8,40);qd(3.2,32.8,9.2,29.6);ln(15.6,26.6);ln(24.4,26.6);ln(30.8,29.6);qd(36.8,32.8,37.2,40);G.closePath();fill(C.knob);stroke(C.line3,k);
bp();if(t.collar===1){mv(8,33.4);ln(32,33.4);}else if(t.collar===2){mv(7.5,32.4);ln(14.5,32.4);mv(25.5,32.4);ln(32.5,32.4);}else if(t.collar===3){mv(20,32.6);ln(22.6,40);mv(20.4,34.6);ln(21.2,34.6);}stroke(C.line2,.8*k);
if(sys==='cores'||sys==='power'){for(let j=0;j<2;j++){const oy=j*2.2;bp();mv(5.4,36.6+oy);qd(8,32.2+oy,14.4,29.8+oy);mv(34.6,36.6+oy);qd(32,32.2+oy,25.6,29.8+oy);stroke(rc,(j?.8:1.2)*k);}}
bp();mv(17,21.4);ln(23,21.4);ln(23.4,29.6);qd(20,31.6,16.6,29.6);G.closePath();fill(skin);stroke(C.line3,.9*k);
bp();mv(15.6,26.8);ln(20,32.4);ln(24.4,26.8);stroke(rc,1.3*k);
ar(20-hw-.6,17.2,1.7,0,T);fill(skin);stroke(C.line3,.9*k);ar(20+hw+.6,17.2,1.7,0,T);fill(skin);stroke(C.line3,.9*k);
bp();mv(20,top);bz(20+hw*1.28,top,20+hw*1.28,17.6,20+hw*.92,20.6);qd(20+hw*.5,chin,20,chin);qd(20-hw*.5,chin,20-hw*.92,20.6);bz(20-hw*1.28,17.6,20-hw*1.28,top,20,top);G.closePath();fill(skin);stroke(C.line3,.9*k);
head(t,hair,k,hw,top);
bp();mv(15.8,16.2);qd(17,15.4,18.2,16.2);mv(21.8,16.2);qd(23,15.4,24.2,16.2);stroke(C.inkDark,1.1*k);
bp();mv(20,18);ln(19.7,20.2);mv(18.4,21.4);qd(20,22.1,21.6,21.4);stroke(C.line3,.8*k);
gear(sys,rc,k,hw);badge(t.badge,rc,k);G.restore();return true;
}
module.exports={draw:draw,traits:traits,signature:signature,hash:hash,ROLES:ROLES,RARITY:RARITY};
