// Seed script: clears the expenses database and adds sample expenses.
// Run with: npm run seed (from the project root, or inside this folder)
const db = require('./db');

// Dates relative to today, so the sample data always looks recent
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

// 24 expenses over the last month for one demo student. Two were paid abroad
// and show how converted expenses are stored (amount in USD plus the original).
const SAMPLE = [
  { merchant: 'Rent', amount: 850.0, category: 'Rent', daysAgo: 28 },
  { merchant: 'Safeway', amount: 41.27, category: 'Groceries', daysAgo: 27 },
  { merchant: 'ORCA Card', amount: 25.0, category: 'Transit', daysAgo: 26 },
  { merchant: 'Chipotle', amount: 13.5, category: 'Food', daysAgo: 25 },
  { merchant: 'Starbucks', amount: 6.75, category: 'Food', daysAgo: 24 },
  { merchant: 'DoorDash', amount: 32.4, category: 'Delivery', daysAgo: 23 },
  { merchant: 'UW Bookstore', amount: 18.99, category: 'Other', daysAgo: 22 },
  { merchant: 'Trader Joe\'s', amount: 38.92, category: 'Groceries', daysAgo: 20 },
  { merchant: 'Uber Eats', amount: 41.6, category: 'Delivery', daysAgo: 19 },
  { merchant: 'Starbucks', amount: 5.95, category: 'Food', daysAgo: 18 },
  { merchant: 'Lyft', amount: 14.2, category: 'Transit', daysAgo: 16 },
  { merchant: 'Pho Bac', amount: 15.75, category: 'Food', daysAgo: 15 },
  { merchant: 'Tim Hortons (Vancouver trip)', amount: 9.58, category: 'Food', daysAgo: 14, originalAmount: 13.25, originalCurrency: 'CAD', exchangeRate: 0.723 },
  { merchant: 'Vancouver SkyTrain', amount: 7.23, category: 'Transit', daysAgo: 14, originalAmount: 10.0, originalCurrency: 'CAD', exchangeRate: 0.723 },
  { merchant: 'QFC', amount: 27.48, category: 'Groceries', daysAgo: 12 },
  { merchant: 'DoorDash', amount: 28.15, category: 'Delivery', daysAgo: 11 },
  { merchant: 'Spotify Student', amount: 5.99, category: 'Other', daysAgo: 10 },
  { merchant: 'Starbucks', amount: 7.1, category: 'Food', daysAgo: 8 },
  { merchant: 'Grubhub', amount: 24.3, category: 'Delivery', daysAgo: 7 },
  { merchant: 'Costco', amount: 52.6, category: 'Groceries', daysAgo: 6 },
  { merchant: 'Chipotle', amount: 12.85, category: 'Food', daysAgo: 4 },
  { merchant: 'Uber Eats', amount: 36.9, category: 'Delivery', daysAgo: 3 },
  { merchant: 'Target', amount: 22.4, category: 'Other', daysAgo: 2 },
  { merchant: 'DoorDash', amount: 34.0, category: 'Delivery', daysAgo: 1 },
];

async function seed() {
  await db.connect();
  await db.expenses().deleteMany({});

  const docs = SAMPLE.map(({ daysAgo: n, ...e }, i) => ({
    id: i + 1,
    ...e,
    currency: 'USD',
    date: daysAgo(n),
    createdAt: new Date().toISOString(),
  }));
  await db.expenses().insertMany(docs);

  // The next new expense gets the next id
  const counters = (await db.connect()).collection('counters');
  await counters.updateOne({ _id: 'expenseId' }, { $set: { seq: docs.length } }, { upsert: true });

  console.log(`Seeded ${docs.length} expenses into ${db.DB_NAME}.`);
}

seed()
  .catch((err) => {
    console.error(`Seeding failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.close());
