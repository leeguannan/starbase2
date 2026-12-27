'use strict';
// 音频方案验证（M0）：
//  - 主路径：wx.createWebAudioContext()（基础库 2.19.0+）合成短音效，与原版 src/sfx.js 程序化 WebAudio 同路线；
//  - 降级：无 WebAudio 时静默（M1 再评估 wx.createInnerAudioContext 播放离线渲染音频文件）；
//  - 不打包原版音乐/音效（M0 无任何音频资源文件，避免未授权素材进入包体）。

function createAudio() {
  let ctx = null;
  let initError = null;
  let innerFallbackUsed = false;
  const counts = { beeps: 0, failed: 0, resumes: 0 };
  try {
    if (typeof wx.createWebAudioContext === 'function') {
      ctx = wx.createWebAudioContext();
    }
  } catch (e) {
    initError = String(e && e.message ? e.message : e);
    ctx = null;
  }

  function resume() {
    try {
      if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        counts.resumes++;
        ctx.resume();
      }
    } catch (e) { /* ignore */ }
  }

  // 近似原版 sfx.js 的短促程序化音：三角波 + 指数包络
  function beep(freq, durMs, type) {
    if (!ctx) { counts.failed++; return false; }
    try {
      resume();
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const dur = (durMs || 120) / 1000;
      osc.type = type || 'triangle';
      osc.frequency.setValueAtTime(freq || 440, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
      counts.beeps++;
      return true;
    } catch (e) {
      counts.failed++;
      console.error('[audio] beep failed', e);
      return false;
    }
  }

  return {
    available: !!ctx,
    initError: initError,
    beep: beep,
    unlock: resume,
    counts: counts,
    state: function () {
      try { return ctx ? ctx.state : 'unavailable'; } catch (e) { return 'error'; }
    },
    innerFallbackUsed: function () { return innerFallbackUsed; }
  };
}

