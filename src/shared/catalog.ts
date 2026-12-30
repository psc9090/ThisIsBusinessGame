/**
 * Authoritative THIS IS BUSINESS board, property, and card catalogues.
 * Exact 48 spaces (1..48), 37 company properties, 4 Business Events, 3 Tax, 3 Stock Exchange, 1 Start.
 * Exact 50 Business Event cards (proposed/editable) and 40 Tax/Penalty cards (proposed/editable).
 */
import type { BoardSpaceCatalogItem, CardTemplate } from './types.ts';
import { mUsdToUnits } from './money.ts';

export const AUTHORITATIVE_BOARD_SPACES: BoardSpaceCatalogItem[] = [
  { spaceNumber: 1, type: 'START', name: 'Start' },

  // USA (Spaces 2..13)
  { spaceNumber: 2, type: 'PROPERTY', name: 'Apple', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 100, purchasePriceUnits: mUsdToUnits(100) },
  { spaceNumber: 3, type: 'PROPERTY', name: 'Microsoft', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 95, purchasePriceUnits: mUsdToUnits(95) },
  { spaceNumber: 4, type: 'PROPERTY', name: 'Google', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 110, purchasePriceUnits: mUsdToUnits(110) },
  { spaceNumber: 5, type: 'PROPERTY', name: 'Amazon', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 90, purchasePriceUnits: mUsdToUnits(90) },
  { spaceNumber: 6, type: 'PROPERTY', name: 'NVIDIA', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 120, purchasePriceUnits: mUsdToUnits(120) },
  { spaceNumber: 7, type: 'PROPERTY', name: 'Disney', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 80, purchasePriceUnits: mUsdToUnits(80) },
  { spaceNumber: 8, type: 'PROPERTY', name: 'Netflix', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 65, purchasePriceUnits: mUsdToUnits(65) },
  { spaceNumber: 9, type: 'PROPERTY', name: 'Tesla', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 95, purchasePriceUnits: mUsdToUnits(95) },
  { spaceNumber: 10, type: 'PROPERTY', name: 'Ford', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 55, purchasePriceUnits: mUsdToUnits(55) },
  { spaceNumber: 11, type: 'PROPERTY', name: 'Coca-Cola', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 60, purchasePriceUnits: mUsdToUnits(60) },
  { spaceNumber: 12, type: 'PROPERTY', name: 'KFC', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 45, purchasePriceUnits: mUsdToUnits(45) },
  { spaceNumber: 13, type: 'PROPERTY', name: 'NASA Space Ventures', region: 'USA', country: 'United States', flagCode: 'US', purchasePriceM: 180, purchasePriceUnits: mUsdToUnits(180), note: 'Fictional commercial space-business property; does not represent private ownership of NASA.' },

  // Event
  { spaceNumber: 14, type: 'BUSINESS_EVENT', name: 'Business Event' },

  // India (Spaces 15..21)
  { spaceNumber: 15, type: 'PROPERTY', name: 'Tata Group', region: 'INDIA', country: 'India', flagCode: 'IN', purchasePriceM: 85, purchasePriceUnits: mUsdToUnits(85) },
  { spaceNumber: 16, type: 'PROPERTY', name: 'Reliance Industries', region: 'INDIA', country: 'India', flagCode: 'IN', purchasePriceM: 95, purchasePriceUnits: mUsdToUnits(95) },
  { spaceNumber: 17, type: 'PROPERTY', name: 'Royal Enfield', region: 'INDIA', country: 'India', flagCode: 'IN', purchasePriceM: 55, purchasePriceUnits: mUsdToUnits(55) },
  { spaceNumber: 18, type: 'PROPERTY', name: 'T-Series', region: 'INDIA', country: 'India', flagCode: 'IN', purchasePriceM: 40, purchasePriceUnits: mUsdToUnits(40) },
  { spaceNumber: 19, type: 'PROPERTY', name: 'Paytm', region: 'INDIA', country: 'India', flagCode: 'IN', purchasePriceM: 45, purchasePriceUnits: mUsdToUnits(45) },
  { spaceNumber: 20, type: 'PROPERTY', name: 'Flipkart', region: 'INDIA', country: 'India', flagCode: 'IN', purchasePriceM: 65, purchasePriceUnits: mUsdToUnits(65) },
  { spaceNumber: 21, type: 'PROPERTY', name: 'Airtel', region: 'INDIA', country: 'India', flagCode: 'IN', purchasePriceM: 60, purchasePriceUnits: mUsdToUnits(60) },

  // Tax & Stock & Event
  { spaceNumber: 22, type: 'TAX', name: 'Tax' },
  { spaceNumber: 23, type: 'TAX', name: 'Tax' },
  { spaceNumber: 24, type: 'STOCK_EXCHANGE', name: 'Stock Exchange' },
  { spaceNumber: 25, type: 'BUSINESS_EVENT', name: 'Business Event' },

  // Europe and UK (Spaces 26..35)
  { spaceNumber: 26, type: 'PROPERTY', name: 'Mercedes-Benz', region: 'EUROPE_UK', country: 'Germany', flagCode: 'DE', purchasePriceM: 90, purchasePriceUnits: mUsdToUnits(90) },
  { spaceNumber: 27, type: 'PROPERTY', name: 'BMW', region: 'EUROPE_UK', country: 'Germany', flagCode: 'DE', purchasePriceM: 85, purchasePriceUnits: mUsdToUnits(85) },
  { spaceNumber: 28, type: 'PROPERTY', name: 'Lamborghini', region: 'EUROPE_UK', country: 'Italy', flagCode: 'IT', purchasePriceM: 130, purchasePriceUnits: mUsdToUnits(130) },
  { spaceNumber: 29, type: 'PROPERTY', name: 'Adidas', region: 'EUROPE_UK', country: 'Germany', flagCode: 'DE', purchasePriceM: 60, purchasePriceUnits: mUsdToUnits(60) },
  { spaceNumber: 30, type: 'PROPERTY', name: 'Audi', region: 'EUROPE_UK', country: 'Germany', flagCode: 'DE', purchasePriceM: 80, purchasePriceUnits: mUsdToUnits(80) },
  { spaceNumber: 31, type: 'PROPERTY', name: 'Gucci', region: 'EUROPE_UK', country: 'Italy', flagCode: 'IT', purchasePriceM: 100, purchasePriceUnits: mUsdToUnits(100) },
  { spaceNumber: 32, type: 'PROPERTY', name: 'Shell', region: 'EUROPE_UK', country: 'United Kingdom', flagCode: 'GB', purchasePriceM: 75, purchasePriceUnits: mUsdToUnits(75) },
  { spaceNumber: 33, type: 'PROPERTY', name: 'Rolls-Royce', region: 'EUROPE_UK', country: 'United Kingdom', flagCode: 'GB', purchasePriceM: 150, purchasePriceUnits: mUsdToUnits(150) },
  { spaceNumber: 34, type: 'PROPERTY', name: 'Nestlé', region: 'EUROPE_UK', country: 'Switzerland', flagCode: 'CH', purchasePriceM: 70, purchasePriceUnits: mUsdToUnits(70) },
  { spaceNumber: 35, type: 'PROPERTY', name: 'Ferrari', region: 'EUROPE_UK', country: 'Italy', flagCode: 'IT', purchasePriceM: 145, purchasePriceUnits: mUsdToUnits(145) },

  // Events & Tax
  { spaceNumber: 36, type: 'BUSINESS_EVENT', name: 'Business Event' },
  { spaceNumber: 37, type: 'BUSINESS_EVENT', name: 'Business Event' },
  { spaceNumber: 38, type: 'TAX', name: 'Tax' },

  // Asia excluding India (Spaces 39..46)
  { spaceNumber: 39, type: 'PROPERTY', name: 'Toyota', region: 'ASIA_EX_INDIA', country: 'Japan', flagCode: 'JP', purchasePriceM: 85, purchasePriceUnits: mUsdToUnits(85) },
  { spaceNumber: 40, type: 'PROPERTY', name: 'Sony', region: 'ASIA_EX_INDIA', country: 'Japan', flagCode: 'JP', purchasePriceM: 75, purchasePriceUnits: mUsdToUnits(75) },
  { spaceNumber: 41, type: 'PROPERTY', name: 'PUBG', region: 'ASIA_EX_INDIA', country: 'South Korea', flagCode: 'KR', purchasePriceM: 65, purchasePriceUnits: mUsdToUnits(65) },
  { spaceNumber: 42, type: 'PROPERTY', name: 'Samsung', region: 'ASIA_EX_INDIA', country: 'South Korea', flagCode: 'KR', purchasePriceM: 100, purchasePriceUnits: mUsdToUnits(100) },
  { spaceNumber: 43, type: 'PROPERTY', name: 'Hyundai', region: 'ASIA_EX_INDIA', country: 'South Korea', flagCode: 'KR', purchasePriceM: 70, purchasePriceUnits: mUsdToUnits(70) },
  { spaceNumber: 44, type: 'PROPERTY', name: 'Huawei', region: 'ASIA_EX_INDIA', country: 'China', flagCode: 'CN', purchasePriceM: 75, purchasePriceUnits: mUsdToUnits(75) },
  { spaceNumber: 45, type: 'PROPERTY', name: 'Xiaomi', region: 'ASIA_EX_INDIA', country: 'China', flagCode: 'CN', purchasePriceM: 65, purchasePriceUnits: mUsdToUnits(65) },
  { spaceNumber: 46, type: 'PROPERTY', name: 'Kawasaki', region: 'ASIA_EX_INDIA', country: 'Japan', flagCode: 'JP', purchasePriceM: 60, purchasePriceUnits: mUsdToUnits(60) },

  // Stock Exchanges
  { spaceNumber: 47, type: 'STOCK_EXCHANGE', name: 'Stock Exchange' },
  { spaceNumber: 48, type: 'STOCK_EXCHANGE', name: 'Stock Exchange' },
];

