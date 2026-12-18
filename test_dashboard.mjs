import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
const html=fs.readFileSync(new URL("index.html",import.meta.url),"utf8");
const app=fs.readFileSync(new URL("app.js",import.meta.url),"utf8");
assert.match(html,/<form id="connect-form" method="post" autocomplete="on">/);
assert.match(html,/id="endpoint" name="username"[^>]*autocomplete="username"/);
assert.match(html,/id="token" name="password" type="password" autocomplete="current-password"/);
class Node{
  constructor(tag=""){this.tag=tag;this.children=[];this.value="";this.checked=false;this.disabled=false;this.hidden=false;this.dataset={};this.style={setProperty(){}};this.clientWidth=300;this.clientHeight=180;this.open=true;this.textContent="";}
  get options(){return this.children;}
  append(...children){this.children.push(...children);}
  insertAdjacentElement(position,node){this.adjacent=node;return node;}
  getBoundingClientRect(){return {top:0,height:100};}
  contains(node){return this===node||this.children.some(x=>x instanceof Node&&x.contains(node));}
  replaceChildren(...children){this.children=children;if(this.tag==="select")this.value=children[0]?.value||"";}
  setAttribute(k,v){this[k]=String(v);}
  addEventListener(event, handler){this["on"+event]=handler;}
  scrollIntoView(){}
}
const map=new Map([...html.matchAll(/<([a-z]+)[^>]*\bid="([^"]+)"/g)].map(m=>[m[2],new Node(m[1])]));
for(const m of html.matchAll(/<select id="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const node=map.get(m[1]);if(!node)continue;for(const opt of m[2].matchAll(/<option value="([^"]*)"/g)){const o=new Node("option");o.value=opt[1];node.append(o);}node.value=node.options[0]?.value||"";}
map.get("period").value="historical";map.get("scale").value="log";map.get("theme").value="domestic";map.get("cash").value="10000";
const $=s=>{if(!map.has(s))map.set(s,new Node());return map.get(s);};
const prefs=new Map(),mockToken="test-only-credential-not-real-123456789",base="https://research.test/quantlab-api",stored=[];
const regimes=Object.fromEntries(["바닥","중간","천장"].map(n=>[n,{tiers:[{share:"0",buy:"-0.03",sell:"0.01",hold:5},...Array.from({length:5},()=>({share:"0.2",buy:"0.01",sell:"0.02",hold:10}))],buy_on_moc:true,fixed_quantity:false,no_buy_on_sale:false}]));
const params={symbol:"SOXL",signal_symbol:"SOXX",regimes,virtual_first:false,indicator:"rsi_wilder",lookback:14,lower:"45",upper:"69"};
const catalog={strategies:[{id:"6t",label:"Mock 6T",cash:"10000",params,switch:true},{id:"ibs",label:"IBS",cash:"10000",params:{symbol:"SOXL",signal_symbol:"SOXX",sma:200,fee:0,sec:0,regimes:{"상승장":{split:3,hold:6,buy:.25,sell:.95},"하락장":{split:3,hold:6,buy:.37,sell:.60}}},switch:false},{id:"dongpa",label:"동파",cash:"10000",params:{symbol:"SOXL",signal_symbol:"SOXX",split:7,rsi:10,regimes:{AG:{buy:.05,sell:.025,hold:7},SF:{buy:.03,sell:.002,hold:30}}},switch:false},{id:"wtr",label:"위대리 · 일간 정규화",cash:"10000",params:{symbol:"SOXL",signal_symbol:"SOXX",divisor:2,buy_rates:[0,.5,.5,1,1.3],sell_rates:[1,1,.5,.333,.333]},switch:false}],symbols:["SOXL","SOXX"],indicators:[{id:"rsi_wilder",label:"RSI",threshold_unit:"rsi_points",lookback_unit:"weeks"}],latest:"2026-12-04",data_version:35};
let requests=[],saved=null,presetStore=[],trackStore=[],tagStore={},tagEndpointEnabled=true,marketEndpointEnabled=true,revisionEndpointEnabled=false;
let marketState={state:"idle",latest:"2026-12-04",oldest:"2026-12-04",symbols:24,at_latest:24,data_version:35};
const credentials={get:async()=>saved,store:async c=>{stored.push(c.id);saved=c;return c;},preventSilentAccess:async()=>{}};
class PasswordCredential{constructor(v){Object.assign(this,v,{type:"password"});}}
const ctx=vm.createContext({console,URL,URLSearchParams,Intl,Node,document:{getElementById:$,createElement:t=>new Node(t),createElementNS:(ns,t)=>new Node(t),createTextNode:t=>t,querySelectorAll:()=>[],documentElement:new Node()},window:{PasswordCredential,addEventListener(){},print(){},confirm:()=>true},PasswordCredential,navigator:{credentials},localStorage:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)},fetch:async (url,init)=>{requests.push({url,init});assert.equal(init.headers.Authorization,"Bearer "+mockToken);if(url.includes("/v1/data-revision/")){
  if(!revisionEndpointEnabled)return {ok:false,status:404};
  const id=Number(url.split("/").at(-1));
  return {ok:true,status:200,json:async()=>({batch_id:id,revision:({35:"1.261205-24",59:"1.261208-24",60:"1.261208-25"})[id]??null})};
}if(url.endsWith("/v1/market-update")){
  if(!marketEndpointEnabled)return {ok:false,status:404};
  if(init.method==="POST"){assert.deepEqual(JSON.parse(init.body),{});marketState={...marketState,state:"queued",stage:"대기"};}
  return {ok:true,status:200,json:async()=>marketState};
}if(url.includes("/v1/tracking-tags")){
  if(!tagEndpointEnabled)return {ok:false,status:404};
  const id=url.split("/v1/tracking-tags/")[1];
  if(init.method==="POST"){const tags=JSON.parse(init.body).tags;assert.ok(trackStore.some(t=>t.id===id));tagStore[id]=tags;return {ok:true,status:200,json:async()=>({id,tags})};}
  return {ok:true,status:200,json:async()=>({tags:tagStore})};
}if(url.includes("/v1/tracking")){
const endpoint=url.split("/v1/tracking")[1];let data;
if(endpoint===""&&init.method==="GET")data={tracks:trackStore.slice()};
else if(endpoint===""&&JSON.parse(init.body).portfolio_run_id){const q=JSON.parse(init.body);const t={id:"track_portfolio",preset_id:"portfolio_test",label:q.label,symbol:"portfolio",signal_symbol:"portfolio",start:q.start,source:"portfolio",cash:q.cash,enabled:true,status:"pending"};trackStore.push(t);data=t;}
else if(endpoint===""){const q=JSON.parse(init.body),p=catalog.strategies.find(x=>x.id===q.preset_id);const t={id:"track_test",preset_id:p.id,label:p.label,symbol:p.params.symbol,signal_symbol:p.params.signal_symbol,start:q.start,source:q.source,cash:p.cash,enabled:true,status:"ok",last_session:"2026-12-04",latest_snapshot:{session:"2026-12-04",data_version:35,cagr:0.3742,sessions:250,equity:"11000",cash:"100",holdings:{SOXL:30},total_return:.1,daily_return:.01,mdd:-.02,buys_today:1,sells_today:0}};
trackStore.push(t);data=t;}
else if(endpoint.endsWith("/history")){const t=trackStore.find(t=>t.id===endpoint.split("/")[1]);data={track:t,history:[t.latest_snapshot]};}
else if(endpoint.endsWith("/report"))data=ctx.mockResult;
else if(endpoint.endsWith("/state")){trackStore[0]={...trackStore[0],enabled:JSON.parse(init.body).enabled};data=trackStore[0];}
else if(endpoint.endsWith("/refresh"))data=trackStore[0];
else if(endpoint.endsWith("/delete")){assert.equal(JSON.parse(init.body).confirm,true);data={id:trackStore[0].id,deleted:true};delete tagStore[trackStore[0].id];trackStore.shift();}
else throw Error("Unexpected tracking endpoint");
return {ok:true,status:200,json:async()=>data};}
if(url.includes("/v1/presets/")&&url.endsWith("/delete")){assert.equal(JSON.parse(init.body).confirm,true);const id=url.split("/v1/presets/")[1].split("/")[0];presetStore=presetStore.filter(x=>x.id!==id);return {ok:true,status:200,json:async()=>({id,deleted:true})};}if(url.endsWith("/v1/presets")){const b=JSON.parse(init.body);const entry={id:"user_"+presetStore.length,label:b.name,saved:true,base_strategy:b.strategy,switch:b.strategy==="6t",params:b.regime?{...b.params,...b.regime}:b.params,cash:b.cash};presetStore.push(entry);return {ok:true,status:200,json:async()=>entry};}return {ok:true,status:200,json:async()=>url.endsWith("/v1/catalog")?catalog:{source_options:[{id:"auto",label:"자동 선택"}],period_options:[{id:"blackswan",last_day:3908,enabled:false}]}};},setTimeout,setInterval:()=>0});
vm.runInContext(app,ctx);
await new Promise(r=>setImmediate(r));
$("endpoint").value=base;$("token").value=mockToken;
await vm.runInContext("login()",ctx);await new Promise(r=>setImmediate(r));
assert.match($("connection").textContent,/DB v35/);
assert.deepEqual(stored,[base]);assert.equal($("token").value,"");
assert.match($("tier-warning").textContent,/1티어가 0%/);
assert.throws(()=>vm.runInContext("switchParams(catalog.strategies[0])",ctx),/가상 0주 매수/);
$("virtual-first").checked=true;vm.runInContext("updateTierWarning()",ctx);
const got=vm.runInContext("switchParams(catalog.strategies[0])",ctx);
assert.equal(got.p.virtual_first,true);
for(const r of ["바닥","중간","천장"])assert.equal(got.p.regimes[r].tiers[0].share,"0");
assert.match($("tier-warning").textContent,/가상 0주/);
const r={id:"fake",metrics:{initial_equity:"10000",final_equity:"10000",sessions:2,total_return:0,mdd:0,filled_orders:0,buy_orders:0,sale_orders:0,holding_sessions:0,cash_only_sessions:2,fees:"0"},config:{spec:{params,strategy:"universal_switch",strategy_version:"1.1",symbols:["SOXL"],benchmark:"SOXX"},dataset_id:"actual",data_version:35,price_precision:"tick",data_provenance:{}},range:{start:"2026-12-03",end:"2026-12-04",original_start:"2026-12-03",original_end:"2026-12-04",filtered:false,fictional:false},series:[{session:"2026-12-03",equity:"10000",wealth:1,benchmark:1,dd:0,underwater:0},{session:"2026-12-04",equity:"10000",wealth:1,benchmark:1.5,dd:0,underwater:0}],months:[{period:"2026-12",return:0}],years:[{period:"2026",return:0,mdd:0,winning_months:0,observed_months:1,final_equity:"10000"}],month_stats:{count:1,wins:0,win_rate:0,mean:0},year_stats:{count:0,wins:0},trades:[],recovery:{worst:null,needed:0},notes:[]};
ctx.mockResult=r;vm.runInContext("render(mockResult)",ctx);
assert.match($("no-trade-warning").textContent,/실제 체결 0건/);
assert.match($("no-trade-warning").textContent,/가상 진입 꺼짐/);
assert.equal($("benchmark-legend").textContent,"기준 종목 (SOXX)");
assert.equal($("no-trade-warning").hidden,false);
ctx.mockResult={...r,metrics:{...r.metrics,filled_orders:2,holding_sessions:1,final_equity:"11000",total_return:.1}};
vm.runInContext("render(mockResult)",ctx);assert.equal($("no-trade-warning").hidden,true);
assert.equal($("final").textContent,"$11,000.00");
// All three chart cursors share the same full-resolution trading day, including local tooltips.
const chartFixture={...r,series:[
  {session:"2026-12-01",equity:"10100",wealth:1.01,benchmark:1.02,dd:0,underwater:0,cash:"500",return:.01},
  {session:"2026-12-02",equity:"9090",wealth:.909,benchmark:.99,dd:-.1,underwater:1,cash:"1000",return:-.1},
  {session:"2026-12-03",equity:"11000",wealth:1.1,benchmark:null,dd:0,underwater:0,cash:"1200",return:.210121}
]};
ctx.chartFixture=chartFixture;
vm.runInContext("render(chartFixture)",ctx);
const chartIds=["equitychart","ddchart","underchart"];
const chartSvg=id=>$(id).children[0],chartTip=id=>$(id).children[1];
const lines=id=>chartSvg(id).children.filter(n=>n.tag==="line"&&n["stroke-dasharray"]);
const markers=id=>chartSvg(id).children.filter(n=>n.tag==="circle");
const tipValues=id=>chartTip(id).children.slice(1).map(n=>n.children[1].textContent);
function hoverChart(id,x){const g=chartSvg(id);g.getBoundingClientRect=()=>({left:100,width:600,top:0,height:360});g.onpointermove({clientX:100+2*x});}
assert.equal($("cursor-date").textContent,"2026-12-03");
assert.equal($("cursor-equity").textContent,"$11,000.00");
assert.equal($("cursor-benchmark").textContent,"—");
assert.equal($("cursor").dataset.selected,"false");
hoverChart("ddchart",173);
assert.equal($("cursor-date").textContent,"2026-12-02");
assert.equal($("cursor-equity").textContent,"$9,090.00");
assert.equal($("cursor-return").textContent,"-9.10%");
assert.equal($("cursor-daily").textContent,"-10.00%");
assert.equal($("cursor-benchmark").textContent,"-1.00%");
assert.equal($("cursor-dd").textContent,"-10.00%");
assert.equal($("cursor-underwater").textContent,"1일");
assert.equal($("cursor-cash").textContent,"$1,000.00");
assert.equal($("cursor").dataset.selected,"true");
assert.equal($("cursor-dd").className,"loss");
for(const id of chartIds){
  assert.equal(lines(id)[0].visibility,"visible");assert.equal(lines(id)[0].x1,"173");
  assert.equal(lines(id)[0].x1,lines(id)[0].x2);
  assert.ok(markers(id).every(n=>n.visibility==="visible"&&n.cx==="173"));
  assert.equal(chartTip(id).hidden,id!=="ddchart");
}
assert.deepEqual(tipValues("ddchart"),["-10.00%"]);
hoverChart("underchart",173);
assert.equal(chartTip("ddchart").hidden,true);assert.equal(chartTip("underchart").hidden,false);
assert.deepEqual(tipValues("underchart"),["1일"]);
chartSvg("ddchart").onpointerleave();assert.equal($("cursor-date").textContent,"2026-12-02");
hoverChart("equitychart",288);
assert.equal($("cursor-date").textContent,"2026-12-03");
assert.deepEqual(tipValues("equitychart"),["$11,000.00","—"]);
assert.equal(markers("equitychart")[1].visibility,"hidden");
chartSvg("equitychart").onpointerleave();
assert.equal($("cursor").dataset.selected,"false");
for(const id of chartIds){assert.equal(chartTip(id).hidden,true);assert.equal(lines(id)[0].visibility,"hidden");}
$("scale").value="return";vm.runInContext("charts()",ctx);hoverChart("equitychart",173);
assert.deepEqual(tipValues("equitychart"),["-9.10%","-1.00%"]);
chartSvg("equitychart").onkeydown({key:"Home",preventDefault(){}});
assert.equal($("cursor-date").textContent,"2026-12-01");
chartSvg("equitychart").onkeydown({key:"ArrowRight",preventDefault(){}});
assert.equal($("cursor-date").textContent,"2026-12-02");
chartSvg("equitychart").onkeydown({key:"Escape"});
assert.equal($("cursor-date").textContent,"2026-12-03");
ctx.chartFixture={...chartFixture,range:{...chartFixture.range,fictional:true},series:chartFixture.series.map((s,i)=>({...s,annotation:{scenario_day:120+i}}))};
vm.runInContext("render(chartFixture)",ctx);hoverChart("underchart",173);
assert.equal($("cursor-date").textContent,"가상 D121");
assert.equal(chartTip("underchart").children[0].textContent,"가상 D121");
ctx.chartFixture={...chartFixture,series:[chartFixture.series[0]]};
vm.runInContext("render(chartFixture)",ctx);hoverChart("ddchart",288);
assert.equal($("cursor-date").textContent,"2026-12-01");
assert.equal(lines("ddchart")[0].x1,"58");
ctx.chartFixture={...chartFixture,series:[]};
vm.runInContext("render(chartFixture)",ctx);
assert.equal($("cursor-date").textContent,"—");
assert.equal($("cursor-equity").textContent,"—");
assert.equal($("equitychart").children[0].textContent,"데이터 없음");
$("scale").value="log";vm.runInContext("render(mockResult)",ctx);
console.log("PASS: synchronized date cursor, chart-local tooltips/markers, cash and daily/cumulative returns, benchmark gaps, keyboard, scale, scenario date, one/zero sessions");
$("disconnect").onclick();assert.equal($("connection").textContent,"미연결");assert.equal(prefs.get("quantlab.browser-credential-preference.v1"),"off");
let n=requests.length;await vm.runInContext("restoreBrowserCredential()",ctx);assert.equal(requests.length,n);
$("remember").checked=true;$("endpoint").value="";await vm.runInContext("restoreBrowserCredential()",ctx);
assert.match($("connection").textContent,/DB v35/);
assert.equal(stored.length,1);
assert.equal(JSON.stringify([...prefs]).includes(mockToken),false);
$("strategy").value="ibs";vm.runInContext("chooseStrategy()",ctx);
assert.equal($("individual-editor").hidden,false);
vm.runInContext('individualFields.find(f=>f.path.join(".")==="regimes.상승장.split").input.value="5"; syncIndividual()',ctx);
vm.runInContext('individualFields.find(f=>f.path.join(".")==="regimes.상승장.buy").input.value="22.5"; syncIndividual()',ctx);
assert.equal(vm.runInContext('readIndividual().regimes["상승장"].split',ctx),5);
assert.equal(vm.runInContext('readIndividual().regimes["상승장"].buy',ctx),.225);
$("preset-name").value="Mock personal IBS";await vm.runInContext("savePreset()",ctx);
assert.equal($("strategy").value,"user_0");assert.equal(presetStore[0].params.regimes["상승장"].split,5);assert.match($("preset-status").textContent,/저장 완료/);
assert.equal(vm.runInContext('readIndividual().regimes["상승장"].buy',ctx),.225);
$("strategy").value="dongpa";vm.runInContext("chooseStrategy()",ctx);
vm.runInContext('individualFields.find(f=>f.path.join(".")==="regimes.AG.hold").input.value="12"; syncIndividual()',ctx);
assert.equal(vm.runInContext('readIndividual().regimes.AG.hold',ctx),12);
$("strategy").value="wtr";vm.runInContext("chooseStrategy()",ctx);
vm.runInContext('individualFields.find(f=>f.k==="buy_rates").input.value="0, 25, 50, 100, 200";syncIndividual()',ctx);
assert.equal(vm.runInContext('readIndividual().buy_rates[1]',ctx),.25);
vm.runInContext('individualFields.find(f=>f.k==="buy_rates").input.value="x";try{syncIndividual()}catch{}',ctx);
assert.throws(()=>vm.runInContext('readIndividual()',ctx),/숫자/);
console.log("PASS: editable IBS/dongpa/WTR, named server preset serialization and reload, invalid input rejected");
console.log("PASS: native credential attributes/store/restore/opt-out; zero first-tier validation, virtual flag & exact parameters, chart legend, no-trade warning");

