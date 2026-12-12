import React, { useEffect, useState } from 'react';
import { api } from './services/api.js';
import SmartImportWizard from './components/SmartImportWizard.jsx';
import PageSkeleton from './components/PageSkeleton.jsx';
import {Calculator,Wallet,Sparkles,Search,CloudUpload,Check,CalendarDays,Zap,ArrowRight} from 'lucide-react';

const money = (value) => value == null ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value) || 0);
const dateToday = () => new Date().toISOString().slice(0, 10);
const unwrapList = (value) => Array.isArray(value) ? value : value?.items || value?.transactions || value?.data || [];

function ToolCard({ title, description, children, id }) {
  const normalized = title.toLowerCase();
  const Icon = normalized.includes('afford') ? Calculator : normalized.includes('category') ? Search : normalized.includes('import') ? CloudUpload : normalized.includes('intent') ? Check : normalized.includes('bill') ? CalendarDays : normalized.includes('streak') ? Zap : normalized.includes('holding') ? Wallet : Sparkles;
  const sectionName = normalized.includes('afford') ? 'PURCHASE PLANNING' : normalized.includes('category') || normalized.includes('import') || normalized.includes('intent') ? 'EXPENSE TOOLS' : normalized.includes('bill') || normalized.includes('streak') ? 'SAVINGS & BILLS' : 'INVESTMENT GUIDE';
  return <section id={id} className={`app-card smart-tool-card${normalized.includes('afford') ? ' smart-tool-card-featured' : ''}`}><header className="smart-tool-card-heading"><span className="smart-tool-card-icon"><Icon size={19}/></span><div><span className="smart-tool-card-section">{sectionName}</span><h2>{title}</h2><p>{description}</p></div></header><div className="smart-tool-card-content">{children}</div></section>;
}
function Message({ children, error = false }) {
  if (!children) return null;
  return <p role={error ? 'alert' : 'status'} style={{ margin: '12px 0', color: error ? '#b64747' : '#28765f', fontSize: 12 }}>{children}</p>;
}

