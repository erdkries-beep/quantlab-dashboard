"use strict";
const $=id=>document.getElementById(id), el=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;};
const fmt=(v,d=2)=>v==null||!Number.isFinite(Number(v))?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:d,minimumFractionDigits:d});
const pct=v=>v==null?"—":(v>0?"+":"")+fmt(v*100)+"%", usd=v=>v==null?"—":"$"+fmt(v), days=v=>v==null?"—":fmt(v,Number.isInteger(v)?0:1)+"일", tone=v=>v>0?"gain":v<0?"loss":"";
let token="",base="",catalog=null,active=null,full=null,pins=[],options=null,preview=!!window.__QL_PREVIEW__,optionSeq=0;
let restoredDraft=null,restoringConditions=false;
let strategySources={};
const status=t=>{$("status").textContent=t;$("editor-status").textContent=t;};
function select(id,items,value){const s=$(id);s.replaceChildren(...items.map(o=>{let e=el("option",o.label);e.value=o.id;e.disabled=o.enabled===false;return e;}));if(value&&items.some(o=>o.id===value))s.value=value;}
async function api(path,body){const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{"Authorization":"Bearer "+token,...(body!==undefined?{"Content-Type":"application/json"}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",referrerPolicy:"no-referrer",redirect:"error",credentials:"omit"});if(r.status===404||r.status===410){const e=Error("API 주소가 올바르지 않습니다. /quantlab-api까지 입력하세요.");e.httpStatus=r.status;throw e;}let data;try{data=await r.json();}catch{throw Error("API 응답을 확인하세요.");}if(!r.ok){const e=Error(typeof data.detail==="string"?data.detail:"요청을 확인하세요.");e.httpStatus=r.status;throw e;}return data;}

// Display the human-readable revision, while all API and engine payloads retain
// their exact numeric batch IDs. Cache immutable lookups only for this login.
let revisionEpoch=0,revisionCache=new Map(),revisionPending=new Map(),revisionRetry=new Map();
function resetRevisionLabels(){revisionEpoch++;revisionCache.clear();revisionPending.clear();revisionRetry.clear();}
function revisionParts(raw){
  const str=String(raw??"—"),tail=str.match(/^(.*\+actual:)([0-9]+)$/),number=tail?Number(tail[2]):/^\d+$/.test(str)?Number(str):null;
  return {id:Number.isSafeInteger(number)&&number>=0?number:null,lead:tail?tail[1]:""};
}
function labelRevision(node,prefix,raw,suffix="",live=false){
  const {id,lead}=revisionParts(raw),fallback=String(raw??"—"),epoch=revisionEpoch;
  // The marker prevents a slow historical lookup from overwriting a new result.
  const key=epoch+"|"+live+"|"+prefix+"|"+fallback+"|"+suffix;node.dataset.revisionKey=key;
  node.title=live?"한국시간 수집일 · 최신 거래일에 처음 수집한 일봉 수":id===null?"":"정확한 데이터 버전 ID: "+fallback+" · 표시 날짜는 한국시간 반영일";
  const cacheKey=live?"daily:"+id:id;
  const apply=label=>{
    if(epoch!==revisionEpoch||node.dataset.revisionKey!==key)return;
    if(live){
      node.textContent=prefix+(label||"확인 중")+suffix;
    }else node.textContent=prefix+(label?lead+label:fallback)+suffix;
  };
  apply(revisionCache.get(cacheKey));
  if(id===null||!token||preview||revisionCache.has(cacheKey)||(revisionRetry.get(cacheKey)||0)>Date.now())return;
  let pending=revisionPending.get(cacheKey);
  if(!pending){
    pending=api((live?"/v1/daily-collection/":"/v1/data-revision/")+id).then(r=>{
      if(epoch!==revisionEpoch)return null;
      const value=live?r?.label:r?.revision;
      const valid=live?/^\d{8}-[1-9]\d*$/:/^\d+\.\d{6}-\d+$/;
      const label=r?.batch_id===id&&typeof value==="string"&&valid.test(value)?value:null;
      if(label){revisionCache.set(cacheKey,label);revisionRetry.delete(cacheKey);}
      else revisionRetry.set(cacheKey,Date.now()+60000);
      return label;
    }).catch(()=>{if(epoch===revisionEpoch)revisionRetry.set(cacheKey,Date.now()+60000);return null;})
      .finally(()=>{if(epoch===revisionEpoch)revisionPending.delete(cacheKey);});
    revisionPending.set(cacheKey,pending);
  }
  void pending.then(apply);
}

function showLiveDbVersion(version){
  labelRevision($("connection"),"연결 · DB ",version,"",true);
}

let marketChecking=false,marketActive=false,marketSupported=false,marketLastCheck=0;
function clearMarketStatus(){
  marketActive=false;marketSupported=false;marketLastCheck=0;
  $("market-update").disabled=true;$("market-update").textContent="최신 일봉 업데이트";
  $("market-latest").textContent="—";$("market-coverage").dataset.revisionKey="";$("market-coverage").textContent="API 연결 후 확인";
  $("market-update-status").textContent="정기 수집 일정과 무관하게 서버에서 수집할 수 있습니다.";
}
function renderMarketStatus(s){
  if(!s||!["idle","queued","running","succeeded","failed","busy"].includes(s.state))throw Error("일봉 갱신 API 응답 확인");
  marketSupported=true;marketActive=["queued","running"].includes(s.state);
  const batch=revisionParts(s.data_version).id,previousBatch=revisionParts(catalog?.data_version).id;
  const latestBatch=batch!==null&&(previousBatch===null||batch>=previousBatch);
  $("market-latest").textContent=(latestBatch?s.latest:catalog?.latest)||"—";
  if(s.symbols&&latestBatch){
    labelRevision($("market-coverage"),"최신 날짜 보유 "+s.at_latest+"/"+s.symbols+"종목 · Nasdaq 확정 "+
      (s.verified_at_latest??"—")+"/"+s.at_latest+" · DB ",batch,
      s.oldest&&s.oldest!==s.latest?" · 일부 종목 "+s.oldest+"까지":"",true);
  }else if(!s.symbols||batch===null){
    $("market-coverage").dataset.revisionKey="";
    $("market-coverage").textContent="DB 상태 확인 필요";
  }
  const error=s.last_collection_error;
  let message=marketActive?(s.stage||"대기")+" · 서버에서 실행 중":s.message||"수집 요청은 기존 정기 일정과 별개로 실행됩니다.";
  if(error&&(s.state==="failed"||error.target>s.latest))message+=" · 최근 실패: "+error.symbol+" "+error.target+" · "+error.detail;
  $("market-update-status").textContent=message;
  $("market-update-status").dataset.state=s.state;
  $("market-update").textContent=marketActive?"일봉 업데이트 중…":"최신 일봉 업데이트";
  $("market-update").disabled=marketActive||!token;
  // Advance dates only if they followed the previous latest session; keep custom
  // research dates and parameters intact.
  if(catalog&&s.latest&&latestBatch){
    const previous=catalog.latest;
    if($("end").value===previous||!$("end").value)$("end").value=s.latest;
    if($("tracking-start").value===previous||!$("tracking-start").value)$("tracking-start").value=s.latest;
    $("tracking-start").max=s.latest;
    catalog={...catalog,latest:s.latest,data_version:s.data_version};
    showLiveDbVersion(batch);
  }
}
async function refreshMarketStatus(force=false,submit=false){
  if(preview||!token||!catalog||marketChecking)return;
  if(!force&&!marketActive&&Date.now()-marketLastCheck<60000)return;
  const currentToken=token,currentBase=base;
  marketChecking=true;marketLastCheck=Date.now();
  if(submit){$("market-update").disabled=true;$("market-update-status").textContent="서버에 수집 요청 중…";}
  try{
    const s=await api("/v1/market-update",submit?{}:undefined);
    if(token===currentToken&&base===currentBase)renderMarketStatus(s);
  }catch(e){
    if(token!==currentToken||base!==currentBase)return;
    $("market-latest").textContent=catalog?.latest||"—";
    if(e.httpStatus===404||e.httpStatus===410){marketSupported=false;marketActive=false;$("market-update").disabled=true;$("market-update-status").textContent="수동 일봉 갱신 서비스 설치가 필요합니다.";}
    else{$("market-update-status").textContent=e.message;$("market-update").disabled=!marketSupported||marketActive;}
  }finally{marketChecking=false;}
}
$("market-update").onclick=()=>{if(marketSupported&&!marketActive&&!marketChecking)void refreshMarketStatus(true,true);};
setInterval(()=>refreshMarketStatus(),10000);

let activeJobId=null,annualLookupWaiting=false,annualLookupCancelled=false;
const pcOnly=el("input");pcOnly.type="checkbox";
const pcLabel=el("label",undefined,"ql-pc-only");pcLabel.append(pcOnly,document.createTextNode("PC 전용"));pcLabel.title="선택하면 오라클에서 실행하지 않고 PC 워커를 기다립니다.";
const cancelJob=el("button","작업 취소");cancelJob.type="button";cancelJob.disabled=true;
const recentJobs=el("button","연구 작업 목록");recentJobs.type="button";
const jobBox=el("div");jobBox.hidden=true;
const annualStatus=el("button","연도별 원장");annualStatus.type="button";
annualStatus.onclick=async()=>{
 if(!token||preview)return;
 jobBox.hidden=false;jobBox.replaceChildren(el("p","연도별 원장 상태 조회 중…"));
 try{
   const a=await api("/v1/annual-ledgers");
   const entries=a.entries||[],selected=entries.filter(e=>e.preset_id===$("strategy").value);
   jobBox.replaceChildren(el("p","전체 "+a.total+"개 · 계산 "+a.ready+"개 · Drive 확인 "+a.archived+"개 · 오류 "+entries.filter(e=>e.status==="error").length+"개"));
   jobBox.append(el("p","선택 전략 · 각 연도 1월 1일 시작 / $10,000 / 자동 출처"));
   for(const e of selected){
     const line=el("div",e.start.slice(0,4)+" · "+(e.status==="ok"?"계산 "+(e.archived?"· Drive 보관":"· 보관 대기"):e.status==="error"?"오류: "+(e.error||"원장 확인"):"초기 계산 대기")+" "+(e.last_session||""));
     if(e.status==="ok"){
       const b=el("button","조건 불러오기");b.type="button";
       b.onclick=()=>{chooseStrategy();$("period").value="historical";$("start").value=e.start;$("end").value=e.last_session;$("cash").value="10000";$("source").value="auto";updateOptions();status("연도별 원장 조건 · 백테스트 실행 시 저장 원장 우선 조회");};
       line.append(b);
     }
     jobBox.append(line);
   }
   if(!selected.length)jobBox.append(el("p","이 전략의 등록된 연도별 원장 없음"));
 }catch(e){jobBox.replaceChildren(el("p",e.httpStatus===404?"서버에 연도별 원장 기능 설치 필요":e.message));}
};
const workerBadge=el("div","PC 워커: 로그인 후 확인","ql-worker-status");workerBadge.setAttribute("role","status");
const jobTools=el("div",undefined,"ql-worker-controls");jobTools.append(pcLabel,workerBadge,cancelJob,recentJobs,annualStatus,jobBox);$("run").insertAdjacentElement("afterend",jobTools);
let workerChecking=false;
async function refreshWorkerStatus(){
 if(preview||!token||!catalog){workerBadge.textContent="PC 워커: 로그인 후 확인";workerBadge.dataset.state="unknown";return;}
 if(workerChecking)return;workerChecking=true;const currentToken=token,currentBase=base;
 try{const w=await api("/v1/workers");if(token!==currentToken||base!==currentBase)return;
 const ready=w.workers.some(x=>x.online&&x.compatible),mismatch=w.workers.some(x=>x.online&&!x.compatible);
 workerBadge.textContent=ready?"PC 워커: ON · 연결됨":mismatch?"PC 워커: 버전 불일치":!w.enabled?"PC 워커: 서버 미설정":"PC 워커: OFF · 연결 없음";
 workerBadge.dataset.state=ready?"on":mismatch?"mismatch":"off";
 }catch{if(token===currentToken&&base===currentBase){workerBadge.textContent="PC 워커: 상태 확인 불가";workerBadge.dataset.state="unknown";}}finally{workerChecking=false;}
}
setInterval(refreshWorkerStatus,5000);
const states={queued:"대기",running:"실행 중",succeeded:"완료",failed:"실패",cancelled:"취소",timed_out:"시간 초과"};
const phases={preparing:"데이터 준비",calculating:"계산",uploading:"결과 저장"};
cancelJob.onclick=async()=>{if(annualLookupWaiting){annualLookupCancelled=true;status("원장 조회 대기 종료 · 요청된 원장 갱신은 서버에서 유지");return;}if(!activeJobId)return;try{await api("/v1/jobs/"+activeJobId+"/cancel",{});status("취소 요청 · 워커 종료 확인 중");}catch(e){status(e.message);}};
recentJobs.onclick=async()=>{jobBox.hidden=false;jobBox.replaceChildren(el("p","작업 조회 중…"));try{const list=await api("/v1/jobs");jobBox.replaceChildren(el("p",list.workers.some(w=>w.online&&w.compatible)?"PC 워커 연결됨":"PC 워커 꺼짐 또는 연결 대기"));for(const j of list.jobs){const line=el("div",j.id.slice(0,8)+" · "+(j.target==="cloud"?"Cloud":j.target==="pc"?"PC":"Oracle")+" · "+(states[j.state]||j.state)+" ");if(j.state==="queued"||j.state==="running"){const b=el("button","취소");b.type="button";b.onclick=async()=>{try{await api("/v1/jobs/"+j.id+"/cancel",{});recentJobs.click();}catch(e){status(e.message);}};line.append(b);}else if(j.state==="succeeded"){const b=el("button","결과");b.type="button";b.onclick=async()=>{try{full=await api("/v1/jobs/"+j.id+"/result");render(full);status("저장된 결과 · "+j.id.slice(0,8));}catch(e){status(e.message);}};line.append(b);}jobBox.append(line);}}catch(e){jobBox.replaceChildren(el("p",e.message));}};
async function runQueued(body){
 if(body.period_mode==="historical"&&body.source==="auto"&&/^(2002|201[1-9]|202[0-6])-01-01$/.test(body.start||"")){
   try{
     let cached=await api("/v1/annual-ledgers/lookup",body);
     if(cached.hit&&cached.report)return cached.report;
     if(cached.pending){
       annualLookupWaiting=true;annualLookupCancelled=false;cancelJob.disabled=false;
       try{
         while(cached.pending){
           status("저장 원장 증분 갱신 대기 · "+(cached.target||"최신 거래일")+(cached.requires_pc?" · PC 워커를 켜 주세요":" · 실전매매 우선"));
           await new Promise(r=>setTimeout(r,10000));
           if(annualLookupCancelled)throw Error("원장 조회 대기 종료");
           cached=await api("/v1/annual-ledgers/lookup",body);
           if(cached.hit&&cached.report)return cached.report;
         }
       }finally{annualLookupWaiting=false;cancelJob.disabled=true;}
     }
   }catch(e){if(e.httpStatus!==404)throw e;}
 }
 let j;try{j=await api("/v1/jobs",{run:body,...(pcOnly.checked?{target:"pc"}:{})});}catch(e){if(pcOnly.checked||!e.message.includes("API 주소가 올바르지 않습니다"))throw e;const legacy=await api("/v1/runs",body);if(legacy.metrics)return legacy;j=legacy;}
 activeJobId=j.id;cancelJob.disabled=false;let online=null,lastCheck=0;
 try{for(;;){if(j.state==="succeeded")return await api("/v1/jobs/"+j.id+"/result");if(["failed","timed_out","cancelled"].includes(j.state))throw Error((states[j.state]||j.state)+(j.error?" · "+j.error:""));
 if(j.target==="pc"&&j.state==="queued"&&Date.now()-lastCheck>=15000){try{const w=await api("/v1/workers");online=w.workers.some(x=>x.online&&x.compatible);}catch{}lastCheck=Date.now();}
 const p=j.progress||{};status((j.target==="cloud"?"Cloud":j.target==="pc"?"PC":"Oracle")+" · "+(j.state==="queued"?"대기 "+j.queue_position+"번"+(j.target==="pc"&&online===false?" (PC 워커를 켜 주세요)":""):(phases[p.phase]||"작업 중")+" "+(p.done||0)+"/"+(p.total||1))+" · "+j.id.slice(0,8)+(j.cancel_requested?" · 취소 중":""));
 await new Promise(r=>setTimeout(r,2000));j=await api("/v1/jobs/"+j.id);}
 }finally{activeJobId=null;cancelJob.disabled=true;}
}

function strategyChoices(){return catalog.strategies.map(s=>({id:s.id,label:s.saved?"내 프리셋 · "+s.label:s.label}));}
function showCatalog(c){catalog=c;refreshWorkerStatus();$("strategy").disabled=false;setRunDisabled(preview);select("strategy",strategyChoices());$("preset-panel").hidden=preview;for(const id of ["symbol","signal"])select(id,c.symbols.map(s=>({id:s,label:s})));select("indicator",c.indicators);$("end").value=c.latest||"";$("start").value="2015-01-02";chooseStrategy();if(typeof portfolioRefresh==="function")portfolioRefresh();}
function chooseStrategy(){restoredDraft=null;const s=catalog?.strategies.find(x=>x.id===$("strategy").value);if(!s)return;const p=s.params;$("symbol").value=p.symbol;$("signal").value=p.signal_symbol;$("cash").value=s.cash;$("switch-editor").hidden=!s.switch;$("individual-editor").hidden=!!s.switch;$("regime").hidden=!s.switch;$("params").value=JSON.stringify(s.switch?Object.fromEntries(Object.entries(p).filter(([k])=>!FORM_FIELDS.has(k))):p,null,2);$("advanced-note").textContent=s.switch?"티어·레짐·종목 설정은 오른쪽 직접 입력 화면에서 수정하세요. 이곳은 수수료·재투자·추가 주문 등 고급 설정(소수 비율)입니다.":"오른쪽 입력과 동기화되는 고급 JSON입니다. 비율은 소수 형식입니다.";if(s.switch){$("editor-preset").textContent=s.id==="free_switch"?"새 연구 템플릿 · 1T에서 자유롭게 구성하세요 (0% 매수·매도율은 입력 예시)":s.label+" 기반 · 자유롭게 수정하세요";loadRegime(p);loadTierEditor(p);}else loadIndividual(s,p);$("preset-name").value="";presetStatus(s.saved?"저장된 프리셋을 불러왔습니다. 수정 후 새 이름으로 저장할 수 있습니다.":"");updateOptions();}
// Direct percentage editor. Decimal shifts use strings, not binary rounding.
const REGIME_NAMES=["바닥","중간","천장"];
const FORM_FIELDS=new Set(["symbol","signal_symbol","indicator","lookback","lower","upper","regimes","center_base","center_monthly_factor","center_anchor","virtual_first"]);
let tierDrafts={},runBusy=false,runBlocked=true,saveBusy=false,individualFields=[],individualOriginal=null;
function setRunDisabled(blocked){runBlocked=!!blocked;$("run").disabled=runBlocked||runBusy;$("editor-run").disabled=runBlocked||runBusy||saveBusy||restoringConditions;$("run").disabled=runBlocked||runBusy||saveBusy||restoringConditions;$("individual-run").disabled=runBlocked||runBusy||saveBusy||restoringConditions;$("save-preset").disabled=preview||!token||!catalog||saveBusy||runBusy||trackingBusy||restoringConditions;$("delete-preset").disabled=preview||!token||!currentStrategy()?.saved||saveBusy||runBusy||trackingBusy||restoringConditions;}
function decimalShift(value,places=0){
  let s=String(value??"").trim().replace(/%$/,"").trim(),m=s.match(/^([+-]?)(\d*)(?:\.(\d*))?$/);
  if(!m||!(m[2]+(m[3]||""))||s.length>80)throw Error("숫자를 입력하세요.");
  let a=m[2]||"0",b=m[3]||"",digits=a+b,point=a.length+places;
  if(point<0){digits="0".repeat(-point)+digits;point=0;}if(point>digits.length)digits+="0".repeat(point-digits.length);
  let whole=(digits.slice(0,point)||"0").replace(/^0+(?=\d)/,""),frac=digits.slice(point).replace(/0+$/,"");
  return (m[1]==="-"&&(whole!=="0"||frac)?"-":"")+whole+(frac?"."+frac:"");
}
function toPercent(value){return decimalShift(value,2);}
function fromPercent(value){return decimalShift(value,-2);}
function sameNumber(a,b){try{return decimalShift(a)===decimalShift(b);}catch{return false;}}
function ratioField(value,original,kind,label){
  let raw=fromPercent(value),n=Number(raw);
  if(!Number.isFinite(n)||Math.abs(n)>10000||(kind==="share"?n<0:n<=-1))throw Error(label+(kind==="share"?"는 0 이상이어야 합니다.":"는 -100%보다 커야 합니다."));
  return original!==undefined&&sameNumber(raw,original)?original:raw;
}
function readInt(value,min,max,label){let s=String(value).trim(),n=Number(s);if(!/^\d+$/.test(s)||!Number.isSafeInteger(n)||n<min||n>max)throw Error(label+"는 "+min+"~"+max+" 사이 정수로 입력하세요.");return n;}
function inputField(value,label,kind){
  const input=el("input");input.type="text";input.inputMode=kind==="hold"?"numeric":"decimal";input.autocomplete="off";input.spellcheck=false;input.value=value??"";input.setAttribute("aria-label",label);input.placeholder=kind==="hold"?"일":"%";return input;
}
function tierTotals(name){
  const d=tierDrafts[name],target=$("tier-total-"+d.index);let total=0;
  try{for(const row of d.rows.slice(0,d.count)){const v=Number(decimalShift(row.share));if(!Number.isFinite(v)||v<0)throw Error();total+=v;}}
  catch{target.textContent="배분 합계: 입력 확인";target.dataset.over="invalid";return;}
  target.textContent="배분 합계 "+fmt(total,Math.abs(total-Math.round(total))<1e-9?0:2)+"%"+(total>100.000000001?" · 가용현금 한도 적용":"");
  target.dataset.over=total>100.000000001?"yes":"no";updateTierWarning();
}
function drawTierCard(name){
  const d=tierDrafts[name],card=$("tier-card-"+d.index);card.replaceChildren();
  const title=el("div",undefined,"tier-card-heading"),head=el("h3",name),countLabel=el("label","티어 수","tier-count-label"),count=el("select");
  count.setAttribute("aria-label",name+" 티어 수");for(let n=1;n<=10;n++){const opt=el("option",n+"T");opt.value=String(n);count.append(opt);}count.value=String(d.count);
  count.onchange=()=>{d.count=Number(count.value);while(d.rows.length<d.count)d.rows.push({share:"",buy:"",sell:"",hold:"",original:{}});drawTierCard(name);};
  countLabel.append(count);title.append(head,countLabel);card.append(title);
  const container=el("div",undefined,"tier-table-wrap"),table=el("table",undefined,"tier-grid"),thead=el("thead"),tr=el("tr");
  for(const text of ["티어","배분 %","매수 %","매도 %","보유일"]){const th=el("th",text);th.scope="col";tr.append(th);}thead.append(tr);table.append(thead);
  const body=el("tbody");d.rows.slice(0,d.count).forEach((row,i)=>{const tr=el("tr"),tier=el("th",String(i+1));tier.scope="row";tr.append(tier);for(const [key,label] of [["share","배분 %"],["buy","매수 %"],["sell","매도 %"],["hold","보유일"]]){const td=el("td"),field=inputField(row[key],name+" "+(i+1)+"티어 "+label,key);field.addEventListener("input",()=>{row[key]=field.value;if(key==="share")tierTotals(name);});td.append(field);tr.append(td);}body.append(tr);});table.append(body);container.append(table);card.append(container);
  const total=el("p",undefined,"tier-total");total.id="tier-total-"+d.index;total.setAttribute("aria-live","polite");card.append(total);tierTotals(name);
  const flags=el("div",undefined,"regime-flags");
  for(const [key,caption] of [["fixed_quantity","매수수량 고정"],["no_buy_on_sale","매도 체결일 신규 매수 제한"],["buy_on_moc","만기 MOC 매도일 매수 허용"]]){const label=el("label",undefined,"flag-label"),input=el("input");input.type="checkbox";input.checked=!!d.flags[key];input.setAttribute("aria-label",name+" "+caption);input.onchange=()=>{d.flags[key]=input.checked;};label.append(input,document.createTextNode(caption));flags.append(label);}card.append(flags);
}
function loadTierEditor(p){
  tierDrafts={};const host=$("tier-cards");host.replaceChildren();
  REGIME_NAMES.forEach((name,index)=>{const r=p.regimes[name];tierDrafts[name]={index,count:r.tiers.length,flags:{fixed_quantity:!!r.fixed_quantity,no_buy_on_sale:!!r.no_buy_on_sale,buy_on_moc:r.buy_on_moc!==false},rows:r.tiers.map(t=>({share:toPercent(t.share),buy:toPercent(t.buy),sell:toPercent(t.sell),hold:String(t.hold),original:{...t}}))};const card=el("section",undefined,"tier-card");card.id="tier-card-"+index;host.append(card);drawTierCard(name);});
  $("virtual-first").checked=!!p.virtual_first;updateTierWarning();
  $("experiment-name").value="";
}
function tierBlockers(regimes,virtual){
  return REGIME_NAMES.filter(name=>{const ts=regimes[name]?.tiers||[];return ts.length>1&&Number(ts[0].share)===0&&!virtual&&ts.slice(1).some(t=>Number(t.share)>0);});
}
function updateTierWarning(){
  const regimes=Object.fromEntries(REGIME_NAMES.map(n=>[n,{tiers:(tierDrafts[n]?.rows||[]).slice(0,tierDrafts[n]?.count).map(t=>({share:t.share===""||t.share==null?NaN:Number(String(t.share).replace(/%$/,""))}))}]));
  const blocked=tierBlockers(regimes,$("virtual-first").checked),w=$("tier-warning");
  w.textContent=blocked.length?blocked.join("·")+"의 1티어가 0%이고 가상 진입이 꺼져 있습니다. 1티어 0주 가상 매수를 켜거나 배분을 수정해야 다음 티어에 진입합니다.":$("virtual-first").checked?"0% 1티어는 가상 0주로 진입하고, 이후 티어는 실제 수량으로 계산합니다.":"";
  w.dataset.state=blocked.length?"warning":"normal";
}
function collectTiers(){const out={};for(const name of REGIME_NAMES){const d=tierDrafts[name];out[name]={tiers:d.rows.slice(0,d.count).map((r,i)=>{const label=name+" "+(i+1)+"티어 ";return {share:ratioField(r.share,r.original.share,"share",label+"배분"),buy:ratioField(r.buy,r.original.buy,"buy",label+"매수율"),sell:ratioField(r.sell,r.original.sell,"sell",label+"매도율"),hold:readInt(r.hold,1,10000,label+"보유일")};}),...d.flags};}return out;}
function indicatorOption(){return catalog?.indicators.find(x=>x.id===$("indicator").value);}
function displayThreshold(value,indicator){return indicator.threshold_unit==="rsi_points"?String(value):toPercent(value);}
function thresholdValues(){
  const i=indicatorOption(),isRSI=i.threshold_unit==="rsi_points";
  if(isRSI&&[$("lower").value,$("upper").value].some(s=>s.includes("%")))throw Error("RSI 기준은 %가 아니라 0~100 포인트입니다.");
  const lo=decimalShift($("lower").value,isRSI?0:-2),hi=decimalShift($("upper").value,isRSI?0:-2);
  const l=Number(lo),h=Number(hi);if(!Number.isFinite(l)||!Number.isFinite(h)||Math.abs(l)>10000||Math.abs(h)>10000||l>h||(isRSI&&(l<0||h>100)))throw Error("바닥/천장 경계값을 확인하세요 (하한 ≤ 상한).");
  return {lower:lo,upper:hi};
}
function updateRegimeRule(){
  const i=indicatorOption();if(!i)return;
  const points=i.threshold_unit==="rsi_points";$("threshold-unit").textContent=points?"RSI 포인트 (0~100)":"수익률 / 이격도 (%)";
  $("lookback-label").textContent=i.lookback_unit==="weeks"?"RSI 기간 (주)":i.lookback_unit==="trading_days"?"기간 (거래일)":"기간 (미사용)";
  $("lookback").disabled=i.lookback_unit===null;$("center-fields").hidden=i.id!=="center";
  $("indicatorNote").textContent="기준 종목의 직전 완결 주 기준 · 현재 주의 미래값은 사용하지 않음";
  try{const {lower,upper}=thresholdValues(),lo=points?lower:toPercent(lower)+"%",hi=points?upper:toPercent(upper)+"%";$("regime-rule").textContent="바닥: "+lo+" 미만  ·  중간: "+lo+" 이상 ~ "+hi+" 이하  ·  천장: "+hi+" 초과";$("regime-rule").dataset.valid="yes";}
  catch{$("regime-rule").textContent="경계값 입력을 확인하세요."; $("regime-rule").dataset.valid="no";}
}
function loadRegime(p){
  $("indicator").value=p.indicator;$("lookback").value=p.lookback;
  const i=indicatorOption();$("lower").value=displayThreshold(p.lower,i);$("upper").value=displayThreshold(p.upper,i);
  $("center-base").value=p.center_base??"";$("center-factor").value=p.center_monthly_factor??"";$("center-anchor").value=p.center_anchor??"2016-01-01";updateRegimeRule();
}
function switchParams(s){
  const a=JSON.parse($("params").value);if(!a||typeof a!=="object"||Array.isArray(a))throw Error("고급 설정은 JSON 객체여야 합니다.");
  if(Object.keys(a).some(k=>FORM_FIELDS.has(k)))throw Error("티어, 종목, 레짐 값은 직접 입력 화면에서 수정하세요.");
  const p={...(restoredDraft?.strategy===s.id?restoredDraft.params:s.params),...a,regimes:collectTiers(),symbol:$("symbol").value,signal_symbol:$("signal").value};
  p.virtual_first=$("virtual-first").checked;
  const blocked=tierBlockers(p.regimes,p.virtual_first);if(blocked.length)throw Error(blocked.join("·")+" 1티어 0%: 가상 0주 매수를 켜거나 배분을 수정하세요.");
  const i=indicatorOption(),r={indicator:i.id,lookback:readInt($("lookback").value,1,1000,"지표 기간"),...thresholdValues(),signal_symbol:p.signal_symbol};
  if(restoredDraft?.strategy===s.id&&r.indicator===p.indicator){for(const k of ["lower","upper"])if(sameNumber(r[k],p[k]))r[k]=p[k];}
  // Keep the original config valid before applying separate indicator overrides.
  if(i.id==="center"){const base=decimalShift($("center-base").value),factor=decimalShift($("center-factor").value),anchor=$("center-anchor").value;if(Number(base)<=0||Number(factor)<=0||!anchor)throw Error("중심주가 기준 가격, 월 배수, 기준일을 입력하세요.");p.center_base=restoredDraft?.strategy===s.id&&sameNumber(base,p.center_base)?p.center_base:base;p.center_monthly_factor=restoredDraft?.strategy===s.id&&sameNumber(factor,p.center_monthly_factor)?p.center_monthly_factor:factor;p.center_anchor=anchor;}
  return {p,r};
}

// Individual strategy editors write the advanced JSON only when all visible inputs parse.
const INT_FIELDS=new Set(["split","hold","sma","renewal","vol_window","rank_window","low","high","trend_weeks","gap_weeks","min_samples","rsi"]);
const IND_LABELS={split:"분할 (티어 수)",hold:"최대 보유일",sma:"이동평균 (거래일)",fee:"수수료 (%)",sec:"매도 추가 수수료 (%)",renewal:"원금 갱신 주기 (거래일)",vol_window:"변동성 기간 (거래일)",rank_window:"순위 기간 (거래일)",risk_rank:"위험 순위 기준 (%)",safe_rank:"안정 순위 기준 (%)",low:"저점 기간 (거래일)",high:"고점 기간 (거래일)",min_sell:"최소 매도 조건 (%)",weights:"티어 배분 (%, 쉼표 구분)",buy:"매수율 (%)",sell:"매도율 (%)",profit_reinvest:"이익 재투자 (%)",loss_reinvest:"손실 반영 (%)",initial_share:"초기 투자 비율 (%)",virtual_share:"가상 보유 비율 (%)",divisor:"수량 계산 제수",trend_weeks:"추세선 기간 (주)",gap_weeks:"이격도 분포 기간 (주)",min_samples:"최소 분포 표본 수",buy_rates:"5구간 매수 계수 (%, 고평가→저평가)",sell_rates:"5구간 매도 계수 (%, 고평가→저평가)",crash_ratio:"급락 SMA 비율 (%)",deep_ratio:"심한 급락 SMA 비율 (%)",crash_buy:"급락 매수 계수 (%)",deep_buy:"심한 급락 매수 계수 (%)",rsi:"RSI 기간 (주)"};
function currentStrategy(){return catalog?.strategies.find(x=>x.id===$("strategy").value);}
function baseId(s){return s.base_strategy||s.id;}
function readIndividual(){
  // The advanced JSON is authoritative; direct controls update it synchronously.
  let p=JSON.parse($("params").value);if(!p||typeof p!=="object"||Array.isArray(p))throw Error("파라미터는 JSON 객체여야 합니다.");
  if(individualFields.some(f=>f.input.dataset.invalid==="yes"))throw Error("직접 입력 숫자를 확인하세요.");
  p.symbol=$("symbol").value;p.signal_symbol=$("signal").value;return p;
}
function displayIndividual(x,pctField){if(!pctField)return String(x);try{return toPercent(x);}catch{return String(Number(x)*100);}}
function loadIndividual(s,p){
  const host=$("individual-fields");host.replaceChildren();individualFields=[];individualOriginal=JSON.parse(JSON.stringify(p));
  const key=baseId(s);$("individual-title").textContent=s.label+" 직접 설정";
  $("individual-note").textContent="거래 종목·기준 종목은 왼쪽에서 변경하세요. "+(key==="wtr"?"주봉 추세·이격도 분포는 유지하고, 일별 이격도에 적용하는 5구간 계수와 기간을 수정합니다.":key==="ibs"?"매수·매도 기준은 IBS (0~100%)입니다.":key==="dongpa"?"공세·안전 레짐의 기존 RSI 전환 규칙은 유지합니다.":"기존 방법론의 계산식을 유지합니다.");
  function group(name,values,path){
    const section=el("section",undefined,"individual-group"),grid=el("div",undefined,"individual-grid");section.append(el("h3",name),grid);
    for(const [k,v] of Object.entries(values)){
      if(!IND_LABELS[k])continue;
      const title=(key==="ibs"||key==="highlow")&&["buy","sell"].includes(k)?"IBS "+(k==="buy"?"매수":"매도")+" 기준 (%)":IND_LABELS[k];
      const label=el("label",title),isInt=INT_FIELDS.has(k),array=Array.isArray(v),pctField=!isInt&&k!=="divisor";
      const display=x=>displayIndividual(x,pctField),input=inputField(array?v.map(display).join(", "):display(v),name+" "+title,isInt?"hold":"ratio");
      input.placeholder=array?"쉼표 구분":isInt?"정수":pctField?"%":"배수";if(array)input.inputMode="text";
      const f={input,k,path:[...path,k],array,isInt,pctField,original:v,title};individualFields.push(f);
      input.addEventListener("input",()=>{try{syncIndividual();presetStatus("");}catch(e){presetStatus(e.message,"error");}});
      label.append(input);grid.append(label);
    }
    if(grid.children.length)host.append(section);
  }
  group("공통 설정",p,[]);
  for(const [k,v] of Object.entries(p.regimes||{}))group(k==="AG"?"공세 (AG)":k==="SF"?"안전 (SF)":k,v,["regimes",k]);
}
function syncIndividual(){
  let p=JSON.parse(JSON.stringify(individualOriginal)),bad=false;
  for(const f of individualFields){
    try{
      const convert=x=>{if(f.isInt)return readInt(x,1,10000,f.title);let raw=String(x).trim();if(!raw)throw Error("빈 값");let n=Number(decimalShift(raw,f.pctField?-2:0));if(!Number.isFinite(n)||Math.abs(n)>10000)throw Error("범위");return n;};
      const old=Array.isArray(f.original)?f.original.map(x=>displayIndividual(x,f.pctField)).join(", "):displayIndividual(f.original,f.pctField);
      const val=f.input.value===old?f.original:f.array?f.input.value.split(",").map(convert):convert(f.input.value);
      let dest=p;for(const k of f.path.slice(0,-1))dest=dest[k];dest[f.k]=val;f.input.dataset.invalid="no";
    }catch{f.input.dataset.invalid="yes";bad=true;}
  }
  if(bad)throw Error("직접 입력 숫자를 확인하세요.");
  p.symbol=$("symbol").value;p.signal_symbol=$("signal").value;$("params").value=JSON.stringify(p,null,2);
}
function presetStatus(message,state="normal"){$("preset-status").textContent=message;$("preset-status").dataset.state=state;}
function strategyBody(s){
  if(s.switch){const {p,r}=switchParams(s);return {strategy:s.id,cash:$("cash").value,params:p,regime:r};}
  return {strategy:s.id,cash:$("cash").value,params:readIndividual()};
}
async function deletePreset(){
  const s=currentStrategy();if(!s?.saved||preview||!token||saveBusy||runBusy||trackingBusy||restoringConditions)return;
  if(!window.confirm('"'+s.label+'" 개인 프리셋을 삭제할까요? 이미 등록한 데일리 추적은 유지됩니다.'))return;
  saveBusy=true;setRunDisabled(runBlocked);$("strategy").disabled=true;
  try{
    await api("/v1/presets/"+s.id+"/delete",{confirm:true});
    catalog.strategies=catalog.strategies.filter(x=>x.id!==s.id);
    select("strategy",strategyChoices());chooseStrategy();
    presetStatus("개인 프리셋 삭제 완료 · "+s.label);
  }catch(e){presetStatus(e.message,"error");}finally{saveBusy=false;$("strategy").disabled=!catalog;setRunDisabled(runBlocked);}
}
async function savePreset(){
  const s=currentStrategy();if(!s||preview||!token||saveBusy||runBusy||trackingBusy||restoringConditions)return;
  try{
    const name=$("preset-name").value.trim()||(s.switch?$("experiment-name").value.trim():"");
    if(!name)throw Error("프리셋 이름을 입력하세요.");
    const b={...strategyBody(s),name};saveBusy=true;setRunDisabled(runBlocked);$("strategy").disabled=true;presetStatus("서버에 파라미터 저장 중…");
    const saved=await api("/v1/presets",b);
    catalog.strategies.push(saved);select("strategy",strategyChoices(),saved.id);chooseStrategy();
    presetStatus("저장 완료 · "+saved.label+" · 다른 기기에서도 연결 후 선택할 수 있습니다.");
  }catch(e){presetStatus(e.message,"error");}finally{saveBusy=false;$("strategy").disabled=!catalog;setRunDisabled(runBlocked);}
}

async function updateOptions(){if(!catalog)return;const seq=++optionSeq;setRunDisabled(true);const fictional=$("period").value==="blackswan";$("historic").hidden=fictional;$("fictional").hidden=!fictional;let old=$("source").value;try{options=preview?window.__QL_PREVIEW__.options:await api("/v1/options?"+new URLSearchParams({symbol:$("symbol").value,signal_symbol:$("signal").value,period:$("period").value}));if(seq!==optionSeq)return;select("source",options.source_options,old);const sc=options.period_options.find(x=>x.id==="blackswan");$("last").max=sc.last_day;$("first").max=sc.last_day;setRunDisabled(preview||(fictional&&!sc.enabled));status(fictional&&!sc.enabled?"가상 시나리오 미지원 종목: "+sc.missing_symbols.join(", "):"");}catch(e){status(e.message);setRunDisabled(true);}}
function readEndpoint(value){let raw=value.trim();const copied=raw.match(/(?:API\s*주소|HTTPS\s*API\s*주소)\s*:\s*(https:\/\/[^\s]+)/i);if(copied)raw=copied[1];const url=new URL(raw);if(url.username||url.password||url.search||url.hash||!["/","/quantlab-api","/quantlab-api/"].includes(url.pathname)||url.protocol!=="https:")throw Error("HTTPS API 주소를 /quantlab-api까지 정확히 입력하세요.");return url.origin+url.pathname.replace(/\/+$/,"");}
function readToken(value){let raw=value.trim();const copied=raw.match(/접근\s*토큰\s*:\s*(\S+)/);if(copied)raw=copied[1];raw=raw.replace(/^Bearer\s+/i,"").trim();if(!raw||raw.length<32||/\s/.test(raw))throw Error("접속 정보의 접근 토큰 값만 복사해 붙여 넣으세요.");return raw;}
function loginStatus(message,state){const box=$("login-status");box.textContent=message;box.dataset.state=state;}
// QuantLab device login does not use the origin-wide browser password API.
// Only the research token is stored, for up to 30 days, in this browser.
const QUANTLAB_DEVICE_DB="quantlab-research-device-login-v1";
const QUANTLAB_DEVICE_TTL=30*864e5;
let loginIntent=0;
function quantLabLoginRecord(action,record){
  return new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB||!globalThis.crypto?.subtle){reject(Error("Device storage unavailable"));return;}
    const opening=indexedDB.open(QUANTLAB_DEVICE_DB,1);
    opening.onupgradeneeded=()=>opening.result.createObjectStore("connection");
    opening.onerror=()=>reject(opening.error);
    opening.onblocked=()=>reject(Error("Device storage blocked"));
    opening.onsuccess=()=>{
      const db=opening.result;
      try{
        const tx=db.transaction("connection",action==="get"?"readonly":"readwrite");
        const records=tx.objectStore("connection");
        const request=action==="get"?records.get("research"):action==="put"?records.put(record,"research"):records.delete("research");
        tx.oncomplete=()=>{db.close();resolve(request.result);};
        tx.onabort=()=>{db.close();reject(tx.error??Error("Device storage aborted"));};
      }catch(error){db.close();reject(error);}
    };
  });
}
function quantLabLoginBinding(endpoint,expires){
  return new TextEncoder().encode(JSON.stringify([QUANTLAB_DEVICE_DB,endpoint,expires]));
}
async function storeQuantLabLogin(endpoint,secret){
  const expires=Date.now()+QUANTLAB_DEVICE_TTL;
  const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=new TextEncoder().encode(secret);
  try{
    const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:quantLabLoginBinding(endpoint,expires)},key,bytes);
    await quantLabLoginRecord("put",{endpoint,expires,key,iv,ciphertext});
  }finally{bytes.fill(0);}
}
async function forgetQuantLabLogin(){
  if(globalThis.indexedDB&&globalThis.crypto?.subtle)await quantLabLoginRecord("delete");
}
async function readQuantLabLogin(){
  const record=await quantLabLoginRecord("get");
  if(!record||!Number.isFinite(record.expires)||record.expires<=Date.now()||record.expires>Date.now()+QUANTLAB_DEVICE_TTL)return null;
  if(readEndpoint(record.endpoint)!==record.endpoint)return null;
  const bytes=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:record.iv,additionalData:quantLabLoginBinding(record.endpoint,record.expires)},record.key,record.ciphertext));
  try{return {endpoint:record.endpoint,token:readToken(new TextDecoder().decode(bytes))};}finally{bytes.fill(0);}
}
async function login(device=null, attempt=++loginIntent){
  if(attempt!==loginIntent)return;
  const button=$("login");if(button.disabled||runBusy||saveBusy||trackingBusy||historyBusy)return;button.disabled=true;$("disconnect").disabled=true;$("remember").disabled=true;
  loginStatus("서버 연결 확인 중…","pending");
  clearTracks();resetRevisionLabels();
  try{
    try{base=readEndpoint(device?.endpoint??$("endpoint").value);}catch{throw Error("HTTPS API 주소를 /quantlab-api까지 입력하세요.");}
    token=readToken(device?.token??$("token").value);let c;
    try{c=await api("/v1/catalog");}catch(e){if(e instanceof TypeError)throw Error("서버에 연결할 수 없습니다. API 주소 또는 네트워크를 확인하세요.");if(e.httpStatus===401||e.message==="인증이 필요합니다."){const denied=Error("토큰 인증 실패: 접근 토큰을 확인해 다시 입력하세요.");denied.invalidToken=true;throw denied;}throw e;}
    if(!Array.isArray(c.strategies)||!Array.isArray(c.symbols)||!Array.isArray(c.indicators))throw Error("API 주소의 응답이 올바르지 않습니다. /quantlab-api까지 확인하세요.");
    preview=false;openTrackHistory=null;strategySources={};
    try{const links=await api("/v1/strategy-sources");if(links?.sources&&typeof links.sources==="object")strategySources=links.sources;}catch{}
    showCatalog(c);$("endpoint").value=base;$("token").value="";showLiveDbVersion(c.data_version);loginStatus("연결 성공 · "+c.latest,"success");$("connect").open=false;status("최신 수집 거래일 "+c.latest);clearMarketStatus();$("market-latest").textContent=c.latest||"—";void refreshMarketStatus(true);
    if(!device){
      try{
        if($("remember").checked)await storeQuantLabLogin(base,token);
        else await forgetQuantLabLogin();
      }catch{loginStatus("연결 성공 · 이 기기에 자동 연결을 저장하지 못했어요.","success");}
    }
  }catch(e){
    resetRevisionLabels();token="";catalog=null;clearMarketStatus();strategySources={};$("strategy").disabled=true;$("switch-editor").hidden=true;$("individual-editor").hidden=true;$("preset-panel").hidden=true;setRunDisabled(true);
    loginStatus(e.message,"error");$("connection").textContent="연결 실패";$("connection").title="";$("connect").open=true;
    if(device){$("token").value="";if(e.invalidToken){try{await forgetQuantLabLogin();}catch{}}}
  }finally{button.disabled=false;$("disconnect").disabled=false;$("remember").disabled=false;if(trackingView==="tracking")void loadTracking();}
}
$("disconnect").onclick=async()=>{
  if(runBusy||saveBusy||trackingBusy)return;++loginIntent;clearHistory();restoredDraft=null;retentionViews.clear();$("remember").checked=false;resetRevisionLabels();token="";base="";catalog=null;clearMarketStatus();strategySources={};options=null;optionSeq++;active=null;full=null;pins=[];
  $("token").value="";$("strategy").disabled=true;setRunDisabled(true);
  $("report").hidden=true;$("empty").hidden=false;$("switch-editor").hidden=true;$("individual-editor").hidden=true;$("preset-panel").hidden=true;$("pin").disabled=true;$("print").disabled=true;
  $("connection").textContent="미연결";$("connection").title="";$("connect").open=true;status("");
  clearTracks();
  $("login").disabled=true;$("disconnect").disabled=true;
  try{await forgetQuantLabLogin();loginStatus("퀀트랩 연결을 끊고 이 기기의 자동 연결을 지웠어요.","success");}
  catch{loginStatus("연결은 끊었지만 자동 연결 삭제를 확인하지 못했어요. 다시 시도해 주세요.","error");}
  finally{$("login").disabled=false;$("disconnect").disabled=false;}
};
$("connect-form").onsubmit=e=>{e.preventDefault();void login();};
for(const id of ["endpoint","token","remember"])$(id).addEventListener("input",()=>{++loginIntent;});
$("remember").onchange=async()=>{
  if($("remember").checked)return;
  $("login").disabled=true;
  try{await forgetQuantLabLogin();}
  catch{loginStatus("자동 연결 삭제를 확인하지 못했어요. 다시 시도해 주세요.","error");}
  finally{$("login").disabled=false;}
};
async function restoreDeviceLogin(){
  const attempt=loginIntent;
  let timer;
  try{
    loginStatus("이 기기의 퀀트랩 자동 연결 확인 중…","pending");
    const saved=await Promise.race([readQuantLabLogin(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),2000);})]);
    if(attempt!==loginIntent){if(!$("login").disabled&&!token)loginStatus("","");return;}
    if(!saved){loginStatus("자동 연결을 쓰려면 이 기기에서 한 번 연결해 주세요.","");return;}
    $("remember").checked=true;
    await login(saved,attempt);
  }catch{
    if(attempt===loginIntent)loginStatus("저장된 자동 연결을 불러오지 못했어요. 직접 연결해 주세요.","error");
  }finally{clearTimeout(timer);}
}
$("virtual-first").onchange=updateTierWarning;
$("strategy").onchange=chooseStrategy;for(const id of ["symbol","signal","period"])$(id).onchange=updateOptions;
$("indicator").onchange=()=>{const i=indicatorOption();if(!i)return;if(i.default_lookback!=null)$("lookback").value=i.default_lookback;if(i.default_lower!=null)$("lower").value=displayThreshold(i.default_lower,i);else $("lower").value="";if(i.default_upper!=null)$("upper").value=displayThreshold(i.default_upper,i);else $("upper").value="";updateRegimeRule();};
for(const id of ["lower","upper"])$(id).addEventListener("input",updateRegimeRule);
$("reset-editor").onclick=chooseStrategy;$("reset-individual").onclick=chooseStrategy;
$("individual-run").onclick=()=>$("runform").requestSubmit();
$("save-preset").onclick=savePreset;$("delete-preset").onclick=deletePreset;
$("params").onchange=()=>{const s=currentStrategy();if(!s||s.switch)return;try{let p=JSON.parse($("params").value);if(!p||Array.isArray(p)||typeof p!=="object")throw Error("JSON 객체를 입력하세요.");if(p.symbol&&catalog.symbols.includes(p.symbol))$("symbol").value=p.symbol;if(p.signal_symbol&&catalog.symbols.includes(p.signal_symbol))$("signal").value=p.signal_symbol;loadIndividual(s,p);updateOptions();presetStatus("");}catch(e){presetStatus(e.message,"error");}};