$("nav-tracking").onclick();await new Promise(r=>setImmediate(r));
assert.equal($("tracking-panel").hidden,false);assert.equal($("tracking-preset").value,"6t");
assert.deepEqual($("tracking-preset").children.map(x=>x.value),catalog.strategies.map(x=>x.id));
assert.match($("tracking-preset").children[0].textContent,/기본/);
assert.match($("tracking-preset").children.at(-1).textContent,/내 프리셋/);
assert.equal($("tracking-start").value,"2026-12-04");assert.equal($("tracking-register").disabled,false);
assert.equal($("tracking-cash").value,"$10,000.00");
assert.equal($("tracking-tags-input").disabled,false);
$("tracking-tags-input").value="#실전 #SOXL, 실전";
await $("tracking-form").onsubmit({preventDefault(){}});
assert.deepEqual(tagStore.track_test,["실전","SOXL"]);
assert.equal(trackStore.length,1);assert.match($("tracking-status").textContent,/추적 등록 완료/);
const seedTrack=structuredClone(trackStore[0]);
const cardById=id=>$("tracking-list").children.find(x=>x.dataset.trackId===id);
const actions=(id=$("tracking-list").children[0].dataset.trackId)=>cardById(id).children.find(x=>x.className==="tracking-actions").children;
const historyPanel=id=>cardById(id)?.children.find(x=>x.className==="tracking-history-panel");
const metric=(label)=>$("tracking-list").children[0].children.find(x=>x.className==="tracking-grid").children.find(x=>x.children[0].textContent===label)?.children[1].textContent;
assert.equal(metric("CAGR (연복리)"),"+37.42%");
assert.equal(metric("MDD (최대 낙폭)"),"-2.00%");
trackStore[0].latest_snapshot.cagr=null;trackStore[0].latest_snapshot.sessions=1;
await $("tracking-reload").onclick();assert.equal(metric("CAGR (연복리)"),"—");
trackStore[0].latest_snapshot.cagr=.3742;trackStore[0].latest_snapshot.sessions=250;
await $("tracking-reload").onclick();assert.equal(metric("CAGR (연복리)"),"+37.42%");
await actions()[1].onclick();assert.ok(historyPanel("track_test"));
assert.equal(actions()[1]["aria-expanded"],"true");
const ht=historyPanel("track_test").children.at(-1).children[0].children;
assert.equal(ht[0].children[0].children[4].textContent,"CAGR");
assert.equal(ht[1].children[0].children[4].textContent,"+37.42%");
const beforeClose=requests.length;
await actions()[1].onclick();assert.equal(historyPanel("track_test"),undefined);
assert.equal(requests.length,beforeClose);
await actions()[1].onclick();assert.ok(historyPanel("track_test"));
await historyPanel("track_test").children[0].children[1].onclick();
assert.equal(historyPanel("track_test"),undefined);
await actions()[2].onclick();assert.match($("tracking-status").textContent,/갱신 확인/);
await actions()[3].onclick();assert.equal(trackStore[0].enabled,false);assert.equal(actions()[2].disabled,true);
await actions()[3].onclick();assert.equal(trackStore[0].enabled,true);
await actions()[0].onclick();assert.equal($("tracking-panel").hidden,true);
assert.match($("runname").textContent,/데일리 추적/);assert.equal($("filter").disabled,true);
$("nav-tracking").onclick();await new Promise(r=>setImmediate(r));
ctx.window.confirm=()=>false;await actions()[4].onclick();assert.equal(trackStore.length,1);
ctx.window.confirm=()=>true;await actions()[4].onclick();assert.equal(trackStore.length,0);assert.equal($("report").hidden,true);
$("nav-research").onclick();$("strategy").value="user_0";vm.runInContext("chooseStrategy()",ctx);await new Promise(r=>setImmediate(r));
assert.equal($("delete-preset").disabled,false);
ctx.window.confirm=()=>false;await $("delete-preset").onclick();assert.equal(presetStore.length,1);
ctx.window.confirm=()=>true;await $("delete-preset").onclick();assert.equal(presetStore.length,0);assert.equal($("delete-preset").disabled,true);
$("nav-tracking").onclick();await new Promise(r=>setImmediate(r));
assert.equal($("tracking-preset").children.length,4);assert.equal($("tracking-register").disabled,false);
// Reorder three real rendered mock cards using drag, then the accessible move button.
trackStore.push(...["a","b","c"].map(id=>({...seedTrack,id,label:"Track "+id})));
await $("tracking-reload").onclick();
const ids=()=>$("tracking-list").children.map(x=>x.dataset.trackId);
const controls=(id)=>$("tracking-list").children.find(x=>x.dataset.trackId===id).children[0].children[1].children;
assert.deepEqual(ids(),["a","b","c"]);
assert.equal(controls("a")[1].disabled,true);
assert.equal(controls("c")[2].disabled,true);
// Details belong to the selected card, never a separate list-footer panel.
assert.doesNotMatch(html,/id="tracking-history-panel"/);
trackStore.find(t=>t.id==="b").latest_snapshot={...seedTrack.latest_snapshot,equity:"22222"};
trackStore.find(t=>t.id==="c").latest_snapshot={...seedTrack.latest_snapshot,equity:"33333"};
await actions("b")[1].onclick();
assert.equal(historyPanel("a"),undefined);assert.equal(historyPanel("c"),undefined);
assert.equal(historyPanel("b").children.at(-1).children[0].children[1].children[0].children[1].textContent,"$22,222.00");
await actions("c")[1].onclick();
assert.equal(historyPanel("b"),undefined);
assert.equal(historyPanel("c").children.at(-1).children[0].children[1].children[0].children[1].textContent,"$33,333.00");
const before=requests.length,dt={setData(k,v){this.value=v;}};
controls("c")[0].ondragstart({dataTransfer:dt,preventDefault(){}});
assert.equal(dt.value,"c");
const target=$("tracking-list").children[0];
target.ondragover({dataTransfer:dt,clientY:10,preventDefault(){}});
assert.equal(target.dataset.drop,"before");
target.ondrop({clientY:10,preventDefault(){}});
assert.deepEqual(ids(),["c","a","b"]);
assert.ok(historyPanel("c"));assert.equal(historyPanel("a"),undefined);
assert.equal(requests.length,before);
const orderKey="quantlab.track-order.v1:"+base;
assert.equal(prefs.get(orderKey),'["c","a","b"]');
await $("tracking-reload").onclick();assert.deepEqual(ids(),["c","a","b"]);
controls("c")[2].onclick();assert.deepEqual(ids(),["a","c","b"]);
assert.equal(prefs.get(orderKey),'["a","c","b"]');
assert.ok(historyPanel("c"));
// Newly registered cards append at the bottom; removed cards cannot reappear.
trackStore.push({...seedTrack,id:"d",label:"Track d"});trackStore.splice(1,1);
await $("tracking-reload").onclick();assert.deepEqual(ids(),["a","c","d"]);
assert.deepEqual(trackStore.map(t=>t.id),["a","c","d"]);
assert.ok(historyPanel("c"));
trackStore.splice(trackStore.findIndex(t=>t.id==="c"),1);
await $("tracking-reload").onclick();assert.equal(historyPanel("c"),undefined);
assert.equal(vm.runInContext("openTrackHistory",ctx),null);
await actions("a")[1].onclick();assert.ok(historyPanel("a"));
// Tags loaded from the authenticated server, client filters never request research.
tagStore={a:["실전","SOXL"],d:["과거","SOXL"]};
await $("tracking-reload").onclick();
const filterButton=key=>$("tracking-tag-filters").children.find(x=>x.dataset.tagFilter===key);
assert.equal(filterButton("tag:SOXL").children[1].textContent,"2");
assert.equal(filterButton("tag:실전").children[1].textContent,"1");
const filterRequests=requests.length;
filterButton("tag:실전").onclick();assert.deepEqual(ids(),["a"]);
assert.equal(controls("a")[1].disabled,true);assert.equal(controls("a")[2].disabled,true);
filterButton("tag:과거").onclick();assert.deepEqual(ids(),["d"]);
filterButton("tag:SOXL").onclick();assert.deepEqual(ids(),["a","d"]);
assert.equal(requests.length,filterRequests);
const tagRow=id=>cardById(id).children.find(x=>x.className==="tracking-tag-row");
tagRow("a").children.at(-1).onclick();
let editor=cardById("a").children.find(x=>x.className==="tracking-tag-editor");
editor.children[0].value="#실전 #장기검증 #장기검증";editor.children[0].oninput();
const tagWrites=requests.length;
await editor.onsubmit({preventDefault(){}});
assert.deepEqual(tagStore.a,["실전","장기검증"]);
assert.equal(requests.length,tagWrites+1);
assert.match(requests.at(-1).url,/tracking-tags\/a$/);
assert.deepEqual(ids(),["d"]);
filterButton("tag:장기검증").onclick();assert.deepEqual(ids(),["a"]);
await $("tracking-reload").onclick();assert.deepEqual(ids(),["a"]);
tagRow("a").children.at(-1).onclick();
editor=cardById("a").children.find(x=>x.className==="tracking-tag-editor");
editor.children[0].value="";editor.children[0].oninput();await editor.onsubmit({preventDefault(){}});
assert.deepEqual(tagStore.a,[]);assert.deepEqual(ids(),["a","d"]);
filterButton("untagged").onclick();assert.deepEqual(ids(),["a"]);
tagEndpointEnabled=false;await $("tracking-reload").onclick();
assert.deepEqual(ids(),["a","d"]);assert.equal($("tracking-tags-input").disabled,true);
assert.match($("tracking-tags-note").textContent,/서버 업데이트/);
tagEndpointEnabled=true;
console.log("PASS: server tag registration/edit/clear/reload, multiple tags, zero-network filters, missing route fallback");
$("disconnect").onclick();assert.equal(vm.runInContext("openTrackHistory",ctx),null);assert.equal($("tracking-list").children.length,0);
assert.equal(prefs.get(orderKey),'["a","c","b"]');
console.log("PASS: drag/drop and arrow ordering, local persistence/reload, new/deleted tracks, no server mutation");
console.log("PASS: inline history beneath selected card, correct rows, toggle/close, follows reordered card, removed/disconnect cleared");
console.log("PASS: all presets, track registration/history/report/refresh/pause, independent confirmed deletions, disconnect");