export default function StudentToolsScreen() {
  const [description, setDescription] = useState('');
  const [suggestion, setSuggestion] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [bills, setBills] = useState([]);
  const [goals, setGoals] = useState([]);
  const [summary, setSummary] = useState(null);
  const [profile, setProfile] = useState(null);
  const [purchaseName, setPurchaseName] = useState('');
  const [purchaseAmount, setPurchaseAmount] = useState('');
  const [checkedPurchase, setCheckedPurchase] = useState(null);
  const [holdings, setHoldings] = useState([]);
  const [intentPage, setIntentPage] = useState(1);
  const intentPageSize = 10;
  const [exposure, setExposure] = useState(null);
  const [rules, setRules] = useState(null);
  const [holdingForm, setHoldingForm] = useState({ label: '', assetType: 'equity', currentValue: '', note: '' });
  const [holdingValues, setHoldingValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [streakFeedback, setStreakFeedback] = useState({ text: '', error: false });
  const demo = Boolean(window.sessionStorage.getItem('smartfin_demo_user'));

  async function refresh() {
    setLoading(true);
    setError('');
    const from = dateToday();
    const throughDate = new Date(`${from}T00:00:00.000Z`);
    throughDate.setUTCDate(throughDate.getUTCDate() + 89);
    const results = await Promise.allSettled([
      api.transactions({ limit: 100, type: 'expense' }), api.upcoming({ from, to: throughDate.toISOString().slice(0, 10) }),
      api.goals({ limit: 100 }), api.holdings({ limit: 100 }), api.rules(), api.summary(), api.profile(),
    ]);
    const [tx, upcoming, goalList, holdingList, savingsRules, summaryResult, profileResult] = results;
    setTransactions(tx.status === 'fulfilled' ? unwrapList(tx.value) : []);
    setBills(upcoming.status === 'fulfilled' ? unwrapList(upcoming.value) : []);
    setGoals(goalList.status === 'fulfilled' ? unwrapList(goalList.value) : []);
    setHoldings(holdingList.status === 'fulfilled' ? holdingList.value.items || [] : []);
    setExposure(holdingList.status === 'fulfilled' ? holdingList.value.exposure : null);
    setRules(savingsRules.status === 'fulfilled' ? savingsRules.value : null);
    setSummary(summaryResult.status === 'fulfilled' ? summaryResult.value : null);
    setProfile(profileResult.status === 'fulfilled' ? profileResult.value : null);
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed) setError(`${failed} planning service${failed === 1 ? '' : 's'} could not be loaded. Some data may be unavailable.`);
    setLoading(false);
  }
  useEffect(() => { refresh(); }, []);
  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(transactions.length / intentPageSize));
    if (intentPage > totalPages) setIntentPage(totalPages);
  }, [transactions.length, intentPage]);

  async function suggest() {
    setBusy(true); setError(''); setMessage('');
    try { setSuggestion(await api.suggestCategory(description.trim())); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function saveIntent(transaction, intent) {
    setError(''); setMessage('');
    try { await api.updateTransaction(transaction.id || transaction._id, { spendingIntent: intent || null }); setMessage('Your self-reported purchase label was saved.'); await refresh(); }
    catch (e) { setError(e.message); }
  }
  async function setBillStatus(bill, status, transactionId) {
    setBusy(true); setError(''); setMessage('');
    try {
      await api.updateBillOccurrence(bill.occurrenceId, { status, ...(status === 'paid' && transactionId ? { transactionId } : {}) });
      setMessage(`${bill.name} marked ${status}.`); await refresh();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function checkStreak() {
    setBusy(true); setError(''); setMessage(''); setStreakFeedback({ text: '', error: false });
    try {
      const result = await api.checkStreak();
      const outcome = result?.status === 'skipped' ? result.reason : result?.status;
      const messages = {
        already_allocated: "Today's low-spend reward has already been saved.",
        disabled: 'Enable the low-spend streak rule in Savings before checking.',
        insufficient_history: 'Add at least seven expense records from the recent 30-day baseline, then check again.',
        not_qualified: 'Recent spending did not meet your streak threshold. No reward was added.',
        goal_not_configured: 'Choose an active savings goal in Savings before checking.',
        daily_savings_limit: 'The daily savings limit was reached. No reward was added.',
        monthly_savings_limit: 'The monthly savings limit was reached. No reward was added.',
        insufficient_available_cash: 'There is not enough available cash for this reward. No savings were allocated.',
        opening_balance_required: 'Add an opening balance before checking whether a reward can be saved.',
        goal_target_exceeded: 'The reward would exceed the goal target. No savings were allocated.',
        goal_not_active: 'Choose an active savings goal before checking.',
      };
      setStreakFeedback({
        text: result?.status === 'allocated'
          ? `Low-spend reward saved: ${money(result.amount)}.`
          : messages[outcome] || `Streak check: ${String(outcome || 'complete').replaceAll('_', ' ')}.`,
        error: false,
      });
      await refresh();
    }
    catch (e) { setStreakFeedback({ text: e.message, error: true }); }
    finally { setBusy(false); }
  }
  async function createHolding(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await api.addHolding({ ...holdingForm, currentValue: Number(holdingForm.currentValue) }); setHoldingForm({ label: '', assetType: 'equity', currentValue: '', note: '' }); setMessage('Holding value saved for the exposure check.'); await refresh(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function updateHolding(holding) {
    const value = Number(holdingValues[holding.id] ?? holding.currentValue);
    if (!Number.isFinite(value) || value <= 0) { setError('Holding value must be greater than zero.'); return; }
    setBusy(true); setError(''); setMessage('');
    try { await api.updateHolding(holding.id, { currentValue: value }); setMessage(`${holding.label} value updated.`); await refresh(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function removeHolding(holding) {
    setBusy(true); setError(''); setMessage('');
    try { await api.deleteHolding(holding.id); setMessage(`${holding.label} removed.`); await refresh(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  const budgetValue = summary?.monthlyBudget ?? (profile ? Number(profile.monthlyAllowance || 0) + Number(profile.monthlyStipend || 0) + Number(profile.monthlyOtherIncome || 0) : null);
  const spentValue = summary?.actualExpenses ?? summary?.totalExpenses ?? null;
  const budgetLeft = budgetValue == null || spentValue == null ? null : Math.max(0, Number(budgetValue) - Number(spentValue));
  const balanceValue = summary?.availableCash ?? summary?.availableBalance ?? summary?.actualCashBalance ?? null;
  const plannedBillsTotal = bills.filter((bill) => String(bill.status || '').toLowerCase() !== 'paid').reduce((total, bill) => total + Number(bill.amount || 0), 0);
  const savingsReserve = Number(profile?.savingsTarget || 0);
  const cashAfterPlans = balanceValue == null ? null : Number(balanceValue) - plannedBillsTotal - savingsReserve;
  const capacityValues = [budgetLeft, cashAfterPlans].filter((value) => value != null);
  const purchaseCapacity = capacityValues.length ? Math.max(0, Math.min(...capacityValues)) : null;
  const activeGoal = goals.find((goal) => !['completed', 'cancelled'].includes(String(goal.status || '').toLowerCase()));
  function checkPurchase() {
    const amount = Number(purchaseAmount);
    if (Number.isFinite(amount) && amount > 0) setCheckedPurchase({ amount, name: purchaseName.trim() });
  }
  const inputStyle = { border: '1px solid var(--border)', borderRadius: 9, padding: '10px 12px', fontSize: 13, minWidth: 0 };
  const buttonStyle = { border: 0, borderRadius: 9, padding: '10px 14px', background: '#4935c6', color: '#fff', fontWeight: 650, cursor: 'pointer', fontSize: 13 };
  const intentPageCount = Math.max(1, Math.ceil(transactions.length / intentPageSize));
  const paginatedTransactions = transactions.slice((intentPage - 1) * intentPageSize, intentPage * intentPageSize);
  if (loading) return <div className="student-tools-page"><div className="page-title"><div><span className="eyebrow">CONNECTED TO YOUR MONEY PLAN</span><h1>Smart Tools</h1><p>Review categories, bills, savings rules, and manually entered holdings.</p></div></div><PageSkeleton label="Loading smart tools"/></div>;
  return <div className="student-tools-page">
    <div className="smart-tools-hero"><div className="smart-tools-hero-copy"><span className="eyebrow">YOUR STUDENT FINANCE TOOLKIT</span><h1>Smart Tools</h1><p>Make thoughtful money decisions with simple, reviewable tools for purchases, transactions, bills, and savings.</p><nav className="smart-tools-shortcuts" aria-label="Smart Tools shortcuts"><a href="#purchase-planner">Plan a purchase <ArrowRight size={14}/></a><a href="#category-suggestion">Categorize an expense <ArrowRight size={14}/></a><a href="#smart-import">Import transactions <ArrowRight size={14}/></a></nav></div><aside className="smart-tools-hero-note"><span><Sparkles size={19}/></span><small>BUILT AROUND YOUR PLAN</small><b>Think it through<br/>before you spend.</b><p>Suggestions stay reviewable. Estimates show what they include.</p></aside></div>
    {demo && <div className="data-note"><span>Demo workspace: changes stay in this browser and use illustrative data.</span></div>}
    <Message>{message}</Message><Message error>{error}</Message>

    <ToolCard id="purchase-planner" title="Can I afford this?" description="Check how a purchase could affect your remaining monthly budget, upcoming bills, savings target, and available cash.">
      <div className="purchase-planner-form">
        <label>What are you considering?<input style={inputStyle} maxLength="80" value={purchaseName} onChange={(event) => { setPurchaseName(event.target.value); setCheckedPurchase(null); }} placeholder="e.g. New headphones"/></label>
        <label>Purchase amount<input style={inputStyle} type="number" min="1" step="1" inputMode="decimal" value={purchaseAmount} onChange={(event) => { setPurchaseAmount(event.target.value); setCheckedPurchase(null); }} placeholder="₹ Amount"/></label>
        <button type="button" className="purchase-planner-button" style={buttonStyle} disabled={!Number(purchaseAmount) || Number(purchaseAmount) <= 0} onClick={checkPurchase}><Calculator size={16}/> Check impact</button>
      </div>
      {checkedPurchase && (() => {
        const amount = checkedPurchase.amount;
        const limited = purchaseCapacity == null;
        const fits = !limited && amount <= purchaseCapacity;
        const comfortable = fits && amount <= purchaseCapacity * 0.7;
        const resultClass = limited ? 'limited' : comfortable ? 'comfortable' : fits ? 'caution' : 'over';
        const resultTitle = limited ? 'More plan data is needed' : comfortable ? 'This looks comfortable' : fits ? 'This fits, with less room to spare' : 'This could put pressure on your plan';
        const resultCopy = limited ? 'Add a monthly budget and record current spending or balance to get a useful estimate.' : comfortable ? `This is within your available amount of ${money(purchaseCapacity)}. Afterward, your monthly budget has ${budgetLeft == null ? 'no estimate' : money(budgetLeft - amount)} left and cash after bills and savings is ${cashAfterPlans == null ? 'not available' : money(cashAfterPlans - amount)}.` : fits ? 'This fits, but leaves less room in your monthly budget or cash after planned bills and savings.' : 'This costs more than the amount available in your budget or cash after planned bills and savings.';
        return <div className={`purchase-planner-result ${resultClass}`} aria-live="polite">
          <div className="purchase-planner-result-heading"><span className="purchase-planner-result-icon">{comfortable ? <Wallet size={18}/> : <Calculator size={18}/>}</span><div><b>{resultTitle}</b><p>{resultCopy}</p></div></div>
          <div className="purchase-planner-metrics">
            <span><small>Monthly budget left after purchase</small><b>{budgetLeft == null ? 'Not available' : money(budgetLeft - amount)}</b></span>
            <span><small>Cash left after bills, savings &amp; purchase</small><b>{cashAfterPlans == null ? 'Not available' : money(cashAfterPlans - amount)}</b></span>
            <span><small>Unpaid bills (next 90 days)</small><b>{money(plannedBillsTotal)}</b></span>
            <span><small>Monthly savings target kept aside</small><b>{money(savingsReserve)}</b></span>
          </div>
          <small className="purchase-planner-note">How to read this: monthly budget left subtracts recorded spending and this purchase from your monthly budget. Cash left first sets aside unpaid bills due in the next 90 days and your monthly savings target{activeGoal?.name ? ` (${activeGoal.name})` : ''}, then subtracts this purchase. This is an estimate, so check upcoming costs before deciding.</small>
        </div>;
      })()}
    </ToolCard>

    <ToolCard id="category-suggestion" title="Suggest an expense category" description="Merchant hints and a small Naive Bayes text model trained on synthetic examples provide suggestions. Review each result; confidence is not real-world validation.">
      <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}><input style={{ ...inputStyle, flex: '1 1 260px' }} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Merchant or description, e.g. Zomato"/><button style={buttonStyle} disabled={busy || !description.trim()} onClick={suggest}>Suggest category</button></div>
      {suggestion && <div className={`category-suggestion-result${suggestion.category ? ' has-category' : ' no-category'}`} role="status"><span className="category-suggestion-icon">{suggestion.category ? <Check size={17}/> : <Search size={17}/>}</span><div className="category-suggestion-copy"><small>{suggestion.category ? 'REVIEW THIS SUGGESTION' : 'NO CLEAR MATCH'}</small><b>{suggestion.category ? suggestion.category.replaceAll('_',' ').replace(/\b\w/g, letter => letter.toUpperCase()) : 'Choose a category manually'}</b><p>{suggestion.reason || 'The description did not match a clear category.'}</p>{suggestion.category && <span className="category-suggestion-score">Prototype score · {Math.round((suggestion.confidence || 0) * 100)}% <i style={{ '--score': `${Math.max(0,Math.min(100,Math.round((suggestion.confidence || 0) * 100)))}%` }}/></span>}</div></div>}
    </ToolCard>

    <ToolCard id="smart-import" title="Smart Import Wizard" description="Upload a CSV statement, PDF statement/invoice, or receipt image. Map columns, review potential duplicates, edit extracted fields, and confirm only verified transactions.">
      <SmartImportWizard onImportComplete={refresh} />
    </ToolCard>

    <ToolCard title="Self-reported purchase intent" description="These are your labels, not an AI conclusion. Unusual-spending prompts remain separate from intent.">
      {transactions.length ? <>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Date</th><th>Purchase</th><th>Amount</th><th>Your label</th></tr></thead>
            <tbody>{paginatedTransactions.map((tx) => <tr key={tx.id || tx._id}><td>{String(tx.date || '').slice(0, 10)}</td><td>{tx.description}</td><td>{money(tx.amount)}</td><td><select aria-label={`Intent for ${tx.description}`} style={inputStyle} value={tx.spendingIntent || ''} onChange={(e) => saveIntent(tx, e.target.value)}><option value="">Not labeled</option><option value="planned">Planned</option><option value="impulse">Impulse / unplanned</option></select></td></tr>)}</tbody>
          </table>
        </div>
        <div className="intent-pagination" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12 }}>
          <span style={{ color: 'var(--muted)' }}>Showing {(intentPage - 1) * intentPageSize + 1}-{Math.min(intentPage * intentPageSize, transactions.length)} of {transactions.length}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn btn-outline btn-sm" disabled={intentPage === 1} onClick={() => setIntentPage((page) => Math.max(1, page - 1))}>Previous</button>
            <span>Page {intentPage} of {intentPageCount}</span>
            <button type="button" className="btn btn-outline btn-sm" disabled={intentPage === intentPageCount} onClick={() => setIntentPage((page) => Math.min(intentPageCount, page + 1))}>Next</button>
          </div>
        </div>
      </> : <p style={{ fontSize: 12 }}>{loading ? 'Loading expenses…' : 'No expenses to label yet.'}</p>}
    </ToolCard>

    <ToolCard title="Monthly fixed-bill status" description="Each month has its own planned or paid occurrence. Marking a bill paid can link an existing expense transaction.">
      {bills.length ? bills.map((bill) => <div key={bill.occurrenceId || bill.sourcePlanId + bill.dueDate} style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '10px 0', borderBottom: '1px solid var(--border)' }}><div style={{ flex: '1 1 180px' }}><b style={{ fontSize: 13 }}>{bill.name}</b><small style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{bill.dueDate} · {money(bill.amount)} · {bill.status}</small></div>{bill.status === 'paid' ? <button style={{ ...buttonStyle, background: '#6b7280' }} disabled={busy} onClick={() => setBillStatus(bill, 'planned')}>Mark planned</button> : <><select id={`bill-tx-${bill.occurrenceId}`} style={inputStyle} defaultValue=""><option value="">No linked transaction</option>{transactions.map((tx) => <option key={tx.id || tx._id} value={tx.id || tx._id}>{tx.description} · {money(tx.amount)}</option>)}</select><button style={buttonStyle} disabled={busy} onClick={() => setBillStatus(bill, 'paid', document.getElementById(`bill-tx-${bill.occurrenceId}`)?.value)}>Mark paid</button></>}</div>) : <p style={{ fontSize: 13 }}>{loading ? 'Loading planned bills…' : 'No planned fixed bills due in the next 90 days.'}</p>}
    </ToolCard>

    <ToolCard title="Low-spend streak check" description="The check is idempotent for your local day. It only creates a virtual savings entry when the history and configured rule qualify.">
      <button style={buttonStyle} disabled={busy || !rules?.lowSpendStreakEnabled} onClick={checkStreak}>{busy ? 'Checking…' : 'Check today’s streak'}</button>{!rules?.lowSpendStreakEnabled && <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--muted)' }}>Enable the low-spend rule in <a href="/app/savings#savings-rules">Savings Rules</a> first.</span>}
      <Message error={streakFeedback.error}>{streakFeedback.text}</Message>
      <p style={{ fontSize: 12, margin: '10px 0 0', color: 'var(--muted)' }}>{rules?.lastEvaluatedAt ? `Last evaluated ${new Date(rules.lastEvaluatedAt).toLocaleString()} · ${String(rules.lastEvaluationStatus || 'complete').replaceAll('_', ' ')}` : 'No streak evaluation recorded yet.'}</p>
    </ToolCard>

    <ToolCard title="Manual holdings and exposure guide" description="Enter values yourself. This does not connect to market prices or execute investments.">
      {exposure && <p style={{ fontSize: 12, margin: '0 0 12px' }}>Higher-volatility equity/gold: <b>{exposure.volatileExposurePercent}%</b> · guide limit {exposure.guardrailLimitPercent}% · total {money(exposure.totalValue)}{exposure.warning ? ` · ${exposure.warning}` : ''}</p>}
      <form onSubmit={createHolding} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 9, marginBottom: 14 }}><input required maxLength="80" style={inputStyle} value={holdingForm.label} onChange={(e) => setHoldingForm({ ...holdingForm, label: e.target.value })} placeholder="Holding name"/><select style={inputStyle} value={holdingForm.assetType} onChange={(e) => setHoldingForm({ ...holdingForm, assetType: e.target.value })}><option value="equity">Equity / index</option><option value="debt">Debt / liquid</option><option value="gold">Gold</option><option value="other">Other</option></select><input required type="number" min="0.01" step="0.01" style={inputStyle} value={holdingForm.currentValue} onChange={(e) => setHoldingForm({ ...holdingForm, currentValue: e.target.value })} placeholder="Current value ₹"/><button style={buttonStyle} disabled={busy}>Add holding</button></form>
      {holdings.map((holding) => <div key={holding.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '9px 0', borderTop: '1px solid var(--border)', fontSize: 12 }}><span style={{ flex: '1 1 150px' }}>{holding.label} · {holding.assetType}</span><input aria-label={`Current value for ${holding.label}`} type="number" min="0.01" step="0.01" style={{ ...inputStyle, width: 140 }} value={holdingValues[holding.id] ?? holding.currentValue} onChange={(e) => setHoldingValues({ ...holdingValues, [holding.id]: e.target.value })}/><button className="text-link" disabled={busy} onClick={() => updateHolding(holding)}>Update</button><button className="text-link" disabled={busy} onClick={() => removeHolding(holding)}>Remove</button></div>)}
    </ToolCard>
  </div>;
}
