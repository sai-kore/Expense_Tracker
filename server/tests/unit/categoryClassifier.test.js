const { suggestCategory } = require('../../services/categoryClassifier.service');

const LABELLED_DESCRIPTIONS = [
  ['zomato dinner order', 'food'], ['campus canteen lunch', 'food'], ['biryani takeaway', 'food'],
  ['pizza hut meal', 'food'], ['coffee shop latte', 'food'],
  ['weekly grocery vegetables and milk', 'groceries'], ['blinkit household order', 'groceries'],
  ['Swiggy Instamart groceries', 'groceries'], ['fresh fruit supermarket', 'groceries'],
  ['kirana store rice and atta', 'groceries'],
  ['uber ride to college', 'transport'], ['metro card recharge', 'transport'],
  ['petrol scooter refill', 'transport'],
  ['Hostel mess fee', 'housing'], ['monthly hostel rent', 'housing'], ['pg room deposit', 'housing'],
  ['electricity bill payment', 'utilities'], ['airtel mobile recharge', 'utilities'],
  ['wifi broadband bill', 'utilities'],
  ['college tuition fee', 'education'], ['semester exam registration', 'education'],
  ['stationery notebook and pens', 'education'],
  ['pharmacy prescription medicines', 'health'], ['doctor clinic visit', 'health'],
  ['dental checkup appointment', 'health'],
  ['bookmyshow movie ticket', 'entertainment'], ['steam game purchase', 'entertainment'],
  ['concert entry ticket', 'entertainment'],
  ['amazon headphones purchase', 'shopping'], ['myntra jeans order', 'shopping'],
  ['sports shoes shopping', 'shopping'],
  ['salon haircut', 'personal care'], ['laundry dry cleaning', 'personal care'],
  ['skincare sunscreen moisturizer', 'personal care'],
  ['netflix monthly subscription', 'subscriptions'], ['spotify premium renewal', 'subscriptions'],
  ['icloud storage plan', 'subscriptions'],
  ['student stipend received', 'income'], ['scholarship credit received', 'income'],
  ['bank atm cash withdrawal', 'other'],
];

describe('category classifier', () => {
  test('classifies a labelled description set with at least 90% accuracy', () => {
    const correct = LABELLED_DESCRIPTIONS.filter(([description, expected]) => suggestCategory(description).category === expected).length;
    expect(LABELLED_DESCRIPTIONS).toHaveLength(40);
    expect(correct / LABELLED_DESCRIPTIONS.length).toBeGreaterThanOrEqual(0.9);
  });

  test.each([
    ['Hostel mess fee', 'housing'],
    ['Swiggy Instamart groceries', 'groceries'],
  ])('handles compound merchant regression: %s', (description, expected) => {
    expect(suggestCategory(description)).toMatchObject({ category: expected, confidence: 0.9 });
  });

  test('reports reduced confidence when multiple categories match', () => {
    expect(suggestCategory('zomato supermarket order').confidence).toBe(0.6);
  });
});
