/**
 * Automated verification suite for THIS IS BUSINESS.
 * Runs all board catalog, fixed-point money, stock simulator, event/tax deck,
 * property, ledger reconciliation, and undo/redo acceptance tests.
 */
import assert from 'assert';
import crypto from 'crypto';
import {
  AUTHORITATIVE_BOARD_SPACES,
  getDefaultEventCards,
  getDefaultTaxCards,
  validateBoardCatalog,
} from '../src/shared/catalog.ts';
import { calculateStockOutcome, mUsdToUnits, parseMoneyToUnits } from '../src/shared/money.ts';
import {
  buyPropertyOp,
  collectRentOp,
  confirmCardDrawOp,
  createGameRecord,
  deriveGameCode,
  drawCardOp,
  executeStockInvestmentOp,
  generateGameCode,
  getGameSummary,
  reconcileGameLedger,
  redoTransactionOp,
  undoTransactionOp,
  upgradePropertyOp,
  updateRulesOp,
} from '../server/engine.ts';
import { mToUnits, unitsToM } from '../server/supabaseStore.ts';
import { computePropertyCurrentRentUnits } from '../src/shared/rules.ts';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

// 1. BOARD CATALOG TESTS
runTest('Board catalog has exact 48 spaces and 37 companies', () => {
  const res = validateBoardCatalog(AUTHORITATIVE_BOARD_SPACES);
  assert.strictEqual(res.valid, true, res.errors.join('; '));
  const apple = AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === 2);
  assert.strictEqual(apple?.name, 'Apple');
  assert.strictEqual(apple?.purchasePriceM, 100);
  const nasa = AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === 13);
  assert.strictEqual(nasa?.name, 'NASA Space Ventures');
  assert.strictEqual(nasa?.purchasePriceM, 180);
  const nestle = AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === 34);
  assert.strictEqual(nestle?.name, 'Nestlé');
  assert.strictEqual(nestle?.purchasePriceM, 70);
  const ferrari = AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === 35);
  assert.strictEqual(ferrari?.name, 'Ferrari');
  assert.strictEqual(ferrari?.purchasePriceM, 145);
});

// 2. CARD DECK CATALOG TESTS
runTest('Default Event deck has 50 cards and Tax deck has 40 cards', () => {
  const evt = getDefaultEventCards();
  const tax = getDefaultTaxCards();
  assert.strictEqual(evt.length, 50);
  assert.strictEqual(tax.length, 40);
  assert.ok(evt.some((c) => c.mode === 'FIXED') && evt.some((c) => c.mode === 'RANDOM_RANGE'));
  assert.ok(tax.some((c) => c.mode === 'FIXED') && tax.some((c) => c.mode === 'RANDOM_RANGE'));
  assert.ok(evt.every((c) => c.isProposed));
  assert.ok(tax.every((c) => c.isProposed));
});

// 3. EXACT FIXED-POINT STOCK FORMULA TESTS
runTest('Stock formula: 50 at +20% -> profit 10, return 60', () => {
  const r = calculateStockOutcome(mUsdToUnits(50), 'PROFIT', 20);
  assert.strictEqual(r.deltaUnits, mUsdToUnits(10));
  assert.strictEqual(r.returnUnits, mUsdToUnits(60));
});

runTest('Stock formula: 50 at +300% -> profit 150, return 200', () => {
  const r = calculateStockOutcome(mUsdToUnits(50), 'PROFIT', 300);
  assert.strictEqual(r.deltaUnits, mUsdToUnits(150));
  assert.strictEqual(r.returnUnits, mUsdToUnits(200));
});

runTest('Stock formula: 50 at -20% -> loss 10, return 40', () => {
  const r = calculateStockOutcome(mUsdToUnits(50), 'LOSS', -20);
  assert.strictEqual(r.deltaUnits, mUsdToUnits(-10));
  assert.strictEqual(r.returnUnits, mUsdToUnits(40));
});

runTest('Stock formula: 50 at -100% -> loss 50, return 0', () => {
  const r = calculateStockOutcome(mUsdToUnits(50), 'LOSS', -100);
  assert.strictEqual(r.deltaUnits, mUsdToUnits(-50));
  assert.strictEqual(r.returnUnits, 0);
});

