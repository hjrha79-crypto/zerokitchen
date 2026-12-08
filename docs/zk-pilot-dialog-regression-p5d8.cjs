const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const [htmlFile, mode] = process.argv.slice(2);
const html = fs.readFileSync(htmlFile, 'utf8');
const start = html.indexOf('  const UNIT_WORDS = [');
const end = html.indexOf('  function sayState(e)', start);
assert(start >= 0 && end > start);
const countSource = html.slice(start, end);
const norm = value => String(value || '').replace(/\s+/g, '').replace(/^합성/, '');
const items = [
  {item_id: 101, item_name: '까르보나라 소스', unit: '팩'},
  {item_id: 102, item_name: '까르보나라 크림', unit: '팩'},
  {item_id: 103, item_name: '알리오 올리오 소스', unit: '팩'},
  {item_id: 104, item_name: '같은 치즈', unit: '팩'},
  {item_id: 105, item_name: '같은 치즈', unit: '팩'},
];

function setup() {
  const Z = {mode: 'agent', say: [], row: {}, sayText: '', day: '2026-12-09', pickId: null, pend: null};
  const saves = [];
  const item = id => items.find(entry => entry.item_id === id);
  const context = vm.createContext({
    Z, norm, item, list: () => items, unitOf: entry => entry.unit,
    POMO: {words: []}, _items: items, _isSauce: () => false, _storeEpoch: 1,
    _physicalCountClass: value => value.includes('주문') ? 'ORDER_INTENT' : 'COUNT',
    $: () => null, rollDay: () => false, orderQ: () => false, paint: () => {},
    save: (id, quantity) => { saves.push({id, quantity}); },
  });
  vm.runInContext(countSource, context, {timeout: 1000});
  return {
    async say(value, pickId = null) {
      Z.sayText = value;
      Z.pickId = pickId;
      await vm.runInContext('say()', context, {timeout: 1000});
      return Z.say[0];
    },
    saves,
  };
}

async function main() {
  const unique = setup();
  assert.match((await unique.say('알리오 올리오 소스')).refused, /몇/);
  assert.deepEqual(unique.saves, []);
  await unique.say('두 팩');
  assert.deepEqual(unique.saves, [{id: 103, quantity: 2}]);

  const numbered = setup();
  assert.deepEqual(Array.from((await numbered.say('까르보 2팩')).cands), [101, 102]);
  assert.deepEqual(numbered.saves, []);
  await numbered.say('까르보나라 크림');
  assert.deepEqual(numbered.saves, [{id: 102, quantity: 2}]);

  const ambiguous = setup();
  const prompt = await ambiguous.say('까르보');
  assert.deepEqual(ambiguous.saves, []);
  if (mode === 'baseline') {
    assert.match(prompt.refused, /한 번에 한 품목, 숫자 하나로/);
    assert.equal(prompt.cands, undefined);
    console.log('BASELINE_REPRODUCED plus 2 existing behavior checks');
    return;
  }
  assert.deepEqual(Array.from(prompt.cands), [101, 102]);
  const invalid = await ambiguous.say('알리오 올리오 소스');
  assert.deepEqual(Array.from(invalid.cands), [101, 102]);
  assert.deepEqual(ambiguous.saves, []);
  const choose = await ambiguous.say('까르보나라 크림');
  assert.match(choose.refused, /까르보나라 크림.*몇/);
  assert.deepEqual(ambiguous.saves, []);
  await ambiguous.say('세 팩');
  assert.deepEqual(ambiguous.saves, [{id: 102, quantity: 3}]);

  const duplicate = setup();
  assert.deepEqual(Array.from((await duplicate.say('같은 치즈')).cands), [104, 105]);
  assert.match((await duplicate.say('같은 치즈', 105)).refused, /같은 치즈.*몇/);
  assert.deepEqual(duplicate.saves, []);
  await duplicate.say('4팩');
  assert.deepEqual(duplicate.saves, [{id: 105, quantity: 4}]);

  const rejected = setup();
  assert.match((await rejected.say('까르보 주문 2팩')).refused, /주문은 여기서 하지/);
  assert.deepEqual(rejected.saves, []);
  console.log('CANDIDATE_PASS: 5 cases; recorded only through the simulated save function');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