export const REGION_LABELS: Record<string, string> = {
  USA: 'USA',
  INDIA: 'India',
  EUROPE_UK: 'Europe & UK',
  ASIA_EX_INDIA: 'Asia (excl. India)',
};

export const FLAG_EMOJI: Record<string, string> = {
  US: '🇺🇸',
  IN: '🇮🇳',
  DE: '🇩🇪',
  IT: '🇮🇹',
  GB: '🇬🇧',
  CH: '🇨🇭',
  JP: '🇯🇵',
  KR: '🇰🇷',
  CN: '🇨🇳',
};

export const PLAYER_COLORS = [
  '#1D4ED8', // Royal Blue
  '#047857', // Emerald
  '#B45309', // Burnished Gold
  '#B91C1C', // Crimson
  '#6D28D9', // Imperial Violet
  '#0F766E', // Deep Teal
  '#BE123C', // Burgundy
  '#334155', // Executive Slate
];

export const STOCK_FIXED_RULES = {
  referenceBaselineM: 300,
  profitProbabilityPercent: 60,
  lossProbabilityPercent: 40,
  profitMinPercent: 20,
  profitMaxPercent: 300,
  lossMinPercent: 20,
  lossMaxPercent: 100,
  profitOutcomeCount: 281,
  lossOutcomeCount: 81,
  diceCount: 2,
  dieMin: 1,
  dieMax: 6,
  diceAffectOutcome: false,
} as const;

