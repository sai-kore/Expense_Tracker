// Small supervised text classifier bootstrapped with synthetic student transactions.
// Treat its output as a suggestion; users must confirm or edit the category.
const TRAINING_EXAMPLES = [
  // Food & Dining
  ['canteen lunch mess thali snacks cafe coffee tea', 'food'],
['swiggy zomato restaurant pizza burger food delivery', 'food'],
['biryani dosa momos rolls shawarma street food chai', 'food'],
['bakery pastry cake ice cream dessert juice shake', 'food'],
['dinner breakfast buffet dhaba cafe mocha cold coffee', 'food'],

// Groceries
['grocery supermarket vegetables milk fruit kirana', 'groceries'],
['blinkit zepto instamart bigbasket dunzo quick commerce', 'groceries'],
['bread eggs butter curd paneer rice atta dal oil', 'groceries'],
['dmart reliance fresh more supermarket ration provisions', 'groceries'],
['maggi biscuits namkeen chips cold drink water bottle', 'groceries'],

// Transport
['uber ola metro bus auto rickshaw train fuel petrol', 'transport'],
['rapido namma yatri indrive bike taxi cab fare', 'transport'],
['irctc railway ticket tatkal sleeper ac train booking', 'transport'],
['redbus abhibus volvo interstate bus pass metro card', 'transport'],
['petrol pump diesel hpcl iocl bpcl fuel refill', 'transport'],

// Housing
['hostel rent pg accommodation housing room', 'housing'],
['flat rent monthly maintenance security deposit brokerage', 'housing'],
['paying guest sharing room hostel mess room rent', 'housing'],
['nobroker nestaway stanza living coliving rent', 'housing'],

// Utilities
['electricity water gas internet recharge bill', 'utilities'],
['jio airtel vi bsnl prepaid postpaid mobile recharge', 'utilities'],
['wifi broadband act fibernet jiofiber airtel xstream', 'utilities'],
['bescom mahavitaran electricity bill power meter unit', 'utilities'],
['lpg cylinder indane hp gas bharat gas water can', 'utilities'],

// Education
['college tuition exam fee books stationery course', 'education'],
['semester fee registration convocation library fine', 'education'],
['xerox photocopy printout spiral binding lamination', 'education'],
['notebook pen calculator lab coat drafter geometry', 'education'],
['udemy coursera edx nptel unacademy test series', 'education'],

// Health
['doctor clinic medicine pharmacy hospital health', 'health'],
['apollo medplus netmeds pharmeasy 1mg tablets syrup', 'health'],
['dental checkup eye test blood test lab diagnosis', 'health'],
['consultation fee prescription ointment bandage fever', 'health'],

// Entertainment
['movie cinema concert game bowling entertainment', 'entertainment'],
['bookmyshow pvr inox cinepolis movie ticket popcorn', 'entertainment'],
['steam playstation xbox valorant bgmi game topup', 'entertainment'],
['clubbing pub lounge gig fest pass entry ticket', 'entertainment'],

// Shopping
['amazon flipkart clothes shoes shopping mall', 'shopping'],
['myntra ajio meesho nykaa fashion tshirt jeans kurta', 'shopping'],
['decathlon sports shoes backpack bag watch sunglasses', 'shopping'],
['croma reliance digital earphones charger cable mouse', 'shopping'],
['bedsheet pillow bucket mug hanger room decor', 'shopping'],

// Personal Care
['shampoo haircut salon skincare toiletries', 'personal care'],
['soap facewash moisturizer sunscreen deodorant perfume', 'personal care'],
['barber parlour waxing threading grooming trim', 'personal care'],
['laundry dry cleaning ironing dhobi wash', 'personal care'],
['toothpaste toothbrush razor sanitary pads tissue', 'personal care'],

// Subscriptions
['netflix spotify youtube premium membership subscription', 'subscriptions'],
['amazon prime hotstar jiocinema sonyliv zee5 plan', 'subscriptions'],
['icloud google one storage chatgpt plus canva pro', 'subscriptions'],
['gym membership cult fit fitness monthly renewal', 'subscriptions'],

// Income
['allowance stipend salary scholarship refund', 'income'],
['pocket money parents dad mom transfer received', 'income'],
['internship stipend freelance payout reimbursement', 'income'],
['cashback reward refund reversed failed txn credit', 'income'],

// Other
['upi transfer payment transaction', 'other'],
['splitwise settle up friend transfer lent borrowed', 'other'],
['atm cash withdrawal bank charges atm fee', 'other'],
['gift donation charity temple contribution', 'other'],
];

