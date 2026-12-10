jest.mock('../../models/Transaction', () => ({ find: jest.fn() }));

const Transaction = require('../../models/Transaction');
const { annotateDuplicates } = require('../../services/dedup.service');

function mockExistingTransactions(docs) {
  const query = {
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(docs),
  };
  Transaction.find.mockReturnValue(query);
}

describe('transaction duplicate detection', () => {
  beforeEach(() => Transaction.find.mockReset());

  test('matches a reference/UTR even when other transaction fields differ', async () => {
    mockExistingTransactions([{
      _id: 'existing-id',
      description: 'Old description',
      amountPaise: 25000,
      type: 'expense',
      category: 'food',
      date: new Date('2026-02-01T00:00:00.000Z'),
      source: 'csv',
      reference: 'UTR1234',
    }]);

    const [result] = await annotateDuplicates('user-id', [{
      date: '2026-03-10',
      calendarDate: '2026-03-10',
      amountPaise: 99900,
      type: 'income',
      description: 'Different fields',
      reference: 'utr 1234',
    }], 'UTC');

    expect(result).toMatchObject({ duplicateStatus: 'exact_match', defaultInclude: false });
    expect(result.duplicateReason).toMatch(/reference\/UTR/);
  });

  test('flags identical date, amount, and description without a reference as potential', async () => {
    mockExistingTransactions([{
      _id: 'existing-id',
      description: ' Coffee  Shop ',
      amountPaise: 4500,
      type: 'expense',
      category: 'food',
      date: new Date('2026-02-01T00:00:00.000Z'),
      source: 'manual',
      reference: 'UTR1234',
    }]);

    const [result] = await annotateDuplicates('user-id', [{
      date: '2026-02-01',
      calendarDate: '2026-02-01',
      amountPaise: 4500,
      type: 'expense',
      description: 'coffee shop',
      reference: '',
    }], 'UTC');

    expect(result).toMatchObject({ duplicateStatus: 'potential_duplicate', defaultInclude: true });
    expect(result.duplicateReason).toMatch(/date, amount, and description/);
  });
});
