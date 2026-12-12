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
// Additional phrase-level examples keep the prototype corpus varied across categories.
['idli vada poha paratha campus meal', 'food'],
['noodles fried rice thali takeaway', 'food'],
['food court sandwich wrap roll', 'food'],
['shawarma plate kebab grilled chicken', 'food'],
['juice corner lassi falooda', 'food'],
['weekly groceries vegetables spinach tomato', 'groceries'],
['grocery delivery milk curd eggs', 'groceries'],
['supermarket household staples rice dal', 'groceries'],
['fresh fruits apples bananas oranges', 'groceries'],
['instamart household groceries detergent', 'groceries'],
['metro card top up local commute', 'transport'],
['auto ride campus station', 'transport'],
['petrol scooter refuel', 'transport'],
['bus ticket city pass', 'transport'],
['train platform ticket', 'transport'],
['hostel accommodation monthly fee', 'housing'],
['pg room deposit', 'housing'],
['shared apartment room rent', 'housing'],
['dormitory bed charge', 'housing'],

['electricity meter payment', 'utilities'],
['mobile data plan recharge', 'utilities'],
['water supply charge', 'utilities'],
['gas refill cylinder', 'utilities'],
['broadband monthly bill', 'utilities'],
['university semester tuition payment', 'education'],
['textbook purchase academic', 'education'],
['lab practical materials', 'education'],
['campus printing photocopy', 'education'],
['online certification course fee', 'education'],
['pharmacy prescription medicines', 'health'],
['doctor appointment consultation', 'health'],
['blood test diagnostic lab', 'health'],
['dental clinic cleaning', 'health'],
['fever tablets medical shop', 'health'],
['cinema weekend show tickets', 'entertainment'],
['music gig event entry', 'entertainment'],
['video game purchase', 'entertainment'],
['bowling alley arcade', 'entertainment'],
['comedy show ticket', 'entertainment'],
['clothing store jeans purchase', 'shopping'],
['online marketplace headphones', 'shopping'],
['sports store running shoes', 'shopping'],
['phone accessories charger', 'shopping'],
['room decor shopping', 'shopping'],
['hair salon haircut trim', 'personal care'],
['laundry service wash fold', 'personal care'],
['face cream skincare lotion', 'personal care'],
['toothbrush toothpaste soap', 'personal care'],
['barber beard grooming', 'personal care'],
['music streaming monthly plan', 'subscriptions'],
['video streaming annual renewal', 'subscriptions'],
['cloud storage renewal fee', 'subscriptions'],
['design app pro subscription', 'subscriptions'],
['online fitness membership renewal', 'subscriptions'],
['monthly student allowance received', 'income'],
['college scholarship credit', 'income'],
['intern salary deposit', 'income'],
['freelance project payment received', 'income'],
['returned purchase refund credit', 'income'],
['friend shared expense settlement', 'other'],
['charitable contribution payment', 'other'],
['cash machine withdrawal', 'other'],
['bank service fee', 'other'],
['upi transfer to roommate', 'other'],
// Additional balanced, transaction-style examples widen phrasing beyond merchant names.
['samosa and masala chai', 'food'], ['campus snack counter', 'food'], ['idli podi breakfast', 'food'],
['tomato onion potato basket', 'groceries'], ['curd and fresh produce', 'groceries'], ['weekly household pantry restock', 'groceries'],
['rickshaw ride to class', 'transport'], ['monthly city bus pass', 'transport'], ['scooter fuel refill', 'transport'],
['dormitory room charge', 'housing'], ['flat maintenance contribution', 'housing'], ['student accommodation deposit', 'housing'],
['power meter charge', 'utilities'], ['home broadband renewal', 'utilities'], ['cooking gas cylinder refill', 'utilities'],
['lab manual and practical kit', 'education'], ['course enrollment and exam registration', 'education'], ['assignment print and binding', 'education'],
['chemist prescription tablets', 'health'], ['clinic consultation and checkup', 'health'], ['diagnostic pathology test', 'health'],
['campus theatre show ticket', 'entertainment'], ['arcade game credits', 'entertainment'], ['live music event pass', 'entertainment'],
['wireless headphones online', 'shopping'], ['tshirt and backpack purchase', 'shopping'], ['phone case accessories', 'shopping'],
['barber beard trim', 'personal care'], ['laundry wash and fold', 'personal care'], ['sunscreen lotion toiletries', 'personal care'],
['music app monthly renewal', 'subscriptions'], ['cloud backup storage plan', 'subscriptions'], ['video streaming service renewal', 'subscriptions'],
['monthly allowance deposited', 'income'], ['scholarship installment received', 'income'], ['freelance payment credited', 'income'],
['roommate expense settlement', 'other'], ['atm cash withdrawal', 'other'], ['charity donation', 'other'],
// Complete a balanced synthetic starter set: 13 examples per category.
['room lease deposit accommodation', 'housing'], ['shared dormitory residence fees', 'housing'],
['eye clinic vision screening', 'health'],
['museum exhibit admission', 'entertainment'],
['password manager yearly membership', 'subscriptions'],
['education grant installment received', 'income'],
['shared group transfer settlement', 'other'],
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

