'use strict';
// ZeroKitchen → VitaOS: 경기광주점 품목 하나의 마지막 실제 계수만 보낸다 (읽기 전용). 글꼴·외부 스크립트·로그인 갱신·저장이 없다.
// 순서: 1) VitaOS 창(127.0.0.1:4173)과 이 질문의 1회용 확인 → 품목명 하나를 받는다  2) 본체 코드와 아래 코드가 글자까지 같은지  3) 이 브라우저의 ZeroKitchen 로그인으로
// 품목 목록 GET 1회 → 등록 이름·확인된 별칭으로 품목 ID 확정 → 그 품목 GET 1회  4) 결과만 전달. 1)이 끝나기 전에는 로그인도 재고도 읽지 않는다.
// ── 본체 index.html에서 그대로 옮긴 부분 (build가 만든다. 손으로 고치지 않는다) ──
const SUPABASE_URL='https://pmdkmiayyZailcnmjhyo.supabase.co';
const SUPABASE_KEY='sb_publishable_bkRZfA2drD_M6dMQjRiriQ_EP3lCqO8';
const _INV_URL = `${SUPABASE_URL}/functions/v1/store-inventory/web`;
const _INV_DENY = ['SIGNED_OUT', 'REAUTH', 'FORBIDDEN', 'USER_CHANGED'];
const TODAY_GATE_STORE = 1, SAUCE_UNIT = '봉지', SAUCE_IDS = [14, 13, 15, 17, 16];
async function _invRead(sid, q = {}) {
  const no = code => ({ ok: false, code });
  const token = await _writerToken(), user = token ? await _writerUser() : null;
  if (!token || !user) return no('SIGNED_OUT');
  const u = new URL(_INV_URL); u.searchParams.set('store_id', String(sid));
  if (q.item_id) u.searchParams.set('item_id', String(q.item_id));
  if (q.action_id) u.searchParams.set('action_id', q.action_id);
  let res, b = null;
  try { res = await _fetchT(u.toString(), { method: 'GET', cache: 'no-store', headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_KEY } }, 15000); b = await res.json(); } catch (e) { return no('UNAVAILABLE'); }
  if ((await _writerUser()) !== user) return no('USER_CHANGED');   // 응답이 오는 사이 다른 사용자가 됐다: 이 응답은 쓰지 않는다
  if (res.status === 401) return no('REAUTH');
  if (res.status === 403) return no('FORBIDDEN');
  if (res.status !== 200 || !b || b.api_version !== 'inv-v1' || b.code !== 'OK' || b.store_id !== Number(sid) || !Array.isArray(b.items) || !Array.isArray(b.ops)
    || b.items.some(i => !i || i.store_id !== Number(sid)) || (q.item_id && b.items.some(i => i.item_id !== q.item_id))) return no('UNAVAILABLE');
  if (b.server_day !== new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)) return no('CLOCK');
  return { ok: true, items: b.items, ops: b.ops, action: b.action || null };
}
// ── 본체 부분 끝 ──
const _SAME = { consts: [["SUPABASE_URL","const SUPABASE_URL='https://pmdkmiayyZailcnmjhyo.supabase.co';"],["SUPABASE_KEY","const SUPABASE_KEY='sb_publishable_bkRZfA2drD_M6dMQjRiriQ_EP3lCqO8';"],["_INV_URL","const _INV_URL = `${SUPABASE_URL}/functions/v1/store-inventory/web`;"],["_INV_DENY","const _INV_DENY = ['SIGNED_OUT', 'REAUTH', 'FORBIDDEN', 'USER_CHANGED'];"],["TODAY_GATE_STORE","const TODAY_GATE_STORE = 1, SAUCE_UNIT = '봉지', SAUCE_IDS = [14, 13, 15, 17, 16];"]], funcs: { _invRead } };
// 확인된 별칭: 대표님 확정 기준 RK-OWNER-BASELINE-20261115 (매장 1 · OWNER_CONFIRMED)의 부르는 이름 → 정식 이름 → 매장 1의 품목 ID.
// ID는 2026-11-30 운영 등록 품목 읽기(GET)로 확인: 13 토마토 소스, 14 까르보나라 소스, 15 칠리소스, 16 토마토 비프 소스, 17 알리오 올리오 소스. 별칭은 그 ID의 등록 이름이 정식 이름일 때만 확정한다.
// store_aliases(자동 학습 · 공개 키로 쓸 수 있음)는 근거로 쓰지 않는다.
const CONFIRMED_ALIAS = [['까르보나라', '까르보나라소스', 14], ['뽀모도로', '토마토소스', 13], ['칠리', '칠리소스', 15], ['알리오', '알리오올리오소스', 17], ['비프', '토마토비프소스', 16]];
function _session() { try { const s = JSON.parse(localStorage.getItem('zk-writer-auth') || 'null'); return s && typeof s.access_token === 'string' && s.user && typeof s.user.id === 'string' && Number(s.expires_at) * 1000 > Date.now() + 5000 ? s : null; } catch (_) { return null; } }
async function _writerToken() { return _session()?.access_token || null; }
async function _writerUser() { return _session()?.user.id || null; }
let _reads = 0, _itemId = null, _raw = null;   // 나갈 수 있는 요청: 목록 1회, 확정된 품목 1회, 이 순서
async function _fetchT(url, opts) {
  const n = ++_reads, want = n === 1 ? '?store_id=1' : n === 2 && Number.isSafeInteger(_itemId) && _itemId > 0 ? '?store_id=1&item_id=' + _itemId : null;
  if (!want || url !== new URL(_INV_URL + want).href || opts.method !== 'GET') throw new Error('blocked');
  _raw = null;
  const r = await fetch(url, { method: 'GET', headers: opts.headers, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
  return { status: r.status, json: async () => (_raw = await r.json()) };   // 본체 검사를 통과한 뒤에만 _raw를 쓴다
}
async function _sameAsBody() {
  const r = await fetch('/', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000) }); if (!r.ok) return false;
  const lf = s => s.replace(/\r\n/g, '\n'), t = lf(await r.text()), one = (a, n) => t.split(a).length === 2 && t.split(n).length === 2;
  for (const [n, l] of _SAME.consts) if (!one('\n' + l + '\n', '\nconst ' + n + ' ') && !(one('\n' + l + '\n', '\nconst ' + n + '='))) return false;
  for (const [n, f] of Object.entries(_SAME.funcs)) if (!one(lf(f.toString()), 'function ' + n + '(')) return false;
  return true;
}
const _key = s => String(s ?? '').normalize('NFC').replace(/\s/g, '').toLowerCase();   // 본체와 같은 비교: 띄어쓰기·대소문자 무시
// 등록 이름 또는 확인된 별칭과 정확히 같을 때만 확정한다. 일부만 같은 것은 후보일 뿐이다.
function resolveItem(items, asked) {
  const a = _key(asked), bare = a.length > 1 && /(은|는|이|가|도)$/.test(a) ? a.slice(0, -1) : a, exact = k => items.filter(i => _key(i.item_name) === k);
  const c = CONFIRMED_ALIAS.find(([x]) => _key(x) === a) || CONFIRMED_ALIAS.find(([x]) => _key(x) === bare);
  if (c) {   // 별칭: 고정한 ID의 등록 이름이 정식 이름이고, 별칭(조사 포함)과 같은 이름의 품목이 따로 없을 때만 확정한다
    const bound = items.filter(i => i.item_id === c[2] && _key(i.item_name) === _key(c[1])), named = items.filter(i => !bound.includes(i) && [a, bare].includes(_key(i.item_name)));
    if (bound.length === 1 && !named.length) return { item: bound[0] };
    if (bound.length || named.length) return { candidates: [...bound, ...named] };
  }
  let hit = a ? exact(a) : [];
  if (!hit.length && bare !== a) hit = exact(bare);   // 조사는 그대로 맞는 이름이 없을 때만 뗀다
  if (hit.length === 1) return { item: hit[0] };
  if (hit.length > 1) return { candidates: hit };
  const part = a.length > 1 ? items.filter(i => _key(i.item_name).includes(a) || (/(은|는|이|가|도)$/.test(a) && a.length > 2 && _key(i.item_name).includes(a.slice(0, -1)))) : [];
  return part.length ? { candidates: part } : {};
}
(() => {
  const VITA = 'http://127.0.0.1:4173', m = /^#item=([0-9a-f]{32})$/.exec(location.hash), opener = window.opener, box = document.getElementById('m');
  const say = (text, login) => { box.textContent = text + ' '; if (login) { const a = document.createElement('a'); a.href = '/'; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'ZeroKitchen 열기'; box.appendChild(a); } };
  if (!m || !opener || window.top !== window) return say('VitaOS에서 연 화면이 아니에요. 아무것도 읽지 않았습니다.');
  history.replaceState(null, '', location.pathname);
  const nonce = m[1], challenge = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const post = r => opener.postMessage({ nonce, ...r }, VITA);
  const t = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n), STORE = { store_id: 1, store: '경기광주점' };
  const send = r => post({ type: 'zk-item-stock', ...r }), fail = (reason, text, login) => { send({ status: 'FAILED', reason }); say(text, login); };
  const done = r => { send(r); say('조회 결과를 VitaOS에 보냈어요. 이 창은 닫아도 됩니다.'); window.close(); };
  let started = false;
  const timer = setTimeout(() => { if (!started) { started = true; window.removeEventListener('message', on); say('VitaOS의 확인을 받지 못했어요. 끝난 질문이면 VitaOS에서 다시 물어봐 주세요. 아무것도 읽지 않았습니다.'); } }, 10000);
  function on(ev) {
    const d = ev.data;
    if (started || ev.origin !== VITA || ev.source !== opener || !d || d.type !== 'vita-item-go' || d.nonce !== nonce || d.challenge !== challenge || typeof d.name !== 'string' || !d.name.trim() || d.name.length > 30) return;
    started = true; clearTimeout(timer); window.removeEventListener('message', on); run(d.name).catch(() => fail('READ_FAILED', '품목을 확인하지 못했어요.'));
  }
  window.addEventListener('message', on);
  post({ type: 'zk-item-ready', challenge });
  const refuse = c => c === 'SIGNED_OUT' || c === 'REAUTH' || c === 'USER_CHANGED' ? fail('LOGIN_REQUIRED', 'ZeroKitchen 로그인이 없거나 만료됐어요. 로그인한 뒤 VitaOS에서 다시 물어봐 주세요.', true)
    : c === 'FORBIDDEN' ? fail('FORBIDDEN', '이 계정에는 경기광주점 재고 권한이 없어요.') : fail(c === 'CLOCK' ? 'CLOCK' : 'READ_FAILED', '재고 기록을 확인하지 못했어요.');
  const brief = i => ({ item_id: i.item_id, name: t(i.item_name, 80) || '이름 없는 품목' });
  async function run(asked) {
    let same = false; try { same = await _sameAsBody(); } catch (_) { return fail('READ_FAILED', 'ZeroKitchen 본체를 확인하지 못했어요.'); }
    if (!same) return fail('BODY_CHANGED', 'ZeroKitchen 본체가 바뀌어 다시 맞춰야 해요.');
    const user = await _writerUser(), list = await _invRead(TODAY_GATE_STORE);
    if (!list.ok) return refuse(list.code);
    if (!list.items.length || list.items.some(i => !Number.isSafeInteger(i.item_id) || i.item_id < 1)) return fail('READ_FAILED', '품목 기록을 받지 못했어요.');   // 빈 목록은 "품목 없음"이 아니다
    const r = resolveItem(list.items, asked);
    if (r.candidates) return done({ status: 'CANDIDATES', ...STORE, candidates: r.candidates.slice(0, 20).map(brief), total: r.candidates.length });
    if (!r.item) return done({ status: 'NO_ITEM', ...STORE });
    _itemId = r.item.item_id;
    const got = await _invRead(TODAY_GATE_STORE, { item_id: _itemId });
    if (!got.ok) return refuse(got.code);
    if ((await _writerUser()) !== user) return refuse('USER_CHANGED');
    const it = got.items[0], b = _raw;
    if (got.items.length !== 1 || it.item_name !== r.item.item_name) return fail('READ_FAILED', '조회하는 사이 품목이 바뀌었어요.');
    if (!b || !Object.hasOwn(b, 'last_count')) return fail('COUNT_UNAVAILABLE', 'ZeroKitchen 서버가 아직 마지막 계수를 알려 주지 않아요.');   // "센 기록 없음"이 아니다
    const c = b.last_count;
    if (c === null) return done({ status: 'NO_COUNT', ...STORE, ...brief(it) });
    const at = typeof c === 'object' && typeof c.counted_at === 'string' ? Date.parse(c.counted_at) : NaN;
    if (c.item_id !== _itemId || typeof c.qty !== 'number' || !Number.isFinite(c.qty) || c.qty < 0 || typeof c.unit !== 'string' || !Number.isSafeInteger(c.later_ops) || c.later_ops < 0 || Number.isNaN(at) || at > Date.now()) return fail('READ_FAILED', '계수 기록을 믿을 수 없어요.');
    const changed = c.later_ops > 0 || it.current_qty !== c.qty || t(it.unit, 20) !== t(c.unit, 20);   // 센 뒤의 기록·현재 값이 다르면 지금 남은 양이라고 하지 않는다
    done({ status: 'OK', ...STORE, ...brief(it), quantity: c.qty, unit: t(c.unit, 20), counted_at: new Date(at).toISOString(), changed_after: changed, read_at: new Date().toISOString() });
  }
})();