export const PROPOSED_UPGRADE_LEVEL_LABELS: Record<number, string> = {
  0: 'Original Company',
  1: 'Local Expansion',
  2: 'Regional Expansion',
  3: 'National Expansion',
  4: 'International Expansion',
  5: 'Global Empire',
};

export const PROPOSED_UPGRADE_MULTIPLIERS: Record<number, number> = {
  0: 1.0,
  1: 1.5,
  2: 2.0,
  3: 3.0,
  4: 4.0,
  5: 5.0,
};

export function validateBoardCatalog(spaces: BoardSpaceCatalogItem[] = AUTHORITATIVE_BOARD_SPACES): {
  valid: boolean;
  errors: string[];
  counts: Record<string, number>;
} {
  const errors: string[] = [];
  const seen = new Set<number>();
  const counts = { total: spaces.length, START: 0, PROPERTY: 0, BUSINESS_EVENT: 0, TAX: 0, STOCK_EXCHANGE: 0 };

  for (const s of spaces) {
    if (seen.has(s.spaceNumber)) errors.push(`Duplicate space number ${s.spaceNumber}`);
    seen.add(s.spaceNumber);
    counts[s.type] += 1;
  }

  for (let i = 1; i <= 48; i++) {
    if (!seen.has(i)) errors.push(`Missing space number ${i}`);
  }
  if (counts.total !== 48) errors.push(`Expected 48 spaces, got ${counts.total}`);
  if (counts.PROPERTY !== 37) errors.push(`Expected 37 properties, got ${counts.PROPERTY}`);
  if (counts.BUSINESS_EVENT !== 4) errors.push(`Expected 4 business events, got ${counts.BUSINESS_EVENT}`);
  if (counts.TAX !== 3) errors.push(`Expected 3 tax spaces, got ${counts.TAX}`);
  if (counts.STOCK_EXCHANGE !== 3) errors.push(`Expected 3 stock exchange spaces, got ${counts.STOCK_EXCHANGE}`);
  if (counts.START !== 1) errors.push(`Expected 1 start space, got ${counts.START}`);

  const checkSpaces = (type: BoardSpaceCatalogItem['type'], expected: number[]) => {
    const actual = spaces.filter((s) => s.type === type).map((s) => s.spaceNumber).sort((a, b) => a - b);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      errors.push(`${type} spaces mismatch: expected ${expected.join(',')}, got ${actual.join(',')}`);
    }
  };
  checkSpaces('START', [1]);
  checkSpaces('BUSINESS_EVENT', [14, 25, 36, 37]);
  checkSpaces('TAX', [22, 23, 38]);
  checkSpaces('STOCK_EXCHANGE', [24, 47, 48]);

  return { valid: errors.length === 0, errors, counts };
}