// Authenticated source corrections for exact base strategy only.
ctx.sourceLink={url:"https://docs.google.com/spreadsheets/d/mock_verified_sheet/edit#gid=123",label:"Verified reference",note:"Display only"};
vm.runInContext("strategySources={'9t_rsi':sourceLink};catalog={strategies:[{id:'9t_rsi',label:'9T',saved:false},{id:'user_a',label:'Personal',saved:true}]};tracks=[{id:'track_9',preset_id:'9t_rsi'}]",ctx);
assert.equal(vm.runInContext("verifiedStrategySource({label:'9T'}).url",ctx),ctx.sourceLink.url);
assert.equal(vm.runInContext("verifiedStrategySource({source_strategy_id:'9t_rsi',label:'custom'}).url",ctx),ctx.sourceLink.url);
assert.equal(vm.runInContext("verifiedStrategySource({tracking_id:'track_9'}).url",ctx),ctx.sourceLink.url);
assert.equal(vm.runInContext("verifiedStrategySource({saved_preset_id:'user_a',label:'9T'})",ctx),null);
assert.equal(vm.runInContext("verifiedStrategySource({source_strategy_id:'user_a',label:'9T'})",ctx),null);
assert.equal(vm.runInContext("verifiedStrategySource({label:'unknown'})",ctx),null);
console.log("PASS: authenticated strategy references override base source only; personal presets untouched");

