require('dotenv').config();
const { createApp } = require('./app');
const { getEnv } = require('./config/env');
const { connectDatabase, disconnectDatabase } = require('./config/db');

async function start() {
  const env = getEnv();
  await connectDatabase(env.MONGODB_URI);
  const app = createApp({ env });
  const server = app.listen(env.PORT, () => {
    console.log(`ExpenseTracker API listening on port ${env.PORT}`);
  });
  const runSavingsChecks = () => require('./services/savings.service').runScheduledLowSpendChecks()
    .catch((err) => console.error(`Scheduled savings checks failed: ${err.message}`));
  runSavingsChecks();
  const savingsCheckInterval = setInterval(runSavingsChecks, 60 * 60 * 1000);
  savingsCheckInterval.unref();

  const shutdown = async (signal) => {
    console.log(`${signal} received; closing server`);
    clearInterval(savingsCheckInterval);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

if (require.main === module) {
  start().catch((err) => {
    console.error(`ExpenseTracker API failed to start: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = { start };
