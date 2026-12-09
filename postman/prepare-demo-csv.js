const fs = require('fs');
const path = require('path');
const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts(new Date()).filter((part) => part.type !== 'literal').map(({ type, value }) => [type, value]));
const today = parts.year + '-' + parts.month + '-' + parts.day;
fs.writeFileSync(path.join(__dirname, 'demo-expenses.csv'), 'Date,Description,Amount,Type\n' + today + ',Coffee shop purchase,23.75,expense\n');
console.log('Prepared Postman round-up CSV for ' + today);
