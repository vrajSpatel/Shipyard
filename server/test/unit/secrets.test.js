import { expect, test } from 'vitest';
import { decrypt, encrypt } from '../../src/secrets.js';

const key = 'ab'.repeat(32);

test('decrypts what it encrypted', () => {
  expect(decrypt(encrypt('pässword', key), key)).toBe('pässword');
});

test('never produces the same output twice', () => {
  expect(encrypt('a', key)).not.toBe(encrypt('a', key));
});

test('refuses the wrong key', () => {
  expect(() => decrypt(encrypt('a', key), 'cd'.repeat(32))).toThrow();
});
