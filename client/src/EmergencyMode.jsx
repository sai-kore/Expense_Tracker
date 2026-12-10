import React, { useState } from 'react';
import {
  ArrowDown, ArrowRight, Bus, CalendarDays, Check, ChevronRight, Coins,
  CreditCard, Info, PiggyBank, Settings, ShieldCheck, ShoppingCart,
  SlidersHorizontal, Utensils, Zap,
} from 'lucide-react';
import './EmergencyMode.css';

const initialLimits = [
  { name: 'Food & Dining', amount: 2000, percent: 40, icon: Utensils },
  { name: 'Transport', amount: 800, percent: 50, icon: Bus },
  { name: 'Bills & Utilities', amount: 1500, percent: 30, icon: Zap },
  { name: 'Others (Non-Essential)', amount: 500, percent: 10, icon: ShoppingCart },
];
const initialPriorities = [
  { name: 'Food & Dining', priority: true },
  { name: 'Transport', priority: true },
  { name: 'Bills & Utilities', priority: true },
  { name: 'Shopping', priority: false },
  { name: 'Entertainment', priority: false },
  { name: 'Subscriptions', priority: false },
];
const money = (value) => `₹${Number(value).toLocaleString('en-IN')}`;

function Toggle({ checked, onClick, label }) {
  return <button type="button" className={`em-toggle ${checked ? 'is-on' : ''}`} role="switch" aria-checked={checked} aria-label={label} onClick={onClick}><span /></button>;
}