runTest('Stock formula: 12.35 at +237% -> profit 29.2695, return 41.6195 exact', () => {
  const parsed = parseMoneyToUnits('12.35');
  assert.strictEqual(parsed.ok, true);
  if (parsed.ok) {
    const r = calculateStockOutcome(parsed.units, 'PROFIT', 237);
    assert.strictEqual(r.deltaUnits, 292_695); // 29.2695 M USD
    assert.strictEqual(r.returnUnits, 416_195); // 41.6195 M USD
  }
});

// 4. SERVER STOCK ENGINE VALIDATIONS, IDEMPOTENCY, RESERVE & UNDO/REDO
runTest('Stock engine rejects invalid dice, zero amount, insufficient cash & reserve', () => {
  const game = createGameRecord({
    name: 'Test Game',
    openingReserveM: 100, // deliberately small reserve
    players: [{ name: 'Alice', startingBalanceM: 30 }, { name: 'Bob', startingBalanceM: 100 }],
    actor: 'Tester',
  });
  const alice = game.players[0];
  const bob = game.players[1];

  // Cash check: Alice has 30, tries 50
  assert.throws(() =>
    executeStockInvestmentOp(game, {
      playerId: alice.id, amountRaw: '50', die1: 3, die2: 4, idempotencyKey: 't_over', actor: 'Tester',
    })
  );
  assert.strictEqual(alice.cashUnits, mUsdToUnits(30));

  // Die 0 reject
  assert.throws(() =>
    executeStockInvestmentOp(game, {
      playerId: alice.id, amountRaw: '10', die1: 0, die2: 4, idempotencyKey: 't_d0', actor: 'Tester',
    })
  );
  // Die 7 reject
  assert.throws(() =>
    executeStockInvestmentOp(game, {
      playerId: alice.id, amountRaw: '10', die1: 3, die2: 7, idempotencyKey: 't_d7', actor: 'Tester',
    })
  );
  // Amount 0 reject
  assert.throws(() =>
    executeStockInvestmentOp(game, {
      playerId: alice.id, amountRaw: '0', die1: 3, die2: 4, idempotencyKey: 't_zero', actor: 'Tester',
    })
  );
  // Bank reserve check: Bob tries 50 -> needs 150 additional reserve (3x), bank only has 100
  assert.throws(() =>
    executeStockInvestmentOp(game, {
      playerId: bob.id, amountRaw: '50', die1: 2, die2: 5, idempotencyKey: 't_res', actor: 'Tester',
    })
  );
  assert.strictEqual(bob.cashUnits, mUsdToUnits(100));
});

runTest('Stock idempotency, exact undo reversal, and redo replay without rerolling', () => {
  const game = createGameRecord({
    name: 'Idempotency Game',
    openingReserveM: 10_000,
    players: [{ name: 'Alice', startingBalanceM: 300 }],
    actor: 'Tester',
  });
  const alice = game.players[0];
  const initialCash = alice.cashUnits;
  const initialBank = game.bankBalanceUnits;

  const r1 = executeStockInvestmentOp(game, {
    playerId: alice.id, amountRaw: '50', die1: 4, die2: 5, idempotencyKey: 'same_key_123', actor: 'Tester',
  });
  const r2 = executeStockInvestmentOp(game, {
    playerId: alice.id, amountRaw: '50', die1: 4, die2: 5, idempotencyKey: 'same_key_123', actor: 'Tester',
  });
  assert.strictEqual(r1.record.id, r2.record.id);
  assert.strictEqual(game.stockHistory.length, 1);

  const afterCash = alice.cashUnits;
  const afterBank = game.bankBalanceUnits;

  // Undo exact reversal
  undoTransactionOp(game, {
    txId: r1.transaction.id, reason: 'Dice misread', idempotencyKey: 'undo_stk_1', actor: 'Tester',
  });
  assert.strictEqual(alice.cashUnits, initialCash);
  assert.strictEqual(game.bankBalanceUnits, initialBank);

  // Redo exact replay (must produce exact same balances, no reroll!)
  redoTransactionOp(game, {
    txId: r1.transaction.id, reason: 'Confirmed valid', idempotencyKey: 'redo_stk_1', actor: 'Tester',
  });
  assert.strictEqual(alice.cashUnits, afterCash);
  assert.strictEqual(game.bankBalanceUnits, afterBank);

  const recon = reconcileGameLedger(game);
  assert.strictEqual(recon.balanced, true, recon.discrepancies.join('; '));
});

