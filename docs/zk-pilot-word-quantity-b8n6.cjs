const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync(process.argv[2], 'utf8');
const start = html.indexOf('  const UNIT_WORDS = [');
const end = html.indexOf('  function sayState(e)', start);
assert(start >= 0 && end > start);
const source = html.slice(start, end);
const items = [
  { item_id: 101, item_name: '까르보나라 소스', unit: '팩' },
  { item_id: 102, item_name: '까르보나라 크림', unit: '팩' },
];
const cases = [
  { name: 'bare_five', input: '다섯', quantity: 5 },
  { name: 'bare_four', input: '넷', quantity: 4 },
  { name: 'word_with_unit', input: '세 팩', quantity: 3 },
  { name: 'digit_without_unit', input: '4', quantity: 4 },
  { name: 'affirmation_not_quantity', input: '네', quantity: null },
];

async function tryCase({ input, quantity }) {
  const Z = { mode: 'agent', say: [], row: {}, sayText: '', day: '2026-12-09', pickId: null, pend: null };
  const saves = [];
  const context = vm.createContext({
    Z, norm: value => String(value || '').replace(/\s+/g, ''),
    item: id => items.find(entry => entry.item_id === id),
    list: () => items, unitOf: entry => entry.unit,
    POMO: { words: [] }, _items: items, _isSauce: () => false, _storeEpoch: 1,
    _physicalCountClass: () => 'COUNT',
    $: () => null, rollDay: () => false, orderQ: () => false, paint: () => {},
    save: (id, q) => { saves.push({ id, q }); },
  });
  vm.runInContext(source, context, { timeout: 1000 });
  async function say(value) {
    Z.sayText = value;
    await vm.runInContext('say()', context, { timeout: 1000 });
  }
  await say('까르보');
  assert.deepEqual(Array.from(Z.say[0].cands), [101, 102]);
  await say('까르보나라 크림');
  assert.match(Z.say[0].refused, /까르보나라 크림.*몇/);
  assert.deepEqual(saves, []);
  await say(input);
  const expected = quantity === null ? [] : [{ id: 102, q: quantity }];
  return { saves, expected, verdict: JSON.stringify(saves) === JSON.stringify(expected) ? 'PASS' : 'FAIL' };
}

(async () => {
  for (const entry of cases) {
    const result = await tryCase(entry);
    console.log('B8N6_CASE ' + entry.name + ' ' + result.verdict + ' ' + JSON.stringify(result.saves));
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
