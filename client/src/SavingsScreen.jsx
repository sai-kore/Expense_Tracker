import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, Coins, Lightbulb, PiggyBank, Plus, Settings, Shield, ShieldAlert, Target, TrendingUp, X } from 'lucide-react';
import { Line, LineChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from './services/api.js';
import PageSkeleton from './components/PageSkeleton.jsx';

const cash = value => value == null
  ? '—'
  : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value) || 0);

function Box({ children, className = '', id }) {
  return <section id={id} className={`app-card screen-box ${className}`}>{children}</section>;
}

function Progress({ value }) {
  const width = Math.min(100, Math.max(0, value));
  return <div className="screen-progress"><i style={{ width: `${width}%` }} /></div>;
}

function editableRules(rule) {
  const {
    roundUpEnabled, roundUpTo, lowSpendStreakEnabled, streakDays, dailySavingsLimit, monthlySavingsLimit,
    weeklyContributionEnabled, weeklyContributionAmount, automationGoalId, lowSpendReward,
  } = rule;
  return {
    roundUpEnabled, roundUpTo, lowSpendStreakEnabled, streakDays, dailySavingsLimit, monthlySavingsLimit,
    weeklyContributionEnabled, weeklyContributionAmount, automationGoalId, lowSpendReward,
  };
}

function Stat({ icon, label, value, note }) {
  return (
    <Box className="screen-stat">
      <span className="screen-stat-icon">{icon}</span>
      <div><small>{label}</small><strong>{value}</strong>{note && <span>{note}</span>}</div>
    </Box>
  );
}

function SavingsInsight({ icon, title, description }) {
  return (
    <div className="screen-row">
      <span className="screen-row-icon">{icon}</span>
      <span className="screen-row-copy"><b>{title}</b><small>{description}</small></span>
      <span aria-hidden="true">›</span>
    </div>
  );
}

function recentSavingsMonths(timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  const currentSerial = year * 12 + month - 1;
  return Array.from({ length: 6 }, (_value, index) => {
    const serial = currentSerial - 5 + index;
    const monthYear = Math.floor(serial / 12);
    const monthNumber = serial % 12 + 1;
    const key = `${monthYear}-${String(monthNumber).padStart(2, '0')}`;
    const date = new Date(Date.UTC(monthYear, monthNumber - 1, 15, 12));
    const label = new Intl.DateTimeFormat('en', { timeZone: timezone, month: 'short' }).format(date);
    return { key, label };
  });
}

function monthForDate(value, timezone) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  return `${parts.find(part => part.type === 'year')?.value}-${parts.find(part => part.type === 'month')?.value}`;
}

async function loadSavingsHistory(timezone) {
  const months = recentSavingsMonths(timezone);
  const from = `${months[0].key}-01`;
  const firstPage = await api.savingsEntries({ from, page: 1, limit: 100 });
  const firstItems = firstPage?.items || firstPage;
  if (!Array.isArray(firstItems)) throw new Error('Savings history returned an unexpected response.');
  const totalPages = Math.max(1, Number(firstPage?.pagination?.totalPages) || 1);
  const remainingPages = await Promise.all(Array.from({ length: totalPages - 1 }, async (_value, index) => {
    const result = await api.savingsEntries({ from, page: index + 2, limit: 100 });
    const items = result?.items || result;
    if (!Array.isArray(items)) throw new Error('Savings history returned an unexpected response.');
    return items;
  }));
  return { months, entries: [...firstItems, ...remainingPages.flat()] };
}