$("editor-run").onclick=()=>{$("runform").requestSubmit();};
$("runform").onsubmit=async e=>{e.preventDefault();if(preview||!token||runBusy||saveBusy||trackingBusy||historyBusy||runBlocked)return;let s=catalog.strategies.find(x=>x.id===$("strategy").value);try{let p,r;if(s.switch)({p,r}=switchParams(s));else{p=readIndividual();}let b={strategy:s.id,cash:$("cash").value,params:p,period_mode:$("period").value};if(b.period_mode==="historical")Object.assign(b,{start:$("start").value,end:$("end").value,source:$("source").value});else Object.assign(b,{scenario_start_day:readInt($("first").value,1,3908,"시작 거래일"),scenario_end_day:readInt($("last").value,1,3908,"종료 거래일")});let customLabel="",customized=JSON.stringify(p)!==JSON.stringify(s.params);if(s.switch){b.regime=r;customized=JSON.stringify(p)!==JSON.stringify(s.params)||r.indicator!==s.params.indicator||r.lookback!==s.params.lookback||!sameNumber(r.lower,s.params.lower)||!sameNumber(r.upper,s.params.upper);const name=$("experiment-name").value.trim();customLabel=name|| (customized?s.label+" · 사용자 설정":"");}
clearHistory();runBusy=true;setRunDisabled(runBlocked);status("백테스트 계산 중… 데이터 검증 및 캐시 조회");full=await runQueued(b);full.source_strategy_id=s.id;if(customLabel)full.label=customLabel;full.customized=customized;render(full);status((full.annual_ledger?"저장 원장 조회 완료 · ":"완료 · ")+full.metrics.sessions.toLocaleString()+" 거래일");$("report").scrollIntoView({block:"start",behavior:"smooth"});}catch(e){status(e.message);}finally{runBusy=false;setRunDisabled(runBlocked);}};
function table(id,heads,records){const target=typeof id==="string"?$(id):id,thead=el("thead"),tr=el("tr");for(const h of heads)tr.append(el("th",h));thead.append(tr);const tbody=el("tbody");for(const row of records){const t=el("tr");for(const val of row){const cell=el("td");if(val instanceof Node)cell.append(val);else cell.textContent=val??"—";t.append(cell);}tbody.append(t);}target.replaceChildren(thead,tbody);}
const cardGroups=[["대표 지표",["total_return","기간 수익률",pct,"시간가중 누적 수익률"],["cagr","연 수익률 (CAGR)",pct,"기하 연복리"],["calmar","칼마 비율",fmt,"CAGR / 최대 낙폭"],["sharpe","샤프 비율",fmt,"일 수익률 변동성 기준"],["sortino","소르티노 비율",fmt,"하락 변동성 기준"]],["낙폭과 회복",["mdd","최대 낙폭",pct,"누적 고점 대비"],["realized_mdd","실현 MDD",pct,"실현손익만 · 입출금 없을 때"],["mean_dd","평균 낙폭",pct,"모든 거래일 포함"],["longest_drawdown_sessions","최장 미회복",days,"고점 미달 연속 거래일"],["average_recovery","평균 회복 기간",days,"회복 완료 구간만"]],["수익 빈도와 시장 노출",["monthly_mean","월평균 수익률",pct,"관측 월 산술평균"],["monthly_win","월 승률",pct,"수익 월 / 관측 월"],["day_win","일 승률",pct,"수익 거래일 / 전체"],["underwater_ratio","고점 아래 비율",pct,"고점 미달 거래일"],["holding_ratio","보유일 비율",pct,"종가 보유수량 기준"]],["거래 효율",["profit_factor","실현 수익 팩터",fmt,"이익 합 / 손실 합"],["return_payoff","손익비",fmt,"이익/손실 거래 수익률"],["avg_win_trade","평균 이익 거래",pct,"비용 포함 원가 대비"],["avg_loss_trade","평균 손실 거래",pct,"비용 포함 원가 대비"],["avg_hold","평균 보유 기간",days,"청산 lot · 평균단가 N/A"]]];
function colorCell(v,scale){const a=el("span",pct(v));if(v!=null){a.className=tone(v);let rgb=v>=0?($("theme").value==="domestic"?"202,67,76":"37,139,91"):($("theme").value==="domestic"?"50,109,169":"202,67,76");a.dataset.bg="rgba("+rgb+","+(.10+.60*Math.min(Math.abs(v)/scale,1))+")";if(Math.abs(v)/scale>.75)a.style.color="#152436";}return a;}
function heat(){const {months,years,month_stats:m}=active;const map=new Map(months.map(x=>[x.period,x]));const rows=years.map(y=>[y.period+(y.partial?"*":""),...Array.from({length:12},(_,i)=>{const v=map.get(y.period+"-"+String(i+1).padStart(2,"0"));const s=colorCell(v?.return,.3);if(v?.partial){s.textContent+="*";s.title="부분 월";}return s;}),colorCell(y.return,1),colorCell(y.mdd,.5)]);rows.push(["월평균",...Array.from({length:12},(_,i)=>{const ms=months.filter(x=>Number(x.period.slice(5))===i+1);return colorCell(ms.length?ms.reduce((a,x)=>a+x.return,0)/ms.length:null,.3);}),"—","—"]);table("heatmap",["연도",...Array.from({length:12},(_,i)=>(i+1)+"월"),"Year","MDD"],rows);document.querySelectorAll("span[data-bg]").forEach(s=>s.parentElement.style.setProperty("--cell",s.dataset.bg));$("monthstats").textContent="월 승률 "+pct(m.win_rate)+" ("+m.wins+"/"+m.count+") · 월평균 "+pct(m.mean)+" · 이익 월 "+pct(m.mean_win)+" · 손실 월 "+pct(m.mean_loss)+" · 최고 "+(m.best?.period||"—")+" "+pct(m.best?.return)+" · 최저 "+(m.worst?.period||"—")+" "+pct(m.worst?.return);}

