const {
  connectTestDatabase, clearTestDatabase, closeTestDatabase,
  currentMonth, authenticatedAgent,
} = require('./helpers');
const InvestmentSimulation = require('../../models/InvestmentSimulation');
const InvestmentHolding = require('../../models/InvestmentHolding');
const Transaction = require('../../models/Transaction');
const SavingsEntry = require('../../models/SavingsEntry');
const Profile = require('../../models/Profile');
const { OPTIONS } = require('../../constants/investmentOptions');
const { futureValueOfMonthlyContributions } = require('../../utils/investmentFormula');

beforeAll(connectTestDatabase);
afterAll(closeTestDatabase);
beforeEach(clearTestDatabase);

function localToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((item) => item.type !== 'literal').map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function setLowCashProfile(agent) {
  const today = localToday();
  const day = Number(today.slice(-2));
  await agent.put('/api/v1/profile').send({
    monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0,
    openingBalance: 100, openingBalanceAsOf: today, savingsTarget: 1000,
    timezone: 'Asia/Kolkata', riskTolerance: 'low',
    riskAssessment: {
      incomeRegularity: 'irregular', monthlyEssentialExpenses: 1500,
      existingSavings: 100, investmentHorizonMonths: 3, lossComfort: 'low',
    },
    fixedExpenses: [{ name: 'Hostel', amount: 150, category: 'housing', dueDay: day, isEssential: true }],
  }).expect(200);
}

function simulate(agent, overrides = {}) {
  return agent.post('/api/v1/investment-simulations').send({
    monthlyAmount: 500, durationMonths: 12, optionId: 'index_fund', scenario: 'moderate', contributionTiming: 'beginning', ...overrides,
  });
}

