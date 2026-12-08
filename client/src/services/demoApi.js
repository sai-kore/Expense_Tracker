import {demoTransactions,demoSummary,demoBreakdown,demoTrend} from '../data/demo.js';

const STORAGE_KEY='smartfin_demo_state_v1';
const CURRENT_MONTH='2026-12';
const defaults=()=>({
  transactions:[
    ...demoTransactions,
    {id:'d6',description:'Groceries and essentials',category:'food',type:'expense',amount:3600,date:'2026-12-03'},
    {id:'d7',description:'Stationery and supplies',category:'shopping',type:'expense',amount:1221,date:'2026-12-02'},
    {id:'d8',description:'Bus and campus commute',category:'transport',type:'expense',amount:1900,date:'2026-12-02'},
    {id:'d9',description:'Utilities',category:'housing',type:'expense',amount:981,date:'2026-12-02'},
    {id:'d10',description:'Course materials',category:'education',type:'expense',amount:1400,date:'2026-12-01'},
    {id:'d11',description:'Personal essentials',category:'other',type:'expense',amount:1960,date:'2026-12-01'},
    {id:'d12',description:'Monthly allowance',category:'allowance',type:'income',amount:20000,date:'2026-12-01'},
  ],
  budgets:[
    ['food',5000],['shopping',3000],['transport',2000],['housing',3000],['education',2500],['other',1500],
  ].map(([category,limit],i)=>({id:`demo-budget-${i+1}`,category,limit,month:CURRENT_MONTH})),
  goals:[
    {id:'demo-goal-1',name:'New Laptop',targetAmount:18000,savedAmount:1800,deadline:'2027-06-01',status:'active'},
    {id:'demo-goal-2',name:'Trip to Goa',targetAmount:12000,savedAmount:1000,deadline:'2027-03-01',status:'active'},
    {id:'demo-goal-3',name:'Course Certification',targetAmount:5000,savedAmount:400,deadline:'2027-05-01',status:'active'},
  ],
  savingsBalance:3200,
  monthlyAllocated:1800,
  profile:{monthlyAllowance:20000,monthlyStipend:0,monthlyOtherIncome:0,openingBalance:9600,openingBalanceAsOf:'2026-12-01',timezone:'Asia/Kolkata',riskTolerance:'moderate',savingsTarget:3000,fixedExpenses:[]},
  rules:{roundUpEnabled:true,roundUpTo:10,lowSpendStreakEnabled:true,streakDays:7,dailySavingsLimit:100},
  upcoming:[
    {id:'plan-1',name:'Hostel Rent',category:'housing',amount:5000,dueDate:'2026-12-10',isEssential:true,status:'planned'},
    {id:'plan-2',name:'Internet Bill',category:'housing',amount:799,dueDate:'2026-12-12',isEssential:true,status:'planned'},
    {id:'plan-3',name:'Course Subscription',category:'education',amount:499,dueDate:'2026-12-15',isEssential:false,status:'planned'},
    {id:'plan-4',name:'Electricity Bill',category:'housing',amount:1200,dueDate:'2026-12-20',isEssential:true,status:'planned'},
  ],
  alerts:[{id:'demo-alert-1',title:'Your demo workspace is ready',message:'Try adding an expense or adjusting a category budget. Changes stay in this browser.',type:'general',createdAt:'2026-12-08',readAt:null}],
  simulations:[],
});

