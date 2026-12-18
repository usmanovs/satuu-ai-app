// "Which bot am I looking at": the course sales bot or the bot that sells the Satuu AI bot itself.
// The product belongs to a WhatsApp number (wa_numbers.product), so a chat's bot is the product of its number.
import type { Conversation, Product, WaNumber } from './types';

export type BotView = 'all' | Product;

/** The two choices shown on the switch. ('all' exists only internally: it is the view when the switch is hidden.) */
export const BOT_VIEWS: { id: Exclude<BotView, 'all'>; label: string }[] = [
  { id: 'course', label: 'Курс' },
  { id: 'salesbot', label: 'Satuu AI' },
];

// v2: the default moved from the course bot to Satuu AI, so choices saved before that are ignored once.
const STORAGE_KEY = 'botView.v2';

export function isBotView(v: unknown): v is BotView {
  return v === 'all' || v === 'course' || v === 'salesbot';
}

/** The remembered choice. Defaults to Satuu AI when nothing is stored, storage is unavailable, or the value is unknown. */
export function readBotView(): BotView {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'course' ? 'course' : 'salesbot';
  } catch {
    return 'salesbot';
  }
}

export function saveBotView(view: BotView): void {
  try { localStorage.setItem(STORAGE_KEY, view); } catch { /* private mode: the choice just is not remembered */ }
}

/** Product of every number the user can see. A number missing from the map is unknown (for example a manager's). */
function productMap(numbers: WaNumber[]): Map<string, Product> {
  return new Map(numbers.map((n) => [n.id, n.product ?? 'course'] as const));
}

/** The switch only makes sense when the business really has both bots. */
export function hasBothBots(numbers: WaNumber[]): boolean {
  const products = new Set(numbers.filter((n) => !n.workspace || n.workspace === 'satuu').map((n) => n.product ?? 'course'));
  return products.has('course') && products.has('salesbot');
}

/**
 * Chats shown for a view. A chat whose number is unknown to this user is kept in every view,
 * so a chat can never disappear just because its number is not visible.
 */
export function filterByBot(convs: Conversation[], numbers: WaNumber[], view: BotView): Conversation[] {
  if (view === 'all') return convs;
  const products = productMap(numbers);
  return convs.filter((c) => {
    const p = products.get(c.wa_number_id);
    return p === undefined || p === view;
  });
}

/** How many chats each option would show, for the labels on the switch. */
export function countByBot(convs: Conversation[], numbers: WaNumber[]): Record<BotView, number> {
  return {
    all: convs.length,
    course: filterByBot(convs, numbers, 'course').length,
    salesbot: filterByBot(convs, numbers, 'salesbot').length,
  };
}

/** Chats of numbers that belong to another dashboard (Jannat hotel, client bots such as Yrys Wear and Kupuev Academy) never appear in this inbox. */
export function excludeOtherWorkspaces(convs: Conversation[], numbers: WaNumber[]): Conversation[] {
  const hidden = new Set(numbers.filter((n) => n.workspace && n.workspace !== 'satuu').map((n) => n.id));
  return hidden.size === 0 ? convs : convs.filter((c) => !hidden.has(c.wa_number_id));
}

/** Short tags shown in brackets after a number in the list under the switch. Keyed by the phone's digits. */
const NUMBER_TAGS: Record<string, string> = {
  '996555493974': 'main', // Satuu AI
  '996506808826': 'Bermet', // Satuu AI
  '996700264555': 'main', // course
};

export function numberTag(n: WaNumber): string | undefined {
  const digits = (n.display_phone ?? '').replace(/\D/g, '');
  return digits ? NUMBER_TAGS[digits] : undefined;
}

/** Phone numbers a bot answers on, for the list under its option on the switch. */
export function botNumbers(numbers: WaNumber[], product: Product): WaNumber[] {
  return numbers.filter((n) => n.active && (n.product ?? 'course') === product && (!n.workspace || n.workspace === 'satuu'));
}

/** Phone numbers the course bot answers on, for the list under the "Курс" option. */
export function courseNumbers(numbers: WaNumber[]): WaNumber[] {
  return botNumbers(numbers, 'course');
}