describe('investment catalog and educational simulation API', () => {
  test('requires authentication and returns the server-owned illustrative catalog', async () => {
    const unauthenticated = require('supertest');
    const { createApp } = require('../../app');
    const env = {
      NODE_ENV: 'test', PORT: 0, MONGODB_URI: 'mongodb://127.0.0.1:27017/expensetracker_stage8_test',
      JWT_SECRET: 'stage56-test-secret-with-more-than-thirty-two-characters',
      FRONTEND_ORIGINS: ['http://localhost:5173'], COOKIE_NAME: 'smartfin_token', COOKIE_DOMAIN: '', TRUST_PROXY: false,
    };
    const app = createApp({ env });
    await unauthenticated(app).get('/api/v1/investment-options').expect(401);

    const { agent } = await authenticatedAgent({ profile: false });
    const response = await agent.get('/api/v1/investment-options').expect(200);
    expect(response.body.data.map(({ id }) => id)).toEqual(['index_fund', 'liquid_fund', 'digital_gold']);
    expect(response.body.data.find((item) => item.id === 'index_fund')).toMatchObject({
      annualReturnScenarios: { conservative: 4, moderate: 8, optimistic: 12 }, riskLevel: 'high',
    });
    expect(response.body.data.every((item) => item.disclaimer && item.description)).toBe(true);
  });

  test('stores an illustrative simulation, returns warning when cash is insufficient, and changes no actual ledgers', async () => {
    const { agent, userId } = await authenticatedAgent({ profile: false });
    await setLowCashProfile(agent);
    const beforeProfile = await Profile.findOne({ userId }).lean();
    const response = await simulate(agent).expect(201);
    const expected = futureValueOfMonthlyContributions({ monthlyAmountPaise: 50000, durationMonths: 12, annualReturnBps: 800, contributionTiming: 'beginning' });
    expect(response.body.data).toMatchObject({
      optionId: 'index_fund', scenario: 'moderate', contributionTiming: 'beginning', monthlyAmount: 500,
      durationMonths: 12, annualReturnAssumption: 8, investedAmount: 6000,
      estimatedValue: expected.estimatedValuePaise / 100, estimatedGain: expected.estimatedGainPaise / 100,
      riskLevel: 'high', formulaVersion: 'monthly-effective-rate-v1',
    });
    expect(response.body.data.liquidityWarning).toContain('no money will move');
    expect(response.body.data.disclaimer).toContain('not guarantees');
    expect(await InvestmentSimulation.countDocuments({ userId })).toBe(1);
    expect(await Transaction.countDocuments({ userId })).toBe(0);
    expect(await SavingsEntry.countDocuments({ userId })).toBe(0);
    const afterProfile = await Profile.findOne({ userId }).lean();
    expect(afterProfile.openingBalancePaise).toBe(beforeProfile.openingBalancePaise);
  });

  test('supports end-of-month timing and omits liquidity warning when actual cash is unknown', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    const response = await simulate(agent, { optionId: 'liquid_fund', scenario: 'conservative', contributionTiming: 'end' }).expect(201);
    expect(response.body.data).toMatchObject({ optionId: 'liquid_fund', annualReturnAssumption: 3, riskLevel: 'low', contributionTiming: 'end' });
    expect(response.body.data.liquidityWarning).toBeUndefined();
  });

  test('compares all nine option/scenario projections with conservative values and guardrails', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    const response = await agent.post('/api/v1/investment-simulations/compare')
      .send({ monthlyAmount: 500, durationMonths: 12, optionId: 'digital_gold', scenario: 'optimistic', contributionTiming: 'end' }).expect(200);
    expect(response.body.data.projections).toHaveLength(9);
    expect(response.body.data.projections.every((projection) => projection.worstCaseValue <= projection.estimatedValue || projection.scenario === 'conservative')).toBe(true);
    expect(response.body.data.projections.every((projection) => projection.optionLabel.endsWith('SIP'))).toBe(true);
    expect(response.body.data.selectedProjection).toMatchObject({
      optionId: 'digital_gold', scenario: 'optimistic', annualReturnAssumption: 15, riskLevel: 'high',
    });
    expect(response.body.data.recommendation).toBe('defer');
  });

  test('uses the calculated student profile in simulator suitability and liquidity reserves', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    await agent.put('/api/v1/profile').send({
      monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0,
      openingBalance: 50000, openingBalanceAsOf: localToday(), savingsTarget: 0,
      timezone: 'Asia/Kolkata', riskTolerance: 'high',
      riskAssessment: {
        incomeRegularity: 'irregular', monthlyEssentialExpenses: 6000,
        existingSavings: 18000, investmentHorizonMonths: 36, lossComfort: 'high',
      },
      fixedExpenses: [],
    }).expect(200);

    const profile = await agent.get('/api/v1/profile').expect(200);
    expect(profile.body.data.riskProfile).toMatchObject({ status: 'assessed', score: 65, level: 'balanced' });
    const liquidity = await agent.get('/api/v1/risk/liquidity').expect(200);
    expect(liquidity.body.data).toMatchObject({ riskReserveMonths: 2, requiredLiquidityReserve: 12000 });

    const comparison = await agent.post('/api/v1/investment-simulations/compare')
      .send({ monthlyAmount: 500, durationMonths: 12, optionId: 'index_fund', scenario: 'moderate' }).expect(200);
    expect(comparison.body.data.riskAssessment).toMatchObject({ level: 'balanced', score: 65 });
    expect(comparison.body.data.selectedProjection.riskProfileFit).toBe('above_assessed_profile');
    expect(comparison.body.data.projections.find((item) => item.optionId === 'liquid_fund').riskProfileFit).toBe('within_profile');
    expect(comparison.body.data.decisionSupport).toMatchObject({
      verdict: expect.any(String),
      recommendedOption: expect.objectContaining({ optionId: 'liquid_fund' }),
    });
    expect(comparison.body.data.decisionSupport.factors).toHaveLength(6);
    const holdings = await agent.get('/api/v1/investment-holdings').expect(200);
    expect(holdings.body.meta.exposure.riskTolerance).toBe('moderate');
  });

  test('rejects unsupported options, client return overrides, invalid terms, and malformed list filters', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    await simulate(agent, { optionId: 'crypto' }).expect(422);
    await simulate(agent, { annualReturn: 99 }).expect(422);
    await simulate(agent, { durationMonths: 0 }).expect(422);
    await simulate(agent, { durationMonths: 600.5 }).expect(422);
    await simulate(agent, { monthlyAmount: 0 }).expect(422);
    await agent.post('/api/v1/investment-simulations/compare')
      .send({ monthlyAmount: 500, durationMonths: 12, optionId: 'index_fund' }).expect(422);
    await agent.get('/api/v1/investment-simulations?from=2026-12-10&to=2026-12-01').expect(422);
    await agent.get('/api/v1/investment-simulations?optionId=crypto').expect(422);
  });

  test('lists, filters, reads, and deletes only owned simulation records', async () => {
    const { agent } = await authenticatedAgent({ profile: false });
    const { agent: other } = await authenticatedAgent({ profile: false });
    const first = await simulate(agent).expect(201);
    const second = await simulate(agent, { optionId: 'digital_gold', scenario: 'optimistic', monthlyAmount: 250, durationMonths: 6 }).expect(201);
    const today = localToday();
    const filtered = await agent.get(`/api/v1/investment-simulations?optionId=digital_gold&from=${today}&to=${today}`).expect(200);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.data[0].id).toBe(second.body.data.id);
    expect(filtered.body.pagination).toMatchObject({ total: 1, page: 1, limit: 20 });
    expect((await agent.get(`/api/v1/investment-simulations/${first.body.data.id}`).expect(200)).body.data.optionId).toBe('index_fund');
    await other.get(`/api/v1/investment-simulations/${first.body.data.id}`).expect(404);
    await other.delete(`/api/v1/investment-simulations/${first.body.data.id}`).expect(404);
    await agent.delete(`/api/v1/investment-simulations/${first.body.data.id}`).expect(200);
    await agent.get(`/api/v1/investment-simulations/${first.body.data.id}`).expect(404);
    expect(await InvestmentSimulation.countDocuments()).toBe(1);
  });

  test('tracks manually entered holdings and warns when volatile exposure exceeds risk guardrail', async () => {
    const { agent, userId } = await authenticatedAgent({ profile: false });
    const { agent: other } = await authenticatedAgent({ profile: false });
    await setLowCashProfile(agent);
    const equity = await agent.post('/api/v1/investment-holdings').send({
      label: 'Index fund', assetType: 'equity', currentValue: 4000,
    }).expect(201);
    const debt = await agent.post('/api/v1/investment-holdings').send({
      label: 'Liquid fund', assetType: 'debt', currentValue: 6000,
    }).expect(201);
    const list = await agent.get('/api/v1/investment-holdings').expect(200);
    expect(list.body.data).toHaveLength(2);
    expect(list.body.meta.exposure).toMatchObject({
      totalValue: 10000, volatileValue: 4000, volatileExposurePercent: 40,
      guardrailLimitPercent: 30, riskTolerance: 'low', overexposed: true,
    });
    expect(list.body.meta.exposure.warning).toContain('higher-volatility equity/gold');
    expect((await simulate(agent).expect(201)).body.data.exposureWarning).toContain('Review liquidity and diversification');

    await other.patch(`/api/v1/investment-holdings/${equity.body.data.id}`).send({ currentValue: 1 }).expect(404);
    await other.delete(`/api/v1/investment-holdings/${equity.body.data.id}`).expect(404);
    await agent.patch(`/api/v1/investment-holdings/${debt.body.data.id}`).send({ currentValue: 12000 }).expect(200);
    await agent.delete(`/api/v1/investment-holdings/${equity.body.data.id}`).expect(200);
    expect(await InvestmentHolding.countDocuments({ userId })).toBe(1);
    expect((await agent.get('/api/v1/investment-holdings').expect(200)).body.meta.exposure.overexposed).toBe(false);
  });
});