// Manual market refresh is authenticated, single request, and updates dates without resetting custom ranges.
ctx.marketCatalog=catalog;ctx.marketBase=base;ctx.marketToken=mockToken;
vm.runInContext("token=marketToken;base=marketBase;catalog={...marketCatalog};clearMarketStatus()",ctx);
$("end").value="2025-12-31";$("tracking-start").value="2026-12-04";
await vm.runInContext("refreshMarketStatus(true)",ctx);
assert.equal($("market-update").disabled,false);
const marketBefore=requests.filter(r=>r.url.endsWith("/v1/market-update")&&r.init.method==="POST").length;
$("market-update").onclick();
await new Promise(r=>setImmediate(r));
assert.equal($("market-update").disabled,true);
$("market-update").onclick();
assert.equal(requests.filter(r=>r.url.endsWith("/v1/market-update")&&r.init.method==="POST").length,marketBefore+1);
marketState={...marketState,state:"succeeded",latest:"2026-12-07",oldest:"2026-12-07",data_version:59};
await vm.runInContext("refreshMarketStatus(true)",ctx);
assert.equal($("market-latest").textContent,"2026-12-07");
assert.equal($("tracking-start").value,"2026-12-07");
assert.equal($("end").value,"2025-12-31");
assert.equal($("market-update").disabled,false);
marketState={...marketState,state:"failed",last_collection_error:{symbol:"QQQ",target:"2026-12-08",detail:"Nasdaq missing"}};
await vm.runInContext("refreshMarketStatus(true)",ctx);
assert.match($("market-update-status").textContent,/Nasdaq missing/);
marketEndpointEnabled=false;
await vm.runInContext("refreshMarketStatus(true)",ctx);
assert.equal($("market-update").disabled,true);
assert.match($("market-update-status").textContent,/설치/);
console.log("PASS: authenticated manual market request, duplicate guard, result/polling, custom-date retention, error and legacy API fallback");