function load(){
  try{const saved=JSON.parse(localStorage.getItem(STORAGE_KEY));if(saved?.version===1){if(saved.data?.monthlyAllocated==null)saved.data.monthlyAllocated=1800;return saved.data;}}catch{}
  return defaults();
}
function save(data){localStorage.setItem(STORAGE_KEY,JSON.stringify({version:1,data}));return data;}
export function resetDemoData(){localStorage.removeItem(STORAGE_KEY);}
const sum=(arr,fn)=>arr.reduce((total,item)=>total+Number(fn(item)||0),0);
const id=prefix=>`${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`;
const monthOf=date=>String(date||'').slice(0,7);
const currentTransactions=state=>state.transactions.filter(x=>monthOf(x.date)===CURRENT_MONTH);
function balance(state){return Math.max(0,Number(state.profile.openingBalance||0)+sum(state.transactions.filter(t=>t.type==='income'),t=>t.amount)-sum(state.transactions.filter(t=>t.type==='expense'),t=>t.amount));}
function budgetRows(state,month=CURRENT_MONTH){return state.budgets.filter(b=>b.month===month).map(b=>{const actualSpend=sum(state.transactions.filter(t=>t.type==='expense'&&t.category===b.category&&monthOf(t.date)===month),t=>t.amount);return {...b,actualSpend,remaining:b.limit-actualSpend,percentUsed:b.limit?actualSpend/b.limit*100:0};});}
function summary(state,month=CURRENT_MONTH){const tx=state.transactions.filter(t=>monthOf(t.date)===month),income=sum(tx.filter(t=>t.type==='income'),t=>t.amount),expenses=sum(tx.filter(t=>t.type==='expense'),t=>t.amount),actual=balance(state),reserved=state.savingsBalance,available=Math.max(0,actual-reserved),upcoming=sum(state.upcoming.filter(x=>x.isEssential&&x.dueDate>=`${month}-01`&&x.dueDate<=`${month}-31`),x=>x.amount);return {month,actualIncome:income,actualExpenses:expenses,actualCashBalance:actual,reservedSavings:reserved,availableCash:available,upcomingEssentialExpenses:upcoming,availableToSpend:Math.max(0,available-upcoming),dailySafeToSpend:Math.max(0,Math.round((available-upcoming)/Math.max(1,24))),predictedMonthEndBalance:Math.max(0,available-upcoming),expectedRemainingIncome:0,dataQuality:[]};}
function breakdown(state,month=CURRENT_MONTH){const rows=state.transactions.filter(t=>t.type==='expense'&&monthOf(t.date)===month),total=sum(rows,t=>t.amount),groups=new Map();rows.forEach(t=>groups.set(t.category,(groups.get(t.category)||0)+Number(t.amount)));return [...groups].map(([category,amount])=>({category,amount,percentage:total?Math.round(amount/total*10000)/100:0}));}
function trends(state){const values={};demoTrend.forEach(x=>values[x.name]={actualIncome:x.income,actualExpenses:x.expense});currentTransactions(state).forEach(t=>{const name=new Date(`${t.date}T12:00:00`).toLocaleString('en',{month:'short'});values[name]||={actualIncome:0,actualExpenses:0};values[name][t.type==='income'?'actualIncome':'actualExpenses']+=Number(t.amount)});return demoTrend.map(x=>({month:`2026-${String(new Date(`${x.name} 1, 2026`).getMonth()+1).padStart(2,'0')}`,actualIncome:values[x.name]?.actualIncome||0,actualExpenses:values[x.name]?.actualExpenses||0,net:(values[x.name]?.actualIncome||0)-(values[x.name]?.actualExpenses||0)}));}
function parseBody(options){if(!options.body)return {};if(typeof options.body==='string'){try{return JSON.parse(options.body)}catch{return {}}}return {};}
function csvRows(text){const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim());if(lines.length<2)return [];const split=line=>{const out=[];let part='',quote=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'&&line[i+1]==='"'&&quote){part+='"';i++}else if(c==='"')quote=!quote;else if(c===','&&!quote){out.push(part.trim());part=''}else part+=c}out.push(part.trim());return out};const headers=split(lines[0]).map(x=>x.toLowerCase());const idx=(...terms)=>headers.findIndex(h=>terms.some(t=>h===t||h.includes(t)));const dateI=idx('date'),descI=idx('description','merchant','name'),amtI=idx('amount'),typeI=idx('type','direction');if([dateI,descI,amtI,typeI].some(i=>i<0))throw new Error('CSV needs date, description, amount, and type columns.');return lines.slice(1,10001).map((line,i)=>{const cols=split(line),amount=Number(String(cols[amtI]||'').replace(/[₹,]/g,''));if(!cols[dateI]||!cols[descI]||!Number.isFinite(amount)||amount<=0)throw new Error(`Invalid CSV row ${i+2}.`);return {id:id('demo-tx'),description:cols[descI],amount,type:/income|credit|deposit/i.test(cols[typeI])?'income':'expense',category:cols[idx('category')]||'other',date:cols[dateI],source:'csv'};});}

export async function handleDemoRequest(path,options={}){
  if(path==='/demo/reset'){resetDemoData();return {reset:true};}
  const url=new URL(path,'http://demo.local'),route=url.pathname,query=url.searchParams,method=(options.method||'GET').toUpperCase(),body=parseBody(options),state=load();
  if(route==='/auth/me')return {user:JSON.parse(sessionStorage.getItem('smartfin_demo_user')||'{}'),profileComplete:true};
  if(route==='/auth/logout')return {loggedOut:true};
  if(route==='/profile'){if(method==='GET')return state.profile;if(method==='PUT'){state.profile={...state.profile,...body};save(state);return state.profile;}}
  if(route==='/analytics/summary')return summary(state,query.get('month')||CURRENT_MONTH);
  if(route==='/analytics/spending-breakdown')return breakdown(state,query.get('month')||CURRENT_MONTH);
  if(route==='/analytics/trends')return trends(state);
  if(route==='/analytics/forecast'){const s=summary(state),remainingPlanSpend=Math.min(4000,s.availableCash),closing=Math.max(0,s.availableCash-remainingPlanSpend);return {month:CURRENT_MONTH,asOf:'2026-12-08',currentActualCash:s.actualCashBalance,expectedRemainingIncome:0,predictedRemainingExpenses:remainingPlanSpend,predictedMonthEndCash:Math.round(closing),shortageRisk:closing<1000?'moderate':'low',method:'synthetic demo estimate',assumptions:['Uses synthetic transactions in this browser.','Assumes ₹4,000 of planned spending remains this month.'],dataQuality:[]};}
  if(route==='/analytics/anomalies')return [];
  if(route==='/expenses/upcoming')return {items:state.upcoming};
  if(route==='/transactions'&&method==='GET'){let rows=[...state.transactions];const month=query.get('month'),type=query.get('type'),category=query.get('category'),q=query.get('q')?.toLowerCase();if(month)rows=rows.filter(x=>monthOf(x.date)===month);if(type)rows=rows.filter(x=>x.type===type);if(category)rows=rows.filter(x=>x.category===category);if(q)rows=rows.filter(x=>`${x.description} ${x.category} ${x.notes||''}`.toLowerCase().includes(q));if(query.get('sort')==='oldest')rows.reverse();const limit=Number(query.get('limit')||100),page=Number(query.get('page')||1);return rows.slice((page-1)*limit,page*limit);}
  if(route==='/transactions'&&method==='POST'){if(!body.description?.trim()||!(Number(body.amount)>0)||!body.category||!['income','expense'].includes(body.type))throw new Error('Enter a description, valid amount, category, and transaction type.');const tx={...body,id:id('demo-tx'),description:body.description.trim(),amount:Number(body.amount),date:body.date||new Date().toISOString().slice(0,10),source:'manual'};state.transactions.unshift(tx);save(state);return tx;}
  const txMatch=route.match(/^\/transactions\/([^/]+)$/);if(txMatch){const i=state.transactions.findIndex(x=>x.id===txMatch[1]);if(i<0)throw new Error('Transaction not found in this demo workspace.');if(method==='PATCH'){state.transactions[i]={...state.transactions[i],...body};save(state);return state.transactions[i];}if(method==='DELETE'){state.transactions.splice(i,1);save(state);return {deleted:true};}}
  if(route==='/transactions/import'&&method==='POST'){const file=options.body?.get?.('file');if(!file)throw new Error('Choose a CSV file to import.');if(file.size>5*1024*1024)throw new Error('CSV file must be 5 MB or smaller.');const rows=csvRows(await file.text());state.transactions.unshift(...rows);save(state);return {imported:rows.length,duplicates:0,failed:0,errors:[],demoOnly:true};}
  if(route==='/budgets'&&method==='GET')return budgetRows(state,query.get('month')||CURRENT_MONTH);
  if(route==='/budgets'&&method==='POST'){const month=body.month||CURRENT_MONTH,limit=Number(body.limit);if(!body.category||limit<=0)throw new Error('Choose a category and enter a budget greater than zero.');if(state.budgets.some(b=>b.category===body.category&&b.month===month))throw new Error('A budget for this category and month already exists.');const row={id:id('demo-budget'),category:body.category,month,limit};state.budgets.push(row);save(state);return budgetRows(state,month).find(b=>b.id===row.id);}
  const budgetMatch=route.match(/^\/budgets\/([^/]+)$/);if(budgetMatch){const i=state.budgets.findIndex(x=>x.id===budgetMatch[1]);if(i<0)throw new Error('Budget not found in this demo workspace.');if(method==='PATCH'){const updated={...state.budgets[i],...body};if(Number(updated.limit)<=0)throw new Error('Budget limit must be greater than zero.');if(state.budgets.some((x,index)=>index!==i&&x.category===updated.category&&x.month===updated.month))throw new Error('A budget for this category and month already exists.');state.budgets[i]=updated;save(state);return budgetRows(state,updated.month).find(x=>x.id===updated.id);}if(method==='DELETE'){state.budgets.splice(i,1);save(state);return {deleted:true};}}
  if(route==='/savings'&&method==='GET'){const s=summary(state);return {reservedSavings:state.savingsBalance,availableCash:s.availableCash,goalsCount:state.goals.length,monthlyAllocated:state.monthlyAllocated??state.savingsBalance,monthlyReleased:0};}
  if(route==='/savings/goals'&&method==='GET')return state.goals;
  if(route==='/savings/goals'&&method==='POST'){const targetAmount=Number(body.targetAmount);if(!body.name?.trim()||targetAmount<=0)throw new Error('Enter a goal name and a target greater than zero.');const goal={...body,id:id('demo-goal'),name:body.name.trim(),targetAmount,savedAmount:0,status:'active'};state.goals.push(goal);save(state);return goal;}
  if(route==='/savings/rules'&&method==='GET')return state.rules;
  if(route==='/savings/rules'&&method==='PUT'){state.rules={...state.rules,...body};save(state);return state.rules;}
  if(route==='/savings/allocations'&&method==='POST'){const goal=state.goals.find(x=>x.id===body.goalId),amount=Number(body.amount);if(!goal||amount<=0)throw new Error('Choose a goal and enter a positive allocation.');if(goal.savedAmount+amount>goal.targetAmount)throw new Error('This allocation is higher than the amount remaining for the goal.');goal.savedAmount+=amount;state.savingsBalance+=amount;state.monthlyAllocated=(state.monthlyAllocated||0)+amount;save(state);return {goal,reservedSavings:state.savingsBalance,entry:{amount,type:'allocation',source:body.source||'manual'}};}
  if(route==='/financial-health')return {score:78,overallScore:78,components:[{name:'Spending consistency',score:82},{name:'Savings performance',score:71},{name:'Available liquidity',score:76},{name:'Budget discipline',score:84}],recommendations:['Review category budgets','Keep building a cash buffer']};
  if(route==='/risk/liquidity'){const s=summary(state);return {availableCash:s.availableCash,upcomingEssentialExpenses:s.upcomingEssentialExpenses,runwayDays:20,dailyBurnRate:Math.max(1,s.actualExpenses/30),status:'stable'};}
  if(route==='/investment-options')return [{id:'index_fund',label:'Broad index fund',annualReturnScenarios:{conservative:4,moderate:8,optimistic:12},riskLevel:'high',description:'Illustrative diversified equity exposure with market risk.'},{id:'liquid_fund',label:'Liquid fund',annualReturnScenarios:{conservative:3,moderate:5,optimistic:7},riskLevel:'low',description:'Illustrative short-duration debt exposure; principal is not guaranteed.'},{id:'digital_gold',label:'Digital gold',annualReturnScenarios:{conservative:-5,moderate:5,optimistic:15},riskLevel:'high',description:'Illustrative gold price exposure.'}];
  if(route==='/investment-simulations'&&method==='POST'){const option=(await handleDemoRequest('/investment-options')) .find(x=>x.id===body.optionId),rate=(option?.annualReturnScenarios?.[body.scenario]??5)/100,months=Number(body.durationMonths||12),monthlyAmount=Number(body.monthlyAmount||0),monthlyRate=Math.pow(1+rate,1/12)-1,investedAmount=monthlyAmount*months,estimatedValue=monthlyRate?monthlyAmount*((Math.pow(1+monthlyRate,months)-1)/monthlyRate)*(1+monthlyRate):investedAmount;const result={id:id('demo-sim'),optionId:body.optionId,scenario:body.scenario,monthlyAmount,durationMonths:months,annualReturnAssumption:rate*100,investedAmount,estimatedValue:Math.round(estimatedValue),estimatedGain:Math.round(estimatedValue-investedAmount),disclaimer:'Synthetic educational estimate only. No investment is made.'};state.simulations.unshift(result);save(state);return result;}
  if(route==='/alerts'&&method==='GET')return state.alerts;
  const alertMatch=route.match(/^\/alerts\/([^/]+)\/read$/);if(alertMatch&&method==='PATCH'){const item=state.alerts.find(x=>x.id===alertMatch[1]);if(item)item.readAt=new Date().toISOString();save(state);return item||{read:true};}
  if(route==='/what-if'&&method==='POST'){const s=summary(state),remaining=Math.max(0,s.availableCash-s.upcomingEssentialExpenses-Number(body.amount||0));return {projected:{estimatedRunwayDays:Math.floor(remaining/Math.max(1,s.actualExpenses/30)),remainingCash:remaining},assumptions:['Uses synthetic demo data only.'],actions:['Prioritize essential expenses','Review optional spending']};}
  throw new Error(`This feature is not available in the local demo workspace (${method} ${route}).`);
}
