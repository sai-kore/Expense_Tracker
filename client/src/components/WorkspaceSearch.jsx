import React,{useEffect,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {ArrowRight,LoaderCircle,Search,X} from 'lucide-react';
import {api} from '../services/api.js';

const list=value=>Array.isArray(value)?value:(value?.items||value?.transactions||value?.budgets||value?.goals||[]);
export default function WorkspaceSearch(){
 const navigate=useNavigate();
 const location=useLocation();
 const placeholder=location.pathname.includes('transactions')||location.pathname.includes('expenses')?'Search transactions, categories...':'Search transactions, budgets, goals...';
 const [query,setQuery]=useState(''),[open,setOpen]=useState(false),[loading,setLoading]=useState(false),[results,setResults]=useState([]);
 useEffect(()=>{
  const term=query.trim().toLowerCase();
  if(term.length<2){setResults([]);setLoading(false);return}
  let active=true;setLoading(true);
  const timer=setTimeout(async()=>{
   const [transactions,budgets,goals]=await Promise.allSettled([api.transactions('limit=100'),api.budgets(),api.goals()]);
   if(!active)return;
   const found=[];
   if(transactions.status==='fulfilled')list(transactions.value).filter(x=>`${x.description||''} ${x.category||''} ${x.notes||''}`.toLowerCase().includes(term)).slice(0,4).forEach(x=>found.push({type:'Expense',title:x.description||'Transaction',subtitle:`${x.category||'Other'} · ₹${Number(x.amount||0).toLocaleString('en-IN')}`,to:`/app/transactions?q=${encodeURIComponent(x.description||term)}`}));
   if(budgets.status==='fulfilled')list(budgets.value).filter(x=>`${x.category||''} ${x.month||''}`.toLowerCase().includes(term)).slice(0,2).forEach(x=>found.push({type:'Budget',title:`${(x.category||'').replace(/[_-]/g,' ')} budget`,subtitle:`${x.month||''} · ₹${Number(x.limit||0).toLocaleString('en-IN')}`,to:'/app/budgets'}));
   if(goals.status==='fulfilled')list(goals.value).filter(x=>`${x.name||''} ${x.status||''}`.toLowerCase().includes(term)).slice(0,2).forEach(x=>found.push({type:'Savings goal',title:x.name||'Savings goal',subtitle:`Target ₹${Number(x.targetAmount||0).toLocaleString('en-IN')}`,to:'/app/savings'}));
   setResults(found);setLoading(false);
  },220);
  return()=>{active=false;clearTimeout(timer)};
 },[query]);
 function select(item){navigate(item?.to||`/app/transactions?q=${encodeURIComponent(query.trim())}`);setOpen(false);}
 return <div className="workspace-search-wrap" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
  <label className="workspace-search"><Search size={19}/><input aria-label={placeholder} aria-expanded={open} aria-controls="workspace-search-results" role="combobox" value={query} placeholder={placeholder} onFocus={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);setOpen(true)}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();select(results[0])}if(e.key==='Escape')setOpen(false)}}/>{loading&&<LoaderCircle size={16} className="search-spinner"/>}{query&&<button type="button" className="search-clear" aria-label="Clear search" onClick={()=>{setQuery('');setResults([]);setOpen(false)}}><X size={15}/></button>}</label>
  {open&&query.trim().length>=2&&<div id="workspace-search-results" role="listbox" className="workspace-search-results">{loading?<div className="search-empty">Searching your workspace…</div>:results.length?results.map((item,i)=><button type="button" role="option" key={`${item.type}-${item.title}-${i}`} onMouseDown={e=>e.preventDefault()} onClick={()=>select(item)}><span><small>{item.type}</small><b>{item.title}</b><em>{item.subtitle}</em></span><ArrowRight size={15}/></button>):<div className="search-empty">No matching transactions, budgets, or goals.</div>}</div>}
 </div>;
}
