'use strict';
/* Self-check da API: node api/test.js  (não toca no Firebase) */
const assert = require('node:assert');
const { parseKeys, validate, keyFromHeaders } = require('./server');

/* ── permissões ── */
const keys = parseKeys('ml_live_a:read,create,edit,delete; ml_ro_b:read ; lixo:voar');
assert.deepStrictEqual(keys.get('ml_live_a'), ['read', 'create', 'edit', 'delete']);
assert.deepStrictEqual(keys.get('ml_ro_b'), ['read']);
assert.deepStrictEqual(keys.get('lixo'), [], 'escopo inventado é descartado');
assert.strictEqual(keys.get('nao_existe'), undefined);
assert.strictEqual(parseKeys('').size, 0);

assert.strictEqual(keyFromHeaders({ authorization: 'Bearer ml_live_a' }), 'ml_live_a');
assert.strictEqual(keyFromHeaders({ 'x-api-key': 'ml_ro_b' }), 'ml_ro_b');
assert.strictEqual(keyFromHeaders({}), '');

/* ── criação ── */
const ok = validate({ url: 'https://loja.com/sofa', name: 'Sofá', price: 1999.9, room: 'sala' }, { partial: false });
assert.ok(!ok.error, ok.error);
assert.strictEqual(ok.value.priority, 'Média');
assert.strictEqual(ok.value.purchased, false);
assert.ok(ok.value.createdAt > 0);

const cases = [
  [{ name: 'Sofá', price: 10, room: 'sala' }, /obrigatórios/],
  [{ url: 'ftp://x', name: 'a', price: 1, room: 'sala' }, /url/],
  [{ url: 'https://x.com', name: ' ', price: 1, room: 'sala' }, /name/],
  [{ url: 'https://x.com', name: 'a', price: '10', room: 'sala' }, /price/],
  [{ url: 'https://x.com', name: 'a', price: -1, room: 'sala' }, /price/],
  [{ url: 'https://x.com', name: 'a', price: 1, room: 'garagem' }, /room/],
  [{ url: 'https://x.com', name: 'a', price: 1, room: 'sala', priority: 'Urgente' }, /priority/],
  [{ url: 'https://x.com', name: 'a', price: 1, room: 'sala', admin: true }, /não permitidos/],
];
for (const [body, re] of cases) {
  const r = validate(body, { partial: false });
  assert.match(r.error || '', re, `deveria recusar: ${JSON.stringify(body)}`);
}

/* ── edição ── */
assert.deepStrictEqual(validate({ purchased: true }, { partial: true }).value, { purchased: true });
assert.match(validate({}, { partial: true }).error, /ao menos um campo/);
assert.match(validate({ createdAt: 1 }, { partial: true }).error, /não permitidos/);
assert.strictEqual(validate({ price: 10.999 }, { partial: true }).value.price, 11);
assert.strictEqual(validate({ name: 'x'.repeat(200) }, { partial: true }).value.name.length, 120);

console.log('ok — todos os checks passaram');