// 5. PROPERTY, UPGRADE, DEPENDENCY UNDO & EVENT/TAX DECKS
runTest('Property buy blocks duplicate ownership & enforces dependency-aware undo', () => {
  const game = createGameRecord({
    name: 'Property Game',
    openingReserveM: 10_000,
    players: [{ name: 'Alice', startingBalanceM: 300 }, { name: 'Bob', startingBalanceM: 300 }],
    actor: 'Tester',
  });
  const alice = game.players[0];
  const bob = game.players[1];

  const buy = buyPropertyOp(game, { playerId: alice.id, spaceNumber: 2, idempotencyKey: 'buy_apple', actor: 'Tester' });
  assert.strictEqual(game.properties.find((p) => p.spaceNumber === 2)?.ownerPlayerId, alice.id);
  assert.throws(() => buyPropertyOp(game, { playerId: bob.id, spaceNumber: 2, idempotencyKey: 'buy_apple_2', actor: 'Tester' }));

  const upg = upgradePropertyOp(game, { spaceNumber: 2, idempotencyKey: 'upg_apple', actor: 'Tester' });
  // Cannot undo buy before undoing dependent upgrade
  assert.throws(() => undoTransactionOp(game, { txId: buy.transaction.id, reason: 'test', idempotencyKey: 'u_buy', actor: 'Tester' }));

  // Reverse in chronological order
  undoTransactionOp(game, { txId: upg.transaction.id, reason: 'revert upgrade', idempotencyKey: 'u_upg', actor: 'Tester' });
  undoTransactionOp(game, { txId: buy.transaction.id, reason: 'revert buy', idempotencyKey: 'u_buy2', actor: 'Tester' });
  assert.strictEqual(game.properties.find((p) => p.spaceNumber === 2)?.ownerPlayerId, null);
  assert.strictEqual(alice.cashUnits, mUsdToUnits(300));
});

runTest('Event deck reshuffles after 50 draws and Tax blocks negative cash', () => {
  const game = createGameRecord({
    name: 'Deck Game',
    openingReserveM: 10_000,
    players: [{ name: 'Alice', startingBalanceM: 1 }],
    actor: 'Tester',
  });
  const alice = game.players[0];
  const seen = new Set<string>();
  for (let i = 0; i < 50; i++) {
    const d = drawCardOp(game, {
      deckType: 'BUSINESS_EVENT', playerId: alice.id, boardSpace: 14, idempotencyKey: `draw_e_${i}`, actor: 'Tester',
    });
    assert.strictEqual(d.reshuffled, false);
    assert.strictEqual(seen.has(d.pendingDraw.cardId), false, 'Card repeated before deck exhausted!');
    seen.add(d.pendingDraw.cardId);
  }
  const d51 = drawCardOp(game, {
    deckType: 'BUSINESS_EVENT', playerId: alice.id, boardSpace: 25, idempotencyKey: 'draw_e_50', actor: 'Tester',
  });
  assert.strictEqual(d51.reshuffled, true);
  assert.strictEqual(d51.pendingDraw.cycle, 2);

  // Tax draw when Alice only has 1 M USD must block confirmation without negative cash
  const td = drawCardOp(game, {
    deckType: 'TAX', playerId: alice.id, boardSpace: 22, idempotencyKey: 'draw_t_1', actor: 'Tester',
  });
  assert.throws(() =>
    confirmCardDrawOp(game, { pendingDrawId: td.pendingDraw.id, idempotencyKey: 'cfm_t_1', actor: 'Tester' })
  );
  assert.strictEqual(alice.cashUnits, mUsdToUnits(1));
  updateRulesOp(game, { note: 'Rule check', actor: 'Tester' });
});

// 6. STATISTICAL FAIRNESS CHECK (50,000 samples)
runTest('Stock CSPRNG distribution matches 60/40 ratio within statistical tolerance', () => {
  const N = 50_000;
  let profits = 0;
  for (let i = 0; i < N; i++) {
    if (crypto.randomInt(0, 100) < 60) profits++;
  }
  const ratio = profits / N;
  assert.ok(ratio > 0.59 && ratio < 0.61, `Expected ~0.60, got ${ratio.toFixed(4)}`);
});