export function getDefaultEventCards(): CardTemplate[] {
  const raw: Array<[string, string, 'FIXED' | 'RANDOM_RANGE', number, number?]> = [
    ['Major International Contract', 'A company wins a large international supply contract.', 'FIXED', 40],
    ['Government Business Grant', 'Government support is awarded for business expansion.', 'RANDOM_RANGE', 20, 45],
    ['Record Sales Quarter', 'Sales exceed the company’s quarterly target.', 'FIXED', 30],
    ['Successful Export Deal', 'An export contract brings unexpected revenue.', 'RANDOM_RANGE', 15, 40],
    ['Technology Breakthrough', 'A new product or technology creates a financial opportunity.', 'FIXED', 50],
    ['Brand of the Year Award', 'The business receives a prestigious commercial award.', 'FIXED', 25],
    ['New Corporate Partnership', 'A strategic partner contributes a signing payment.', 'RANDOM_RANGE', 20, 50],
    ['Large Customer Order', 'A major customer places a large order.', 'FIXED', 35],
    ['Successful Product Launch', 'A new product launch performs strongly.', 'RANDOM_RANGE', 15, 45],
    ['Tax Rebate Received', 'A previous eligible payment is refunded as a game reward.', 'FIXED', 20],
    ['Supply Chain Savings', 'Better logistics reduce operating costs.', 'RANDOM_RANGE', 10, 30],
    ['Patent Licensing Income', 'The company receives a licensing payment.', 'FIXED', 30],
    ['International Expansion Bonus', 'Expansion creates an unexpected financial return.', 'RANDOM_RANGE', 25, 60],
    ['Investor Confidence Bonus', 'New investor confidence creates a game bonus.', 'FIXED', 25],
    ['Successful Merger Deal', 'A merger agreement produces a financial benefit.', 'RANDOM_RANGE', 30, 70],
    ['Government Infrastructure Contract', 'The company wins a public infrastructure contract.', 'FIXED', 45],
    ['Online Sales Boom', 'Online demand increases revenue.', 'RANDOM_RANGE', 15, 35],
    ['Premium Brand Deal', 'A luxury brand collaboration pays a bonus.', 'FIXED', 40],
    ['New Factory Efficiency', 'Production efficiency creates savings.', 'RANDOM_RANGE', 20, 40],
    ['Renewable Energy Incentive', 'A sustainability incentive is received.', 'FIXED', 25],
    ['Foreign Market Entry', 'A new market opening produces a bonus.', 'RANDOM_RANGE', 25, 55],
    ['Celebrity Brand Endorsement', 'A major endorsement improves business revenue.', 'FIXED', 30],
    ['Successful Research Project', 'Research creates a valuable commercial result.', 'RANDOM_RANGE', 20, 50],
    ['Logistics Contract', 'A logistics service contract creates income.', 'FIXED', 35],
    ['Competitor Exits Market', 'The company gains customers from a departing competitor.', 'RANDOM_RANGE', 15, 45],
    ['Unexpected Dividend', 'The player receives a business dividend reward.', 'FIXED', 20],
    ['Record-Breaking Production', 'Production exceeds the target.', 'RANDOM_RANGE', 20, 45],
    ['Premium Franchise Deal', 'A franchise agreement creates a signing bonus.', 'FIXED', 40],
    ['Successful Patent Sale', 'Intellectual property is sold for a profit.', 'RANDOM_RANGE', 25, 60],
    ['Major Sports Sponsorship', 'A sponsorship arrangement creates income.', 'FIXED', 30],
    ['Tourism Business Boom', 'A travel or hospitality business receives a demand bonus.', 'RANDOM_RANGE', 15, 40],
    ['Strategic Acquisition Bonus', 'A successful acquisition creates a game reward.', 'FIXED', 50],
    ['New App Goes Viral', 'A digital product receives exceptional attention.', 'RANDOM_RANGE', 10, 35],
    ['Bulk Purchase Agreement', 'A buyer signs a large purchase agreement.', 'FIXED', 35],
    ['International Award', 'The company receives a global recognition bonus.', 'RANDOM_RANGE', 20, 50],
    ['Warehouse Cost Savings', 'Better inventory management creates savings.', 'FIXED', 20],
    ['Exclusive Distribution Rights', 'The company receives a distribution-rights payment.', 'RANDOM_RANGE', 25, 55],
    ['Corporate Training Success', 'Improved productivity creates a reward.', 'FIXED', 15],
    ['Major Infrastructure Upgrade', 'Infrastructure investment creates a game bonus.', 'RANDOM_RANGE', 20, 45],
    ['Strategic Brand Collaboration', 'A brand partnership creates income.', 'FIXED', 30],
    ['New Market Demand', 'Demand rises in a new customer segment.', 'RANDOM_RANGE', 15, 50],
    ['Successful Business Negotiation', 'A negotiation produces favourable terms.', 'FIXED', 25],
    ['Valuable Data Licensing Deal', 'The company licenses valuable data.', 'RANDOM_RANGE', 20, 45],
    ['Emergency Supply Contract', 'A customer pays a premium for urgent supply.', 'FIXED', 40],
    ['Export Incentive', 'An export incentive is received.', 'RANDOM_RANGE', 15, 35],
    ['High-Value Service Renewal', 'A customer renews a large service contract.', 'FIXED', 30],
    ['Successful Cost Reduction', 'A cost-control programme creates savings.', 'RANDOM_RANGE', 10, 30],
    ['Business Excellence Bonus', 'The company receives a major performance bonus.', 'FIXED', 50],
    ['New Technology Licence', 'A technology licence creates revenue.', 'RANDOM_RANGE', 25, 60],
    ['Golden Business Opportunity', 'A rare high-value opportunity creates a reward.', 'RANDOM_RANGE', 30, 80],
  ];

  return raw.map(([title, description, mode, a, b], idx) => ({
    id: `evt-${String(idx + 1).padStart(2, '0')}`,
    cardNumber: idx + 1,
    deckType: 'BUSINESS_EVENT' as const,
    title,
    description,
    mode,
    fixedAmountM: mode === 'FIXED' ? a : undefined,
    minAmountM: mode === 'RANDOM_RANGE' ? a : undefined,
    maxAmountM: mode === 'RANDOM_RANGE' ? b : undefined,
    enabled: true,
    isProposed: true,
    version: 1,
  }));
}