// Resolve known compound merchants before scoring individual words. For example,
// Swiggy is usually food, but Swiggy Instamart is a grocery purchase.
const COMPOUND_HINTS = [
  ['swiggy instamart', 'groceries'], ['hostel mess', 'housing'], ['metro card recharge', 'transport'],
   ['quick commerce', 'groceries'],
  ['food delivery', 'food'], ['mobile recharge', 'utilities'],
  ['electricity bill', 'utilities'], ['college tuition', 'education'],
  ['medical store', 'health'], ['movie ticket', 'entertainment'],
  ['online shopping', 'shopping'], ['monthly rent', 'housing'],
];


function tokens(text) {
  return String(text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
}

const MODEL_STOP_WORDS = new Set(['the','and','for','from','with','via','paid','payment','transaction','transfer','spend','spent','expense','expenses','order','purchase','upi','card','debit','credit','online','monthly','annual','fee','fees','bill','bills','amount','txn','ref','reference']);
function train(examples) {
  const categories = new Map();
  const vocabulary = new Set();
  for (const [text, category] of examples) {
    if (!categories.has(category)) categories.set(category, { documents: 0, words: new Map(), totalWords: 0 });
    const model = categories.get(category);
    model.documents += 1;
    for (const token of tokens(text).filter((value) => !MODEL_STOP_WORDS.has(value))) {
      vocabulary.add(token);
      model.words.set(token, (model.words.get(token) || 0) + 1);
      model.totalWords += 1;
    }
  }
  return { categories, vocabulary, documentCount: examples.length };
}

const model = train(TRAINING_EXAMPLES);

function naiveBayes(description) {
  const words = tokens(description).filter((value) => !MODEL_STOP_WORDS.has(value) && model.vocabulary.has(value));
  if (!words.length) return { category: null, confidence: 0 };
  const scored = [];
  for (const [category, stats] of model.categories) {
    // Use a balanced prior because the synthetic corpus is not a reliable measure of real category frequency.
    let score = -Math.log(model.categories.size);
    for (const word of words) {
      score += Math.log(((stats.words.get(word) || 0) + 1) / (stats.totalWords + model.vocabulary.size));
    }
    scored.push({ category, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const maxScore = scored[0].score;
  const probabilities = scored.map(({ score }) => Math.exp(score - maxScore));
  const confidence = probabilities[0] / probabilities.reduce((sum, value) => sum + value, 0);
  return { category: scored[0].category, confidence };
}

function suggestCategory(description) {
  const normalized = String(description || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const words = tokens(description);
  if (!words.length) return { category: null, confidence: 0, needsReview: true, reason: 'Add a transaction description to get a suggestion.' };
  const compound = COMPOUND_HINTS.find(([phrase]) => ` ${normalized} `.includes(` ${phrase} `));
  if (compound) {
    const [phrase, category] = compound;
    return { category, confidence: 0.9, needsReview: true, model: 'merchant_hint_scoring', trainingData: 'synthetic_student_examples', reason: `Suggested ${category} from the merchant phrase "${phrase}". Please confirm or edit.` };
  }

  // Count distinct matching hints per category instead of taking whichever
  // category happened to appear first in the source file.
  const hitCounts = new Map();
  for (const [category, hints] of Object.entries(MERCHANT_HINTS)) {
    const hits = new Set(hints.filter((hint) => words.includes(hint)));
    if (hits.size) hitCounts.set(category, hits.size);
  }
  if (hitCounts.size) {
    const maxHits = Math.max(...hitCounts.values());
    const leaders = [...hitCounts].filter(([, hits]) => hits === maxHits).map(([category]) => category);
    const bayes = naiveBayes(description);
    const category = leaders.includes(bayes.category) ? bayes.category : leaders[0];
    const matchedCategories = hitCounts.size;
    const confidence = matchedCategories === 1 ? 0.9 : 0.6;
    return {
      category, confidence, needsReview: true, model: 'merchant_hint_scoring',
      trainingData: 'synthetic_student_examples',
      reason: matchedCategories === 1
        ? `Suggested ${category} because the description matches category terms.`
        : `Several categories matched. Suggested ${category} using category hit counts and Naive Bayes to break ties. Please confirm or edit.`,
    };
  }

  const { category: predictedCategory, confidence } = naiveBayes(description);
  const accepted = confidence >= 0.38;
  return {
    category: accepted ? predictedCategory : null,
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