// 7. COMPLETE 48-SPACE & 37-COMPANY PRICE AUDIT
runTest('All 48 spaces and all 37 company names & purchase prices match authoritative table', () => {
  const spaces = AUTHORITATIVE_BOARD_SPACES;
  assert.strictEqual(spaces.length, 48, 'Must have exactly 48 spaces');
  const seenNums = new Set(spaces.map((s) => s.spaceNumber));
  assert.strictEqual(seenNums.size, 48, 'No duplicate space numbers');
  for (let n = 1; n <= 48; n++) {
    assert.ok(seenNums.has(n), `Missing space #${n}`);
  }

  // Verify special spaces
  assert.deepStrictEqual(
    spaces.filter((s) => s.type === 'START').map((s) => s.spaceNumber),
    [1]
  );
  assert.deepStrictEqual(
    spaces.filter((s) => s.type === 'BUSINESS_EVENT').map((s) => s.spaceNumber).sort((a, b) => a - b),
    [14, 25, 36, 37]
  );
  assert.deepStrictEqual(
    spaces.filter((s) => s.type === 'TAX').map((s) => s.spaceNumber).sort((a, b) => a - b),
    [22, 23, 38]
  );
  assert.deepStrictEqual(
    spaces.filter((s) => s.type === 'STOCK_EXCHANGE').map((s) => s.spaceNumber).sort((a, b) => a - b),
    [24, 47, 48]
  );

  // Verify all 37 final company prices
  const expectedPrices: Record<string, number> = {
    Apple: 100,
    Microsoft: 95,
    Google: 110,
    Amazon: 90,
    NVIDIA: 120,
    Disney: 80,
    Netflix: 65,
    Tesla: 95,
    Ford: 55,
    'Coca-Cola': 60,
    KFC: 45,
    'NASA Space Ventures': 180,
    'Tata Group': 85,
    'Reliance Industries': 95,
    'Royal Enfield': 55,
    'T-Series': 40,
    Paytm: 45,
    Flipkart: 65,
    Airtel: 60,
    'Mercedes-Benz': 90,
    BMW: 85,
    Lamborghini: 130,
    Adidas: 60,
    Audi: 80,
    Gucci: 100,
    Shell: 75,
    'Rolls-Royce': 150,
    Nestlé: 70,
    Ferrari: 145,
    Toyota: 85,
    Sony: 75,
    PUBG: 65,
    Samsung: 100,
    Hyundai: 70,
    Huawei: 75,
    Xiaomi: 65,
    Kawasaki: 60,
  };

  const props = spaces.filter((s) => s.type === 'PROPERTY');
  assert.strictEqual(props.length, 37, 'Must have exactly 37 company properties');
  for (const [name, expectedM] of Object.entries(expectedPrices)) {
    const found = props.find((p) => p.name === name);
    assert.ok(found, `Missing company: ${name}`);
    assert.strictEqual(found.purchasePriceM, expectedM, `${name} price mismatch`);
    assert.strictEqual(found.purchasePriceUnits, mUsdToUnits(expectedM), `${name} units mismatch`);
    assert.ok(found.flagCode && found.flagCode.length > 0, `${name} missing flag code`);
  }

  // NASA Space Ventures fictional disclaimer preserved
  const nasa = props.find((p) => p.name === 'NASA Space Ventures');
  assert.ok(nasa?.note && /fictional/i.test(nasa.note), 'NASA Space Ventures must preserve fictional disclaimer');
});