export default function EmergencyModePage() {
  const [active, setActive] = useState(true);
  const [autoCut, setAutoCut] = useState(true);
  const [priorities, setPriorities] = useState(initialPriorities);
  const [modal, setModal] = useState('');
  const [period, setPeriod] = useState(15);
  const togglePriority = (name) => setPriorities((items) => items.map((item) => item.name === name ? { ...item, priority: !item.priority } : item));

  return <main className="emergency-page">
    <div className="emergency-heading">
      <div><h1>Emergency Mode <span aria-hidden="true">🚨</span></h1><p>Tight on funds? Activate Emergency Mode to control spending, prioritize essentials and stay stable.</p></div>
      <div className="emergency-master"><strong>Emergency Mode</strong><Toggle checked={active} onClick={() => setActive((value) => !value)} label="Emergency Mode" /></div>
    </div>

    <section className={`emergency-status ${active ? '' : 'is-paused'}`}>
      <div className="status-shield"><ShieldCheck size={68} strokeWidth={1.8}/><Zap className="shield-bolt" size={28} fill="currentColor"/></div>
      <div className="status-copy"><div className="status-title"><h2>Emergency Mode is {active ? 'Active' : 'Paused'}</h2><span className={`active-pill ${active ? '' : 'inactive'}`}><Check size={17}/>{active ? 'Active' : 'Paused'}</span></div><p>{active ? 'Your spending is now in a controlled mode. Non-essential expenses are limited and your budget is re-adjusted.' : 'Your emergency plan is paused. Turn it back on whenever you need a tighter spending plan.'}</p></div>
      <div className="status-metric"><CalendarDays/><div><strong>{period} Days</strong><span>Emergency Period</span></div></div>
      <div className="status-metric balance-metric"><Coins/><div><strong>₹4,200</strong><span>Protected Balance</span></div></div>
    </section>

    <div className="emergency-top-grid">
      <section className="emergency-panel emergency-budget">
        <h2><PiggyBank/>Emergency Budget <button type="button" className="em-info" aria-label="About emergency budget" onClick={() => setModal('budget') }><Info size={20}/></button></h2>
        <div className="budget-content"><div className="budget-ring"><div><strong>₹4,200</strong><span>Remaining</span></div></div><div className="budget-legend"><div><i className="used-dot"/><span>Used</span><strong>₹1,800</strong></div><div><i className="remaining-dot"/><span>Remaining</span><strong>₹4,200</strong></div><div className="budget-total"><span>Total (Emergency)</span><strong>₹6,000</strong></div></div></div>
      </section>
      <section className="emergency-panel limits-panel">
        <h2><SlidersHorizontal/>Spending Limits (Emergency) <button type="button" className="manage-limits" onClick={() => setModal('limits')}>Manage Limits <ArrowRight size={18}/></button></h2>
        <div className="limits-list">{initialLimits.map(({ name, amount, percent, icon: Icon }) => <div className="limit-row" key={name}><span className="limit-icon"><Icon/></span><strong className="limit-name">{name}</strong><b className="limit-amount">{money(amount)}</b><div className="limit-track"><i style={{ width: `${percent}%` }}/></div><span className="limit-percent">{percent}%</span></div>)}</div>
      </section>
    </div>

    <div className="emergency-bottom-grid">
      <section className="emergency-panel priorities-panel">
        <h2><ShieldCheck/>Essential Priorities</h2><p className="panel-intro">We’ve focused your budget on what matters most.</p>
        <div className="priority-list">{priorities.map((item) => <button type="button" key={item.name} className="priority-row" onClick={() => togglePriority(item.name)}><span className={`priority-check ${item.priority ? 'checked' : ''}`}>{item.priority && <Check size={17}/>}</span><span>{item.name}</span><em className={item.priority ? 'priority-tag' : 'paused-tag'}>{item.priority ? 'Priority' : 'Paused'}</em></button>)}</div>
      </section>
      <section className="emergency-panel quick-panel">
        <h2><Zap/>Quick Actions</h2>
        <div className="quick-actions">
          <div className="quick-action"><Settings/><div><strong>Auto-Cut Non-Essentials</strong><span>Pause or limit optional expenses</span></div><Toggle checked={autoCut} onClick={() => setAutoCut((value) => !value)} label="Auto-Cut Non-Essentials"/></div>
          <button type="button" className="quick-action" onClick={() => setModal('subscriptions')}><CreditCard/><div><strong>Pause Subscriptions</strong><span>Temporarily stop recurring payments</span></div><ChevronRight/></button>
          <button type="button" className="quick-action" onClick={() => setModal('period')}><CalendarDays/><div><strong>Extend Emergency Period</strong><span>Modify the duration if needed</span></div><ChevronRight/></button>
        </div>
      </section>
      <section className="emergency-panel insights-panel">
        <h2><span className="insights-bars"><i/><i/><i/></span>Emergency Insights</h2>
        <div className="insight-card insight-green"><span><ArrowDown/></span><div><strong>↓ 42% lower spending</strong><small>vs. your usual monthly average</small></div></div>
        <div className="insight-card"><span><Coins/></span><div><strong>₹2,400 can be saved</strong><small>if you continue at this rate</small></div></div>
        <div className="insight-card"><span><ShieldCheck/></span><div><strong className="on-track">You’re on track</strong><small>to keep your essential expenses covered</small></div></div>
      </section>
    </div>

    {modal && <div className="em-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setModal('')}><section className="em-modal" role="dialog" aria-modal="true" aria-labelledby="em-modal-title"><div className="em-modal-head"><h2 id="em-modal-title">{modal === 'period' ? 'Emergency period' : modal === 'subscriptions' ? 'Pause subscriptions' : modal === 'limits' ? 'Spending limits' : 'Emergency budget'}</h2><button type="button" onClick={() => setModal('')} aria-label="Close">×</button></div>
      {modal === 'period' ? <><p>Choose how long to keep this emergency plan active.</p><label className="em-period-field">Emergency period<select value={period} onChange={(event) => setPeriod(Number(event.target.value))}><option value={7}>7 days</option><option value={15}>15 days</option><option value={30}>30 days</option><option value={45}>45 days</option></select></label><button className="em-save-button" type="button" onClick={() => setModal('')}>Save period</button></> : modal === 'subscriptions' ? <><p>Review recurring payments and pause the ones you can do without for now.</p><div className="subscription-preview"><span><CreditCard/>Music subscription</span><b>₹199 / month</b></div><div className="subscription-preview"><span><CreditCard/>Video subscription</span><b>₹299 / month</b></div><button className="em-save-button" type="button" onClick={() => setModal('')}>Done</button></> : modal === 'limits' ? <><p>Your emergency spending limits are ready to review. Changes here apply to this on-screen plan.</p>{initialLimits.map((limit) => <div className="limit-modal-row" key={limit.name}><span>{limit.name}</span><b>{money(limit.amount)}</b></div>)}<button className="em-save-button" type="button" onClick={() => setModal('')}>Done</button></> : <><p>The emergency budget sets aside a protected balance for essential costs while your plan is active.</p><div className="budget-modal-summary"><span>Protected balance</span><strong>₹4,200</strong><span>Emergency budget</span><strong>₹6,000</strong></div><button className="em-save-button" type="button" onClick={() => setModal('')}>Got it</button></>}
    </section></div>}
  </main>;
}