// The only write here is an explicitly confirmed change to the research ledger's
// retention flag. No backtest is submitted and no preset/Drive credentials are sent.
const retentionViews=new Set();
function retentionLink(url){
 const a=el("a","구글 드라이브 전체 원장");a.href=url;a.target="_blank";a.rel="noopener noreferrer";return a;
}
function retentionDate(ts){return new Date(ts*1000).toLocaleDateString("ko-KR",{timeZone:"Asia/Seoul"});}
function mountRetention(host,id,fallback=[]){
 if(!host)return;
 host.dataset.runId=id;
 retentionViews.forEach(v=>{if(v.host===host||(!v.host.isConnected&&v.host!==host))retentionViews.delete(v);});
 host.hidden=false;host.replaceChildren(el("p","원장 보관 상태 확인 중…","hint"));
 if(!token||preview||!catalog||!/^[a-f0-9]{64}$/.test(id)){host.hidden=true;return;}
 const v={host,id,token,base,fallback};retentionViews.add(v);
 void loadRetention(v);
}
function validRetentionView(v){return v.host.isConnected&&v.token===token&&v.base===base&&v.host.dataset.runId===v.id&&retentionViews.has(v);}
async function loadRetention(v){
 try{
   const st=await api("/v1/research/retention/"+v.id);
   if(!validRetentionView(v))return;
   if(st.run_id!==v.id||typeof st.pinned!=="boolean"||!Array.isArray(st.archives))throw Error("보관 상태 형식 오류");
   drawRetention(v,st);
 }catch(e){
   if(!validRetentionView(v))return;
   const row=el("div",undefined,"history-actions");
   for(const url of v.fallback)row.append(retentionLink(url));
   const note=el("span",e.httpStatus===404?"영구보관 기능은 연구 서버 적용 후 사용할 수 있습니다.":"원장 보관 상태를 확인할 수 없습니다.","hint");
   const retry=el("button","상태 다시 확인","secondary");retry.type="button";retry.onclick=()=>void loadRetention(v);
   row.append(note,retry);v.host.replaceChildren(row);
 }
}
function drawRetention(v,st){
 if(!validRetentionView(v))return;
 const row=el("div",undefined,"history-actions");
 const urls=[...new Set(st.archives.filter(a=>a.state==="available").map(a=>archiveURL({archive:a})).filter(Boolean))];
 for(const url of urls)row.append(retentionLink(url));
 let message=st.pinned?"★ 영구보관 지정됨":st.state==="available"&&st.expires_at?"90일 보관 · 만료 예정 "+retentionDate(st.expires_at):st.state==="pending"?"Drive 업로드 대기 · 업로드 후 90일":st.state==="expired"?"90일 보관 만료 · 전체 원장 휴지통 이동 (보고서·실행 조건 보존)":"전체 원장 미보관 후보 (성과·조건 보존)";
 row.append(el("span",message,"retention-note"));
 if(st.eligible||st.pinned){
   const button=el("button",st.pinned?"★ 영구보관 해제":"☆ 영구보관","secondary");button.type="button";
   button.onclick=async()=>{
     if(!validRetentionView(v)||button.disabled)return;
     const keep=!st.pinned;
     if(!window.confirm(keep?"확정 당시의 전체 원장을 영구보관할까요? 이후 날짜가 추가된 원장은 일반 90일 보관 대상입니다.":"영구보관을 해제할까요? 최초 업로드 후 90일이 지났다면 다음 정리 때 휴지통 이동 대상이 됩니다."))return;
     button.disabled=true;
     try{
       const updated=await api("/v1/research/retention/"+v.id,{keep});
       if(!validRetentionView(v))return;
       if(updated.run_id!==v.id||updated.pinned!==keep)throw Error("보관 상태가 확인되지 않았습니다.");
       for(const w of retentionViews)if(w.id===v.id&&validRetentionView(w))drawRetention(w,updated);
     }catch(e){if(validRetentionView(v)){error.textContent=e.message;button.disabled=false;}}
   };
   row.append(button);
 }
 const error=el("p","","hint");error.setAttribute("role","status");
 v.host.replaceChildren(row,error);
}