module.exports = { createAudio: createAudio };
const MV0=6,G0={tap:35,buy:45,deny:120,flip:40,core:30},DG0=80,SV='setValueAtTime',CN='cancelScheduledValues',LR='linearRampToValueAtTime';function H(v){v=+v;return v===v?Math.max(0,Math.min(1,v)):0}function gain(v){return H(v)**1.6}function T(b,r,t,d,o,q,g,a,u,h2,h3){var s=Math.floor(t*r),n=Math.min(b.length-s,Math.floor(d*r));if(!(n>0))return;var k=Math.max(1,Math.floor(a*r)),j=.004*r,y=q===o?1:Math.pow(q/o,1/(d*r)),A=Math.exp(-1/(u*r)),E=0,O=o,G=1;for(var h=0;h<n;h++){E+=6.283185307*O/r;O*=y;if(h>=k)G*=A;var z=(h<k?h/k:G)*(n-h<j?(n-h)/j:1);b[s+h]+=g*z*(Math.sin(E)+(h2?h2*Math.sin(2*E):0)+(h3?h3*Math.sin(3*E):0))}}function N(b,r,t,d,g,a,u,b0,b1,h2){var s=Math.floor(t*r),n=Math.min(b.length-s,Math.floor(d*r));if(!(n>0))return;var k=Math.max(1,Math.floor(a*r)),j=.004*r,q=Math.exp(-1/(u*r)),y=625341585,A=0,E=0,O=0,G=1;for(var h=0;h<n;h++){y^=y<<13;y^=y>>>17;y^=y<<5;var ot=((y>>>0)/4294967296)*2-1,V=b0+(b1-b0)*(h/n);A+=V*(ot-A);O=h2?h2*(O+A-E):A;E=A;if(h>=k)G*=q;var z=(h<k?h/k:G)*(n-h<j?(n-h)/j:1);b[s+h]+=g*z*O}}var C5=523.25,E5=659.25,G5=783.99,A5=880,B5=987.77,C6=1046.5,D6=1174.66,E6=1318.51,G6=1567.98,A6=1760,B6=1975.53,C7=2093,D7=2349.32,E7=2637.02,G7=3135.96,A7=3520;var SFX={__proto__:null,tap:[.06,.32,(b,r)=>{T(b,r,0,.045,2300,1500,1,.001,.011);N(b,r,0,.012,.5,5e-4,.003,.5,.3,.6)}],buy:[.24,.46,(b,r)=>{T(b,r,0,.07,B5,C6,1,.002,.03,.25,.08);T(b,r,.05,.19,G6,G6*1.02,1,.002,.055,.2,.05)}],deny:[.24,.5,(b,r)=>{T(b,r,0,.09,262,196,1,.003,.04,.3,.1);T(b,r,.1,.12,220,156,1,.003,.05,.3,.1)}],unlock:[.62,.52,(b,r)=>{var i=0;for(var c of [C6,E6,G6,C7])T(b,r,i++*.06,.4,c,c,.8,.003,.12,.15,.04);T(b,r,.24,.35,C7*2,C7*2,.18,.002,.08)}],job:[.95,.52,(b,r)=>{for(var [c,f] of [[0,G6],[.09,D7]]){T(b,r,c,.8,f,f,1,.002,.22);T(b,r,c,.45,f*2.76,f*2.76,.3,.001,.07)}N(b,r,0,.03,.25,.001,.008,.7,.5,.8)}],reward:[.6,.5,(b,r)=>{var i=0;for(var c of [A6,C7,E7,A7])T(b,r,i++*.045,.3,c,c,.8,.002,.07,0,0);N(b,r,.02,.4,.12,.02,.12,.9,.9,.95)}],goal:[.42,.42,(b,r)=>{T(b,r,0,.18,E6,E6,1,.003,.06,.12);T(b,r,.075,.32,A6,A6,1,.003,.1,.12)}],big:[1.5,.62,(b,r)=>{T(b,r,0,.5,130.81,128,.9,.004,.18,.4,.15);var a=[C5,E5,G5],h=[C6,E6,G6,C7,E7],k=0;for(var c of a)T(b,r,0,1.45,c,c,.45,.04,.55,.2,.05);for(var d of h)T(b,r,.14+(k++)*.07,.45,d,d,.35,.003,.12,.1);}],stage:[1.25,.6,(b,r)=>{N(b,r,0,.05,.9,5e-4,.012,.7,.5,.75);T(b,r,0,.4,120,42,1,.002,.13,.3,0);N(b,r,.14,1.1,.75,.06,.45,.04,.5,.15);T(b,r,.14,1.05,160,520,.28,.05,.4,.3,.1)}],charge:[2.45,.4,(b,r)=>{N(b,r,0,2.45,.7,2.25,.05,.015,.45,.9);T(b,r,0,2.45,110,440,.45,2.2,.05,.3,.1);T(b,r,.3,2.15,165,660,.3,1.9,.05,.2,0)}],core:[.13,.36,(b,r)=>{T(b,r,0,.12,C6,C6,1,.001,.032,.3,.18);N(b,r,0,.01,.3,5e-4,.003,.6,.4,.7)}],power:[2.2,.64,(b,r)=>{T(b,r,0,.9,92,38,1,.003,.32,.25,0);N(b,r,0,.6,.55,.002,.14,.7,.05,0);var a=[440,554.37,659.25,880],h=[A6,2217.46,E7,A7],k=0;for(var c of a)T(b,r,.02,2.1,c,c,.32,.015,.8,.2,.05);for(var d of h)T(b,r,.12+(k++)*.055,.5,d,d,.3,.002,.13,.1);}],flip:[.16,.34,(b,r)=>{N(b,r,0,.15,1,.03,.04,.08,.6,.9)}],rare:[.7,.55,(b,r)=>{N(b,r,0,.15,.7,.03,.04,.08,.6,.9);for(var [c,f] of [[.05,E7],[.12,A7]]){T(b,r,c,.5,f,f,1,.002,.13,.1);T(b,r,c,.3,f*2.76,f*2.76,.18,.001,.05)}}],pack:[.6,.5,(b,r)=>{for(var c=0;c<9;c++)N(b,r,c*.017,.03,.42+c*.05,.001,.009,.22+c*.06,.3+c*.06,.82);T(b,r,.15,.28,140,55,.8,.002,.07,.25,0);N(b,r,.15,.25,.45,.002,.06,.5,.08,.85);for(var [t,f] of [[.18,C7],[.24,G7]])T(b,r,t,.34,f,f,.3,.002,.08,.05);}]};var SN0=['tap','buy','deny','unlock','job','reward','goal','big','stage','charge','core','power','flip','rare','pack'];function synth(n,r){var c=SFX[n];if(!c)return null;r=r>0?r:44100;var b=new Float32Array(Math.ceil(c[0]*r));c[2](b,r);var m=0;for(var i=0;i<b.length;i++){var a=Math.abs(b[i]);if(a>m)m=a}if(m>0){var s=c[1]/m;for(var k=0;k<b.length;k++)b[k]*=s}return b}function createEngine(o){o=o||{};var W=o.wx!==undefined?o.wx:(typeof wx!=='undefined'?wx:null),N0=Z(o,'now')?o.now:function(){return Date.now()};var GS=Z(o,'getSettings')?o.getSettings:function(){return{sound:.3,music:.3,batterySaver:false}};var sr=o.sr>0?o.sr:44100,X=null,O=null,sb=null,mb=null,un=false,av=false,hid=false,ah=false,saver=false;var li=N0(),V=0,B={__proto__:null},M=null,mpv=null,lp={},lpa=-1e9,br=0,ba=-1e9,IM=120000,LE=null;var C={ul:0,p:0,d:0,h:0,su:0,rs:0,e:0,u:0},log=[];function st(){try{return GS()||{}}catch(e){F(e);return{}}}function F(e){C.e++;LE=String(e&&e.message||e)}function Z(x,k){return x&&typeof x[k]==='function'}function A(x,k,a,b){if(Z(x,k)){x[k](a,b);return 1}return 0}function lg(n,r,t){log.push({name:n,rate:Math.round(r*1e3)/1e3,at:Math.round(t)});if(log.length>20)log.shift()}function rc(){try{X.resume();C.rs++}catch(e){F(e)}}function eb(n){if(B[n])return B[n];if(!X||!Z(X,'createBuffer')){C.u++;return null}var d=synth(n,X.sampleRate||sr);if(!d)return null;try{var b=X.createBuffer(1,d.length,X.sampleRate||sr);if(!b||!Z(b,'getChannelData')){C.u++;return null}var ch=b.getChannelData(0);if(!ch||!Z(ch,'set')){C.u++;return null}ch.set(d);B[n]=b;return b}catch(e){F(e);return null}}function P(n,rt,op){op=op||{};if(!X||!un||!av)return false;if(hid||ah){C.d++;return false}var s=st(),vl=op.vol!=null?H(op.vol):H(s.sound);if(!(vl>0)){C.d++;return false}var t=N0(),gap=G0[n]!=null?G0[n]:80;if(!op.noGap&&t-(lp[n]!=null?lp[n]:-1e9)<gap){C.d++;return false}if(V>=6){C.d++;return false}var b=eb(n);if(!b){C.d++;return false}rt=rt>0&&isFinite(rt)?Math.min(4,Math.max(.25,+rt)):1;try{if(!Z(X,'createBufferSource')){C.u++;C.d++;return false}var S0=X.createBufferSource();if(!S0){C.u++;C.d++;return false}S0.buffer=b;if(S0.playbackRate)S0.playbackRate.value=rt;else C.u++;if(sb&&sb.gain)sb.gain.value=gain(vl);if(Z(S0,'connect'))S0.connect(sb);else C.u++;var me=S0;S0.onended=function(){if(me){V=Math.max(0,V-1);me=null;try{if(Z(S0,'disconnect'))S0.disconnect()}catch(e){}}};if(!Z(S0,'start')){C.u++;C.d++;return false}S0.start(0);V++;lp[n]=t;C.p++;lg(n,rt,t);return true;}catch(e){F(e);return false}}function tp(){return P('tap')}function by(){var t=N0();br=t-ba<1600?Math.min(br+1,7):0;ba=t;return P('buy',2**(br/12))}function pv(k,v){if(k==='music'){mpv=H(v);try{if(mb&&mb.gain)mb.gain.value=.6*gain(mpv)}catch(e){}rm();return true}if(k==='sound'){var t=N0();if(t-lpa<90)return false;lpa=t;return P('tap',1,{vol:H(v),noGap:true})}return false;}function oi(){li=N0();rm()}function ro(b){if(!O||!O.gain||!X)return;try{var g=O.gain,t=+X.currentTime||0;if(b){A(g,CN,t);A(g,SV,1,t);A(g,LR,0,t+.05)||(g.value=0)}else{A(g,CN,t);A(g,SV,0,t);A(g,LR,1,t+.01)||(g.value=1)}}catch(e){F(e)}}function hd(b){b=!!b;if(b===ah)return;ah=b;if(b)C.h++;ro(b);rm()}function sh(b){hid=!!b;try{if(hid){if(X&&X.state==='running'&&Z(X,'suspend')){X.suspend();C.su++}}else if(X&&X.state==='suspended'&&Z(X,'resume'))rc()}catch(e){F(e)}rm()}function ss(v){try{if(sb&&sb.gain)sb.gain.value=gain(v)}catch(e){F(e)}}function sm(v){mpv=null;try{if(mb&&mb.gain)mb.gain.value=.6*gain(v)}catch(e){F(e)}rm()}function sv(b){saver=!!b;rm()}function cu(){if(M&&M.zz&&N0()>=M.zz)M=null}function stp(f){if(!M||M.zz)return;var m=M;try{var t=+X.currentTime||0,g=m.fade&&m.fade.gain;if(g){A(g,CN,t);A(g,SV,+g.value||0,t);A(g,LR,0,t+f)||(g.value=0)}for(var i=0;i<m.oscs.length;i++){try{if(Z(m.oscs[i],'stop'))m.oscs[i].stop(t+f+.2)}catch(e){}}m.zz=N0()+f*1000+300}catch(e){F(e);M=null}}function ms(){if(!X||!un||!av)return 'none';if(ah)return 'held';if(hid)return 'hidden';var s=st();if(saver||s.batterySaver===true)return 'saver';if(H(s.music)<=0&&mpv==null)return 'muted';if(N0()-li>=IM)return 'idle';return 'playing';}function stm(){if(!Z(X,'createOscillator')||!Z(X,'createGain')){C.u++;return}var O0=[],tn,fl=null,fd=null,lfo=null,t;try{tn=X.createGain();t=+X.currentTime||0;if(!tn||!tn.gain)throw Error('mg');tn.gain.value=.9;var a=[[110,'sine',.16],[164.81,'triangle',.12],[220.5,'sine',.08]];for(var i=0;i<3;i++){var o=X.createOscillator(),g=X.createGain(),f=a[i];if(!o||!g||!g.gain)throw Error('mn');o.type=f[1];if(o.frequency){A(o.frequency,SV,f[0],t)||(o.frequency.value=f[0])}g.gain.value=f[2];if(Z(o,'connect')&&Z(g,'connect')){o.connect(g);g.connect(tn)}else C.u++;O0.push(o)}if(Z(X,'createBiquadFilter'))try{fl=X.createBiquadFilter();if(fl){fl.type='lowpass';if(fl.frequency){A(fl.frequency,SV,520,t);fl.frequency.value=520}if(fl.Q)fl.Q.value=.7}}catch(e){fl=null}fd=X.createGain();if(!fd||!fd.gain)throw Error('mf');fd.gain.value=0;if(fl){tn.connect(fl);fl.connect(fd)}else tn.connect(fd);fd.connect(mb);A(fd.gain,SV,0,t);A(fd.gain,LR,1,t+2.5)||(fd.gain.value=1);if(fl)try{lfo=X.createOscillator();var lg2=X.createGain();if(lfo&&lg2&&lg2.gain){lfo.type='sine';if(lfo.frequency){A(lfo.frequency,SV,.07,t)||(lfo.frequency.value=.07)}lg2.gain.value=180;lfo.connect(lg2);lg2.connect(fl.frequency)}else lfo=null}catch(e){lfo=null}for(var k=0;k<O0.length;k++)if(Z(O0[k],'start'))O0[k].start();else C.u++;if(lfo&&Z(lfo,'start'))lfo.start();M={oscs:O0.concat(lfo?[lfo]:[]),fade:fd,tone:tn,filter:fl,startedAt:N0()}}catch(e){for(var q=0;q<O0.length;q++)try{if(Z(O0[q],'stop'))O0[q].stop(0)}catch(x){}M=null;F(e)}}function rm(){cu();if(!X||!un||!av)return;var t=ms();if(t==='playing'){if(!M||M.zz){M=null;stm()}}else if(M&&!M.zz)stp(t==='held'?.2:2);}function rf(){cu();rm()}function ul(){if(X){try{if(X.state==='suspended'&&Z(X,'resume'))rc()}catch(e){F(e)}rm();return true}if(!W||!Z(W,'createWebAudioContext')){C.u++;av=false;return false}try{X=W.createWebAudioContext()}catch(e){F(e);X=null;return false}av=!!X;if(!X)return false;try{if(!Z(X,'createGain')){C.u++;av=false;return false}O=X.createGain();sb=X.createGain();mb=X.createGain();if(!O||!sb||!mb||!O.gain||!sb.gain||!mb.gain)throw new Error('gain node');var s=st();O.gain.value=1;sb.gain.value=gain(s.sound);mb.gain.value=.6*gain(s.music);var ok=true;try{O.connect(X.destination);sb.connect(O);mb.connect(O)}catch(e){ok=false}if(!ok){C.u++;av=false;return false}if(X.state==='suspended'&&Z(X,'resume'))rc();un=true;C.ul++;eb('tap');rm();return true;}catch(e){F(e);av=false;return false}}function sn(){var s=st();return{available:av,ctxState:X?(X.state||'unknown'):'none',unlocked:un,voices:V,sound:H(s.sound),music:H(s.music),gainSound:gain(s.sound),gainMusic:gain(s.music),musicState:ms(),musicBuilt:!!M,musicLevel:mb&&mb.gain?+mb.gain.value:null,adHold:ah,hidden:hid,saver:saver,idleMs:Math.max(0,Math.round(N0()-li)),buffers:Object.keys(B),plays:C.p,dropped:C.d,unlocks:C.ul,holds:C.h,suspends:C.su,resumes:C.rs,errors:C.e,unsupported:C.u,log:log.slice(-6),lastErr:LE||null}}return{unlock:ul,play:P,tap:tp,buy:by,preview:pv,hold:hd,setHidden:sh,onInput:oi,setSound:ss,setMusic:sm,setSaver:sv,refresh:rf,state:sn,counts:C,log:log,gain:gain};}Object.assign(module.exports,{createEngine:createEngine,synth:synth,SFX_NAMES:SN0,SFX:SFX,MAX_VOICES:MV0,GAPS:G0,DEFAULT_GAP:DG0,gain:gain});