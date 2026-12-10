import React, { useEffect, useState } from 'react';
import { api } from './services/api.js';

const money = (value) => value == null ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value) || 0);
const dateToday = () => new Date().toISOString().slice(0, 10);
const unwrapList = (value) => Array.isArray(value) ? value : value?.items || value?.transactions || value?.data || [];

function ToolCard({ title, description, children }) {
  return <section className="app-card" style={{ padding: 22, marginBottom: 18 }}><h2 style={{ fontSize: 18, margin: '0 0 6px' }}>{title}</h2><p style={{ fontSize: 12, margin: '0 0 16px', color: 'var(--muted)' }}>{description}</p>{children}</section>;
}
function Message({ children, error = false }) {
  if (!children) return null;
  return <p role={error ? 'alert' : 'status'} style={{ margin: '12px 0', color: error ? '#b64747' : '#28765f', fontSize: 12 }}>{children}</p>;
}

export default function StudentToolsScreen() {
  const [description, setDescription] = useState('');
  const [suggestion, setSuggestion] = useState(null);
  const [csvFile, setCsvFile] = useState(null);
  const [csvRows, setCsvRows] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [bills, setBills] = useState([]);
  const [goals, setGoals] = useState([]);
  const [holdings, setHoldings] = useState([]);
  const [exposure, setExposure] = useState(null);
  const [rules, setRules] = useState(null);
  const [holdingForm, setHoldingForm] = useState({ label: '', assetType: 'equity', currentValue: '', note: '' });
  const [holdingValues, setHoldingValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const demo = Boolean(window.sessionStorage.getItem('smartfin_demo_user'));

  async function refresh() {
    setLoading(true);
    setError('');
    const results = await Promise.allSettled([
      api.transactions({ limit: 100, type: 'expense' }), api.upcoming({ from: dateToday(), to: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10) }),
      api.goals({ limit: 100 }), api.holdings({ limit: 100 }), api.rules(),
    ]);
    const [tx, upcoming, goalList, holdingList, savingsRules] = results;
    setTransactions(tx.status === 'fulfilled' ? unwrapList(tx.value) : []);
    setBills(upcoming.status === 'fulfilled' ? unwrapList(upcoming.value) : []);
    setGoals(goalList.status === 'fulfilled' ? unwrapList(goalList.value) : []);
    setHoldings(holdingList.status === 'fulfilled' ? holdingList.value.items || [] : []);
    setExposure(holdingList.status === 'fulfilled' ? holdingList.value.exposure : null);
    setRules(savingsRules.status === 'fulfilled' ? savingsRules.value : null);
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed) setError(`${failed} planning service${failed === 1 ? '' : 's'} could not be loaded. Some data may be unavailable.`);
    setLoading(false);
  }
  useEffect(() => { refresh(); }, []);

  async function suggest() {
    setBusy(true); setError(''); setMessage('');
    try { setSuggestion(await api.suggestCategory(description.trim())); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function previewCsv(file) {
    if (!file) return;
    setCsvFile(file); setCsvRows([]); setError(''); setMessage('');
    if (file.size > 5 * 1024 * 1024) { setError('CSV file must be 5 MB or smaller.'); return; }
    setBusy(true);
    try { const result = await api.previewCsv(file); setCsvRows(result.rows || []); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function updateCsvCategory(rowNumber, category) {
    setCsvRows((rows) => rows.map((row) => row.rowNumber === rowNumber ? { ...row, category } : row));
  }
  async function importReviewedCsv() {
    if (!csvFile || csvRows.some((row) => !row.category?.trim())) { setError('Choose a category for every row before importing.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const categories = Object.fromEntries(csvRows.map((row) => [String(row.rowNumber), row.category.trim()]));
      const result = await api.importCsv(csvFile, categories);
      setMessage(`Import finished: ${result.imported || 0} imported, ${result.duplicates || 0} duplicates, ${result.failed || 0} rows need attention.`);
      setCsvRows([]); setCsvFile(null); await refresh();
    } catch (e) { setError(e.message); }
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
    setBusy(true); setError(''); setMessage('');
    try { const result = await api.checkStreak(); setMessage(result?.status === 'allocated' ? `Low-spend reward saved: ${money(result.amount)}.` : `Streak check: ${String(result?.reason || result?.status || 'complete').replaceAll('_', ' ')}.`); await refresh(); }
    catch (e) { setError(e.message); }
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

  const inputStyle = { border: '1px solid var(--border)', borderRadius: 9, padding: '10px 12px', fontSize: 12, minWidth: 0 };
  const buttonStyle = { border: 0, borderRadius: 9, padding: '10px 14px', background: '#4935c6', color: '#fff', fontWeight: 650, cursor: 'pointer', fontSize: 12 };
  return <div>
    <div className="page-title"><div><span className="eyebrow">CONNECTED TO YOUR MONEY PLAN</span><h1>Smart Tools</h1><p>Review categories, bills, savings rules, and manually entered holdings.</p></div></div>
    {demo && <div className="data-note"><span>Demo workspace: changes stay in this browser and use illustrative data.</span></div>}
    {loading && <div className="loading-strip"><span className="spinner"/> Loading planning data…</div>}
    <Message>{message}</Message><Message error>{error}</Message>

    <ToolCard title="Suggest an expense category" description="Merchant hints and a small Naive Bayes text model trained on synthetic examples provide suggestions. Review each result; confidence is not real-world validation.">
      <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}><input style={{ ...inputStyle, flex: '1 1 260px' }} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Merchant or description, e.g. Zomato"/><button style={buttonStyle} disabled={busy || !description.trim()} onClick={suggest}>Suggest category</button></div>
      {suggestion && <p style={{ fontSize: 12, marginTop: 12 }}>{suggestion.category ? <><b>{suggestion.category}</b> · {suggestion.reason} ({Math.round((suggestion.confidence || 0) * 100)}% confidence)</> : suggestion.reason || 'No clear match. Choose a category manually.'}</p>}
    </ToolCard>

    <ToolCard title="Import a CSV with category review" description="Preview suggestions, correct any row, then confirm. Genuine duplicate transactions are retained; retrying the exact same file is idempotent.">
      <input type="file" aria-label="CSV file to review" accept=".csv,text/csv" onChange={(e) => previewCsv(e.target.files?.[0])} disabled={busy}/>
      {csvRows.length > 0 && <><div style={{ overflowX: 'auto', marginTop: 14 }}><table className="data-table"><thead><tr><th>Row</th><th>Description</th><th>Suggested category</th><th>Reason</th></tr></thead><tbody>{csvRows.map((row) => <tr key={row.rowNumber}><td>{row.rowNumber}</td><td>{row.description}</td><td><input aria-label={`Category for row ${row.rowNumber}`} style={inputStyle} value={row.category || ''} onChange={(e) => updateCsvCategory(row.rowNumber, e.target.value)}/></td><td>{row.suggestionReason || (row.suggestedCategory ? 'Merchant match' : 'No suggestion')}</td></tr>)}</tbody></table></div><button style={{ ...buttonStyle, marginTop: 12 }} disabled={busy} onClick={importReviewedCsv}>{busy ? 'Importing…' : `Confirm ${csvRows.length} rows`}</button></>}
    </ToolCard>

    <ToolCard title="Self-reported purchase intent" description="These are your labels, not an AI conclusion. Unusual-spending prompts remain separate from intent.">
      {transactions.length ? <div style={{ overflowX: 'auto' }}><table className="data-table"><thead><tr><th>Date</th><th>Purchase</th><th>Amount</th><th>Your label</th></tr></thead><tbody>{transactions.slice(0, 30).map((tx) => <tr key={tx.id || tx._id}><td>{String(tx.date || '').slice(0, 10)}</td><td>{tx.description}</td><td>{money(tx.amount)}</td><td><select aria-label={`Intent for ${tx.description}`} style={inputStyle} value={tx.spendingIntent || ''} onChange={(e) => saveIntent(tx, e.target.value)}><option value="">Not labeled</option><option value="planned">Planned</option><option value="impulse">Impulse / unplanned</option></select></td></tr>)}</tbody></table></div> : <p style={{ fontSize: 12 }}>{loading ? 'Loading expenses…' : 'No expenses to label yet.'}</p>}
    </ToolCard>

    <ToolCard title="Monthly fixed-bill status" description="Each month has its own planned or paid occurrence. Marking a bill paid can link an existing expense transaction.">
      {bills.length ? bills.map((bill) => <div key={bill.occurrenceId || bill.sourcePlanId + bill.dueDate} style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '10px 0', borderBottom: '1px solid var(--border)' }}><div style={{ flex: '1 1 180px' }}><b style={{ fontSize: 12 }}>{bill.name}</b><small style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{bill.dueDate} · {money(bill.amount)} · {bill.status}</small></div>{bill.status === 'paid' ? <button style={{ ...buttonStyle, background: '#6b7280' }} disabled={busy} onClick={() => setBillStatus(bill, 'planned')}>Mark planned</button> : <><select id={`bill-tx-${bill.occurrenceId}`} style={inputStyle} defaultValue=""><option value="">No linked transaction</option>{transactions.map((tx) => <option key={tx.id || tx._id} value={tx.id || tx._id}>{tx.description} · {money(tx.amount)}</option>)}</select><button style={buttonStyle} disabled={busy} onClick={() => setBillStatus(bill, 'paid', document.getElementById(`bill-tx-${bill.occurrenceId}`)?.value)}>Mark paid</button></>}</div>) : <p style={{ fontSize: 12 }}>{loading ? 'Loading planned bills…' : 'No planned fixed bills due in the next 90 days.'}</p>}
    </ToolCard>

    <ToolCard title="Low-spend streak check" description="The check is idempotent for your local day. It only creates a virtual savings entry when the history and configured rule qualify.">
      <button style={buttonStyle} disabled={busy || !rules?.lowSpendStreakEnabled} onClick={checkStreak}>Check today’s streak</button>{!rules?.lowSpendStreakEnabled && <span style={{ marginLeft: 10, fontSize: 11, color: 'var(--muted)' }}>Enable the low-spend rule in Savings first.</span>}
      <p style={{ fontSize: 11, margin: '10px 0 0', color: 'var(--muted)' }}>{rules?.lastEvaluatedAt ? `Last evaluated ${new Date(rules.lastEvaluatedAt).toLocaleString()} · ${String(rules.lastEvaluationStatus || 'complete').replaceAll('_', ' ')}` : 'No streak evaluation recorded yet.'}</p>
    </ToolCard>

    <ToolCard title="Manual holdings and exposure guide" description="Enter values yourself. This does not connect to market prices or execute investments.">
      {exposure && <p style={{ fontSize: 12, margin: '0 0 12px' }}>Higher-volatility equity/gold: <b>{exposure.volatileExposurePercent}%</b> · guide limit {exposure.guardrailLimitPercent}% · total {money(exposure.totalValue)}{exposure.warning ? ` · ${exposure.warning}` : ''}</p>}
      <form onSubmit={createHolding} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 9, marginBottom: 14 }}><input required maxLength="80" style={inputStyle} value={holdingForm.label} onChange={(e) => setHoldingForm({ ...holdingForm, label: e.target.value })} placeholder="Holding name"/><select style={inputStyle} value={holdingForm.assetType} onChange={(e) => setHoldingForm({ ...holdingForm, assetType: e.target.value })}><option value="equity">Equity / index</option><option value="debt">Debt / liquid</option><option value="gold">Gold</option><option value="other">Other</option></select><input required type="number" min="0.01" step="0.01" style={inputStyle} value={holdingForm.currentValue} onChange={(e) => setHoldingForm({ ...holdingForm, currentValue: e.target.value })} placeholder="Current value ₹"/><button style={buttonStyle} disabled={busy}>Add holding</button></form>
      {holdings.map((holding) => <div key={holding.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '9px 0', borderTop: '1px solid var(--border)', fontSize: 12 }}><span style={{ flex: '1 1 150px' }}>{holding.label} · {holding.assetType}</span><input aria-label={`Current value for ${holding.label}`} type="number" min="0.01" step="0.01" style={{ ...inputStyle, width: 140 }} value={holdingValues[holding.id] ?? holding.currentValue} onChange={(e) => setHoldingValues({ ...holdingValues, [holding.id]: e.target.value })}/><button className="text-link" disabled={busy} onClick={() => updateHolding(holding)}>Update</button><button className="text-link" disabled={busy} onClick={() => removeHolding(holding)}>Remove</button></div>)}
    </ToolCard>
  </div>;
}
