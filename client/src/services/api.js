const BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';
import {handleDemoRequest} from './demoApi.js';
export class ApiError extends Error { constructor(message, code='NETWORK_ERROR', details=null, status=0) { super(message); this.code=code; this.details=details; this.status=status; } }
export async function request(path, options={}) {
  if (typeof window !== 'undefined' && window.sessionStorage.getItem('smartfin_demo_user')) {
    return handleDemoRequest(path,options);
  }
  const isForm = options.body instanceof FormData;
  try {
    const res = await fetch(`${BASE}${path}`, { credentials:'include', ...options, headers:{ ...(isForm?{}:{'Content-Type':'application/json'}), ...(options.headers||{}) } });
    if (res.status===204) return null;
    const payload = await res.json().catch(()=>({}));
    if (!res.ok || payload.success===false) throw new ApiError(payload.error?.message||'Something went wrong. Please try again.',payload.error?.code||'REQUEST_FAILED',payload.error?.details||null,res.status);
    return payload.data ?? payload;
  } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError('Unable to connect to Smart FinTech. Check that the API is running and try again.'); }
}
const json=(method,body)=>({method,body:JSON.stringify(body)});
export const api={
  resetDemo:()=>request('/demo/reset',{method:'POST'}),
  me:()=>request('/auth/me'), login:(v)=>request('/auth/login',json('POST',v)), register:(v)=>request('/auth/register',json('POST',v)), logout:()=>request('/auth/logout',json('POST',{})),
  profile:()=>request('/profile'), saveProfile:(v)=>request('/profile',json('PUT',v)), summary:(month)=>request(`/analytics/summary${month?`?month=${month}`:''}`), breakdown:(month)=>request(`/analytics/spending-breakdown?month=${month}`), trends:()=>request('/analytics/trends'), forecast:()=>request('/analytics/forecast'), anomalies:()=>request('/analytics/anomalies'), upcoming:()=>request('/expenses/upcoming'),
  transactions:(q='')=>request(`/transactions${q?`?${q}`:''}`), addTransaction:(v)=>request('/transactions',json('POST',v)), updateTransaction:(id,v)=>request(`/transactions/${id}`,json('PATCH',v)), deleteTransaction:(id)=>request(`/transactions/${id}`,{method:'DELETE'}), importCsv:(file)=>{const body=new FormData();body.append('file',file);return request('/transactions/import',{method:'POST',body});},
  budgets:(month)=>request(`/budgets${month?`?month=${month}`:''}`), addBudget:(v)=>request('/budgets',json('POST',v)), updateBudget:(id,v)=>request(`/budgets/${id}`,json('PATCH',v)), deleteBudget:(id)=>request(`/budgets/${id}`,{method:'DELETE'}), savings:()=>request('/savings'), goals:()=>request('/savings/goals'), addGoal:(v)=>request('/savings/goals',json('POST',v)), allocate:(v)=>request('/savings/allocations',json('POST',v)), rules:()=>request('/savings/rules'), setRules:(v)=>request('/savings/rules',json('PUT',v)),
  options:()=>request('/investment-options'), simulate:(v)=>request('/investment-simulations',json('POST',v)), health:()=>request('/financial-health'), liquidity:()=>request('/risk/liquidity'), alerts:()=>request('/alerts'), readAlert:(id)=>request(`/alerts/${id}/read`,json('PATCH',{})), whatIf:(v)=>request('/what-if',json('POST',v)),
};
