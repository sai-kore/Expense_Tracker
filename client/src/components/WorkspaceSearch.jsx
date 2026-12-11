import React,{useEffect,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {ArrowRight,LoaderCircle,Search,X} from 'lucide-react';
import {api} from '../services/api.js';

const list=value=>Array.isArray(value)?value:(value?.items||value?.transactions||value?.budgets||value?.goals||[]);
export default function WorkspaceSearch(){
 const navigate=useNavigate();
 const location=useLocation();
 const placeholder=location.pathname.includes('transactions')||location.pathname.includes('expenses')?'Search transactions, categories...':'Search transactions, budgets, goals...';
 const [query,setQuery]=useState(''),[open,setOpen]=useState(false),[loading,setLoading]=useState(false),[results,setResults]=useState([]),[activeIndex,setActiveIndex]=useState(0);
 useEffect(()=>{
  const term=query.trim().toLowerCase();
  if(term.length<2){setResults([]);setLoading(false);setActiveIndex(0);return}
  let active=true;setLoading(true);setResults([]);setActiveIndex(0);
  const timer=setTimeout(async()=>{
   const [transactions,budgets,goals]=await Promise.allSettled([api.transactions('limit=100'),api.budgets(),api.goals()]);
   if(!active)return;
   const found=[];
   if(transactions.status==='fulfilled')list(transactions.value).filter(x=>`${x.description||''} ${x.category||''} ${x.notes||''}`.toLowerCase().includes(term)).slice(0,4).forEach(x=>found.push({type:'Expense',title:x.description||'Transaction',subtitle:`${x.category||'Other'} · ₹${Number(x.amount||0).toLocaleString('en-IN')}`,to:`/app/transactions?q=${encodeURIComponent(x.description||term)}`}));
   if(budgets.status==='fulfilled')list(budgets.value).filter(x=>`${x.category||''} ${x.month||''}`.toLowerCase().includes(term)).slice(0,2).forEach(x=>found.push({type:'Budget',title:`${(x.category||'').replace(/[_-]/g,' ')} budget`,subtitle:`${x.month||''} · ₹${Number(x.limit||0).toLocaleString('en-IN')}`,to:'/app/budgets'}));
   if(goals.status==='fulfilled')list(goals.value).filter(x=>`${x.name||''} ${x.status||''}`.toLowerCase().includes(term)).slice(0,2).forEach(x=>found.push({type:'Savings goal',title:x.name||'Savings goal',subtitle:`Target ₹${Number(x.targetAmount||0).toLocaleString('en-IN')}`,to:'/app/savings'}));
   setResults(found);setActiveIndex(0);setLoading(false);
  },220);
  return()=>{active=false;clearTimeout(timer)};
 },[query]);
 function select(item){navigate(item?.to||`/app/transactions?q=${encodeURIComponent(query.trim())}`);setOpen(false);}
 function handleKeyDown(event){
  if(event.key==='ArrowDown'&&results.length){event.preventDefault();setActiveIndex(index=>(index+1)%results.length)}
  else if(event.key==='ArrowUp'&&results.length){event.preventDefault();setActiveIndex(index=>(index-1+results.length)%results.length)}
  else if(event.key==='Enter'){event.preventDefault();select(results[activeIndex])}
  else if(event.key==='Escape')setOpen(false);
 }
 return <div className="workspace-search-wrap" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
  <div className="workspace-search"><Search size={19} aria-hidden="true"/><input aria-label={placeholder} aria-expanded={open&&query.trim().length>=2} aria-controls="workspace-search-results" aria-activedescendant={open&&results.length?`workspace-search-option-${activeIndex}`:undefined} aria-autocomplete="list" role="combobox" value={query} placeholder={placeholder} onFocus={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);setOpen(true);setActiveIndex(0)}} onKeyDown={handleKeyDown}/>{loading&&<LoaderCircle size={16} className="search-spinner" aria-label="Searching"/>}{query&&<button type="button" className="search-clear" aria-label="Clear search" onClick={()=>{setQuery('');setResults([]);setOpen(false);setActiveIndex(0)}}><X size={15}/></button>}</div>
  {open&&query.trim().length>=2&&<div id="workspace-search-results" role="listbox" aria-label="Search suggestions" className="workspace-search-results">{loading?<div className="search-empty" role="status">Searching your workspace…</div>:results.length?results.map((item,i)=><button type="button" id={`workspace-search-option-${i}`} role="option" aria-selected={activeIndex===i} className={activeIndex===i?'is-active':''} key={`${item.type}-${item.title}-${i}`} onMouseEnter={()=>setActiveIndex(i)} onMouseDown={e=>e.preventDefault()} onClick={()=>select(item)}><span><small>{item.type}</small><b>{item.title}</b><em>{item.subtitle}</em></span><ArrowRight size={15}/></button>):<div className="search-empty" role="status">No matching transactions, budgets, or goals.</div>}{!loading&&results.length>0&&<div className="search-results-hint" aria-hidden="true"><span>{results.length} suggestion{results.length===1?'':'s'}</span><span><kbd>↑</kbd><kbd>↓</kbd> Navigate <kbd>Enter</kbd> Open <kbd>Esc</kbd> Close</span></div>}</div>}
 </div>;
}
