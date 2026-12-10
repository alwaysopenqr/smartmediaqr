import { activeAt } from "./timeline";

/**
 * A stand-in for a player we control: a 16:9 stage with its own clock (play,
 * pause, scrub) and no footage. It shows each moment's card from the playback
 * time using the same function the tests run. Staging demo only.
 */
export function playerDemoPage(timelinePath: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Owned player demo</title>
<style>*{box-sizing:border-box}body{margin:0;background:#0d0e11;color:#f2f3f5;font:15px/1.5 ui-sans-serif,system-ui,sans-serif}main{max-width:1100px;margin:0 auto;padding:16px}
#stage{position:relative;aspect-ratio:16/9;width:100%;border-radius:12px;overflow:hidden;background:linear-gradient(135deg,#27405a,#101820);container-type:inline-size}
#clock{position:absolute;left:4%;top:6%;font:600 5cqw/1 ui-monospace,Menlo,monospace;opacity:.5}#note{position:absolute;left:4%;bottom:6%;font-size:1.6cqw;opacity:.7;max-width:50%}
#card{position:absolute;right:5%;bottom:5%;opacity:0;transition:opacity .15s linear}#card.on{opacity:1}#card svg{display:block;width:100%;height:auto}
.row{display:flex;gap:12px;align-items:center;margin-top:12px}button{min-height:44px;min-width:88px;border-radius:10px;border:1px solid #3a3f4b;background:#15171c;color:#fff;font:inherit;font-weight:600}
input[type=range]{flex:1;min-height:44px;accent-color:#f5b942}p{color:#9aa0ad;margin:10px 0 0}:focus-visible{outline:2px solid #f5b942;outline-offset:2px}@media (prefers-reduced-motion:reduce){#card{transition:none}}</style></head>
<body><main><h1 style="font-size:20px;margin:0 0 12px">Owned player demo <span id="title" style="font-weight:400;color:#9aa0ad"></span></h1>
<div id="stage"><div id="clock" aria-hidden="true">0:00</div><div id="note"></div><div id="card" role="img" aria-hidden="true"></div></div>
<div class="row"><button id="play" type="button">Play</button><label for="seek" style="position:absolute;left:-9999px">Playback position</label><input id="seek" type="range" min="0" max="1" step="0.1" value="0"><output id="pos" for="seek" style="min-width:5ch;text-align:right">0:00</output></div>
<p>No footage: this stage only has a clock. The card comes from the timeline and the playback time, the way a player, kiosk or sign we control would show it. <span id="status" role="status"></span></p></main>
<script>(function(){
var pick=${activeAt.toString()};
var tl=null,t=0,playing=false,last=0,shown="",$=function(i){return document.getElementById(i);};
function fmt(s){s=Math.floor(s);return Math.floor(s/60)+":"+("0"+s%60).slice(-2);}
function draw(){var m=pick(tl,t,Date.now()),c=$("card");$("clock").textContent=fmt(t);$("pos").textContent=fmt(t);$("seek").value=t;
if(m){if(shown!==m.id){c.style.width=(m.width/1920*100)+"%";c.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+m.width+" "+m.height+'">'+m.svg+"</svg>";shown=m.id;c.setAttribute("aria-label","Scan code: "+m.label);}c.className="on";c.setAttribute("aria-hidden","false");$("note").textContent=m.label;}
else{c.className="";c.setAttribute("aria-hidden","true");shown="";$("note").textContent="";}
window.__player={t:t,moment:m?m.id:null,code:m?m.code:null};}
function frame(now){if(playing){t+=(now-last)/1000;if(tl&&t>=tl.durationSec){t=tl.durationSec;playing=false;$("play").textContent="Play";}}last=now;draw();requestAnimationFrame(frame);}
$("play").onclick=function(){if(!tl)return;if(!playing&&t>=tl.durationSec)t=0;playing=!playing;last=performance.now();this.textContent=playing?"Pause":"Play";};
$("seek").oninput=function(){t=Number(this.value);draw();};
function load(){fetch(${JSON.stringify(timelinePath)},{cache:"no-store"}).then(function(r){if(!r.ok)throw 0;return r.json();}).then(function(j){
if(!j||!Array.isArray(j.moments)||!(j.durationSec>0))throw 0;if(tl&&j.version<tl.version)return;tl=j;$("seek").max=j.durationSec;$("title").textContent="· "+j.title+" · timeline v"+j.version;
$("status").textContent=j.validUntil&&!(Date.parse(j.validUntil)>Date.now())?"This timeline is out of date, so no card is shown.":"";
}).catch(function(){if(!tl)$("status").textContent="No timeline could be loaded, so no card is shown.";}).then(function(){setTimeout(load,30000);});}
load();requestAnimationFrame(function(n){last=n;frame(n);});
})();</script></body></html>`;
}