function lowSpendSummary(check, rules) {
  const days = Number(rules?.streakDays) || 3;
  switch (check?.status) {
    case 'allocated':
      return {
        title: `${days}-day streak completed`,
        description: check.amount == null ? 'A low-spending reward was added to your savings.' : `${cash(check.amount)} reward added to your savings.`,
      };
    case 'already_allocated':
      return { title: 'Reward earned today', description: 'Your low-spending streak reward was already allocated today.' };
    case 'insufficient_history':
      return { title: 'Building history', description: 'At least seven expense records in the past 30 days are needed to evaluate a streak.' };
    case 'not_qualified':
      return { title: 'Not qualified yet', description: 'Recent spending exceeded the low-spending threshold on a streak day.' };
    case 'skipped': {
      const reasons = {
        goal_not_configured: 'Choose an active savings goal for streak rewards.',
        daily_savings_limit: 'The daily savings limit prevented a reward today.',
        monthly_savings_limit: 'The monthly savings limit prevented a reward today.',
        insufficient_available_cash: 'There is not enough available cash for a reward today.',
        opening_balance_required: 'Set an opening balance before automated rewards can run.',
        goal_target_exceeded: 'The reward would exceed the selected goal target.',
        goal_not_active: 'Choose an active savings goal for streak rewards.',
      };
      return { title: 'Check skipped', description: reasons[check.reason] || `Reason: ${String(check.reason || 'unavailable').replace(/_/g, ' ')}.` };
    }
    case 'disabled':
      return { title: 'Disabled', description: 'Enable Low-Spending Streak under Savings Rules to begin.' };
    case 'unavailable':
      return { title: 'Unavailable', description: 'The low-spending streak could not be evaluated.' };
    default:
      return { title: 'Not started', description: 'Record expenses regularly to begin building a low-spending streak.' };
  }
}