export function getDefaultTaxCards(): CardTemplate[] {
  const raw: Array<[string, string, 'FIXED' | 'RANDOM_RANGE', number, number?]> = [
    ['Corporate Tax Assessment', 'A standard corporate tax assessment is due.', 'FIXED', 30],
    ['Heavy Government Tax', 'An additional government tax is imposed.', 'RANDOM_RANGE', 30, 60],
    ['Regulatory Compliance Fine', 'The business failed a compliance requirement.', 'FIXED', 40],
    ['Property Tax Bill', 'A property-related tax is charged.', 'RANDOM_RANGE', 10, 25],
    ['Environmental Penalty', 'The company receives an environmental penalty.', 'FIXED', 50],
    ['Import Duty Assessment', 'Imported goods attract an additional duty.', 'RANDOM_RANGE', 15, 35],
    ['Late Tax Filing Fine', 'A tax filing deadline was missed.', 'FIXED', 25],
    ['Corporate Audit Adjustment', 'An audit identifies additional tax payable.', 'RANDOM_RANGE', 25, 55],
    ['Labour Compliance Fine', 'A labour regulation penalty is charged.', 'FIXED', 35],
    ['Luxury Business Tax', 'A special business tax is imposed.', 'RANDOM_RANGE', 20, 45],
    ['Export Documentation Penalty', 'Export paperwork was incorrectly filed.', 'FIXED', 30],
    ['Unexpected Government Levy', 'A new levy creates an expense.', 'RANDOM_RANGE', 30, 70],
    ['Safety Regulation Fine', 'A safety requirement was not met.', 'FIXED', 45],
    ['Infrastructure Usage Tax', 'A usage-related government charge is due.', 'RANDOM_RANGE', 15, 40],
    ['Excess Inventory Tax', 'Excess inventory attracts a tax.', 'FIXED', 25],
    ['Competition Authority Fine', 'A competition regulation penalty is charged.', 'RANDOM_RANGE', 35, 75],
    ['Financial Reporting Penalty', 'Financial reporting requirements were missed.', 'FIXED', 40],
    ['Special Corporate Surcharge', 'A special surcharge is imposed.', 'RANDOM_RANGE', 25, 60],
    ['Customs Inspection Duty', 'A customs inspection charge is due.', 'FIXED', 30],
    ['High-Value Property Tax', 'A property tax assessment is charged.', 'RANDOM_RANGE', 20, 50],
    ['Licensing Renewal Penalty', 'A licence renewal was delayed.', 'FIXED', 25],
    ['Data Protection Fine', 'A data compliance penalty is charged.', 'RANDOM_RANGE', 30, 65],
    ['Excess Profit Tax', 'An additional profit-based tax is imposed.', 'FIXED', 50],
    ['Legal Settlement Payment', 'A legal settlement creates a payment.', 'RANDOM_RANGE', 35, 80],
    ['Pollution Control Fine', 'Pollution-control requirements were not met.', 'FIXED', 60],
    ['Emergency Government Surcharge', 'An emergency surcharge is imposed.', 'RANDOM_RANGE', 20, 55],
    ['Unpaid Duty Recovery', 'Previously unpaid duty is recovered.', 'FIXED', 35],
    ['Corporate Documentation Fine', 'Business documents were incomplete.', 'RANDOM_RANGE', 15, 40],
    ['Market Conduct Penalty', 'A market conduct violation is penalised.', 'FIXED', 45],
    ['Special Wealth Assessment', 'A wealth-related assessment is charged.', 'RANDOM_RANGE', 30, 75],
    ['Workplace Safety Penalty', 'A workplace safety violation is penalised.', 'FIXED', 40],
    ['Transport and Logistics Levy', 'A logistics-related levy is charged.', 'RANDOM_RANGE', 15, 45],
    ['Revenue Declaration Fine', 'Revenue was incorrectly declared.', 'FIXED', 55],
    ['Government Inspection Charge', 'An inspection results in a charge.', 'RANDOM_RANGE', 20, 50],
    ['Anti-Monopoly Fine', 'A competition-law penalty is imposed.', 'FIXED', 70],
    ['Special Corporate Tax', 'A special corporate tax is charged.', 'RANDOM_RANGE', 35, 85],
    ['Contract Breach Penalty', 'A business contract was breached.', 'FIXED', 50],
    ['Emergency Compliance Fine', 'An urgent compliance penalty is charged.', 'RANDOM_RANGE', 25, 65],
    ['Major Regulatory Penalty', 'A major regulatory penalty is imposed.', 'FIXED', 90],
    ['Severe Government Assessment', 'A severe government assessment is charged.', 'RANDOM_RANGE', 50, 100],
  ];

  return raw.map(([title, description, mode, a, b], idx) => ({
    id: `tax-${String(idx + 1).padStart(2, '0')}`,
    cardNumber: idx + 1,
    deckType: 'TAX' as const,
    title,
    description,
    mode,
    fixedAmountM: mode === 'FIXED' ? a : undefined,
    minAmountM: mode === 'RANDOM_RANGE' ? a : undefined,
    maxAmountM: mode === 'RANDOM_RANGE' ? b : undefined,
    enabled: true,
    isProposed: true,
    version: 1,
  }));
}
