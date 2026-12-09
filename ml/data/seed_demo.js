// Local-only seed for exercising the forecast API after its 60-day cold-start gate.
const path = require('path');
module.paths.unshift(path.join(__dirname, '../../server/node_modules'));
require('dotenv').config({ path: path.join(__dirname, '../../server/.env') });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../../server/models/User');
const Profile = require('../../server/models/Profile');
const Transaction = require('../../server/models/Transaction');
const BillOccurrence = require('../../server/models/BillOccurrence');
const SavingsGoal = require('../../server/models/SavingsGoal');
const SavingsRule = require('../../server/models/SavingsRule');
const SavingsEntry = require('../../server/models/SavingsEntry');

const EMAIL = process.env.DEMO_EMAIL || 'demo.student@smartfintech.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'student123';
const CATEGORIES = [
  ['food', 120, 650], ['transport', 30, 220], ['groceries', 80, 450],
  ['entertainment', 100, 500], ['shopping', 150, 900], ['personal care', 50, 240],
];
function dateOnly(date) { return date.toISOString().slice(0, 10); }
function seededAmount(index, low, high) {
  // A fixed-seed integer mixer: stable output without an extra runtime dependency.
  const value = Math.sin((index + 17) * 9301 + 49297) * 233280;
  return Math.round(low + (Math.abs(value % 1)) * (high - low));
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo seeding is disabled in production.');
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/expensetracker';
  await mongoose.connect(uri);
  let user = await User.findOne({ email: EMAIL });
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  if (user) { user.name = 'Demo Student'; user.passwordHash = passwordHash; await user.save(); }
  else user = await User.create({ name: 'Demo Student', email: EMAIL, passwordHash });

  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 90, 12));
  const startDay = dateOnly(start);
  const recentDate = (offset) => new Date(start.getTime() + offset * 86400000);
  const endDay = dateOnly(now);
  await Promise.all([
    Transaction.deleteMany({ userId: user._id }),
    BillOccurrence.deleteMany({ userId: user._id }),
    SavingsEntry.deleteMany({ userId: user._id }),
    SavingsRule.deleteMany({ userId: user._id }),
    SavingsGoal.deleteMany({ userId: user._id }),
  ]);
  await Profile.findOneAndUpdate({ userId: user._id }, {
    $set: {
      userId: user._id, monthlyAllowancePaise: 1800000, monthlyStipendPaise: 500000,
      monthlyOtherIncomePaise: 0, openingBalancePaise: 3500000,
      openingBalanceAsOf: new Date(start.getTime() - 86400000), savingsTargetPaise: 500000,
      riskTolerance: 'moderate', timezone: 'Asia/Kolkata', currency: 'INR',
      fixedExpenses: [
        { name: 'Hostel rent', amountPaise: 700000, category: 'housing', dueDay: 5, isEssential: true },
        { name: 'Internet bill', amountPaise: 80000, category: 'utilities', dueDay: 15, isEssential: true },
      ],
    },
  }, { upsert: true, returnDocument: 'after', runValidators: true });

  const transactions = [];
  let sequence = 0;
  for (let offset = 0; offset <= 90; offset += 1) {
    const day = recentDate(offset);
    const weekday = day.getUTCDay();
    // Three to five active purchase days each week, with modest weekend uplift.
    if ([1, 3, 5, 6].includes(weekday)) {
      const item = CATEGORIES[(offset + Math.floor(offset / 7)) % CATEGORIES.length];
      transactions.push({
        userId: user._id, type: 'expense', category: item[0], categorySource: 'auto',
        description: item[0] === 'food' ? 'Campus canteen meal' : item[0] === 'transport' ? 'Metro commute' : 'Student ' + item[0] + ' purchase',
        amountPaise: seededAmount(sequence++, item[1], item[2]) * 100,
        date: new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 10 + weekday, 30)),
        source: 'manual',
      });
    }
    if (day.getUTCDate() === 1) {
      transactions.push({
        userId: user._id, type: 'income', category: 'income', categorySource: 'user',
        description: 'Monthly student allowance', amountPaise: 1800000,
        date: new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1, 9)), source: 'manual',
      });
    }
  }
  const burstDate = recentDate(88);
  for (const [index, amountPaise] of [29900, 45500, 12500].entries()) {
    transactions.push({
      userId: user._id, type: 'expense', category: 'food', categorySource: 'auto',
      description: ['Canteen snack', 'Campus cafe purchase', 'Food court meal'][index],
      amountPaise, spendingIntent: index === 0 ? 'impulse' : index === 1 ? 'planned' : undefined,
      date: new Date(Date.UTC(burstDate.getUTCFullYear(), burstDate.getUTCMonth(), burstDate.getUTCDate(), 14 + index, 20)),
      source: 'manual',
    });
  }
  // Ensure the last local calendar day is represented, but never insert a future transaction.
  const eligibleTransactions = transactions.filter((item) => item.date <= now && dateOnly(item.date) >= startDay && dateOnly(item.date) <= endDay);
  await Transaction.insertMany(eligibleTransactions);
  const savingsGoal = await SavingsGoal.create({ userId: user._id, name: 'Demo emergency buffer', targetAmountPaise: 1000000, status: 'active' });
  await SavingsRule.create({
    userId: user._id, roundUpEnabled: true, roundUpToPaise: 1000,
    lowSpendStreakEnabled: false, streakDays: 3, dailySavingsLimitPaise: 10000,
    automationGoalId: savingsGoal._id, lowSpendRewardPaise: 2000,
  });
  console.log(JSON.stringify({
    seeded: true, user: EMAIL, password: PASSWORD, range: { from: startDay, through: endDay },
    transactionCount: eligibleTransactions.length, expenseCount: eligibleTransactions.filter((row) => row.type === 'expense').length,
    forecastHistoryDays: Math.floor((now - start) / 86400000),
    impulseBurstRows: 3, roundUpsEnabled: true,
    note: 'Synthetic local demo data; reset deletes and recreates only this demo user\'s transactions, bills, savings rules and goals.',
  }, null, 2));
  await mongoose.disconnect();
}

main().catch(async (error) => { console.error(error.message); await mongoose.disconnect().catch(() => {}); process.exitCode = 1; });
