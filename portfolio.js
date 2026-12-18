"use strict";
let pfActiveJob=null,pfReport=null,pfAccount="",pfBusy=false;
const pfRows=() => Array.from($("pf-sleeves").rows);
const pfStatus=t=>$("pf-status").textContent=t;
const pfSet=(id,value)=>{$(id).value=String(value);};
function pfChoice(value,items){
 const e=el("select");for(const [v,l] of items){const o=el("option",l);o.value=v;e.append(o);}e.value=value;return e;
}
function pfInput(value,type="text"){const e=el("input");e.type=type;e.value=value;if(type==="number"){e.min="0";e.step=".1";}return e;}
function pfStrategies(){
 return [...(catalog?.strategies||[]).map(s=>[s.id,s.label]),...(catalog?.symbols||[]).map(s=>["hold:"+s,s+" · Buy & Hold (배당조정)"]),...(catalog?.symbols?.includes("QLD")?[["longterm:QQQM","QLD · 원본 신호 연구 (QQQM)"],["longterm:QQQ","QLD · 원본 신호 연구 (QQQ 대용)"]]:[])];
}
function pfFillSelect(e,value){
 const options=pfStrategies();e.replaceChildren();
 const placeholder=el("option","전략 선택");placeholder.value="";e.append(placeholder);
 for(const [v,l] of options){const o=el("option",l);o.value=v;e.append(o);}
 if(value&&!options.some(([v])=>v===value)){const o=el("option",value+" · 미지원/미연결");o.value=value;e.append(o);}
 e.value=value||"";
}
function pfAdd({key="",strategy="",weight=0,increase="flat",decrease="flat",priority=1,min_decrease_days=30,prelisting="cash"}={}){
 if(pfRows().length>=12)return;
 const tr=el("tr"),name=pfInput(key),choice=el("select"),w=pfInput(weight,"number"),inc=pfChoice(increase,[["flat","무포"],["cash","현금"],["none","없음"]]),dec=pfChoice(decrease,[["flat","무포"],["cash","현금"],["after_sale","매도 익일"],["normalized","정규화 인출"],["none","없음"]]),p=pfInput(priority,"number"),gap=pfInput(min_decrease_days,"number"),remove=el("button","삭제","secondary");
 const proxy=pfChoice(prelisting,[["cash","현금 유지"],["actual","실제 상장일부터"],...Array.from(new Set(["SCHD","SPY",...(catalog?.symbols||[])])).filter(s=>s!=="DIVO").map(s=>["proxy:"+s,s+" 대체"])]);proxy.disabled=strategy!=="hold:DIVO";
 choice.addEventListener("change",()=>{proxy.disabled=choice.value!=="hold:DIVO";});
 pfFillSelect(choice,strategy);w.max=100;p.step=gap.step="1";gap.max=366;
 for(const [i,control] of [name,choice,w,inc,dec,p,gap,proxy,remove].entries()){let td=el("td");td.append(control);tr.append(td);if(i!==8)control.addEventListener("change",pfTotals);}
 remove.type="button";remove.onclick=()=>{tr.remove();pfTotals();};
 $("pf-sleeves").append(tr);pfTotals();
}
function pfTotals(){
 const rows=pfRows().map(tr=>Array.from(tr.cells).map(td=>td.firstElementChild.value));
 const total=rows.reduce((a,r)=>a+Number(r[2]),0);
 $("pf-total").textContent="목표 합계 "+fmt(total,1)+"% · 유휴 "+fmt(100-total,1)+"%";
 const old=$("pf-dynamic").value;select("pf-dynamic",rows.filter(r=>r[0]).map(r=>({id:r[0],label:r[0]})),old);
 $("pf-dynamic-fields").hidden=$("pf-indicator").value==="fixed";
 $("pf-run").disabled=pfBusy||!catalog||!token||preview||total+Number($("pf-reserve").value)>100.00001;
}
function portfolioRefresh(){
 if(catalog&&!$("pf-end").value)$("pf-end").value=catalog.latest;
 for(const tr of pfRows()){const e=tr.cells[1].firstElementChild;pfFillSelect(e,e.value);}
 pfTotals();
}
function pfExample(){
 const examples=catalog?.portfolio_examples||[];
 if(!examples.length){pfStatus("로그인 후 비공개 포트폴리오 예시를 불러오세요.");return;}
 const idx=examples.findIndex(x=>x.label===pfAccount);
 const item=examples[(idx+1)%examples.length];pfAccount=item.label;
 $("pf-sleeves").replaceChildren();
 for(const sleeve of item.sleeves)pfAdd(sleeve);
 pfSet("pf-reserve",item.reserve||0);pfSet("pf-indicator","fixed");pfTotals();
 pfStatus(item.label+" 예시 · 목표 비중 및 전략 프리셋 확인 필요");
}
function pfBody(){
 if(!catalog||!token||preview)throw Error("연구 API 연결 필요");
 const rows=pfRows().map(tr=>Array.from(tr.cells).slice(0,8).map(td=>td.firstElementChild.value));
 const keys=new Set(),valid=new Set(pfStrategies().map(x=>x[0]));
 const sleeves=rows.map(([key,strategy,w,increase,decrease,priority,gap,prelisting])=>{
  key=key.trim();if(!key||keys.has(key))throw Error("전략 이름은 고유해야 합니다.");keys.add(key);
  if(!valid.has(strategy))throw Error("미지원 또는 미선택 전략: "+strategy);
  const item={key,strategy:strategy.startsWith("hold:")?"buy_hold":strategy.startsWith("longterm:")?"longterm_qld":strategy,weight:String(Number(w)/100),increase,decrease,priority:Number(priority),min_decrease_days:Number(gap)};
  if(strategy.startsWith("hold:")){
   item.params={symbol:strategy.slice(5),price_basis:"adjusted"};
   if(item.params.symbol==="DIVO"){
    item.params.prelisting=prelisting.startsWith("proxy:")?"proxy":prelisting;
    if(item.params.prelisting==="proxy")item.params.proxy=prelisting.slice(6);
   }
  }
  if(strategy.startsWith("longterm:"))item.params={symbol:"QLD",signal_symbol:strategy.slice(9)};
  if(!Number.isFinite(Number(w))||Number(w)<=0||!Number.isInteger(item.priority)||!Number.isInteger(item.min_decrease_days))throw Error("비중과 우선순위, 감액 간격 확인");
  return item;
 });
 const out={strategy:"portfolio",start:$("pf-start").value,end:$("pf-end").value,cash:$("pf-cash").value,sleeves,cadence:$("pf-cadence").value,min_regime_days:Number($("pf-hold").value),reserve:String(Number($("pf-reserve").value)/100)};
 const ind=$("pf-indicator").value;
 if(ind!=="fixed")out.policy={sleeve:$("pf-dynamic").value,indicator:ind,weights:["pf-low","pf-mid","pf-high"].map(id=>String(Number($(id).value)/100)),gap_lower:Number($("pf-gap-low").value)/100,gap_upper:Number($("pf-gap-high").value)/100,rsi_lower:Number($("pf-rsi-low").value),rsi_upper:Number($("pf-rsi-high").value),continuous:$("pf-continuous").checked,allocation:$("pf-allocation").value};
 return out;
}
function pfRender(r){
 if(r.config?.spec?.strategy!=="portfolio"||!r.portfolio_series)throw Error("통합 포트폴리오 결과가 아닙니다.");
 pfReport=r;$("pf-result").hidden=false;
 $("pf-report-label").textContent=r.tracking_id?"데일리 가상 추적 · "+r.label:"백테스트 · 개별 실행 ID "+r.id;
 $("pf-track").hidden=!!r.tracking_id||!!r.tracking_origin_run_id;
 
 const m=r.metrics;
 const sources=$("pf-sources");sources.replaceChildren();
 if(r.selection?.effective_start!==r.selection?.requested_start)sources.append(el("p","전체 시작일 조정: "+r.selection.requested_start+" → "+r.selection.effective_start,"hint"));
 for(const s of r.selection?.components||[]){if(s.segments)sources.append(el("p",s.key+" · "+s.price_basis+" · "+s.segments.map(x=>x.asset+" "+x.first+"~"+x.last).join(" / "),"hint"));}
 table("pf-metrics",["CAGR","MDD","Calmar","평균 현금비중","최저 현금비중","보호현금 부족일"],[[pct(m.cagr),pct(m.mdd),fmt(m.calmar),pct(m.average_cash_ratio),pct(m.minimum_cash_ratio),String(m.cash_shortage_sessions??"—")]]);
 table("pf-years",["연도","수익률","MDD","기말 자산"],r.years.map(y=>[y.period,pct(y.return),pct(y.mdd),usd(y.final_equity)]));
 const keys=Object.keys(r.portfolio_series[0]?.sleeves||{});
 table("pf-flows",["전략","이관 횟수","총 이관액","목표 미달일"],keys.map(k=>[k,m.transfer_counts?.[k]||0,usd(m.transfer_amounts?.[k]||0),m.below_target_sessions?.[k]||0]));
 plot("pf-equity",r.series,[{label:"총 평가액 (USD)",get:s=>chartNumber(s.equity),color:"#263a68",width:1.8,tooltip:usd}],true,usd);
 plot("pf-drawdown",r.series,[{label:"고점 대비 낙폭",get:s=>chartNumber(s.dd),color:"#a64c4c",width:1.7,tooltip:pct}],false,pct);
 const last=r.portfolio_series.at(-1),total=Number(r.series.at(-1)?.equity);
 table("pf-weights",["전략","목표 비중","실제 비중","평가액","내부 현금"],Object.entries(last?.sleeves||{}).map(([k,v])=>[k,pct(Number(last.target_weights[k])),pct(Number(v.equity)/total),usd(v.equity),usd(v.cash)]).concat(last&&total>0?[["미배정 현금","—",pct(Number(last.unallocated)/total),usd(last.unallocated),usd(last.unallocated)]]:[]));
 table("pf-recent-flows",["일자","전략","자금 이동","조건"],r.portfolio_series.flatMap(x=>x.transfers.map(t=>[x.session,t.sleeve,usd(t.amount),t.policy||"증액"])).slice(-30).reverse());
 table("pf-months",["월","수익률","MDD"],(r.months||[]).map(m=>[m.period,pct(m.return),pct(m.mdd)]));
 
}
async function pfLoad(id){
 const report=await api("/v1/jobs/"+id+"/result");pfRender(report);pfStatus("완료 · "+id);
}
$("nav-portfolio").onclick=()=>setView("portfolio");
$("pf-add").onclick=()=>pfAdd();$("pf-example").onclick=pfExample;
$("pf-indicator").onchange=pfTotals;$("pf-reserve").onchange=pfTotals;
$("pf-run").onclick=async()=>{
 if(pfBusy)return;pfBusy=true;pfTotals();$("pf-result").hidden=true;
 const oldToken=token,oldBase=base;
 try{
  const body=pfBody(),target=$("pf-target").value;
  let job=await api("/v1/jobs",{run:body,target});pfActiveJob=job.id;pfSet("pf-job-id",job.id);$("pf-cancel").disabled=false;
  for(;;){
   if(token!==oldToken||base!==oldBase)throw Error("연결이 변경되었습니다. Job ID로 다시 조회하세요.");
   pfStatus((states[job.state]||job.state)+" · "+job.id+(job.error?" · "+job.error:""));
   if(job.state==="succeeded"){await pfLoad(job.id);break;}
   if(["failed","cancelled","timed_out"].includes(job.state))break;
   await new Promise(r=>setTimeout(r,2000));job=await api("/v1/jobs/"+job.id);
  }
 }catch(e){pfStatus(e.message);}finally{pfActiveJob=null;pfBusy=false;$("pf-cancel").disabled=true;pfTotals();}
};
$("pf-cancel").onclick=async()=>{if(pfActiveJob)try{await api("/v1/jobs/"+pfActiveJob+"/cancel",{});pfStatus("취소 요청");}catch(e){pfStatus(e.message);}};
$("pf-load").onclick=async()=>{try{const id=$("pf-job-id").value.trim();if(!/^[a-f0-9]{32}$/.test(id))throw Error("32자리 Job ID 확인");await pfLoad(id);}catch(e){pfStatus(e.message);}};
$("pf-track").onclick=()=>{
 if(!token||!catalog||preview||!pfReport||pfReport.tracking_id)return;
 $("portfolio-track-run").value=pfReport.id;
 $("portfolio-track-name").value=pfReport.label||"통합 포트폴리오";
 $("portfolio-track-start").value=catalog.latest;
 $("portfolio-track-register-panel").open=true;
 setView("tracking");void loadTracking();
};
$("pf-download").onclick=()=>{if(pfReport)csv("quantlab-portfolio-daily.csv",pfReport.portfolio_series.flatMap(r=>Object.entries(r.sleeves).map(([k,v])=>({session:r.session,sleeve:k,equity:v.equity,cash:v.cash,target:r.target_weights[k],unallocated:r.unallocated,transfer:r.transfers.filter(x=>x.sleeve===k).reduce((a,x)=>a+Number(x.amount),0)}))));};
pfAdd({key:"IBS",strategy:"ibs",weight:45});pfAdd({key:"위대리",strategy:"wtr",weight:10,increase:"cash",decrease:"normalized",min_decrease_days:0});
portfolioRefresh();