// The initial calculation can be pending; closing the browser doesn't lose its registration.
trackStore=[{id:"track_pending",preset_id:"6t",label:"Pending 6T",symbol:"SOXL",signal_symbol:"SOXX",start:"2026-12-03",source:"auto",cash:"10000",enabled:true,status:"pending",last_session:null,latest_snapshot:null}];
vm.runInContext('catalog=marketCatalog;setView("tracking");tracks=[];tagFilter=null;tagEditor=null;openTrackHistory=null;trackingBusy=false',ctx);
await vm.runInContext("pollTracking()",ctx);
assert.ok(cardById("track_pending").children.some(x=>String(x.textContent).includes("최초 원장 계산 대기")));
trackStore[0]={...trackStore[0],status:"ok",last_session:"2026-12-07",latest_snapshot:{session:"2026-12-07",data_version:59,equity:"10000",holdings:{},cash:"10000",sessions:2}};
await vm.runInContext("pollTracking()",ctx);
assert.match($("tracking-status").textContent,/최초 원장 계산 완료/);
assert.ok(cardById("track_pending"));
console.log("PASS: pending registration and asynchronous initial completion polling");

// Display-only version mapping: live DB, historical reports and tracking snapshots.
revisionEndpointEnabled=true;marketEndpointEnabled=true;
vm.runInContext("resetRevisionLabels()",ctx);
marketState={...marketState,state:"idle",last_collection_error:null,data_version:59};
const revRequests=()=>requests.filter(r=>r.url.includes("/v1/data-revision/")).length;
let revBefore=revRequests();
await vm.runInContext("refreshMarketStatus(true)",ctx);
await new Promise(r=>setImmediate(r));
assert.equal($("connection").textContent,"연결 · DB v59");
assert.match($("market-coverage").textContent,/DB v59/);
assert.match($("connection").title,/59/);
assert.equal(vm.runInContext("catalog.data_version",ctx),59);
assert.equal(revRequests(),revBefore);
await vm.runInContext("refreshMarketStatus(true)",ctx);
assert.equal(revRequests(),revBefore);
vm.runInContext("renderTracks()",ctx);
await new Promise(r=>setImmediate(r));
assert.ok(cardById("track_pending").children.some(x=>String(x.textContent).includes("DB v1.261208-24")));
ctx.revisionReport={...r,config:{...r.config,data_version:"source-v2+actual:35"}};
vm.runInContext("render(revisionReport)",ctx);
await new Promise(r=>setImmediate(r));
assert.match($("subtitle").textContent,/source-v2\+actual:1\.261205-24/);
assert.match($("provenance").title,/source-v2\+actual:35/);
assert.equal(vm.runInContext("active.config.data_version",ctx),"source-v2+actual:35");
marketState={...marketState,data_version:60};
await vm.runInContext("refreshMarketStatus(true)",ctx);
await new Promise(r=>setImmediate(r));
assert.equal($("connection").textContent,"연결 · DB v60");
assert.match($("subtitle").textContent,/1\.261205-24/);
revisionEndpointEnabled=false;
vm.runInContext("resetRevisionLabels()",ctx);
await vm.runInContext("refreshMarketStatus(true)",ctx);
await new Promise(r=>setImmediate(r));
assert.equal($("connection").textContent,"연결 · DB v60");
revBefore=revRequests();await vm.runInContext("refreshMarketStatus(true)",ctx);
assert.equal(revRequests(),revBefore);
console.log("PASS: readable market revisions, archived as-of labels, cached and legacy fallback, unchanged calculation IDs");

// Integrated portfolio registration preserves the frozen run ID and virtual funding.
vm.runInContext("trackingControls()",ctx);
$("portfolio-track-run").value="f".repeat(64);$("portfolio-track-name").value="Test portfolio";$("portfolio-track-start").value="2026-12-07";$("portfolio-track-cash").value="100000";
await $("portfolio-track-form").onsubmit({preventDefault(){}});
const portfolioReq=requests.find(r=>r.url.endsWith("/v1/tracking")&&r.init.method==="POST"&&JSON.parse(r.init.body).portfolio_run_id);
assert.deepEqual(JSON.parse(portfolioReq.init.body),{portfolio_run_id:"f".repeat(64),label:"Test portfolio",start:"2026-12-07",cash:"100000"});
assert.ok(cardById("track_portfolio"));
console.log("PASS: integrated portfolio registration");