// Attribution comes only from authenticated server metadata; it is not a live input.
function verifiedStrategySource(r){
  // Never apply a built-in reference to a personal preset.
  const id=r.saved_preset_id||r.source_strategy_id||
    (r.tracking_id?tracks.find(t=>t.id===r.tracking_id)?.preset_id:null)||
    catalog?.strategies.find(s=>!s.saved&&s.label===r.label)?.id;
  if(!id||id.startsWith("user_"))return null;
  const source=strategySources[id];
  if(!source||typeof source.url!=="string"||!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+\/edit(?:#gid=\d+)?$/.test(source.url))return null;
  return source;
}
function render(r){if(r.config?.spec?.strategy==="portfolio"&&typeof pfRender==="function"){setView("portfolio");pfRender(r);return;}active=r;$("report").hidden=false;
 if(r.annual_ledger){
   const host=$("report-retention");host.hidden=false;host.dataset.runId="";
   host.replaceChildren(el("span","연도별 독립 원장 · 재계산 없이 조회"+(r.annual_ledger.archive?" · Drive 영구 보관 확인":" · Drive 보관 대기")));
   if(r.annual_ledger.archive)host.append(retentionLink(r.annual_ledger.archive));
 }else if(!preview&&!r.tracking_id&&/^[a-f0-9]{64}$/.test(r.id||""))mountRetention($("report-retention"),r.id,[]);
 else {$("report-retention").hidden=true;$("report-retention").replaceChildren();}
$("empty").hidden=true;$("pin").disabled=false;$("print").disabled=false;const m=r.metrics,c=r.config;
const warning=$("no-trade-warning");warning.hidden=m.filled_orders!==0;warning.textContent="";
if(m.filled_orders===0){
  const p=c.spec.params||{},blocked=p.regimes?tierBlockers(p.regimes,p.virtual_first):[];
  warning.textContent=m.holding_sessions===0?"실제 체결 0건 · 보유일 0일. "+(blocked.length?blocked.join("·")+"의 1티어 0% / 가상 진입 꺼짐: 가상 0주 매수를 켜거나 배분을 수정하세요.":"매수 조건·티어 배분·준비기간을 확인하세요.")+" 회색 곡선은 기준 종목입니다.":"조회 기간 내 신규 체결 0건 · 기존 보유 자산의 가격 변화는 성과에 포함됩니다.";
}
$("benchmark-legend").textContent=c.spec.benchmark?"기준 종목 ("+c.spec.benchmark+")":"기준 종목";$("benchmark-legend").hidden=!c.spec.benchmark;
$("final").textContent=usd(m.final_equity);$("scope").textContent="시작 "+usd(m.initial_equity)+" · "+m.sessions.toLocaleString()+" 거래일";$("runname").textContent=r.label||full?.label||c.spec.strategy;$("runmeta").textContent=c.spec.symbols.join(", ")+" · "+r.range.start+" ~ "+r.range.end+" · "+c.dataset_id+" · "+(r.range.filtered?"기간 조회":r.stored_id?"저장된 결과":"신규 실행");labelRevision($("subtitle"),(r.range.fictional?"가상 거래일 D"+r.range.scenario_start_day+" ~ D"+r.range.scenario_end_day:r.range.start+" ~ "+r.range.end)+" · "+c.spec.strategy_version+" · 데이터 ",c.data_version);
for(const [id,val] of [["viewstart",r.range.start],["viewend",r.range.end]]){const i=$(id);i.min=r.range.original_start;i.max=r.range.original_end;i.value=val;i.disabled=preview||r.range.fictional||!!r.tracking_id||!!r.archived_ledger||!!r.annual_ledger;}$("filter").disabled=preview||r.range.fictional||!!r.tracking_id||!!r.archived_ledger||!!r.annual_ledger;$("track-report-note").hidden=!r.tracking_id;$("reset").disabled=preview;
$("cards").replaceChildren(...cardGroups.map(([name,...specs])=>{let group=el("div",undefined,"cardgroup"),g=el("div",undefined,"metric-grid");group.append(el("h3",name));for(const [key,label,f,desc] of specs){const card=el("article",undefined,"metric");card.append(el("small",label),el("strong",f(m[key]),f===pct&&["total_return","cagr","mdd","realized_mdd","mean_dd","monthly_mean","avg_win_trade","avg_loss_trade"].includes(key)?tone(m[key]):""),el("p",desc));g.append(card);}group.append(g);return group;}));
heat();const y=r.year_stats;$("yearstats").textContent="완결 연도 "+y.count+" · 수익 연도 "+y.wins+" · 최고 "+(y.best?.period||"—")+" "+pct(y.best?.return)+" · 최저 "+(y.worst?.period||"—")+" "+pct(y.worst?.return)+" · 평균 연내 MDD "+pct(y.mean_mdd);table("years",["연도","연 수익률","연내 MDD","누적 MDD","평균 DD","Sharpe","Sortino","일 승률","수익 월","기말 자산"],r.years.map(y=>[y.period+(y.partial?"*":""),el("span",pct(y.return),tone(y.return)),el("span",pct(y.mdd),"loss"),pct(y.global_mdd),pct(y.mean_dd),fmt(y.sharpe),fmt(y.sortino),pct(y.day_win),y.winning_months+"/"+y.observed_months,usd(y.final_equity)]));
const w=r.recovery.worst;const rec=$("recovery");rec.replaceChildren();for(const [title,value,detail] of [["최악 낙폭",pct(w?.depth),w?(w.peak||"시작 기준")+" → "+w.trough+" → "+(w.recovery||"미회복"):"낙폭 없음"],["현재 고점 미회복",days(m.current_drawdown_sessions),"최근 고점 "+(r.recovery.peak_day||"시작 기준")],["고점 회복 필요 수익률",pct(r.recovery.needed),"현재 고점 대비 기준"]]){let a=el("div");a.append(el("small",title),el("strong",value),el("small",detail));rec.append(a);}
$("tradeinfo").textContent="매수 "+m.buy_orders+"건 · 매도 "+m.sale_orders+"건 · 수수료 "+usd(m.fees)+" · 보유 "+m.holding_sessions+"일 / 현금 "+m.cash_only_sessions+"일 · 청산 승률 "+pct(m.win_rate);
table("trades",["거래일","종목","방향","수량","체결가","수수료","실현손익","보유일"],r.trades.slice(-100).reverse().map(t=>[t.session,t.symbol,t.side,t.quantity,t.price,t.fee,t.realized,t.holding_sessions]));
labelRevision($("provenance"),"주가 데이터: "+c.dataset_id+" · 버전 ",c.data_version," · 가격 정밀도 "+c.price_precision+" · "+(c.effective_tick?"tick "+c.effective_tick:"원천 정밀도 또는 엔진 기준"));const authors=$("authors");authors.replaceChildren();function walk(o,k=""){if(typeof o==="string"){if(/https?:\/\//.test(o)&&/^https?:\/\//.test(o)){try{let u=new URL(o);if(u.protocol==="https:"){const a=el("a",k+": "+o);a.href=u.href;a.target="_blank";a.rel="noopener noreferrer";authors.append(a,el("div"));}}catch{}}else if(/author|source|community|quality|warning|name|note/i.test(k))authors.append(el("div",k+": "+o));}else if(o&&typeof o==="object")for(const [key,v] of Object.entries(o))walk(v,k? k+" · "+key:key);}
walk(c.data_provenance);const verifiedSource=verifiedStrategySource(r);if(verifiedSource){walk(verifiedSource.url,verifiedSource.label||"전략 검증 시트");authors.append(el("div",verifiedSource.note||"참고용 · 실행 설정은 저장값 사용","hint"));}else if(c.source_sheet)walk(c.source_sheet,r.customized?"참고 프리셋 원본 (사용자 편집)":"전략 원본");const qualities={};for(const s of r.series)for(const v of Object.values(s.annotation?.symbols||{}))if(v.quality&&v.quality!=="ok")qualities[v.quality]=(qualities[v.quality]||0)+1;$("metadata").textContent=JSON.stringify({config:c,quality_flags:qualities,run_id:r.id},null,2);$("notes").replaceChildren(...r.notes.map(x=>el("li",x)));charts();compare();
}
const NS="http://www.w3.org/2000/svg";function svg(tag,atts){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(atts))e.setAttribute(k,v);return e;}
// The three report plots share a session index; the comparison plot is independent.
let cursors=[],cursorIndex=-1,cursorSource=null;
const chartNumber=v=>v==null||v===""||!Number.isFinite(Number(v))?null:Number(v);
const chartReturn=v=>chartNumber(v)==null?null:Number(v)-1;
function chartDate(s,i,r=active){
  return r.range.fictional?"가상 D"+(s.annotation?.scenario_day??i+1):s.session;
}
function chartValue(id,value,cls=""){
  const node=$(id);node.textContent=value;node.className=cls;
}
function drawCursorSummary(i,selected){
  const r=active,s=r?.series[i];
  $("cursor-date").textContent=s?chartDate(s,i,r):"—";
  $("cursor-mode").textContent=selected?"선택한 거래일":"최신 거래일 · 차트에서 날짜 선택";
  $("cursor").dataset.selected=selected?"true":"false";
  const cumulative=chartReturn(s?.wealth),benchmark=chartReturn(s?.benchmark),daily=chartNumber(s?.return),dd=chartNumber(s?.dd);
  chartValue("cursor-equity",usd(chartNumber(s?.equity)));
  chartValue("cursor-return",pct(cumulative),tone(cumulative));
  chartValue("cursor-daily",pct(daily),tone(daily));
  chartValue("cursor-benchmark",pct(benchmark),tone(benchmark));
  chartValue("cursor-dd",pct(dd),tone(dd));
  chartValue("cursor-underwater",days(chartNumber(s?.underwater)));
  chartValue("cursor-cash",usd(chartNumber(s?.cash)));
}
function clearChartCursor(){
  cursorIndex=-1;cursorSource=null;
  for(const c of cursors){
    c.line.setAttribute("visibility","hidden");
    for(const {dot} of c.points)dot.setAttribute("visibility","hidden");
    c.tip.hidden=true;
  }
  drawCursorSummary((active?.series.length||0)-1,false);
}
function setChartCursor(i,source){
  const s=active?.series[i];if(!s||!cursors.includes(source))return;
  if(i===cursorIndex&&source===cursorSource)return;
  const changed=i!==cursorIndex;
  cursorIndex=i;cursorSource=source;
  if(changed)drawCursorSummary(i,true);
  for(const c of cursors){
    if(changed){
      const xx=c.x(i);
      for(const attr of ["x1","x2"])c.line.setAttribute(attr,xx);
      c.line.setAttribute("visibility","visible");
      for(const {dot,d} of c.points){
        const v=d.get(s);
        if(!c.valid(v)){dot.setAttribute("visibility","hidden");continue;}
        dot.setAttribute("cx",xx);dot.setAttribute("cy",c.y(v));dot.setAttribute("visibility","visible");
      }
    }
    c.tip.hidden=c!==source;
  }
  source.tipDate.textContent=chartDate(s,i);
  for(const {d,value} of source.tipRows)value.textContent=d.tooltip(d.get(s));
  const xx=source.x(i);
  const width=source.tip.offsetWidth||0;
  const left=xx<source.W/2?xx+8:xx-width-8;
  source.tip.style.left=Math.max(4,Math.min(source.W-width-4,left))+"px";
}
function plot(id,series,definitions,log=false,format=fmt){
  const box=$(id),W=Math.max(120,box.clientWidth),H=box.clientHeight||180,R=12,T=10,B=20,ih=H-T-B;
  const portfolio=id.startsWith("pf-");
  const n=series.length,r=id==="comparison"?pins[0]:id.startsWith("pf-")?null:active,valid=v=>v!=null&&Number.isFinite(v)&&(!log||v>0);
  let min=Infinity,max=-Infinity;
  for(const d of definitions)for(const s of series){const v=d.get(s);if(valid(v)){min=Math.min(min,v);max=Math.max(max,v);}}
  if(!n||!Number.isFinite(min)){box.replaceChildren(el("p","데이터 없음","hint"));return;}
  if(min===max){min=log?min*.9:min-1;max=log?max*1.1:max+1;}
  const transform=v=>log?Math.log(v):v,low=transform(min),high=transform(max);
  const g=svg("svg",{viewBox:"0 0 "+W+" "+H,role:"img","aria-label":id});
  const ticks=Array.from({length:5},(_,i)=>{
    const v=low+(high-low)*i/4,yy=T+ih*(1-i/4);
    const t=svg("text",{x:0,y:yy+3,"text-anchor":"end"});
    t.textContent=format(log?Math.exp(v):v);g.append(t);
    return {t,yy};
  });
  box.replaceChildren(g);
  const maxLabel=portfolio?Math.max(...ticks.map(({t})=>t.getComputedTextLength()||t.textContent.length*8)):0;
  const P=portfolio?Math.max(58,Math.ceil(maxLabel)+12):58,iw=Math.max(1,W-P-R);
  const x=i=>P+iw*i/Math.max(1,n-1),y=v=>T+ih*(1-(transform(v)-low)/(high-low));
  for(const {t,yy} of ticks){
    t.setAttribute("x",P-5);
    g.insertBefore(svg("line",{x1:P,x2:W-R,y1:yy,y2:yy,stroke:"#e5eaf0"}),t);
  }
  for(let i=0;i<=4;i++){
    const j=Math.round((n-1)*i/4);
    if(n<5&&i>0&&j===Math.round((n-1)*(i-1)/4))continue;
    const t=svg("text",{x:x(j),y:H-4,"text-anchor":i===0?"start":i===4?"end":"middle"});
    t.textContent=r?.range?.fictional?"D"+(series[j].annotation?.scenario_day??j+1):series[j].session.slice(0,7);g.append(t);
  }
  for(const d of definitions){
    let path="",started=false;
    for(let i=0;i<n;i++){
      const v=d.get(series[i]);if(!valid(v)){started=false;continue;}
      path+=(started?"L":"M")+x(i).toFixed(2)+" "+y(v).toFixed(2);started=true;
    }
    g.append(svg("path",{d:path,fill:"none",stroke:d.color,"stroke-width":d.width||1.5,"stroke-linejoin":"round"}));
  }
  if(id==="comparison")return;
  if(portfolio)box.style.position="relative";
  const line=svg("line",{x1:P,x2:P,y1:T,y2:H-B,stroke:"#637f9d","stroke-dasharray":"3 3",visibility:"hidden","pointer-events":"none"});g.append(line);
  const points=definitions.map(d=>{
    const dot=svg("circle",{r:3.5,fill:d.color,stroke:"#fff","stroke-width":1.5,visibility:"hidden","pointer-events":"none"});g.append(dot);return {dot,d};
  });
  const tip=el("div",undefined,"chart-tooltip"),tipDate=el("strong",undefined,"chart-tooltip-date");
  tip.hidden=true;tip.setAttribute("aria-hidden","true");tip.append(tipDate);
  const tipRows=definitions.map(d=>{
    const row=el("div",undefined,"chart-tooltip-row"),label=el("span",d.label),value=el("b");
    row.append(label,value);tip.append(row);return {d,value};
  });
  box.append(tip);
  const c={line,points,tip,tipDate,tipRows,x,y,valid,W};if(!portfolio)cursors.push(c);
  let localIndex=-1;
  function moveCursor(i){
    if(!portfolio){setChartCursor(i,c);return;}
    if(i===localIndex)return;
    localIndex=i;
    const s=series[i],xx=x(i);
    for(const attr of ["x1","x2"])line.setAttribute(attr,xx);
    line.setAttribute("visibility","visible");
    for(const {dot,d} of points){
      const v=d.get(s);dot.setAttribute("visibility",valid(v)?"visible":"hidden");
      if(valid(v)){dot.setAttribute("cx",xx);dot.setAttribute("cy",y(v));}
    }
    tipDate.textContent=s.session;
    for(const {d,value} of tipRows)value.textContent=d.tooltip(d.get(s));
    tip.hidden=false;
    const width=tip.offsetWidth||0,left=xx<W/2?xx+8:xx-width-8;
    tip.style.left=Math.max(4,Math.min(W-width-4,left))+"px";
  }
  function hideCursor(){
    if(!portfolio){if(cursorSource===c)clearChartCursor();return;}
    localIndex=-1;tip.hidden=true;line.setAttribute("visibility","hidden");
    for(const {dot} of points)dot.setAttribute("visibility","hidden");
  }
  g.setAttribute("tabindex","0");g.setAttribute("aria-label",definitions.map(d=>d.label).join(" 및 ")+" 차트 · 좌우 방향키로 거래일 선택");
  g.setAttribute("class","interactive-chart");
  function pointer(e){
    const rect=g.getBoundingClientRect();if(!rect.width)return;
    const i=Math.max(0,Math.min(n-1,Math.round(((e.clientX-rect.left)/rect.width*W-P)/iw*(n-1))));
    moveCursor(i);
  }
  g.addEventListener("pointermove",pointer);
  g.addEventListener("pointerdown",pointer);
  for(const event of ["pointerleave","pointercancel","blur"])g.addEventListener(event,hideCursor);
  g.addEventListener("focus",()=>{if((portfolio?localIndex:cursorIndex)<0)moveCursor(n-1);});
  g.addEventListener("keydown",e=>{
    if(e.key==="Escape"){if(portfolio)hideCursor();else clearChartCursor();return;}
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
    e.preventDefault();
    const activeIndex=portfolio?localIndex:cursorIndex,current=activeIndex<0?n-1:activeIndex,i=e.key==="Home"?0:e.key==="End"?n-1:Math.max(0,Math.min(n-1,current+(e.key==="ArrowLeft"?-1:1)));
    moveCursor(i);
  });
}
function charts(){
  if(!active)return;
  cursors=[];cursorIndex=-1;cursorSource=null;
  const r=active,mode=$("scale").value,log=mode==="log"&&r.series.every(s=>Number(s.equity)>0),norm=mode==="return",b=Number(r.metrics.initial_equity);
  const equityDefinitions=[{label:norm?"전략 누적 수익률":"전략 자산",get:s=>norm?chartReturn(s.wealth):chartNumber(s.equity),color:"#263a68",width:1.8,tooltip:norm?pct:usd}];
  if(r.config.spec.benchmark)equityDefinitions.push({label:"기준 종목 "+(norm?"수익률":"환산 자산"),get:s=>chartNumber(s.benchmark)==null?null:norm?chartReturn(s.benchmark):s.benchmark*b,color:"#a5b5c8",width:1,tooltip:norm?pct:usd});
  plot("equitychart",r.series,equityDefinitions,log,norm?v=>fmt(v*100,0)+"%":v=>Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:1}).format(v));
  plot("ddchart",r.series,[{label:"고점 대비 낙폭",get:s=>chartNumber(s.dd),color:"#326da9",tooltip:pct}],false,v=>fmt(v*100,0)+"%");
  plot("underchart",r.series,[{label:"고점 미회복",get:s=>chartNumber(s.underwater),color:"#287d85",tooltip:days}],false,v=>fmt(v,0));
  clearChartCursor();
}
function compare(){if(!pins.length){$("comparison").replaceChildren();$("comparetable").replaceChildren();return;}const colors=["#263a68","#bf5a38","#287d85","#8359aa"];const series=pins[0].series;const defs=pins.map((r,i)=>{const map=new Map(r.series.map(s=>[s.session,s.wealth-1]));return {get:s=>map.get(s.session),color:colors[i]};});$("comparison").style.height="205px";plot("comparison",series,defs,false,v=>fmt(v*100,0)+"%");table("comparetable",["전략","수익률","CAGR","MDD","Sharpe","기말 자산"],pins.map((r,i)=>[el("span",(i+1)+". "+(r.label||r.config.spec.strategy)),pct(r.metrics.total_return),pct(r.metrics.cagr),pct(r.metrics.mdd),fmt(r.metrics.sharpe),usd(r.metrics.final_equity)]));}
$("pin").onclick=()=>{if(pins.some(r=>r.id===active.id&&r.range.start===active.range.start&&r.range.end===active.range.end)){status("이미 비교에 추가되었습니다.");return;}if(pins.length>=4){status("비교는 최대 4개입니다.");return;}if(pins.length&&(pins[0].range.fictional!==active.range.fictional||Number(pins[0].metrics.initial_equity)!==Number(active.metrics.initial_equity)||pins[0].series.map(s=>s.session).join()!==active.series.map(s=>s.session).join())){status("비교는 동일 기간 및 시작 자산이어야 합니다.");return;}pins.push(active);compare();status("비교에 추가했습니다.");};$("clearpin").onclick=()=>{pins=[];compare();$("comparison").style.height="";};
$("filter").onclick=async()=>{if(!full||full.tracking_id||full.archived_ledger||full.annual_ledger)return;try{let q=new URLSearchParams({start:$("viewstart").value,end:$("viewend").value});const r=await api("/v1/runs/"+full.id+"/report?"+q);render({...r,stored_id:full.stored_id,saved_preset_id:full.saved_preset_id,source_strategy_id:full.source_strategy_id,label:full.label,customized:full.customized,config:{...r.config,source_sheet:full.config.source_sheet}});}catch(e){status(e.message);}};$("reset").onclick=()=>render(full);$("scale").onchange=charts;$("theme").onchange=()=>{document.documentElement.style.setProperty("--positive",$("theme").value==="global"?"#258b5b":"#c43e49");document.documentElement.style.setProperty("--negative",$("theme").value==="global"?"#c43e49":"#326da9");heat();};$("print").onclick=()=>window.print();window.addEventListener("resize",()=>{charts();compare();});
function csv(name,data){if(!data.length)return;const keys=Object.keys(data[0]),esc=x=>{let s=x==null?"":String(x);if(/^[=+@]/.test(s)||s.startsWith("-")&&!Number.isFinite(Number(s)))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};let b=new Blob(["\uFEFF"+[keys.join(","),...data.map(r=>keys.map(k=>esc(r[k])).join(","))].join("\r\n")],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(b),a=el("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$("monthcsv").onclick=()=>csv("quantlab-months.csv",active.months);$("yearcsv").onclick=()=>csv("quantlab-years.csv",active.years);$("tradecsv").onclick=()=>csv("quantlab-executions.csv",active.trades);
// Private daily tracking. Performance records and tags stay on the API; only display order is local.
let trackingView="research",trackingBusy=false,trackingReady=false,tracks=[],dragTrackId=null,openTrackHistory=null;
let trackTags=new Map(),tagsReady=false,tagFilter=null,tagEditor=null;
const tagsFor=id=>trackTags.get(id)||[];
function parseTrackTags(value){
  const tags=[...new Set(value.trim().split(/[\s,]+/u).filter(Boolean).map(x=>x.replace(/^#/,"").normalize("NFC")))];
  if(tags.length>12||tags.some(t=>Array.from(t).length>32||! /^[\p{L}\p{N}_-]+$/u.test(t)))throw Error("해시태그는 최대 12개, 각 1~32자의 문자·숫자·하이픈·밑줄로 입력하세요.");
  return tags;
}
function visibleTracks(){
  if(!tagsReady||tagFilter===null)return tracks;
  return tracks.filter(t=>tagFilter===""?!tagsFor(t.id).length:tagsFor(t.id).includes(tagFilter));
}
const trackTagFilterKey=()=>"quantlab.track-tag-filter.v1:"+base;
function rememberTagFilter(tag){
  tagFilter=tag;
  try{
    if(tag===null)localStorage.removeItem(trackTagFilterKey());
    else localStorage.setItem(trackTagFilterKey(),tag);
  }catch{}
}
function chooseTag(tag){
  if(trackingBusy)return;
  rememberTagFilter(tag);tagEditor=null;clearTrackDrag();renderTracks();
}
function renderTagNav(){
  const nav=$("tracking-tag-filters");nav.replaceChildren();
  const counts=new Map();let untagged=0;
  for(const t of tracks){
    const tags=tagsFor(t.id);
    if(!tags.length)untagged++;
    for(const tag of tags)counts.set(tag,(counts.get(tag)||0)+1);
  }
  if(!tagsReady||tagFilter!==null&&tagFilter!==""&&!counts.has(tagFilter))tagFilter=null;
  function item(tag,label,count){
    const b=el("button",undefined,"tag-filter");b.type="button";b.dataset.tagFilter=tag===null?"all":tag===""?"untagged":"tag:"+tag;
    b.setAttribute("aria-pressed",String(tagFilter===tag));b.disabled=trackingBusy;
    b.append(el("span",label),el("span",String(count),"tag-count"));b.onclick=()=>chooseTag(tag);nav.append(b);
  }
  item(null,"전체 추적",tracks.length);
  if(tagsReady){
    item("","미분류",untagged);
    for(const [tag,count] of [...counts.entries()].sort((a,b)=>a[0].localeCompare(b[0],"ko")))item(tag,"#"+tag,count);
  }
  $("tracking-tags-note").textContent=tagsReady?"태그는 서버에 저장됩니다.":token?"태그를 사용할 수 없습니다. 서버 업데이트 또는 목록 새로고침이 필요합니다.":"API 연결 후 태그를 관리하세요.";
}
async function loadTrackTags(){
  tagsReady=false;trackTags=new Map();
  try{
    const r=await api("/v1/tracking-tags");
    if(!r?.tags||typeof r.tags!=="object"||Array.isArray(r.tags))throw Error("태그 응답 확인");
    trackTags=new Map(Object.entries(r.tags).filter(([id,v])=>tracks.some(t=>t.id===id)&&Array.isArray(v)&&v.every(x=>typeof x==="string")));
    tagsReady=true;
    try{tagFilter=localStorage.getItem(trackTagFilterKey());}catch{}
  }catch{tagFilter=null;tagEditor=null;}
}
async function saveTrackTags(id,tags){
  const r=await api("/v1/tracking-tags/"+id,{tags});
  if(r.id!==id||!Array.isArray(r.tags))throw Error("해시태그 저장 응답을 확인하세요.");
  if(r.tags.length)trackTags.set(id,r.tags);else trackTags.delete(id);
}
function renderTrackTags(card,t){
  if(!tagsReady)return;
  const row=el("div",undefined,"tracking-tag-row");
  for(const tag of tagsFor(t.id)){
    const chip=el("button","#"+tag,"tracking-tag-chip");chip.type="button";chip.disabled=trackingBusy;chip.onclick=()=>chooseTag(tag);row.append(chip);
  }
  if(!tagsFor(t.id).length)row.append(el("span","미분류","hint"));
  const edit=el("button",tagEditor?.id===t.id?"태그 편집 닫기":"태그 편집","secondary tracking-tag-edit");
  edit.type="button";edit.disabled=trackingBusy;edit.setAttribute("aria-expanded",String(tagEditor?.id===t.id));
  edit.onclick=()=>{tagEditor=tagEditor?.id===t.id?null:{id:t.id,value:tagsFor(t.id).map(x=>"#"+x).join(" ")};renderTracks();};
  row.append(edit);card.append(row);
  if(tagEditor?.id!==t.id)return;
  const editor=el("form",undefined,"tracking-tag-editor"),input=el("input"),save=el("button","저장"),cancel=el("button","취소","secondary");
  input.type="text";input.maxLength=500;input.value=tagEditor.value;input.placeholder="#실전 #장기검증";input.setAttribute("aria-label",t.label+" 해시태그");
  input.disabled=save.disabled=cancel.disabled=trackingBusy;input.oninput=()=>{if(tagEditor?.id===t.id)tagEditor.value=input.value;};
  save.type="submit";cancel.type="button";cancel.onclick=()=>{tagEditor=null;renderTracks();};
  editor.onsubmit=e=>{e.preventDefault();return trackingTask(async()=>{await saveTrackTags(t.id,parseTrackTags(input.value));tagEditor=null;trackingStatus("해시태그를 서버에 저장했습니다. · "+t.label);});};
  editor.append(input,save,cancel);card.append(editor);
}
const trackOrderKey=()=>"quantlab.track-order.v1:"+base;
function rankTracks(rows,order){
  const rank=new Map(order.map((id,i)=>[id,i]));
  return [...rows].sort((a,b)=>(rank.get(a.id)??order.length)-(rank.get(b.id)??order.length));
}
function applyTrackingOrder(rows){
  try{
    const order=JSON.parse(localStorage.getItem(trackOrderKey())||"[]");
    return Array.isArray(order)?rankTracks(rows,order):rows;
  }catch{return rows;}
}

const trackingSortModes=new Set(Array.from($("tracking-sort-mode").options,o=>o.value));
const trackingSortViews=new Map();
const trackingSortKey=()=>"quantlab.track-sort.v1:"+JSON.stringify([base,tagFilter]);
function getTrackingSort(){
  const key=trackingSortKey();
  if(!trackingSortViews.has(key)){
    let stored;
    try{stored=JSON.parse(localStorage.getItem(key));}catch{}
    const mode=trackingSortModes.has(stored?.mode)?stored.mode:"manual";
    const pinned=Array.isArray(stored?.pinned)?stored.pinned.filter(id=>typeof id==="string"):null;
    trackingSortViews.set(key,{mode,pinned});
  }
  return trackingSortViews.get(key);
}
function saveTrackingSort(view){
  const key=trackingSortKey();
  trackingSortViews.set(key,view);
  try{localStorage.setItem(key,JSON.stringify(view));return true;}catch{return false;}
}
function trackMetric(value){
  if(typeof value!=="number"&&(typeof value!=="string"||!value.trim()))return null;
  const number=Number(value);
  return Number.isFinite(number)?number:null;
}
function trackCalmar(snapshot){
  const cagr=trackMetric(snapshot?.cagr),mdd=trackMetric(snapshot?.mdd);
  return cagr===null||!mdd?null:trackMetric(cagr/Math.abs(mdd));
}
function orderedVisibleTracks(view){
  const rows=visibleTracks();
  if(view.pinned)return rankTracks(rows,view.pinned);
  if(view.mode==="manual")return rows;
  const [field,direction]=view.mode.split("-");
  function value(track){
    const s=track.latest_snapshot;
    if(field==="start")return /^\d{4}-\d{2}-\d{2}$/.test(track.start)?track.start:null;
    if(field==="calmar")return trackCalmar(s);
    if(field==="mdd"){const mdd=trackMetric(s?.mdd);return mdd===null?null:Math.abs(mdd);}
    return trackMetric(s?.total_return);
  }
  return rows.map(track=>({track,value:value(track)}))
    .sort((a,b)=>{
      if(a.value===null||b.value===null)return Number(a.value===null)-Number(b.value===null);
      const difference=field==="start"?a.value.localeCompare(b.value):a.value-b.value;
      return direction==="desc"?-difference:difference;
    }).map(item=>item.track);
}
function renderTrackingSort(view,count){
  const select=$("tracking-sort-mode"),pin=$("tracking-sort-pin"),locked=!!view.pinned;
  const connected=!!token&&!!catalog&&!preview;
  select.value=view.mode;
  select.disabled=!connected||trackingBusy||locked;
  pin.disabled=!connected||trackingBusy||(!locked&&count<2);
  pin.textContent=locked?"순서 고정 해제":"현재 순서 고정";
  const group=tagFilter===null?"전체 추적":tagFilter===""?"미분류":"#"+tagFilter;
  $("tracking-sort-scope").textContent=locked?group+" · 순서 고정됨":group;
}
$("tracking-sort-mode").onchange=()=>{
  const select=$("tracking-sort-mode");
  if(select.disabled||!trackingSortModes.has(select.value))return;
  const saved=saveTrackingSort({mode:select.value,pinned:null});
  clearTrackDrag();renderTracks();
  if(!saved)trackingStatus("정렬을 이 탭에 적용했습니다. 브라우저에 저장할 수 없습니다.");
};
$("tracking-sort-pin").onclick=()=>{
  if($("tracking-sort-pin").disabled)return;
  const view=getTrackingSort(),pinned=view.pinned?null:orderedVisibleTracks(view).map(t=>t.id);
  const saved=saveTrackingSort({mode:view.mode,pinned});
  clearTrackDrag();renderTracks();
  trackingStatus(saved?(pinned?"현재 필터의 카드 순서를 고정했습니다.":"카드 순서 고정을 해제했습니다."):
    "변경을 이 탭에 적용했습니다. 브라우저에 저장할 수 없습니다.");
};
function rememberTrackingOrder(){
  try{localStorage.setItem(trackOrderKey(),JSON.stringify(tracks.map(t=>t.id)));return true;}catch{return false;}
}
function clearTrackDrag(){
  dragTrackId=null;
  for(const card of $("tracking-list").children){delete card.dataset.drop;delete card.dataset.dragging;}
}
function rearrangeTrack(id,targetId,after){
  const view=getTrackingSort();
  if(trackingBusy||!token||id===targetId||view.pinned||view.mode!=="manual")return false;
  const visible=visibleTracks(),source=visible.find(t=>t.id===id);
  if(!source||!visible.some(t=>t.id===targetId))return false;
  const ordered=visible.filter(t=>t.id!==id);
  ordered.splice(ordered.findIndex(t=>t.id===targetId)+(after?1:0),0,source);
  const showing=new Set(visible.map(t=>t.id));let i=0;
  const next=tracks.map(t=>showing.has(t.id)?ordered[i++]:t);
  if(next.every((t,i)=>t.id===tracks[i].id))return false;
  tracks=next;
  const saved=rememberTrackingOrder();
  clearTrackDrag();renderTracks();
  trackingStatus(saved?"추적 카드 순서를 저장했습니다.":"순서를 변경했습니다. 브라우저 저장을 사용할 수 없어 새로고침 시 초기화됩니다.");
  return true;
}
function trackOrderControls(card,t,index,visible,manual){
  const row=el("div",undefined,"tracking-card-head");
  const title=el("h3",t.label);
  if(!manual){row.append(title);return row;}
  const controls=el("div",undefined,"tracking-order-controls");
  const grip=el("span","⠿ 드래그","tracking-grip");grip.draggable=visible.length>1&&!trackingBusy;
  grip.title="드래그하여 카드 순서 변경";grip.setAttribute("aria-label",t.label+" 순서 변경 손잡이");
  grip.ondragstart=e=>{
    if(trackingBusy||visible.length<2){e.preventDefault();return;}
    dragTrackId=t.id;card.dataset.dragging="true";
    if(e.dataTransfer){e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",t.id);}
  };
  grip.ondragend=clearTrackDrag;
  const dropAfter=e=>{const rect=card.getBoundingClientRect();return e.clientY>=rect.top+rect.height/2;};
  card.ondragover=e=>{
    if(!dragTrackId||dragTrackId===t.id||trackingBusy)return;
    e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect="move";
    for(const other of $("tracking-list").children)delete other.dataset.drop;
    card.dataset.drop=dropAfter(e)?"after":"before";
  };
  card.ondragleave=e=>{if(!card.contains(e.relatedTarget))delete card.dataset.drop;};
  card.ondrop=e=>{
    if(!dragTrackId)return;
    e.preventDefault();const id=dragTrackId,after=dropAfter(e);
    clearTrackDrag();rearrangeTrack(id,t.id,after);
  };
  function moveButton(label,delta){
    const b=el("button",label,"secondary tracking-move");b.type="button";
    b.title=delta<0?"위로 이동":"아래로 이동";b.setAttribute("aria-label",t.label+" "+b.title);
    b.dataset.move=delta<0?"up":"down";b.disabled=trackingBusy||index+delta<0||index+delta>=visible.length;
    b.onclick=()=>{
      const neighbor=visible[index+delta];if(!neighbor)return;
      if(rearrangeTrack(t.id,neighbor.id,delta>0)){
        const now=Array.from($("tracking-list").children).find(x=>x.dataset.trackId===t.id);
        const same=now?.querySelector?.('[data-move="'+b.dataset.move+'"]');
        const other=now?.querySelector?.('[data-move="'+(delta<0?"down":"up")+'"]');
        (same&&!same.disabled?same:other)?.focus?.();
      }
    };return b;
  }
  controls.append(grip,moveButton("↑",-1),moveButton("↓",1));row.append(title,controls);
  return row;
}
function trackingStatus(message,state="normal"){$("tracking-status").textContent=message;$("tracking-status").dataset.state=state;}
function trackingControls(){
  const connected=!!catalog&&!!token&&!preview;
  $("tracking-preset").disabled=!connected||trackingBusy||!catalog?.strategies.length;
  $("tracking-source").disabled=!connected||trackingBusy||!trackingReady;
  $("tracking-register").disabled=!connected||trackingBusy||!trackingReady||!$("tracking-preset").value||runBusy||saveBusy;
  $("tracking-reload").disabled=trackingBusy;
  $("portfolio-track-submit").disabled=!connected||trackingBusy||runBusy||saveBusy;
  $("portfolio-track-tags").disabled=!connected||trackingBusy||!tagsReady;
  $("tracking-tags-input").disabled=!connected||trackingBusy||!tagsReady;
  renderTrackingSort(getTrackingSort(),visibleTracks().length);
}
function setView(view){
  trackingView=view;document.documentElement.dataset.view=view;$("tracking-panel").hidden=view!=="tracking";$("tracking-tags-nav").hidden=view!=="tracking";$("portfolio-panel").hidden=view!=="portfolio";
  for(const [id,v] of [["nav-research","research"],["nav-tracking","tracking"],["nav-portfolio","portfolio"]]){$(id).className="nav-tab"+(view===v?" active":"");$(id).setAttribute("aria-pressed",String(view===v));}
  if(view==="research"){charts();compare();}if(view==="portfolio"&&typeof portfolioRefresh==="function")portfolioRefresh();
}
function clearTracks(){
  for(const id of ["portfolio-track-run","portfolio-track-name","portfolio-track-start","portfolio-track-tags"]){if($(id))$(id).value="";}if($("portfolio-track-cash"))$("portfolio-track-cash").value="100000";
  clearTrackDrag();tracks=[];trackingReady=false;trackTags=new Map();tagsReady=false;tagFilter=null;tagEditor=null;$("tracking-tags-input").value="";select("tracking-preset",[{id:"",label:"API 연결 필요"}]);
  $("tracking-cash").value="—";openTrackHistory=null;$("tracking-list").replaceChildren();
  trackingStatus("연구 API에 연결하세요.");trackingControls();renderTagNav();
}
async function trackingOptions(){
  trackingReady=false;
  const s=catalog?.strategies.find(x=>x.id===$("tracking-preset").value);
  $("tracking-cash").value=s?usd(s.cash):"—";trackingControls();
  if(!s)return;
  const result=await api("/v1/options?"+new URLSearchParams({symbol:s.params.symbol,signal_symbol:s.params.signal_symbol,period:"historical"}));
  select("tracking-source",result.source_options,"auto");trackingReady=result.source_options.some(x=>x.enabled!==false);
}
async function trackingTask(fn){
  if(trackingBusy||runBusy||saveBusy||historyBusy||$("login").disabled)return;
  trackingBusy=true;trackingControls();setRunDisabled(runBlocked);
  try{await fn();}catch(e){trackingStatus(e.message,"error");}finally{trackingBusy=false;trackingControls();setRunDisabled(runBlocked);renderTracks();}
}
async function loadTracking(){
  if(!catalog||!token||preview){clearTracks();return;}
  return trackingTask(async()=>{
    trackingStatus("서버 추적 목록을 불러오는 중…");
    const choices=catalog.strategies.map(s=>({id:s.id,label:(s.saved?"내 프리셋 · ":"기본 · ")+s.label}));
    select("tracking-preset",choices.length?choices:[{id:"",label:"전략이 없습니다"}],$("tracking-preset").value);
    $("tracking-start").max=catalog.latest;if(!$("tracking-start").value)$("tracking-start").value=catalog.latest;
    if(!$("portfolio-track-start").value)$("portfolio-track-start").value=catalog.latest;
    tracks=applyTrackingOrder((await api("/v1/tracking")).tracks);await loadTrackTags();await trackingOptions();
    trackingStatus(choices.length?"기본 또는 개인 프리셋과 시작일을 선택하세요.":"등록 가능한 전략이 없습니다.");
  });
}
const holdingText=h=>Object.entries(h||{}).map(([symbol,n])=>symbol+" "+String(n)+"주").join(" · ")||"없음";
let trackHistoryDbObserver;
function renderTrackHistory(card,t){
  const panel=el("section",undefined,"tracking-history-panel");
  panel.id="tracking-history-"+t.id;panel.setAttribute("aria-label",t.label+" 일별 기록");
  const head=el("div",undefined,"section-head"),close=el("button","닫기","secondary");
  close.type="button";close.onclick=()=>trackingTask(async()=>{openTrackHistory=null;});
  head.append(el("h3",t.label+" · 일별 기록"),close);
  const scroll=el("div",undefined,"scroll"),grid=el("table");
  const dbCells=[];
  table(grid,["거래일","자산","당일 수익률","누적 수익률","CAGR","MDD","보유","예수금","DB"],openTrackHistory.rows.map(x=>{
    const db=el("span",revisionParts(x.data_version).id===null?"—":"확인 중");
    if(revisionParts(x.data_version).id!==null)dbCells.push([db,x.data_version]);
    return [x.session,usd(x.equity),pct(x.daily_return),pct(x.total_return),pct(x.cagr),pct(x.mdd),holdingText(x.holdings),usd(x.cash),db];
  }));
  if(typeof IntersectionObserver!=="undefined"){
    const versions=new Map(dbCells);
    const observer=new IntersectionObserver(entries=>{
      for(const {isIntersecting,target} of entries){
        if(!isIntersecting||!target.isConnected||!versions.has(target))continue;
        labelRevision(target,"",versions.get(target),"",true);
        versions.delete(target);observer.unobserve(target);
      }
    });
    trackHistoryDbObserver=observer;
    for(const [db] of dbCells)observer.observe(db);
  }else for(const [db,version] of dbCells)labelRevision(db,"",version,"",true);
  scroll.append(grid);panel.append(head,el("p","최근 90개 갱신 기록 · 등록 전 일자는 성과 리포트에서 확인","hint"),scroll);
  card.append(panel);
}
function renderTracks(){
  trackHistoryDbObserver?.disconnect();trackHistoryDbObserver=null;
  if(openTrackHistory&&!tracks.some(t=>t.id===openTrackHistory.id))openTrackHistory=null;
  renderTagNav();
  const view=getTrackingSort(),visible=orderedVisibleTracks(view);
  const manual=view.mode==="manual"&&!view.pinned;
  renderTrackingSort(view,visible.length);
  if(tagEditor&&!visible.some(t=>t.id===tagEditor.id))tagEditor=null;
  const nodes=visible.map((t,index)=>{
    const card=el("article",undefined,"tracking-card"),s=t.latest_snapshot;card.dataset.trackId=t.id;
    card.append(trackOrderControls(card,t,index,visible,manual),el("p",t.symbol+" / "+t.signal_symbol+" · "+t.start+" 시작 · 초기 "+usd(t.cash)+" · "+t.source,"hint"));
    renderTrackTags(card,t);
    const trackVersion=el("p"),trackPrefix=(t.enabled?"자동 갱신 ON":"일시중지")+" · 마지막 성공 "+(t.last_session||"—");
    if(s&&revisionParts(s.data_version).id!==null)labelRevision(trackVersion,trackPrefix+" · DB ",s.data_version,"",true);else trackVersion.textContent=trackPrefix;
    card.append(trackVersion);
    if(t.status==="pending")card.append(el("p","최초 원장 계산 대기 · 서버에 등록됨 · 장기/복잡 전략은 PC 워커에서 한 번 계산", "hint"));
    if(t.status==="error")card.append(el("p","갱신 실패 ("+(t.target||"—")+") · "+t.error+" · 직전 성과 유지","track-error"));
    if(t.symbol==="portfolio"){
      card.append(el("p","통합 포트폴리오 · 독립 가상 원장","hint"));
      if(s)card.append(el("p","Calmar "+fmt(s.calmar)+" · 현재 언더워터 "+(s.current_drawdown_sessions??"—")+"일 · 최장 "+(s.longest_drawdown_sessions??"—")+"일 · 현금 "+pct(Number(s.cash)/Number(s.equity)),"hint"));
    }
    const g=el("div",undefined,"tracking-grid");
    for(const [label,value,color] of [["현재 자산",usd(s?.equity),""],["누적 수익률",pct(s?.total_return),tone(s?.total_return)],["CAGR (연복리)",pct(s?.cagr),tone(s?.cagr)],["MDD (최대 낙폭)",pct(s?.mdd),tone(s?.mdd)],["칼마",fmt(trackCalmar(s)),""],["당일 수익률",pct(s?.daily_return),tone(s?.daily_return)]]){
      const metric=el("div",undefined,"metric");metric.append(el("small",label),el("strong",value,color));g.append(metric);
    }
    card.append(g,el("p",s?.sessions===1?"CAGR은 2거래일 이상부터 계산됩니다.":"CAGR은 추적 시작일부터의 연복리 수익률입니다. 짧은 기간에는 크게 변동할 수 있습니다.","hint"),el("p","가상 보유 "+holdingText(s?.holdings)+" · 예수금 "+usd(s?.cash)+" · 당일 매수 "+(s?.buys_today??"—")+" / 매도 "+(s?.sells_today??"—"),"hint"));
    const actions=el("div",undefined,"tracking-actions");
    function action(label,fn,disabled=false){const b=el("button",label,"secondary");b.type="button";b.disabled=trackingBusy||disabled;b.onclick=()=>trackingTask(fn);actions.append(b);return b;}
    action("성과 보기",async()=>{const r=await api("/v1/tracking/"+t.id+"/report");full={...r,tracking_id:t.id,source_strategy_id:t.preset_id,label:t.label+" · 데일리 추적"};setView("research");render(full);},!s);
    const historyOpen=openTrackHistory?.id===t.id;
    const historyButton=action(historyOpen?"일별 기록 접기":"일별 기록",async()=>{
      if(openTrackHistory?.id===t.id){openTrackHistory=null;return;}
      const r=await api("/v1/tracking/"+t.id+"/history");openTrackHistory={id:t.id,rows:r.history};
    },!s);
    historyButton.setAttribute("aria-expanded",String(historyOpen));
    if(historyOpen)historyButton.setAttribute("aria-controls","tracking-history-"+t.id);
    action("지금 갱신",async()=>{const r=await api("/v1/tracking/"+t.id+"/refresh",{});tracks=tracks.map(x=>x.id===r.id?r:x);trackingStatus(r.status==="pending"?"최초 원장 계산 대기 · 서버에 등록됨":r.status==="error"?r.error:"갱신 확인 · "+r.last_session,r.status==="error"?"error":"normal");},!t.enabled);
    action(t.enabled?"일시중지":"재개",async()=>{const r=await api("/v1/tracking/"+t.id+"/state",{enabled:!t.enabled});tracks=tracks.map(x=>x.id===r.id?r:x);trackingStatus(r.enabled?"자동 추적을 재개했습니다.":"자동 추적을 일시중지했습니다.");});
    action("삭제",async()=>{
      if(!window.confirm('"'+t.label+'" 추적과 일별 기록을 삭제할까요? 원본 프리셋은 유지됩니다.'))return;
      await api("/v1/tracking/"+t.id+"/delete",{confirm:true});
      tracks=tracks.filter(x=>x.id!==t.id);trackTags.delete(t.id);rememberTrackingOrder();
      if(openTrackHistory?.id===t.id)openTrackHistory=null;
      if(full?.tracking_id===t.id){full=null;active=null;$("report").hidden=true;$("empty").hidden=false;$("pin").disabled=true;$("print").disabled=true;}
      pins=pins.filter(x=>x.tracking_id!==t.id);compare();
      trackingStatus("추적 삭제 완료 · "+t.label);
    });actions.children[actions.children.length-1].className="secondary danger";
    card.append(actions);if(historyOpen)renderTrackHistory(card,t);return card;
  });
  $("tracking-list").replaceChildren(...(nodes.length?nodes:[el("p",tracks.length?"이 태그에 해당하는 추적 카드가 없습니다.":"등록된 추적 전략이 없습니다.","hint")]));
}
let trackingPoll=false;
async function pollTracking(){
  if(!token||!catalog||preview||trackingView!=="tracking"||trackingBusy||trackingPoll||tagEditor||openTrackHistory||dragTrackId)return;
  const currentToken=token,currentBase=base;
  trackingPoll=true;
  try{
    const r=await api("/v1/tracking");
    if(token!==currentToken||base!==currentBase||trackingBusy||trackingView!=="tracking"||tagEditor||openTrackHistory||dragTrackId)return;
    const next=applyTrackingOrder(r.tracks);
    if(JSON.stringify(next)!==JSON.stringify(tracks)){
      const oldPending=tracks.some(t=>t.status==="pending");
      tracks=next;renderTracks();
      if(oldPending&&!tracks.some(t=>t.status==="pending"))trackingStatus(tracks.some(t=>t.status==="error")?"최초 원장 계산 결과를 확인하세요.":"추적 최초 원장 계산 완료");
    }
  }catch{/* Keep existing cards and allow normal manual reload. */}
  finally{trackingPoll=false;}
}
setInterval(()=>void pollTracking(),15000);
$("nav-research").onclick=()=>setView("research");
$("nav-tracking").onclick=()=>{setView("tracking");void loadTracking();};
$("tracking-reload").onclick=loadTracking;
$("tracking-preset").onchange=()=>trackingTask(trackingOptions);
$("portfolio-track-form").onsubmit=e=>{e.preventDefault();if($("portfolio-track-submit").disabled)return;return trackingTask(async()=>{
  const b={portfolio_run_id:$("portfolio-track-run").value.trim(),label:$("portfolio-track-name").value.trim(),start:$("portfolio-track-start").value,cash:$("portfolio-track-cash").value};
  if(!/^[a-f0-9]{64}$/.test(b.portfolio_run_id)||!b.label||!b.start||!Number.isFinite(Number(b.cash))||Number(b.cash)<1)throw Error("실행 ID, 이름, 시작일, 초기 자산을 확인하세요.");
  const tags=tagsReady?parseTrackTags($("portfolio-track-tags").value):[];
  const r=await api("/v1/tracking",b);tracks.push(r);rememberTrackingOrder();tagFilter=null;
  if(tags.length)try{await saveTrackTags(r.id,tags);}catch(err){tagEditor={id:r.id,value:$("portfolio-track-tags").value};trackingStatus("추적 등록 완료 · 태그는 카드에서 다시 저장하세요.","error");return;}
  $("portfolio-track-tags").value="";trackingStatus("통합 추적 등록 완료 · 최초 원장 준비 대기");
});};
$("tracking-form").onsubmit=e=>{e.preventDefault();if($("tracking-register").disabled)return;return trackingTask(async()=>{
  const b={preset_id:$("tracking-preset").value,start:$("tracking-start").value,source:$("tracking-source").value};
  if(!b.start)throw Error("추적 시작일을 입력하세요.");
  const tags=tagsReady?parseTrackTags($("tracking-tags-input").value):[];
  trackingStatus("선택한 파라미터로 초기 성과 계산 중…");
  const r=await api("/v1/tracking",b);tracks.push(r);rememberTrackingOrder();rememberTagFilter(null);
  if(tags.length){
    try{await saveTrackTags(r.id,tags);}catch(e){tagEditor={id:r.id,value:$("tracking-tags-input").value};trackingStatus("추적은 등록됐지만 태그 저장 실패 · 카드에서 다시 저장하세요.", "error");return;}
  }
  $("tracking-tags-input").value="";trackingStatus(r.status==="pending"?"추적 등록 완료 · 최초 원장 계산 대기 (브라우저를 닫아도 유지됩니다)":"추적 등록 완료 · "+r.last_session);
});};

if(preview){const p=window.__QL_PREVIEW__;$("connection").textContent="비공개 오프라인 미리보기";showCatalog(p.catalog);$("connect").open=false;for(const e of document.querySelectorAll("aside input,aside select,aside textarea,aside button,#switch-editor input,#switch-editor select,#switch-editor button,#individual-editor input,#individual-editor button,#preset-panel input,#preset-panel button"))e.disabled=true;full=p.result;render(full);$("subtitle").textContent+=" · 실제 DB 실행 결과 (오프라인, 신규 실행은 API 필요)";setRunDisabled(true);}



/* Authenticated archive lookup. Only GETs; never submit a new calculation. */
let historyBusy=false,historySeq=0;
const historyStatus=(message,error=false)=>{$("history-status").textContent=message;$("history-status").dataset.state=error?"error":"normal";};
function clearHistory(){historySeq++;historyBusy=false;$("history-load").disabled=false;$("history-id").value="";$("history-details").hidden=true;$("history-details").replaceChildren();historyStatus("");}
function archiveURL(link){const ref=link?.archive?.archive_ref;return link?.archive?.state!=="expired"&&typeof ref==="string"&&/^https:\/\/drive\.google\.com\/file\/d\/[A-Za-z0-9_-]+\/view$/.test(ref)?ref:null;}
function copyID(id){const b=el("button","ID 복사","secondary");b.type="button";b.onclick=async()=>{try{await navigator.clipboard.writeText(id);historyStatus("ID를 복사했습니다.");}catch{historyStatus("복사할 수 없습니다. 입력창의 ID를 복사하세요.",true);}};return b;}
function showStoredMeta(meta,jobCandidate=null){
  const box=$("history-details");box.hidden=false;box.replaceChildren();
  const metrics=meta?.metrics||jobCandidate?.metrics||{},config=meta?.config||null,links=Array.isArray(meta?.links)?meta.links:[],spec=config?.spec||{},request=jobCandidate?.request?.body||jobCandidate?.request||{};
  const title=meta?.label||spec.strategy||request.strategy||"저장된 후보";
  box.append(el("h3",title),el("p","Run ID: "+(meta?.id||jobCandidate?.run_id||"없음"),"history-id-text"),el("p","CAGR "+pct(metrics.cagr)+" · MDD "+pct(metrics.mdd)+" · 누적 수익률 "+pct(metrics.total_return)+" · 거래일 "+(metrics.sessions??"—"),"history-metrics"));
  const controls=el("div",undefined,"history-actions");if(meta?.id||jobCandidate?.run_id)controls.append(copyID(meta?.id||jobCandidate.run_id));
  if((config?.spec||jobCandidate?.request||links.length)&&spec.strategy!=="portfolio"&&request.strategy!=="portfolio"){const b=el("button","실행 조건 불러오기");b.type="button";b.onclick=()=>void restoreStoredConditions(meta,jobCandidate,b);controls.append(b);}else box.append(el("p","실행 조건이 복구되지 않은 기록입니다.","hint"));
  const urls=[...new Set(links.map(archiveURL).filter(Boolean))];box.append(controls);
  const id=meta?.id||jobCandidate?.run_id;
  if(id){const retention=el("div",undefined,"retention-box");box.append(retention);mountRetention(retention,id,urls);}
  if(urls.length&&!links.some(x=>x.ledger_pending))box.append(el("p","저장된 전체 보고서는 원장 보관 기간과 관계없이 조회할 수 있습니다. 임의 기간 재분석에는 원장이 필요합니다.","hint"));
  const detail=el("details"),sum=el("summary","실행 조건 · 성과 · 데이터 및 엔진 버전"),pre=el("pre",JSON.stringify({config,request:jobCandidate?.request||null,metrics,links,configuration_complete:meta?.configuration_complete??false},null,2));detail.append(sum,pre);box.append(detail);
}

// Restore resolved historical parameters, never mutate the catalog or save a preset.
function completeShape(template,value){
  if(Array.isArray(template))return Array.isArray(value)&&value.length>0&&value.every(v=>completeShape(template[0],v));
  if(template&&typeof template==="object")return !!value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(template).every(k=>Object.hasOwn(value,k)&&completeShape(template[k],value[k]));
  return value!==undefined;
}
function restorePlan(meta,candidate){
  const config=meta?.config||{},spec=config.spec||null,selection=meta?.selection||{},request=candidate?.request?.body||candidate?.request||{};
  const params=spec?.params||request.params;
  if(!params||typeof params!=="object"||Array.isArray(params))throw Error("실행 파라미터가 복구되지 않은 기록입니다.");
  if(!spec&&request.regime&&Object.keys(request.regime).length)throw Error("과거 레짐 재정의의 최종 설정이 없어 정확히 복원할 수 없습니다.");
  const engine=spec?.strategy||request.strategy;
  const builtin=catalog.strategies.filter(s=>!s.saved);
  const strategy=builtin.find(s=>s.id===request.strategy&&(!spec||(s.switch?engine==="universal_switch":engine===s.id)))||
    builtin.find(s=>s.id===engine)||((engine==="universal_switch"||params.indicator&&params.regimes)?builtin.find(s=>s.id==="free_switch"):null);
  if(!strategy)throw Error("현재 홈페이지에서 지원하지 않는 전략입니다.");
  // Do not merge missing parameters into today's preset and imply exact reproduction.
  if(!completeShape(strategy.params,params))throw Error("전체 파라미터 중 일부가 복구되지 않아 정확히 불러올 수 없습니다. 저장된 실행 조건을 확인하세요.");
  if(spec?.flows&&Object.keys(spec.flows).length)throw Error("입출금 조건이 있는 기록은 현재 홈페이지 입력창으로 복원할 수 없습니다.");
  if(!catalog.symbols.includes(params.symbol)||!catalog.symbols.includes(params.signal_symbol))throw Error("현재 지원되지 않는 거래 종목 또는 기준 종목입니다.");
  if(strategy.switch&&!catalog.indicators.some(i=>i.id===params.indicator))throw Error("현재 지원되지 않는 레짐 지표입니다.");
  const cash=String(spec?.initial_cash??request.cash??"");
  if(!Number.isFinite(Number(cash))||Number(cash)<1||Number(cash)>1e9)throw Error("초기 자본이 복구되지 않았습니다.");
  const period=selection.period_mode||request.period_mode||(meta?.range?.fictional?"blackswan":"historical");
  if(!["historical","blackswan"].includes(period))throw Error("기간 모드를 복원할 수 없습니다.");
  const plan={strategy,params:JSON.parse(JSON.stringify(params)),cash,period,partial:!spec,sourceInferred:false,engineVersion:config.engine_version,dataVersion:config.data_version};
  if(period==="historical"){
    plan.start=spec?.start||request.start||selection.start;plan.end=spec?.end||request.end||selection.end;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(plan.start||"")||!/^\d{4}-\d{2}-\d{2}$/.test(plan.end||"")||plan.start>plan.end)throw Error("실행 기간이 복구되지 않았습니다.");
    plan.source=selection.source||request.source||selection.dataset_mode||(request.start?"auto":null);
    if(!plan.source){plan.source=config.dataset_id==="actual"?"auto":config.dataset_id;plan.sourceInferred=true;}
    if(!plan.source)throw Error("주가 출처가 복구되지 않았습니다.");
  }else{
    plan.first=readInt(selection.scenario_start_day??request.scenario_start_day??meta?.range?.scenario_start_day,1,10000,"시작 거래일");
    plan.last=readInt(selection.scenario_end_day??request.scenario_end_day??meta?.range?.scenario_end_day,plan.first,10000,"종료 거래일");
  }
  return plan;
}
async function restoreStoredConditions(meta,candidate,button){
  if(!token||!catalog||preview||historyBusy||restoringConditions||runBusy||saveBusy||trackingBusy||$("login").disabled)return;
  restoringConditions=true;historyBusy=true;button.disabled=true;$("history-load").disabled=true;setRunDisabled(runBlocked);
  const sequence=historySeq,currentToken=token,currentBase=base;
  const stillCurrent=()=>sequence===historySeq&&token===currentToken&&base===currentBase;
  historyStatus("저장된 실행 조건 확인 중…");
  try{
    // A Run ID may have no retained report. Use its linked immutable job request if needed.
    if(!candidate?.request&&meta?.links?.length){
      const link=meta.links[0];
      try{const j=await api("/v1/research/jobs/"+link.job_id);candidate=j.candidates?.find(c=>c.run_id===meta.id&&c.trial===link.trial)||null;}
      catch(e){if(!meta?.config?.spec)throw e;}
    }
    if(!stillCurrent())return;
    const plan=restorePlan(meta,candidate),p=plan.params,s=plan.strategy;
    // Confirm the historical source is still supported before touching the form.
    const opts=await api("/v1/options?"+new URLSearchParams({symbol:p.symbol,signal_symbol:p.signal_symbol,period:plan.period}));
    if(!stillCurrent())return;
    const sc=opts.period_options.find(x=>x.id==="blackswan");
    if(plan.period==="historical"&&!opts.source_options.some(x=>x.id===plan.source&&x.enabled!==false))throw Error("당시 주가 출처가 현재 지원되지 않습니다.");
    if(plan.period==="blackswan"&&(!sc?.enabled||plan.last>sc.last_day))throw Error("당시 가상 시나리오 범위를 현재 지원하지 않습니다.");
    optionSeq++;options=opts;
    $("strategy").value=s.id;restoredDraft={strategy:s.id,params:JSON.parse(JSON.stringify(p))};
    $("symbol").value=p.symbol;$("signal").value=p.signal_symbol;$("cash").value=plan.cash;$("period").value=plan.period;
    const fictional=plan.period==="blackswan";$("historic").hidden=fictional;$("fictional").hidden=!fictional;
    select("source",opts.source_options,plan.source);
    if(sc){$("first").max=sc.last_day;$("last").max=sc.last_day;}
    if(fictional){$("first").value=String(plan.first);$("last").value=String(plan.last);}else{$("start").value=plan.start;$("end").value=plan.end;}
    $("switch-editor").hidden=!s.switch;$("individual-editor").hidden=!!s.switch;$("regime").hidden=!s.switch;
    $("params").value=JSON.stringify(s.switch?Object.fromEntries(Object.entries(p).filter(([k])=>!FORM_FIELDS.has(k))):p,null,2);
    $("advanced-note").textContent=s.switch?"저장된 실행 조건 · 티어·레짐은 직접 입력 화면에서 수정하세요. 고급 비율은 소수 형식입니다.":"저장된 실행 조건 · 비율은 소수 형식입니다.";
    if(s.switch){$("editor-preset").textContent="저장된 연구 조건 · "+(meta?.label||s.label);loadRegime(p);loadTierEditor(p);}
    else loadIndividual(s,p);
    $("preset-name").value="";presetStatus("저장된 실행 조건을 임시로 불러왔습니다. 원본 프리셋은 변경하지 않았습니다.");
    setRunDisabled(false);setView("research");
    const version="당시 데이터 "+(plan.dataVersion??"미확인")+" / 엔진 "+(plan.engineVersion??"미확인")+" · 재실행은 현재 데이터와 엔진을 사용합니다.";
    const msg="실행 조건 복원 완료 · "+(plan.partial?"저장된 요청 기준 (당시 전체 결과 설정 미확인) · ":"")+(plan.sourceInferred?"주가 출처는 저장 데이터에서 추정 · ":"")+"수정하거나 백테스트 실행을 누르세요. "+version;
    historyStatus(msg);status("저장된 실행 조건 복원 · 아직 실행하지 않았습니다.");$("runform").scrollIntoView({block:"start",behavior:"smooth"});
  }catch(e){if(stillCurrent())historyStatus(e.message,true);}
  finally{restoringConditions=false;button.disabled=false;if(stillCurrent()){historyBusy=false;$("history-load").disabled=false;}setRunDisabled(runBlocked);}
}

function hideOldReport(){active=null;full=null;if($("report-retention")){$("report-retention").dataset.runId="";$("report-retention").hidden=true;$("report-retention").replaceChildren();}$("report").hidden=true;$("empty").hidden=true;$("print").disabled=true;$("pin").disabled=true;}
async function storedRun(id,sequence,candidate=null){
  let meta=null;try{meta=await api("/v1/research/runs/"+id);}catch(e){if(e.httpStatus!==404)throw e;}
  if(sequence!==historySeq)return;
  const links=Array.isArray(meta?.links)?meta.links:[],hasReport=links.some(x=>x.report_available),archiveOnly=links.length>0&&links.some(x=>archiveURL(x))&&!links.some(x=>x.ledger_pending);
  if(meta||candidate)showStoredMeta(meta,candidate);else{$("history-details").hidden=false;$("history-details").replaceChildren(el("p","Run ID: "+id,"history-id-text"),copyID(id));}
  // An optimizer may retain only its best candidate's full report. Never invent charts.
  if(meta&&links.length&&!hasReport&&!meta.legacy_cache){
    hideOldReport();historyStatus("요약 성과와 조건만 저장된 후보입니다. 전체 보고서/원장은 보관되지 않았습니다.");return;
  }
  let r;try{r=await api("/v1/runs/"+id+"/report");}catch(e){
    if(sequence!==historySeq)return;
    if(e.httpStatus===404&&(meta||candidate)){hideOldReport();historyStatus("요약 성과와 조건만 조회되었습니다. 전체 보고서는 보관되지 않았습니다.");return;}
    throw e;
  }
  if(sequence!==historySeq)return;
  if(!r.metrics||!r.config?.spec||!Array.isArray(r.series)||!r.range)throw Error("저장된 전체 보고서 형식을 확인해 주세요.");
  if(!meta?.config?.spec)showStoredMeta({...meta,...r,links,configuration_complete:!!r.config?.spec},candidate);
  full={...r,stored_id:id,archived_ledger:archiveOnly};setView("research");render(full);
  historyStatus("저장된 전체 보고서 불러오기 완료 · 재백테스트 없음");
  $("report").scrollIntoView({block:"start",behavior:"smooth"});
}
async function storedJob(id,sequence){
  const j=await api("/v1/research/jobs/"+id);if(sequence!==historySeq)return;
  const box=$("history-details");box.hidden=false;box.replaceChildren(el("h3","연구 작업 "+id),el("p",(states[j.state]||j.state)+" · "+(j.candidates?.length||0)+"개 후보","hint"));
  const list=el("div",undefined,"history-candidate-list");
  for(const c of j.candidates||[]){const row=el("div",undefined,"history-candidate");const body=c.request?.body||c.request||{},m=c.metrics||{};row.append(el("span",(c.best?"최고 후보 · ":"")+"#"+(c.trial+1)+" · "+(body.strategy||"전략 미확인")+" · CAGR "+pct(m.cagr)+" · MDD "+pct(m.mdd)));
    if(c.run_id){const b=el("button","불러오기","secondary");b.type="button";b.onclick=()=>void lookupStored(c.run_id,c);row.append(b);}else row.append(el("span","계산 결과 없음","hint"));list.append(row);}
  box.append(list);hideOldReport();historyStatus("작업 인덱스 조회 완료 · 후보를 선택하세요.");
}
async function lookupStored(raw,candidate=null){
  if(historyBusy)return;if(!token||!catalog||preview){historyStatus("먼저 연구 API에 연결해 주세요.",true);return;}
  if(runBusy||saveBusy||trackingBusy){historyStatus("진행 중인 작업이 끝난 후 조회해 주세요.",true);return;}
  const id=String(raw||"").trim().toLowerCase();if(!/^(?:[a-f0-9]{32}|[a-f0-9]{64})$/.test(id)){historyStatus("32자리 Job ID 또는 64자리 Run ID를 입력하세요.",true);return;}
  $("history-id").value=id;historyBusy=true;$("history-load").disabled=true;const sequence=++historySeq,currentToken=token,currentBase=base;historyStatus("저장된 결과 확인 중…");hideOldReport();$("history-details").hidden=true;$("history-details").replaceChildren();
  try{if(id.length===32)await storedJob(id,sequence);else await storedRun(id,sequence,candidate);}
  catch(e){if(sequence===historySeq&&token===currentToken&&base===currentBase)historyStatus(e.httpStatus===404?"해당 ID의 저장된 연구 결과가 없습니다.":e.message,true);}
  finally{if(sequence===historySeq){historyBusy=false;$("history-load").disabled=false;}}
}
$("history-form").onsubmit=e=>{e.preventDefault();void lookupStored($("history-id").value);};

if(!preview)void restoreDeviceLogin();

