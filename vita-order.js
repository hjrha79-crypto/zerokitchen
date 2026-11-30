'use strict';
// ZeroKitchen → VitaOS: 경기광주점 발주 판단 결과만 보낸다 (읽기 전용). 본체 화면과 다른 파일이고, 글꼴·외부 스크립트·로그인 갱신·저장이 없다.
// 순서: 1) VitaOS 창(127.0.0.1:4173)과 이 질문의 1회용 확인 → 2) 본체 판단 코드와 아래 코드가 글자까지 같은지 → 3) 이 브라우저의 ZeroKitchen 로그인으로 재고 GET 1회 → 4) 결과만 전달.
// 1)이 끝나기 전에는 로그인도 재고도 읽지 않는다. 나갈 수 있는 곳은 이 주소와 재고 읽기 주소뿐이다(CSP).
// ── 본체 index.html에서 그대로 옮긴 부분 (build가 만든다. 손으로 고치지 않는다) ──
const SUPABASE_URL='https://pmdkmiayyZailcnmjhyo.supabase.co';
const SUPABASE_KEY='sb_publishable_bkRZfA2drD_M6dMQjRiriQ_EP3lCqO8';
const _INV_URL = `${SUPABASE_URL}/functions/v1/store-inventory/web`;
const _INV_DENY = ['SIGNED_OUT', 'REAUTH', 'FORBIDDEN', 'USER_CHANGED'];
const TRUSTED_STOCK_CHECK = 'trusted_stock_check';
const TODAY_GATE_STORE = 1, SAUCE_UNIT = '봉지', SAUCE_IDS = [14, 13, 15, 17, 16];
const _todayGateOn = () => Number(SID) === TODAY_GATE_STORE;
const _isSauce = id => _todayGateOn() && SAUCE_IDS.includes(Number(id));
let SID = null, _storeEpoch = 0, _items = [], _itemTrust = new Map();
let _invState = { status: 'none', code: null }, _invOps = [], _invSeq = 0;
function _storeChanged(ep) { return ep !== _storeEpoch; }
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
function _invApply(r) {
  if (r.ok) { _items = r.items; _invOps = r.ops; _invState = { status: 'ok', code: null }; return; }
  _invOps = []; _itemTrust = new Map();
  if (_INV_DENY.includes(r.code)) { _items = []; _invState = { status: 'denied', code: r.code }; }
  else _invState = { status: 'failed', code: r.code };   // 앞서 로그인으로 읽은 목록은 남기되 신뢰·부족 판단은 모두 UNKNOWN
}
function _orderNeedOf(it) {
  const unit = it?.unit || '';
  const num = v => (v === null || v === undefined || v === '') ? null : Number(v);
  const target = num(it?.target_qty), current = num(it?.current_qty);
  const base = { unit, current, target, qty: 0 };
  if (target === null) return { ...base, state: 'NO_TARGET' };
  if (!Number.isFinite(target) || target < 0) return { ...base, state: 'INVALID' };
  if (target === 0) return { ...base, state: 'NO_TARGET' };
  if (current === null) return { ...base, state: 'UNKNOWN' };
  if (!Number.isFinite(current) || current < 0) return { ...base, state: 'INVALID' };
  if (!(target > current)) return { ...base, state: 'SUFFICIENT' };
  // 부동소수 잡음 제거 (5.3 − 3.1 = 2.2). 판정은 위의 정확한 비교가 끝낸 뒤다.
  const exact = Number((target - current).toFixed(10));
  return { ...base, state: 'NEEDED', qty: exact > 0 ? exact : target - current };
}
function _inventoryTrustOf(currentQty, ops) {
  const list = (ops || []).filter(o => o && o.action_type !== 'order'); // 발주 기록은 재고를 바꾸지 않는다
  let anchor = -1;
  for (let i = list.length - 1; i >= 0; i--) if (list[i].action_type === 'stock_check') { anchor = i; break; }
  if (anchor < 0 || list[anchor].input_method !== TRUSTED_STOCK_CHECK) return { trusted: false, reason: 'NO_TRUST_BASIS' };
  const chain = list.slice(anchor);
  if (chain.some(o => o.input_method === 'simulation' || /simulation/i.test(o.raw_text || ''))) return { trusted: false, reason: 'SIMULATION' };
  const n = v => (v === null || v === undefined || v === '') ? null : Number(v);
  for (let k = 1; k < chain.length; k++) {
    const before = n(chain[k].qty_before), prevAfter = n(chain[k - 1].qty_after);
    if (before === null || prevAfter === null || before !== prevAfter) return { trusted: false, reason: 'BROKEN_CONTINUITY' };
  }
  const lastQty = n(chain[chain.length - 1].qty_after), cur = n(currentQty);
  if (lastQty === null || cur === null || lastQty !== cur) return { trusted: false, reason: 'CONFLICT' };
  return { trusted: true, reason: null, lastQty };
}
async function _loadInventoryTrust() {
  const ep = _storeEpoch, sid = SID;
  const next = new Map();
  if (_todayGateOn()) {   // 같은 로그인 경로로 다시 읽은 오늘 기록만
    const ok = await refreshItems();
    if (_storeChanged(ep)) return;
    if (ok) for (const item of _items) {
      const mine = _invOps.filter(o => o.item_id === item.item_id), a = mine.filter(o => o.action_type === 'stock_check' && o.input_method === TRUSTED_STOCK_CHECK).pop();
      if (!a) continue;
      const td = _todayCountOf(item, mine);
      next.set(item.item_id, { ..._inventoryTrustOf(item.current_qty, mine), lastPhysicalCountAt: a.created_at, today: td.ok, todayReason: td.reason });
    }
    if (ok) _itemTrust = next;
    return;
  }
  try {
    const { data: anchors, error } = await db.from('kitchen_operations')
      .select('item_id, created_at').eq('store_id', sid).eq('input_method', TRUSTED_STOCK_CHECK);
    if (error) throw error;
    const since = new Map();
    for (const a of anchors || []) if (!since.has(a.item_id) || a.created_at > since.get(a.item_id)) since.set(a.item_id, a.created_at);
    if (since.size) {
      const from = [...since.values()].sort()[0];
      const { data: ops, error: e2 } = await db.from('kitchen_operations')
        .select('item_id, created_at, operation_id, action_type, qty_before, qty_after, input_method, raw_text, unit' + (_todayGateOn() ? ', writer_action_id' : ''))
        .eq('store_id', sid).in('item_id', [...since.keys()]).gte('created_at', from)
        .order('created_at', { ascending: true }).order('operation_id', { ascending: true });
      if (e2) throw e2;
      for (const [itemId, at] of since) {
        const item = (_items || []).find(i => i.item_id === itemId);
        if (!item) continue;
        const mine = (ops || []).filter(o => o.item_id === itemId && o.created_at >= at), td = _todayCountOf(item, mine);
        next.set(itemId, { ..._inventoryTrustOf(item.current_qty, mine), lastPhysicalCountAt: at, today: td.ok, todayReason: td.reason });
      }
    }
  } catch (e) {
    console.warn('[trust] 신뢰 재고 판정을 읽지 못했습니다 — 모두 확인 필요로 둡니다:', e?.message);
    next.clear();
  }
  if (_storeChanged(ep)) return;   // 이전 매장 판정은 새 매장에 쓰지 않는다
  _itemTrust = next;
}
function _kstDay(x) { const d = new Date(x); return isNaN(d) ? null : new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10); }
function _todayCountOf(it, ops, now = Date.now()) {
  const t = _inventoryTrustOf(it.current_qty, ops);
  if (!t.trusted) return { ok: false, reason: t.reason };
  const list = (ops || []).filter(o => o && o.action_type !== 'order');
  let a = list.length - 1; while (a >= 0 && list[a].action_type !== 'stock_check') a--;
  if (_kstDay(list[a].created_at) !== _kstDay(now)) return { ok: false, reason: 'NOT_COUNTED_TODAY' };
  if (list.slice(a).some(o => String(o.unit || '').trim() !== String(it.unit || '').trim())) return { ok: false, reason: 'UNIT_MISMATCH' };
  if (_isSauce(it.item_id) && String(it.unit || '').trim() !== SAUCE_UNIT) return { ok: false, reason: 'UNIT_NOT_BAG' };
  if (_todayGateOn()) {
    if (list.slice(a).some(o => !o.writer_action_id)) return { ok: false, reason: 'NOT_SIGNED_IN_COUNT' };   // 로그인 없이 남은 기록은 신뢰 계수가 아니다
  }
  return { ok: true, reason: null, at: list[a].created_at };
}
function _admittedNeedOf(it) {
  const n = _orderNeedOf(it);
  if (n.state !== 'NEEDED' && n.state !== 'SUFFICIENT') return n;
  if (_todayGateOn()) {
    const g = _itemTrust.get(it.item_id);
    if (!g || !g.today || g.lastQty !== n.current || _kstDay(g.lastPhysicalCountAt) !== _kstDay(Date.now())) return { ...n, state: 'NEEDS_VERIFICATION', qty: 0, recorded: n.current, reason: g ? (g.todayReason || g.reason || 'NOT_COUNTED_TODAY') : 'NO_TRUST_BASIS' };
  }
  const t = _itemTrust.get(it.item_id);
  if (t && t.trusted && t.lastQty === n.current) return n;
  return { ...n, state: 'NEEDS_VERIFICATION', qty: 0, recorded: n.current, reason: t ? (t.trusted ? 'CONFLICT' : t.reason) : 'NO_TRUST_BASIS' };
}
// ── 본체 부분 끝 ──
const _SAME = { consts: [["SUPABASE_URL","const SUPABASE_URL='https://pmdkmiayyZailcnmjhyo.supabase.co';"],["SUPABASE_KEY","const SUPABASE_KEY='sb_publishable_bkRZfA2drD_M6dMQjRiriQ_EP3lCqO8';"],["_INV_URL","const _INV_URL = `${SUPABASE_URL}/functions/v1/store-inventory/web`;"],["_INV_DENY","const _INV_DENY = ['SIGNED_OUT', 'REAUTH', 'FORBIDDEN', 'USER_CHANGED'];"],["TRUSTED_STOCK_CHECK","const TRUSTED_STOCK_CHECK = 'trusted_stock_check';"],["TODAY_GATE_STORE","const TODAY_GATE_STORE = 1, SAUCE_UNIT = '봉지', SAUCE_IDS = [14, 13, 15, 17, 16];"],["_todayGateOn","const _todayGateOn = () => Number(SID) === TODAY_GATE_STORE;"],["_isSauce","const _isSauce = id => _todayGateOn() && SAUCE_IDS.includes(Number(id));"]], funcs: { _storeChanged, _invRead, _invApply, _orderNeedOf, _inventoryTrustOf, _loadInventoryTrust, _kstDay, _todayCountOf, _admittedNeedOf } };
// 이 브라우저에 저장된 ZeroKitchen 로그인 (본체와 같은 자리). 갱신하지 않는다: 끝났으면 본체에서 다시 로그인한다.
function _session() { try { const s = JSON.parse(localStorage.getItem('zk-writer-auth') || 'null'); return s && typeof s.access_token === 'string' && s.user && typeof s.user.id === 'string' && Number(s.expires_at) * 1000 > Date.now() + 5000 ? s : null; } catch (_) { return null; } }
async function _writerToken() { return _session()?.access_token || null; }
async function _writerUser() { return _session()?.user.id || null; }
let _reads = 0;
async function _fetchT(url, opts) {
  if (++_reads > 1 || url !== new URL(_INV_URL + '?store_id=1').href || opts.method !== 'GET') throw new Error('blocked');
  return fetch(url, { method: 'GET', headers: opts.headers, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
}
async function refreshItems() { const r = await _invRead(SID); _invApply(r); return r.ok; }
// 본체가 바뀌었는데 이 파일이 그대로면 답하지 않는다
async function _sameAsBody() {
  const r = await fetch('/', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000) }); if (!r.ok) return false;
  const lf = s => s.replace(/\r\n/g, '\n'), t = lf(await r.text());
  const one = (a, n) => t.split(a).length === 2 && t.split(n).length === 2;   // 같은 글이 정확히 한 번, 그리고 같은 이름의 다른 정의가 없다
  for (const [n, l] of _SAME.consts) if (!one('\n' + l + '\n', '\nconst ' + n + ' ') && !(one('\n' + l + '\n', '\nconst ' + n + '='))) return false;
  for (const [n, f] of Object.entries(_SAME.funcs)) if (!one(lf(f.toString()), 'function ' + n + '(')) return false;
  return true;
}
(() => {
  const VITA = 'http://127.0.0.1:4173', m = /^#need=([0-9a-f]{32})$/.exec(location.hash), opener = window.opener, box = document.getElementById('m');
  const say = (text, login) => { box.textContent = text + ' '; if (login) { const a = document.createElement('a'); a.href = '/'; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'ZeroKitchen 열기'; box.appendChild(a); } };
  if (!m || !opener || window.top !== window) return say('VitaOS에서 연 화면이 아니에요. 아무것도 읽지 않았습니다.');
  history.replaceState(null, '', location.pathname);   // 새로고침으로 다시 시작하지 않는다
  const nonce = m[1], challenge = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const post = r => opener.postMessage({ nonce, ...r }, VITA);   // 정해진 VitaOS 주소에만 전달된다
  const t = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
  const fail = (reason, text, login) => { post({ type: 'zk-order-need', status: 'FAILED', reason }); say(text, login); };
  let started = false;
  const timer = setTimeout(() => { if (!started) { started = true; window.removeEventListener('message', on); say('VitaOS의 확인을 받지 못했어요. 끝난 질문이면 VitaOS에서 다시 물어봐 주세요. 아무것도 읽지 않았습니다.'); } }, 10000);
  function on(ev) {
    const d = ev.data;
    if (started || ev.origin !== VITA || ev.source !== opener || !d || d.type !== 'vita-go' || d.nonce !== nonce || d.challenge !== challenge) return;
    started = true; clearTimeout(timer); window.removeEventListener('message', on); run().catch(() => fail('READ_FAILED', '발주 판단을 확인하지 못했어요.'));
  }
  window.addEventListener('message', on);
  post({ type: 'zk-ready', challenge });
  async function run() {
    let same = false; try { same = await _sameAsBody(); } catch (_) { return fail('READ_FAILED', 'ZeroKitchen 본체를 확인하지 못했어요.'); }
    if (!same) return fail('BODY_CHANGED', 'ZeroKitchen 본체가 바뀌어 다시 맞춰야 해요.');
    SID = TODAY_GATE_STORE;   // 이 창의 메모리에서만
    await _loadInventoryTrust();
    if (_invState.status !== 'ok') {
      const c = _invState.code;
      return c === 'SIGNED_OUT' || c === 'REAUTH' || c === 'USER_CHANGED' ? fail('LOGIN_REQUIRED', 'ZeroKitchen 로그인이 필요해요. 로그인한 뒤 VitaOS에서 다시 물어봐 주세요.', true)
        : c === 'FORBIDDEN' ? fail('FORBIDDEN', '이 계정에는 경기광주점 재고 권한이 없어요.') : fail(c === 'CLOCK' ? 'CLOCK' : 'READ_FAILED', '재고 기록을 확인하지 못했어요.');
    }
    if (!_items.length) return fail('NO_ITEMS', '품목 기록을 받지 못했어요.');
    const day = _kstDay(Date.now()), need = [], check = []; let enough = 0, noTarget = 0, invalid = 0;
    for (const it of _items) {
      const n = _admittedNeedOf(it), name = t(it.item_name, 80) || '이름 없는 품목', unit = t(n.unit, 20);
      if (n.state === 'NEEDED') need.push({ name, quantity: n.qty, unit, counted_at: t(_itemTrust.get(it.item_id)?.lastPhysicalCountAt, 40) });   // 단위가 비어도 본체와 같은 분류 · 수량
      else if (n.state === 'NEEDS_VERIFICATION') check.push({ name, reason: t(n.reason, 40) });
      else if (n.state === 'UNKNOWN') check.push({ name, reason: 'STOCK_UNKNOWN' });
      else if (n.state === 'SUFFICIENT') enough++; else if (n.state === 'NO_TARGET') noTarget++; else invalid++;
    }
    if (_kstDay(Date.now()) !== day) return fail('CLOCK', '날짜가 바뀌었어요. 다시 물어봐 주세요.');
    post({ type: 'zk-order-need', status: 'OK', store_id: 1, store: '경기광주점', day, judged_at: new Date().toISOString(), need, check, counts: { items: _items.length, enough, no_target: noTarget, invalid } });
    say('발주 판단 결과를 VitaOS에 보냈어요. 이 창은 닫아도 됩니다.'); window.close();
  }
})();
