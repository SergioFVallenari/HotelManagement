import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingThemeFromConfig, cacheBookingTheme, readCachedBookingTheme } from '../src/lib/bookingTheme.ts';

test('el tema en caché corresponde solamente al alojamiento indicado', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
  const theme = bookingThemeFromConfig({ bookingTheme: { primary: '#19C78E', surface: '#000000', background: '#353535' } });
  cacheBookingTheme('elnomada', theme, storage);
  assert.deepEqual(readCachedBookingTheme('elnomada', storage), theme);
  assert.equal(readCachedBookingTheme('otro-hotel', storage), null);
});

test('ignora temas incompletos o corruptos y fallos del almacenamiento', () => {
  const storage = { getItem: () => '{"primary":"#7650C7"}' };
  assert.equal(readCachedBookingTheme('elnomada', storage), null);
  assert.equal(readCachedBookingTheme('elnomada', { getItem: () => '{' }), null);
  assert.equal(readCachedBookingTheme('elnomada', { getItem: () => { throw new Error('Bloqueado'); } }), null);
  assert.doesNotThrow(() => cacheBookingTheme('elnomada', bookingThemeFromConfig(null), { setItem: () => { throw new Error('Bloqueado'); } }));
});
