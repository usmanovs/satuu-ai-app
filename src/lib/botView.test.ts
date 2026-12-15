import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { BOT_VIEWS, botNumbers, numberTag, countByBot, excludeOtherWorkspaces, filterByBot, hasBothBots, isBotView, readBotView, saveBotView } from './botView';
import type { Conversation, WaNumber } from './types';

const num = (id: string, product?: WaNumber['product']): WaNumber => ({
  id, phone_number_id: id, display_phone: null, label: id, owner_user_id: null,
  assistant_name: null, assistant_profile: null, active: true, ...(product ? { product } : {}),
});
const chat = (id: string, wa_number_id: string) => ({ id, wa_number_id }) as Conversation;

const numbers = [num('n-course', 'course'), num('n-old'), num('n-bot', 'salesbot')]; // n-old: row without a product
const chats = [chat('a', 'n-course'), chat('b', 'n-old'), chat('c', 'n-bot'), chat('d', 'n-hidden')];

describe('bot view filter', () => {
  test('all shows everything', () => {
    expect(filterByBot(chats, numbers, 'all').map((c) => c.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  test('course view: course numbers, numbers without a product, and chats on unknown numbers', () => {
    expect(filterByBot(chats, numbers, 'course').map((c) => c.id)).toEqual(['a', 'b', 'd']);
  });
  test('Satuu AI view: only the salesbot number, plus chats on unknown numbers', () => {
    expect(filterByBot(chats, numbers, 'salesbot').map((c) => c.id)).toEqual(['c', 'd']);
  });
  test('a chat is never lost: every chat appears in at least one view', () => {
    for (const c of chats) {
      const seen = (['course', 'salesbot'] as const).some((v) => filterByBot(chats, numbers, v).some((x) => x.id === c.id));
      expect(seen).toBe(true);
    }
  });
  test('counts match the filter', () => {
    expect(countByBot(chats, numbers)).toEqual({ all: 4, course: 3, salesbot: 2 });
  });
});

describe('switch options', () => {
  test('only the two bots are offered (no "all" button)', () => {
    expect(BOT_VIEWS.map((o) => o.id)).toEqual(['course', 'salesbot']);
    expect(BOT_VIEWS.map((o) => o.label)).toEqual(['Курс', 'Satuu AI']);
  });
});

describe('both bots', () => {
  test('needs a course number and a salesbot number', () => {
    expect(hasBothBots(numbers)).toBe(true);
    expect(hasBothBots([num('x', 'course'), num('y')])).toBe(false);
    expect(hasBothBots([num('x', 'salesbot')])).toBe(false);
    expect(hasBothBots([])).toBe(false);
  });
});

describe('remembered choice', () => {
  // the test environment is Node, which has no localStorage: a minimal in-memory stand-in
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  test('defaults to Satuu AI, round-trips, ignores junk', () => {
    expect(readBotView()).toBe('salesbot');
    saveBotView('course');
    expect(readBotView()).toBe('course');
    saveBotView('salesbot');
    expect(readBotView()).toBe('salesbot');
    store.set('botView.v2', 'nonsense');
    expect(readBotView()).toBe('salesbot');
    expect(isBotView('course')).toBe(true);
    expect(isBotView('x')).toBe(false);
  });
  test('a choice saved under the old default is ignored', () => {
    store.set('botView', 'course');
    expect(readBotView()).toBe('salesbot');
  });
  test('works when storage is unavailable', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(readBotView()).toBe('salesbot');
    expect(() => saveBotView('course')).not.toThrow();
  });
});

describe('workspaces', () => {
  const nums = [num('n-bot', 'salesbot'), { ...num('n-hotel', 'salesbot'), workspace: 'jannat' as const }];
  const conv = (id: string, n: string) => ({ id, wa_number_id: n } as never);
  test('chats of the Jannat number never show in this inbox', () => {
    const out = excludeOtherWorkspaces([conv('a', 'n-bot'), conv('b', 'n-hotel')], nums);
    expect(out.map((c: { id: string }) => c.id)).toEqual(['a']);
  });
  test('without a workspace column nothing is hidden', () => {
    expect(excludeOtherWorkspaces([conv('a', 'n-bot')], [num('n-bot', 'salesbot')]).length).toBe(1);
  });
});

describe('numbers under each option', () => {
  test('each bot lists its own numbers; rows without a product count as course', () => {
    expect(botNumbers(numbers, 'course').map((n) => n.id)).toEqual(['n-course', 'n-old']);
    expect(botNumbers(numbers, 'salesbot').map((n) => n.id)).toEqual(['n-bot']);
  });
  test('inactive numbers and numbers of other dashboards are left out', () => {
    const list: WaNumber[] = [num('off', 'salesbot'), { ...num('hotel', 'salesbot'), workspace: 'jannat' } as WaNumber, num('on', 'salesbot')];
    list[0].active = false;
    expect(botNumbers(list, 'salesbot').map((n) => n.id)).toEqual(['on']);
  });
});

describe('number tags', () => {
  const phone = (display_phone: string | null) => ({ ...num('x'), display_phone });
  test('main and Bermet numbers are tagged, others are not', () => {
    expect(numberTag(phone('+996 555 493 974'))).toBe('main');
    expect(numberTag(phone('+996 506 808 826'))).toBe('Bermet');
    expect(numberTag(phone('+996700264555'))).toBe('main');
    expect(numberTag(phone('+996 555 000 000'))).toBeUndefined();
    expect(numberTag(phone(null))).toBeUndefined();
  });
});
