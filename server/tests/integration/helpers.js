const mongoose = require('mongoose');
const os = require('node:os');
const request = require('supertest');
const { createApp } = require('../../app');
const User = require('../../models/User');
const Profile = require('../../models/Profile');
const Transaction = require('../../models/Transaction');
const ImportBatch = require('../../models/ImportBatch');
const Budget = require('../../models/Budget');
const SavingsGoal = require('../../models/SavingsGoal');
const SavingsRule = require('../../models/SavingsRule');
const SavingsEntry = require('../../models/SavingsEntry');
const InvestmentSimulation = require('../../models/InvestmentSimulation');
const InvestmentHolding = require('../../models/InvestmentHolding');
const Alert = require('../../models/Alert');
const BillOccurrence = require('../../models/BillOccurrence');

const uri = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/expensetracker_stage56_test';
const databaseName = decodeURIComponent(new URL(uri).pathname.replace(/^\//, '').split('?')[0]);
if (!/_test$/i.test(databaseName)) throw new Error('MONGODB_TEST_URI must target a database whose name ends in _test');

const env = {
  NODE_ENV: 'test',
  PORT: 0,
  MONGODB_URI: uri,
  JWT_SECRET: 'stage56-test-secret-with-more-than-thirty-two-characters',
  FRONTEND_ORIGINS: ['http://localhost:5173'],
  COOKIE_NAME: 'smartfin_token',
  COOKIE_DOMAIN: '',
  TRUST_PROXY: false,
};
const app = createApp({ env });
const models = [User, Profile, Transaction, ImportBatch, Budget, SavingsGoal, SavingsRule, SavingsEntry, InvestmentSimulation, InvestmentHolding, Alert, BillOccurrence];

async function connectTestDatabase() {
  if (mongoose.connection.readyState !== 1) {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000, runtimeAdapters: { os } });
  }
  await Promise.all(models.map((model) => model.init()));
}

async function clearTestDatabase() {
  await Promise.all(models.map((model) => model.deleteMany({})));
}

async function closeTestDatabase() {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}

function currentMonth(timezone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((item) => [item.type, item.value]));
  return `${values.year}-${values.month}`;
}

function shiftMonth(month, amount) {
  const [year, number] = month.split('-').map(Number);
  const serial = year * 12 + number - 1 + amount;
  return `${Math.floor(serial / 12)}-${String(serial % 12 + 1).padStart(2, '0')}`;
}

async function authenticatedAgent({ email = `test-${Date.now()}-${Math.random()}@example.com`, profile = true } = {}) {
  const agent = request.agent(app);
  const registered = await agent.post('/api/v1/auth/register').send({ name: 'Test User', email, password: 'StrongPass123!' }).expect(201);
  if (profile) {
    const body = {
      monthlyAllowance: 10000, monthlyStipend: 0, monthlyOtherIncome: 0,
      savingsTarget: 1000, timezone: 'Asia/Kolkata', riskTolerance: 'low',
      fixedExpenses: [
        { name: 'Hostel', amount: 3000, category: 'housing', dueDay: 1, isEssential: true },
        { name: 'Streaming', amount: 200, category: 'entertainment', dueDay: 2, isEssential: false },
      ],
    };
    await agent.put('/api/v1/profile').send(body).expect(200);
  }
  return { agent, userId: registered.body.data.user.id, email };
}

module.exports = { mongoose, request, app, models, connectTestDatabase, clearTestDatabase, closeTestDatabase, currentMonth, shiftMonth, authenticatedAgent };
