import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DICTS, LANGS, pickSystemLang, translate } from './core.ts';

/** Every leaf path of a dictionary, e.g. "login.signIn" or "errors.code_invalid.one". */
function leaves(o: unknown, prefix = ''): string[] {
  if (typeof o === 'string') return [prefix];
  return Object.entries(o as object).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

test('every language has exactly the same keys and no empty texts', () => {
  const ref = leaves(DICTS.it).sort();
  for (const l of LANGS) {
    assert.deepEqual(leaves(DICTS[l]).sort(), ref, `keys of ${l}`);
    for (const k of ref) {
      const v = k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], DICTS[l]);
      assert.ok(typeof v === 'string' && v.trim().length > 0, `${l}: ${k} is empty`);
    }
  }
});

test('every language uses the same placeholders as Italian', () => {
  const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const k of leaves(DICTS.it)) {
    const get = (d: unknown) => k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], d) as string;
    for (const l of LANGS) assert.equal(ph(get(DICTS[l])), ph(get(DICTS.it)), `${l}: ${k}`);
  }
});

test('placeholders and plurals', () => {
  assert.equal(translate(DICTS.it, 'home.hello', { name: 'Marta' }), 'Ciao Marta');
  assert.equal(translate(DICTS.en, 'errors.code_invalid', { count: 1 }), 'Wrong code. 1 attempt left.');
  assert.equal(translate(DICTS.en, 'errors.code_invalid', { count: 3 }), 'Wrong code. 3 attempts left.');
  assert.equal(translate(DICTS.it, 'waiting.distance', { count: 1, me: '14C', name: 'Luca', friend: '15C' }), 'Tu in 14C, Luca in 15C: 1 fila di distanza');
  assert.equal(translate(DICTS.it, 'home.hello'), 'Ciao {name}', 'a missing parameter stays visible');
});

test('system language: first supported one in preference order, English otherwise', () => {
  assert.equal(pickSystemLang([{ languageCode: 'it' }]), 'it');
  assert.equal(pickSystemLang([{ languageCode: 'de' }, { languageCode: 'it' }, { languageCode: 'en' }]), 'it');
  assert.equal(pickSystemLang([{ languageCode: 'ja' }]), 'en');
  assert.equal(pickSystemLang([{ languageCode: null }]), 'en');
});
