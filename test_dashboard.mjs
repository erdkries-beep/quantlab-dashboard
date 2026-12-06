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
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;if(this.tag==="select")this.value=children[0]?.value||"";}
  setAttribute(k,v){this[k]=String(v);}
  addEventListener(){}
  scrollIntoView(){}
}
const map=new Map([...html.matchAll(/<([a-z]+)[^>]*\bid="([^"]+)"/g)].map(m=>[m[2],new Node(m[1])]));
map.get("period").value="historical";map.get("scale").value="log";map.get("theme").value="domestic";map.get("cash").value="10000";
const $=s=>{if(!map.has(s))map.set(s,new Node());return map.get(s);};
const prefs=new Map(),mockToken="test-only-credential-not-real-123456789",base="https://research.test/quantlab-api",stored=[];
const regimes=Object.fromEntries(["바닥","중간","천장"].map(n=>[n,{tiers:[{share:"0",buy:"-0.03",sell:"0.01",hold:5},...Array.from({length:5},()=>({share:"0.2",buy:"0.01",sell:"0.02",hold:10}))],buy_on_moc:true,fixed_quantity:false,no_buy_on_sale:false}]));
const params={symbol:"SOXL",signal_symbol:"SOXX",regimes,virtual_first:false,indicator:"rsi_wilder",lookback:14,lower:"45",upper:"69"};
const catalog={strategies:[{id:"6t",label:"Mock 6T",cash:"10000",params,switch:true}],symbols:["SOXL","SOXX"],indicators:[{id:"rsi_wilder",label:"RSI",threshold_unit:"rsi_points",lookback_unit:"weeks"}],latest:"2026-12-04",data_version:35};
let requests=[],saved=null;
const credentials={get:async()=>saved,store:async c=>{stored.push(c.id);saved=c;return c;},preventSilentAccess:async()=>{}};
class PasswordCredential{constructor(v){Object.assign(this,v,{type:"password"});}}
const ctx=vm.createContext({console,URL,URLSearchParams,Intl,Node,document:{getElementById:$,createElement:t=>new Node(t),createElementNS:(ns,t)=>new Node(t),createTextNode:t=>t,querySelectorAll:()=>[],documentElement:new Node()},window:{PasswordCredential,addEventListener(){},print(){}},PasswordCredential,navigator:{credentials},localStorage:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)},fetch:async (url,init)=>{requests.push({url,init});assert.equal(init.headers.Authorization,"Bearer "+mockToken);return {ok:true,status:200,json:async()=>url.endsWith("/v1/catalog")?catalog:{source_options:[{id:"auto",label:"자동 선택"}],period_options:[{id:"blackswan",last_day:3908,enabled:false}]}};},setTimeout});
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
$("disconnect").onclick();assert.equal($("connection").textContent,"미연결");assert.equal(prefs.get("quantlab.browser-credential-preference.v1"),"off");
let n=requests.length;await vm.runInContext("restoreBrowserCredential()",ctx);assert.equal(requests.length,n);
$("remember").checked=true;$("endpoint").value="";await vm.runInContext("restoreBrowserCredential()",ctx);
assert.match($("connection").textContent,/DB v35/);
assert.equal(stored.length,1);
assert.equal(JSON.stringify([...prefs]).includes(mockToken),false);
console.log("PASS: native credential attributes/store/restore/opt-out; zero first-tier validation, virtual flag & exact parameters, chart legend, no-trade warning");