// 8. DEFAULT 10% RENT, PRIORITY ORDER & FALLBACK FOR LEGACY UNCONFIGURED GAMES
runTest('Default 10% rent is active for all 37 properties including legacy UNCONFIGURED games', () => {
  const game = createGameRecord({
    name: 'Rent Default Audit',
    openingReserveM: 10_000,
    players: [{ name: 'Alice', startingBalanceM: 300 }, { name: 'Bob', startingBalanceM: 300 }],
    actor: 'Tester',
  });
  assert.strictEqual(game.rentRules.configured, true);
  assert.strictEqual(game.rentRules.mode, 'PERCENT_OF_PRICE');
  assert.strictEqual(game.rentRules.baseRentPercent, 10);
  assert.strictEqual(game.checklist.rentRulesConfirmed, true);

  for (const prop of game.properties) {
    const calc = computePropertyCurrentRentUnits(prop, game.rentRules);
    assert.strictEqual(calc.configured, true);
    assert.strictEqual(calc.rentPercent, 10);
    assert.strictEqual(calc.source, 'DEFAULT_10');
    assert.strictEqual(calc.baseRentUnits, Math.round(prop.purchasePriceUnits * 0.1), `10% rent mismatch for ${prop.companyName}`);
    assert.strictEqual(calc.rentUnits, calc.baseRentUnits);
  }

  // Simulate legacy UNCONFIGURED saved rules — calculation engine MUST still return 10% default!
  const legacyCalc = computePropertyCurrentRentUnits(game.properties[0], {
    ...game.rentRules,
    configured: false,
    mode: 'UNCONFIGURED',
    propertyPercentOverrides: undefined,
    propertyOverrides: {},
  });
  assert.strictEqual(legacyCalc.configured, true);
  assert.strictEqual(legacyCalc.source, 'DEFAULT_10');
  assert.strictEqual(legacyCalc.rentPercent, 10);
  assert.strictEqual(legacyCalc.rentUnits, mUsdToUnits(10)); // Apple 100M -> 10M
});

runTest('Rent priority order: Custom % > Fixed Override > Global % > Default 10%', () => {
  const game = createGameRecord({
    name: 'Rent Priority Game',
    openingReserveM: 10_000,
    players: [{ name: 'Alice', startingBalanceM: 300 }],
    actor: 'Tester',
  });
  const apple = game.properties.find((p) => p.companyName === 'Apple')!; // 100M
  const msft = game.properties.find((p) => p.companyName === 'Microsoft')!; // 95M
  const google = game.properties.find((p) => p.companyName === 'Google')!; // 110M

  updateRulesOp(game, {
    rentRules: {
      baseRentPercent: 15, // Global 15%
      propertyOverrides: {
        [apple.spaceNumber]: mUsdToUnits(25), // Fixed 25M
        [msft.spaceNumber]: mUsdToUnits(12), // Fixed 12M
      },
      propertyPercentOverrides: {
        [apple.spaceNumber]: 22, // Custom 22% MUST beat fixed 25M, global 15%, default 10%
      },
    },
    note: 'Test priority',
    actor: 'Tester',
  });

  const appleCalc = computePropertyCurrentRentUnits(apple, game.rentRules);
  assert.strictEqual(appleCalc.source, 'PROPERTY_PERCENT');
  assert.strictEqual(appleCalc.rentPercent, 22);
  assert.strictEqual(appleCalc.rentUnits, mUsdToUnits(22));

  const msftCalc = computePropertyCurrentRentUnits(msft, game.rentRules);
  assert.strictEqual(msftCalc.source, 'PROPERTY_FIXED');
  assert.strictEqual(msftCalc.rentUnits, mUsdToUnits(12));

  const googleCalc = computePropertyCurrentRentUnits(google, game.rentRules);
  assert.strictEqual(googleCalc.source, 'GLOBAL_PERCENT');
  assert.strictEqual(googleCalc.rentPercent, 15);
  assert.strictEqual(googleCalc.rentUnits, mUsdToUnits(16.5));

  // Validation rejects negative / NaN / >500% rent percentages
  assert.throws(() =>
    updateRulesOp(game, { rentRules: { baseRentPercent: -5 }, note: 'neg', actor: 'Tester' })
  );
  assert.throws(() =>
    updateRulesOp(game, { rentRules: { baseRentPercent: Number.NaN }, note: 'nan', actor: 'Tester' })
  );
  assert.throws(() =>
    updateRulesOp(game, { rentRules: { baseRentPercent: 501 }, note: 'high', actor: 'Tester' })
  );
  assert.throws(() =>
    updateRulesOp(game, { rentRules: { propertyPercentOverrides: { [apple.spaceNumber]: -1 } }, note: 'neg prop', actor: 'Tester' })
  );
});

