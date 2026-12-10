import { LIVE } from "./state";

/**
 * The read-only overlay for OBS or a partner's feed: a transparent page that
 * shows the current card. It only ever reads. If it cannot reach the server
 * for a few seconds, or the card's time runs out, it hides the card rather
 * than leave a stale code on the wrong segment.
 */
export function overlayPage(statePath: string, frame: "16:9" | "9:16"): string {
  const [right, bottom, base] = frame === "16:9" ? [5, 5, 1920] : [14, 24, 1080];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>SmartMediaQR live overlay</title>
<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}#card{position:fixed;right:${right}vw;bottom:${bottom}vh;opacity:0;transition:opacity .15s linear}#card.on{opacity:1}#card svg{display:block;width:100%;height:auto}@media (prefers-reduced-motion:reduce){#card{transition:none}}</style></head>
<body><div id="card" role="img" aria-label="Scan code" aria-hidden="true"></div>
<script>(function(){
var el=document.getElementById("card"),seq=-1,lastOk=0,hideAt=0,shown="";
function hide(){el.className="";el.setAttribute("aria-hidden","true");shown="";}
function show(s){if(shown!==s.svg){el.style.width=(s.width/${base}*100)+"vw";el.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+s.width+" "+s.height+'">'+s.svg+"</svg>";shown=s.svg;}el.className="on";el.setAttribute("aria-hidden","false");}
function tick(){var now=Date.now();if(shown&&(now>hideAt||now-lastOk>${LIVE.staleMs}))hide();}
function poll(){var c=new AbortController(),t=setTimeout(function(){c.abort();},3000);
fetch(${JSON.stringify(statePath)},{cache:"no-store",signal:c.signal}).then(function(r){if(!r.ok)throw 0;return r.json();}).then(function(s){
lastOk=Date.now();if(s.seq<seq)return;seq=s.seq;if(s.visible){hideAt=Date.now()+s.expiresInMs;show(s);}else hide();
}).catch(function(){}).then(function(){clearTimeout(t);setTimeout(poll,${LIVE.pollMs});});}
setInterval(tick,250);poll();
})();</script></body></html>`;
}