export default function SavingsScreen() {
  const demoWorkspace = Boolean(window.sessionStorage.getItem('smartfin_demo_user'));
  const [overview, setOverview] = useState(null);
  const [goals, setGoals] = useState([]);
  const [profile, setProfile] = useState(null);
  const [rules, setRules] = useState(null);
  const [dailyLimit, setDailyLimit] = useState('');
  const [monthlyLimit, setMonthlyLimit] = useState('');
  const [weeklyContributionAmount, setWeeklyContributionAmount] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [modal, setModal] = useState(false);
  const [allocating, setAllocating] = useState(null);
  const [allocationAmount, setAllocationAmount] = useState('');
  const [purchaseValue, setPurchaseValue] = useState('248');
  const [form, setForm] = useState({ name: '', targetAmount: '', deadline: '' });
  const [overviewLoaded, setOverviewLoaded] = useState(false);
  const [goalsLoaded, setGoalsLoaded] = useState(false);
  const [safetyData, setSafetyData] = useState(null);
  const [safetyFilter, setSafetyFilter] = useState('all');
  const [savingsEntries, setSavingsEntries] = useState([]);
  const [historyError, setHistoryError] = useState('');

  async function load() {
    setLoading(true);
    setLoadError('');
    const results = await Promise.allSettled([api.savings(), api.goals(), api.rules(), api.profile(), api.automationSafety()]);
    const [overviewResult, goalsResult, rulesResult, profileResult, safetyResult] = results;
    setOverviewLoaded(overviewResult.status === 'fulfilled');
    setGoalsLoaded(goalsResult.status === 'fulfilled');
    setOverview(overviewResult.status === 'fulfilled' ? overviewResult.value : null);
    setGoals(goalsResult.status === 'fulfilled'
      ? goalsResult.value?.items || goalsResult.value?.goals || goalsResult.value || []
      : []);
    if (rulesResult.status === 'fulfilled') {
      const loadedRules = {
        weeklyContributionEnabled: false,
        weeklyContributionAmount: 100,
        ...rulesResult.value,
      };
      setRules(loadedRules);
      setDailyLimit(String(loadedRules.dailySavingsLimit ?? ''));
      setMonthlyLimit(String(loadedRules.monthlySavingsLimit ?? ''));
      setWeeklyContributionAmount(String(loadedRules.weeklyContributionAmount ?? ''));
    } else {
      setRules(null);
      setDailyLimit('');
      setMonthlyLimit('');
      setWeeklyContributionAmount('');
    }
    const loadedProfile = profileResult.status === 'fulfilled' ? profileResult.value : null;
    setProfile(loadedProfile);
    setSafetyData(safetyResult.status === 'fulfilled' ? safetyResult.value : null);
    if (demoWorkspace) {
      setSavingsEntries([]);
      setHistoryError('');
    } else {
      const timezone = loadedProfile?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      try {
        const history = await loadSavingsHistory(timezone);
        setSavingsEntries(history.entries);
        setHistoryError('');
      } catch (failure) {
        setSavingsEntries([]);
        setHistoryError(failure.message || 'Savings history could not be loaded.');
      }
    }
    const failed = results.slice(0, 4).filter(result => result.status === 'rejected').length;
    if (failed) {
      setLoadError(failed === results.length
        ? 'Savings data could not be loaded. Please try again.'
        : `${failed} savings service${failed === 1 ? '' : 's'} could not be loaded. Some values may be unavailable.`);
    }
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  const list = goals.length ? goals : demoWorkspace ? [
    { name: 'New Laptop', targetAmount: 18000, savedAmount: 1800 },
    { name: 'Trip to Goa', targetAmount: 12000, savedAmount: 1000 },
    { name: 'Course Certification', targetAmount: 5000, savedAmount: 400 },
  ] : [];
  const targetTotal = list.reduce((total, goal) => total + Math.max(0, Number(goal.targetAmount) || 0), 0);
  const savedTotal = list.reduce((total, goal) => total + Math.max(0, Number(goal.savedAmount) || 0), 0);
  const goalProgress = targetTotal > 0 ? Math.min(100, Math.round(savedTotal / targetTotal * 100)) : null;
  const overfundedAmount = Math.max(0, savedTotal - targetTotal);
  const roundStep = Math.max(1, Number(rules?.roundUpTo ?? 10));
  const roundValue = Math.max(0, Number(purchaseValue) || 0);
  const roundedPurchase = Math.ceil(roundValue / roundStep) * roundStep;
  const roundSaving = roundedPurchase - roundValue;
  const monthlyRoundEstimate = roundSaving * 90;

  let insightTitle = 'Create your first goal';
  let insightDescription = 'Add a savings goal to start tracking contributions.';
  if (list.length && goalProgress === 0) {
    insightTitle = 'No contributions yet';
    insightDescription = 'Record an allocation to see goal progress here.';
  } else if (overfundedAmount > 0) {
    insightTitle = 'Goals are overfunded';
    insightDescription = `${cash(overfundedAmount)} is above the combined goal targets.`;
  } else if (goalProgress === 100) {
    insightTitle = 'Combined goal target met';
    insightDescription = 'Your recorded savings meet the combined targets.';
  } else if (goalProgress != null) {
    insightTitle = 'Goals are in progress';
    insightDescription = `${goalProgress}% of combined goal targets funded.`;
  }

  async function create(event) {
    event.preventDefault();
    setError('');
    try {
      await api.addGoal({ ...form, targetAmount: Number(form.targetAmount) });
      setForm({ name: '', targetAmount: '', deadline: '' });
      setModal(false);
      await load();
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function toggle(key) {
    if (!rules) return;
    const previous = rules;
    const updated = { ...rules, [key]: !rules[key] };
    setRules(updated);
    try {
      await api.setRules(editableRules(updated));
      setError('Savings preference updated.');
    } catch (failure) {
      setRules(previous);
      setError(failure.message);
    }
  }

  async function saveDailyLimit() {
    if (!rules) return;
    const value = Number(dailyLimit);
    if (!Number.isFinite(value) || value < 0) {
      setError('Daily savings limit must be zero or more.');
      return;
    }
    const previous = rules;
    const updated = { ...rules, dailySavingsLimit: value };
    setRules(updated);
    try {
      await api.setRules(editableRules(updated));
      setError('Daily savings limit saved.');
    } catch (failure) {
      setRules(previous);
      setError(failure.message);
    }
  }

  async function saveMonthlyLimit() {
    if (!rules) return;
    const value = Number(monthlyLimit);
    if (!Number.isFinite(value) || value < 0) {
      setError('Monthly savings limit must be zero or more.');
      return;
    }
    const previous = rules;
    const updated = { ...rules, monthlySavingsLimit: value };
    setRules(updated);
    try {
      await api.setRules(editableRules(updated));
      setError('Monthly savings limit saved.');
    } catch (failure) {
      setRules(previous);
      setError(failure.message);
    }
  }

  async function saveWeeklyContributionAmount() {
    if (!rules) return;
    const value = Number(weeklyContributionAmount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Weekly contribution amount must be greater than zero.');
      return;
    }
    const previous = rules;
    const updated = { ...rules, weeklyContributionAmount: value };
    setRules(updated);
    try {
      await api.setRules(editableRules(updated));
      setError('Weekly contribution amount saved.');
    } catch (failure) {
      setRules(previous);
      setError(failure.message);
    }
  }

  async function allocate(event) {
    event.preventDefault();
    if (!allocating) return;
    setError('');
    try {
      await api.allocate({ goalId: allocating.id, amount: Number(allocationAmount), source: 'manual' });
      setAllocating(null);
      setAllocationAmount('');
      await load();
    } catch (failure) {
      setError(failure.message);
    }
  }

  const monthlyAllocated = overview?.monthlyAllocated;
  const contributionTarget = profile?.savingsTarget == null ? null : Number(profile.savingsTarget);
  const monthlyContribution = monthlyAllocated == null ? null : Number(monthlyAllocated);
  const contributionProgress = monthlyContribution != null && contributionTarget > 0
    ? Math.min(100, Math.round(monthlyContribution / contributionTarget * 100))
    : null;
  const historyTimezone = profile?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const savingsMonths = recentSavingsMonths(historyTimezone);
  const monthlyChanges = Object.fromEntries(savingsMonths.map(({ key }) => [key, 0]));
  savingsEntries.forEach(entry => {
    const key = monthForDate(entry.createdAt, historyTimezone);
    if (key && Object.prototype.hasOwnProperty.call(monthlyChanges, key)) {
      const amount = Number(entry.amount) || 0;
      monthlyChanges[key] += entry.kind === 'allocation' ? amount : -amount;
    }
  });
  let runningSavings = Number(overview?.reservedSavings ?? overview?.totalSaved ?? 0);
  const savingsTrend = Array(savingsMonths.length);
  for (let index = savingsMonths.length - 1; index >= 0; index -= 1) {
    const { key, label } = savingsMonths[index];
    savingsTrend[index] = { name: label, balance: Math.max(0, runningSavings) };
    runningSavings -= monthlyChanges[key];
  }
  const hasSavingsHistory = savingsEntries.length > 0 || runningSavings > 0 || Number(overview?.reservedSavings ?? overview?.totalSaved ?? 0) > 0;
  const streakSummary = lowSpendSummary(overview?.lowSpendCheck, rules);

  if (loading) return <><div className="page-title screen-title"><div><h1>Savings Management</h1><p>Build better saving habits and reach your goals at your own pace.</p></div></div><PageSkeleton label="Loading savings data"/></>;

  return <>
    <div className="page-title screen-title">
      <div><h1>Savings Management</h1><p>Build better saving habits and reach your goals at your own pace.</p></div>
      <div className="title-actions">
        <button className="btn btn-outline" onClick={() => document.getElementById('savings-rules')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}><Settings size={16}/> Savings Rules</button>
        <button className="btn btn-primary" onClick={() => setModal(true)}><Plus size={17}/> Add Goal</button>
      </div>
    </div>
    {loadError && <div className="alert-box" role="alert">{loadError}<button type="button" className="text-link" onClick={load} disabled={loading}>Retry</button></div>}
    {error && <div className="data-note" role="status">{error}</div>}
    <div className="screen-stats four">
      <Stat icon={<PiggyBank/>} label="Total Savings" value={cash(overview?.reservedSavings ?? overview?.totalSaved ?? (demoWorkspace ? 3200 : null))}/>
      <Stat icon={<Target/>} label="Monthly Savings" value={cash(overview?.monthlyAllocated ?? (demoWorkspace ? 1800 : null))}/>
      <Stat icon={<TrendingUp/>} label="Savings Rate" value={demoWorkspace ? '16%' : '—'} note={demoWorkspace ? 'of monthly income' : 'Rate unavailable'}/>
      <Stat icon={<Activity/>} label="Goal Progress" value={goalProgress == null ? '—' : `${goalProgress}%`} note={overfundedAmount ? `${cash(overfundedAmount)} overfunded` : 'Across all goals'}/>
    </div>
    <div className="screen-grid savings-main">
      <div className="savings-left-column">
      <Box className="savings-goals-panel">
        <div className="box-head"><h3>Savings Goals</h3><button className="text-link" onClick={() => setModal(true)}>Add goal +</button></div>
        {loading && !goalsLoaded ? <div className="screen-empty compact">Loading goals…</div>
          : loadError && !goalsLoaded ? <div className="screen-empty compact">Goals are unavailable until the service responds.</div>
            : list.length ? <div className="savings-goals-list">{list.map((goal, index) => {
              const target = Math.max(0, Number(goal.targetAmount) || 0);
              const saved = Math.max(0, Number(goal.savedAmount) || 0);
              const percent = target > 0 ? Math.min(100, Math.max(0, saved / target * 100)) : 0;
              return <div className="goal-row" key={goal.id || goal._id || index}>
                <span className="screen-row-icon"><Target/></span>
                <div className="goal-row-body"><b>{goal.name}</b><small>{cash(target)}</small><Progress value={percent}/><small>{cash(saved)} saved · {Math.round(percent)}%{saved > target ? ` · ${cash(saved - target)} overfunded` : ''}</small></div>
                <button type="button" className="btn btn-outline btn-sm goal-allocate" onClick={() => { setAllocating(goal); setAllocationAmount(''); setError(''); }}>Add savings</button>
              </div>;
            })}</div> : <div className="savings-empty-state empty-state-card"><span className="empty-state-icon"><Target/></span><b>No savings goals yet</b><p>Choose a goal to give your savings a clear target and track your progress.</p><button type="button" className="btn btn-outline" onClick={() => setModal(true)}>Create your first goal</button></div>}
      </Box>
      <Box className="roundup-card">
        <h3>Round-Up Simulation</h3>
        <div className="roundup-demo"><label>Purchase amount<input aria-label="Purchase amount for round-up simulation" type="number" min="0" step="1" value={purchaseValue} onChange={event => setPurchaseValue(event.target.value)}/></label><div className="roundup-rounded"><ArrowRight/><span>Rounded to</span><b>{cash(roundedPurchase)}</b></div></div>
        <div className="roundup-save"><Coins/><span><small>Potential savings per purchase</small><b>{cash(roundSaving)}</b></span></div>
        <p>Based on 90 similar purchases{rules ? ` with your ₹${roundStep} round-up rule.` : ' with a ₹10 round-up step.'}</p>
        <div className="roundup-estimate"><span>Estimated savings across 90 purchases</span><b>{cash(monthlyRoundEstimate)}</b></div>
      </Box>
      </div>
      <Box id="savings-rules">
        <h3>Automated Micro-Savings</h3>
        {[['roundUpEnabled', 'Round-Up Savings', 'Save spare change from each spend'], ['lowSpendStreakEnabled', 'Low-Spending Streak', 'Celebrate careful spending'], ['weeklyContributionEnabled', 'Weekly Contribution', 'Automatically earmark a fixed amount once each week']].map(([key, label, description]) =>
          <div className="rule-row" key={key}><div><b>{label}</b><small>{description}</small></div><button type="button" role="switch" aria-checked={Boolean(rules?.[key])} className={`toggle ${rules?.[key] ? 'on' : ''}`} onClick={() => toggle(key)} disabled={!rules} aria-label={`Toggle ${label}`}><i aria-hidden="true"/></button></div>)}
        <div className="daily-limit-rule"><label htmlFor="daily-saving-limit">Daily savings limit<input id="daily-saving-limit" type="number" min="0" step="1" value={dailyLimit} onChange={event => setDailyLimit(event.target.value)} disabled={!rules}/></label><button type="button" className="btn btn-outline btn-sm" disabled={!rules} onClick={saveDailyLimit}>Save limit</button></div>
        <div className="daily-limit-rule"><label htmlFor="monthly-saving-limit">Monthly savings limit<input id="monthly-saving-limit" type="number" min="0" step="1" value={monthlyLimit} onChange={event => setMonthlyLimit(event.target.value)} disabled={!rules}/></label><button type="button" className="btn btn-outline btn-sm" disabled={!rules} onClick={saveMonthlyLimit}>Save monthly</button></div>
        <div className="daily-limit-rule"><label htmlFor="weekly-contribution-amount">Weekly contribution amount<input id="weekly-contribution-amount" type="number" min="0.01" step="0.01" value={weeklyContributionAmount} onChange={event => setWeeklyContributionAmount(event.target.value)} disabled={!rules}/></label><button type="button" className="btn btn-outline btn-sm" disabled={!rules} onClick={saveWeeklyContributionAmount}>Save amount</button></div>
        <p className="data-note">Enabled weekly contributions are attempted once per local Monday–Sunday week and checked against available cash after essential bills and risk reserves, goal balance, and the daily and monthly automation limits. Savings rules only earmark money; they do not transfer funds.</p>
      </Box>
    </div>
    <div className="screen-grid savings-lower">
      <Box><h3>Savings Trend</h3>{demoWorkspace
        ? <div className="screen-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={[{ name: 'Jul', v: 1100 }, { name: 'Aug', v: 1500 }, { name: 'Sep', v: 1900 }, { name: 'Oct', v: 2300 }, { name: 'Nov', v: 2700 }, { name: 'Dec', v: 3200 }]}><CartesianGrid stroke="#eee9fa" vertical={false}/><XAxis dataKey="name"/><YAxis/><Tooltip formatter={value => cash(value)}/><Line dataKey="v" stroke="#4935c6" strokeWidth={3}/></LineChart></ResponsiveContainer></div>
        : loading && !overviewLoaded ? <div className="screen-empty compact">Loading savings history…</div>
          : historyError || (loadError && !overviewLoaded) ? <div className="screen-empty compact" role="alert">{historyError || 'Savings history is unavailable.'}</div>
            : hasSavingsHistory ? <div className="screen-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={savingsTrend}><CartesianGrid stroke="#eee9fa" vertical={false}/><XAxis dataKey="name"/><YAxis/><Tooltip formatter={value => cash(value)}/><Line dataKey="balance" name="Savings balance" stroke="#4935c6" strokeWidth={3} dot={{ r: 3 }}/></LineChart></ResponsiveContainer></div>
              : <div className="savings-trend-empty empty-state-card"><span className="empty-state-icon"><TrendingUp/></span><b>Your trend will appear here</b><p>Monthly savings history builds as you add contributions to your goals.</p><button type="button" className="btn btn-outline btn-sm" onClick={() => setModal(true)}>Start a savings goal</button></div>}</Box>
      <Box className="streak-card"><Activity/><h3>Low-Spending Streak</h3><strong>{demoWorkspace ? '7 Days' : streakSummary.title}</strong><p>{demoWorkspace ? 'Synthetic sample streak. Keep building steady habits.' : streakSummary.description}</p></Box>
      <Box><h3>Savings Insights</h3><SavingsInsight icon={goalProgress === 100 ? <Target/> : <TrendingUp/>} title={insightTitle} description={insightDescription}/>{contributionProgress != null && <SavingsInsight icon={<Lightbulb/>} title={contributionProgress >= 100 ? 'Monthly savings target met' : contributionProgress > 0 ? 'Monthly contribution in progress' : 'No monthly contribution yet'} description={`${cash(monthlyContribution)} allocated toward ${cash(contributionTarget)} this month.`}/>}</Box>
    </div>

    {safetyData && (
      <Box id="automation-safety" className="safety-dashboard-box">
        <div className="box-head">
          <div>
            <h3>Savings Automation Safety Dashboard</h3>
            <p className="muted-copy">Live guardrail checks and why each automatic allocation was allowed or skipped.</p>
          </div>
          <div className="safety-summary-pills">
            <span className="safety-pill allowed"><CheckCircle2 size={13}/> {safetyData.summary?.allowedCount ?? 0} allowed</span>
            <span className="safety-pill skipped"><AlertTriangle size={13}/> {safetyData.summary?.skippedCount ?? 0} skipped</span>
          </div>
        </div>

        <div className="safety-guardrails-grid">
          <div className="safety-meter-card">
            <small>Safe Automation Headroom</small>
            <strong>{cash(safetyData.guardrails?.maxSafeForAutomation)}</strong>
            <span>After {cash(safetyData.guardrails?.upcomingEssentialExpenses)} essentials &amp; reserves</span>
          </div>
          <div className="safety-meter-card">
            <small>Daily Automation Cap</small>
            <strong>{cash(safetyData.guardrails?.dailyUsed)} / {cash(safetyData.guardrails?.dailyLimit)}</strong>
            <Progress value={safetyData.guardrails?.dailyLimit > 0 ? (safetyData.guardrails.dailyUsed / safetyData.guardrails.dailyLimit) * 100 : 0}/>
            <span>{cash(safetyData.guardrails?.dailyRemaining)} remaining today</span>
          </div>
          <div className="safety-meter-card">
            <small>Monthly Automation Cap</small>
            <strong>{cash(safetyData.guardrails?.monthlyUsed)} / {cash(safetyData.guardrails?.monthlyLimit)}</strong>
            <Progress value={safetyData.guardrails?.monthlyLimit > 0 ? (safetyData.guardrails.monthlyUsed / safetyData.guardrails.monthlyLimit) * 100 : 0}/>
            <span>{cash(safetyData.guardrails?.monthlyRemaining)} remaining this month</span>
          </div>
          <div className="safety-meter-card">
            <small>Target Automation Goal</small>
            <strong>{safetyData.activeGoal ? safetyData.activeGoal.name : 'Not configured'}</strong>
            <span>{safetyData.activeGoal ? `${cash(safetyData.activeGoal.remainingAmount)} left to target` : 'Select an active goal in rules'}</span>
          </div>
        </div>

        <div className="safety-readiness-row">
          {[
            ['roundUp', 'Round-Up Rule'],
            ['lowSpendStreak', 'Low-Spend Streak'],
            ['weeklyContribution', 'Weekly Contribution'],
          ].map(([key, title]) => {
            const info = safetyData.ruleReadiness?.[key] || { status: 'disabled', blockerMessage: 'Unavailable' };
            return (
              <div key={key} className={`safety-readiness-chip status-${info.status}`}>
                <div>
                  <b>{title}</b>
                  <span className={`safety-status-tag ${info.status}`}>{info.status}</span>
                </div>
                <small>{info.blockerMessage}</small>
              </div>
            );
          })}
        </div>

        <div className="safety-log-header">
          <h4>Recent Automation Decisions</h4>
          <div className="safety-filter-tabs">
            {[['all', 'All'], ['allowed', 'Allowed'], ['skipped', 'Skipped']].map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`safety-filter-btn ${safetyFilter === val ? 'active' : ''}`}
                onClick={() => setSafetyFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {(() => {
          const visibleLogs = (safetyData.logs || []).filter(item => safetyFilter === 'all' || item.status === safetyFilter);
          if (!visibleLogs.length) {
            return <div className="screen-empty compact">No {safetyFilter === 'all' ? '' : `${safetyFilter} `}automation evaluations recorded yet.</div>;
          }
          return (
            <div className="safety-log-list">
              {visibleLogs.map(log => (
                <div key={log.id} className={`safety-log-row status-${log.status}`}>
                  <span className={`safety-log-icon ${log.status}`}>
                    {log.status === 'allowed' ? <CheckCircle2 size={16}/> : <ShieldAlert size={16}/>}
                  </span>
                  <div className="safety-log-body">
                    <div className="safety-log-top">
                      <b>{log.ruleType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}</b>
                      <span className={`safety-status-tag ${log.status}`}>{log.status}</span>
                      {log.goalName && <small className="safety-goal-chip">{log.goalName}</small>}
                      <small className="safety-log-time">{new Date(log.evaluatedAt).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
                    </div>
                    <p>{log.reasonMessage}</p>
                    {log.safetySnapshot && (
                      <div className="safety-snapshot-meta">
                        <span>Safe cash: {cash(log.safetySnapshot.maxSafeForAutomation)}</span>
                        <span>Daily cap: {cash(log.safetySnapshot.dailyUsed)}/{cash(log.safetySnapshot.dailyLimit)}</span>
                        <span>Monthly cap: {cash(log.safetySnapshot.monthlyUsed)}/{cash(log.safetySnapshot.monthlyLimit)}</span>
                      </div>
                    )}
                  </div>
                  <div className="safety-log-amount">
                    <strong>{log.status === 'allowed' ? `+${cash(log.allocatedAmount)}` : cash(log.attemptedAmount)}</strong>
                    <small>{log.status === 'allowed' ? 'Earmarked' : 'Attempted'}</small>
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
      </Box>
    )}
    {modal && <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && setModal(false)}><section className="modal screen-modal" role="dialog" aria-modal="true" aria-labelledby="create-goal-title"><div className="modal-head"><h3 id="create-goal-title">Add Savings Goal</h3><button className="icon-btn" onClick={() => setModal(false)} aria-label="Close"><X/></button></div><form className="modal-form" onSubmit={create}><label>Goal name<input required minLength="2" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/></label><label>Target amount<input type="number" min="1" step="0.01" required value={form.targetAmount} onChange={event => setForm({ ...form, targetAmount: event.target.value })}/></label><label>Target date<input type="date" value={form.deadline} onChange={event => setForm({ ...form, deadline: event.target.value })}/></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="btn btn-outline" onClick={() => setModal(false)}>Cancel</button><button className="btn btn-primary">Create Goal</button></div></form></section></div>}
    {allocating && <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && setAllocating(null)}><section className="modal screen-modal" role="dialog" aria-modal="true" aria-labelledby="allocate-title"><div className="modal-head"><h3 id="allocate-title">Add savings to {allocating.name}</h3><button className="icon-btn" onClick={() => setAllocating(null)} aria-label="Close"><X/></button></div><form className="modal-form" onSubmit={allocate}><label>Amount to earmark<input autoFocus type="number" min="0.01" step="0.01" required value={allocationAmount} onChange={event => setAllocationAmount(event.target.value)} placeholder="e.g. 250"/></label><p className="data-note">This updates your virtual savings ledger only. It does not move money from a bank account.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="btn btn-outline" onClick={() => setAllocating(null)}>Cancel</button><button className="btn btn-primary">Add allocation</button></div></form></section></div>}
  </>;
}