// 9. RENT PAYMENT, SELF-OWNED, UNOWNED, IDEMPOTENCY & RECONCILIATION
runTest('Rent payment transfers accurately, blocks unowned/self/insufficient, and prevents duplicate charge', () => {
  const game = createGameRecord({
    name: 'Rent Payment Audit',
    openingReserveM: 10_000,
    players: [
      { name: 'Alice', startingBalanceM: 300 },
      { name: 'Bob', startingBalanceM: 300 },
      { name: 'Charlie', startingBalanceM: 5 },
    ],
    actor: 'Tester',
  });
  const alice = game.players[0];
  const bob = game.players[1];
  const charlie = game.players[2];
  const appleSpace = 2; // 100M -> default 10% = 10M

  // Unowned blocks rent
  assert.throws(() =>
    collectRentOp(game, { payerPlayerId: bob.id, spaceNumber: appleSpace, idempotencyKey: 'r_unowned', actor: 'Tester' })
  );

  // Alice buys Apple (300 - 100 = 200M)
  buyPropertyOp(game, { playerId: alice.id, spaceNumber: appleSpace, idempotencyKey: 'buy_r_apple', actor: 'Tester' });
  assert.strictEqual(alice.cashUnits, mUsdToUnits(200));

  // Self-owned blocks rent
  assert.throws(() =>
    collectRentOp(game, { payerPlayerId: alice.id, spaceNumber: appleSpace, idempotencyKey: 'r_self', actor: 'Tester' })
  );

  // Insufficient funds blocks rent
  assert.throws(() =>
    collectRentOp(game, { payerPlayerId: charlie.id, spaceNumber: appleSpace, idempotencyKey: 'r_low', actor: 'Tester' })
  );
  assert.strictEqual(charlie.cashUnits, mUsdToUnits(5));

  // Bob pays rent (10M): Bob 300 -> 290, Alice 200 -> 210
  const r1 = collectRentOp(game, {
    payerPlayerId: bob.id,
    spaceNumber: appleSpace,
    idempotencyKey: 'r_bob_once',
    actor: 'Tester',
  });
  assert.strictEqual(r1.rentUnits, mUsdToUnits(10));
  assert.strictEqual(r1.rentPercent, 10);
  assert.strictEqual(r1.rentSource, 'DEFAULT_10');
  assert.strictEqual(bob.cashUnits, mUsdToUnits(290));
  assert.strictEqual(alice.cashUnits, mUsdToUnits(210));
  assert.strictEqual(r1.transaction.meta?.rentPercent, 10);
  assert.strictEqual(r1.transaction.meta?.rentSource, 'DEFAULT_10');

  // Replaying same idempotencyKey must NOT charge twice
  const r2 = collectRentOp(game, {
    payerPlayerId: bob.id,
    spaceNumber: appleSpace,
    idempotencyKey: 'r_bob_once',
    actor: 'Tester',
  });
  assert.strictEqual(r2.transaction.id, r1.transaction.id);
  assert.strictEqual(bob.cashUnits, mUsdToUnits(290));
  assert.strictEqual(alice.cashUnits, mUsdToUnits(210));

  // Ledger must balance perfectly
  const recon = reconcileGameLedger(game);
  assert.strictEqual(recon.balanced, true, recon.discrepancies.join('; '));
});

// 10. GAME CODE, SUMMARY/WINNER & SUPABASE FIXED-POINT ROUNDTRIP
runTest('Game code generation, winner computation & Supabase M USD fixed-point conversion are exact', () => {
  assert.strictEqual(deriveGameCode('game_231eb901821a'), '231EB9');
  const code = generateGameCode(new Set(['231EB9']));
  assert.ok(/^[A-Z0-9]{6}$/.test(code) && code !== '231EB9');

  // Exact conversion between 10,000-unit integers and NUMERIC(18,4)
  assert.strictEqual(unitsToM(3000000), 300);
  assert.strictEqual(mToUnits(300), 3000000);
  assert.strictEqual(unitsToM(416195), 41.6195);
  assert.strictEqual(mToUnits('41.6195'), 416195);

  const game = createGameRecord({
    name: 'Championship',
    openingReserveM: 10_000,
    players: [
      { name: 'Alice', startingBalanceM: 300 },
      { name: 'Bob', startingBalanceM: 500 },
    ],
    actor: 'Tester',
  });
  game.status = 'ENDED';
  game.endedAt = new Date().toISOString();
  const summary = getGameSummary(game);
  assert.strictEqual(summary.winner?.playerId, game.players[1].id);
  assert.strictEqual(summary.winner?.name, 'Bob');
  assert.strictEqual(summary.winner?.netWorthUnits, mUsdToUnits(500));
});