// High-precision merchant and transaction terms handle short descriptions
// (for example, a CSV or manual entry containing only "Zomato").
const MERCHANT_HINTS = {
  food: [
    'zomato', 'swiggy', 'dominos', 'mcdonalds', 'starbucks', 'kfc', 'burgerking',
    'pizzahut', 'subway', 'tacobell', 'chaayos', 'chai', 'canteen', 'mess',
    'restaurant', 'lunch', 'dinner', 'breakfast', 'snacks', 'cafe', 'coffee',
    'tea', 'pizza', 'burger', 'biryani', 'dosa', 'momos', 'shawarma', 'thali',
    'bakery', 'dhaba', 'eatclub', 'faasos', 'behrouz', 'ovenstory',
  ],
  groceries: [
    'bigbasket', 'blinkit', 'zepto', 'instamart', 'dunzo', 'dmart', 'jiomart',
    'kirana', 'grocery', 'groceries', 'supermarket', 'vegetables', 'milk',
    'fruit', 'paneer', 'curd', 'bread', 'eggs', 'atta', 'ration', 'countrydelight',
  ],
  transport: [
    'uber', 'ola', 'rapido', 'nammayatri', 'indrive', 'metro', 'irctc',
    'redbus', 'abhibus', 'makemytrip', 'goibibo', 'ixigo', 'cab', 'taxi',
    'bus', 'train', 'fuel', 'petrol', 'diesel', 'auto', 'rickshaw', 'hpcl',
    'iocl', 'bpcl', 'fastag', 'parking', 'toll',
  ],
  housing: [
    'hostel', 'rent', 'pg', 'accommodation', 'nobroker', 'nestaway',
    'stanza', 'coliving', 'flatmate', 'brokerage', 'maintenance',
  ],
  utilities: [
    'airtel', 'jio', 'vodafone', 'vi', 'bsnl', 'actfibernet', 'jiofiber',
    'electricity', 'waterbill', 'recharge', 'internet', 'wifi', 'broadband',
    'bescom', 'mahavitaran', 'lpg', 'indane', 'bharatgas', 'postpaid', 'prepaid',
  ],
  education: [
    'coursera', 'udemy', 'edx', 'nptel', 'unacademy', 'physicswallah',
    'collegefee', 'tuition', 'stationery', 'textbook', 'exam', 'xerox',
    'printout', 'photocopy', 'semester', 'convocation', 'library', 'notebook',
  ],
  health: [
    'doctor', 'medicine', 'pharmacy', 'hospital', 'clinic', 'apollo',
    'medplus', 'netmeds', 'pharmeasy', '1mg', 'tata1mg', 'practo', 'dental',
    'labtest', 'diagnostic', 'prescription', 'tablets',
  ],
  entertainment: [
    'bookmyshow', 'pvr', 'inox', 'cinepolis', 'movie', 'cinema', 'concert',
    'steam', 'playstation', 'xbox', 'valorant', 'bgmi', 'bowling', 'gaming',
    'pub', 'lounge', 'fest',
  ],
  shopping: [
    'amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'decathlon',
    'croma', 'reliancedigital', 'zudio', 'hm', 'zara', 'uniqlo', 'puma',
    'nike', 'adidas', 'shopping', 'clothes', 'shoes', 'backpack',
  ],
  'personal care': [
    'salon', 'haircut', 'barber', 'parlour', 'shampoo', 'skincare',
    'toiletries', 'facewash', 'sunscreen', 'deodorant', 'perfume', 'laundry',
    'dryclean', 'dhobi', 'urbancompany', 'grooming',
  ],
  subscriptions: [
    'netflix', 'spotify', 'youtube', 'primevideo', 'hotstar', 'jiocinema',
    'sonyliv', 'zee5', 'applemusic', 'icloud', 'googleone', 'chatgpt',
    'canva', 'cultfit', 'gym', 'membership', 'subscription',
  ],
  income: [
    'allowance', 'stipend', 'salary', 'scholarship', 'refund', 'cashback',
    'reimbursement', 'pocketmoney', 'payout', 'reversal',
  ],
  other: [
    'splitwise', 'atm', 'withdrawal', 'donation', 'charity',
  ],
};


function tokens(text) {
  return String(text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
}

function train(examples) {
  const categories = new Map();
  const vocabulary = new Set();
  for (const [text, category] of examples) {
    if (!categories.has(category)) categories.set(category, { documents: 0, words: new Map(), totalWords: 0 });
    const model = categories.get(category);
    model.documents += 1;
    for (const token of tokens(text)) {
      vocabulary.add(token);
      model.words.set(token, (model.words.get(token) || 0) + 1);
      model.totalWords += 1;
    }
  }
  return { categories, vocabulary, documentCount: examples.length };
}

const model = train(TRAINING_EXAMPLES);

function suggestCategory(description) {
  const words = tokens(description);
  if (!words.length) return { category: null, confidence: 0, needsReview: true, reason: 'Add a transaction description to get a suggestion.' };
  const matchedHint = Object.entries(MERCHANT_HINTS)
  .find(([, hints]) => words.some((word) => hints.includes(word)));
  if (matchedHint) {
    const [category, hints] = matchedHint;
    const matchedWord = words.find((word) => hints.includes(word));
    return {
      category,
      confidence: 0.95,
      needsReview: true,
      model: 'merchant_hint_plus_naive_bayes',
      trainingData: 'synthetic_student_examples',
      reason: `Suggested ${category} because the description contains the recognized term "${matchedWord}". Please confirm or edit.`,
    };
  }
  const scored = [];
  for (const [category, stats] of model.categories) {
    let score = Math.log(stats.documents / model.documentCount);
    for (const word of words) {
      score += Math.log(((stats.words.get(word) || 0) + 1) / (stats.totalWords + model.vocabulary.size));
    }
    scored.push({ category, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const maxScore = scored[0].score;
  const probabilities = scored.map(({ score }) => Math.exp(score - maxScore));
  const confidence = probabilities[0] / probabilities.reduce((sum, value) => sum + value, 0);
  const accepted = confidence >= 0.38;
  return {
    category: accepted ? scored[0].category : null,
    confidence: Number(confidence.toFixed(3)),
    needsReview: true,
    model: 'multinomial_naive_bayes',
    trainingData: 'synthetic_student_examples',
    reason: accepted
    ? `Prototype suggestion from a Naive Bayes text model trained on synthetic student examples (${Math.round(confidence * 100)}% model score). Please confirm.`
    : 'The description is ambiguous. Choose a category yourself.',
  };
}

module.exports = { suggestCategory };
