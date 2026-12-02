/** Settings an account manager edits for each client, and the text the bot reads. */

export type Tone = 'friendly' | 'formal' | 'short';
export type Length = 'short' | 'medium';

export interface BotSettings {
  business: { name: string; about: string; address: string; hours: string; contact: string };
  assistant: { name: string; tone: Tone; emoji: boolean; length: Length; languages: string };
  offers: { name: string; price: string; details: string }[];
  faq: { q: string; a: string }[];
  handoff: { triggers: string; contact: string; afterHours: string };
  rules: { always: string; never: string };
  notes: string;
}

export const TONE_LABEL: Record<Tone, string> = {
  friendly: 'Дружелюбный',
  formal: 'Деловой, на «вы»',
  short: 'Коротко и по делу',
};
export const LENGTH_LABEL: Record<Length, string> = {
  short: 'Короткие ответы (1–2 предложения)',
  medium: 'Средние ответы (до 4 предложений)',
};

export function defaultSettings(): BotSettings {
  return {
    business: { name: '', about: '', address: '', hours: '', contact: '' },
    assistant: { name: '', tone: 'friendly', emoji: false, length: 'short', languages: 'Русский и кыргызский' },
    offers: [],
    faq: [],
    handoff: { triggers: '', contact: '', afterHours: '' },
    rules: { always: '', never: '' },
    notes: '',
  };
}

const str = (v: unknown, max = 4000): string => (typeof v === 'string' ? v.slice(0, max) : '');
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

/** Accepts whatever is stored (including an empty object) and returns complete, safe settings. */
export function normalizeSettings(raw: unknown): BotSettings {
  const d = defaultSettings();
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const b = (o.business ?? {}) as Record<string, unknown>;
  const a = (o.assistant ?? {}) as Record<string, unknown>;
  const h = (o.handoff ?? {}) as Record<string, unknown>;
  const r = (o.rules ?? {}) as Record<string, unknown>;
  return {
    business: { name: str(b.name, 200), about: str(b.about), address: str(b.address, 500), hours: str(b.hours, 500), contact: str(b.contact, 500) },
    assistant: {
      name: str(a.name, 100),
      tone: oneOf(a.tone, ['friendly', 'formal', 'short'] as const, d.assistant.tone),
      emoji: a.emoji === true,
      length: oneOf(a.length, ['short', 'medium'] as const, d.assistant.length),
      languages: typeof a.languages === 'string' ? a.languages.slice(0, 300) : d.assistant.languages,
    },
    offers: (Array.isArray(o.offers) ? o.offers : []).slice(0, 100).map((x: any) => ({ name: str(x?.name, 200), price: str(x?.price, 100), details: str(x?.details, 1000) })),
    faq: (Array.isArray(o.faq) ? o.faq : []).slice(0, 200).map((x: any) => ({ q: str(x?.q, 500), a: str(x?.a, 2000) })),
    handoff: { triggers: str(h.triggers), contact: str(h.contact, 500), afterHours: str(h.afterHours, 1000) },
    rules: { always: str(r.always), never: str(r.never) },
    notes: str(o.notes, 8000),
  };
}

/** Drops blank rows so empty lines never reach the bot. */
export function cleanSettings(s: BotSettings): BotSettings {
  return {
    ...s,
    offers: s.offers.filter((x) => x.name.trim() || x.price.trim() || x.details.trim()),
    faq: s.faq.filter((x) => x.q.trim() || x.a.trim()),
  };
}

const lines = (text: string): string[] => text.split('\n').map((l) => l.trim()).filter(Boolean);

/**
 * The text the bot reads. It is stored beside the settings when they are saved, and the bot workflow
 * appends it to its shared rules. Empty fields are left out.
 */
export function renderBotPrompt(input: BotSettings): string {
  const s = cleanSettings(input);
  const out: string[] = [];

  const biz: string[] = [];
  if (s.business.name.trim()) biz.push(`Business name: ${s.business.name.trim()}`);
  if (s.business.about.trim()) biz.push(`About the business: ${s.business.about.trim()}`);
  if (s.business.address.trim()) biz.push(`Address: ${s.business.address.trim()}`);
  if (s.business.hours.trim()) biz.push(`Working hours: ${s.business.hours.trim()}`);
  if (s.business.contact.trim()) biz.push(`Contacts to share with customers: ${s.business.contact.trim()}`);
  if (biz.length) out.push('BUSINESS FACTS', ...biz, '');

  const style: string[] = [];
  if (s.assistant.name.trim()) style.push(`Your name is ${s.assistant.name.trim()}. Always stay honest that you are an AI assistant, never claim to be a human.`);
  style.push(
    s.assistant.tone === 'formal' ? 'Tone: polite and businesslike, address the customer formally.'
      : s.assistant.tone === 'short' ? 'Tone: neutral, brief and to the point.'
      : 'Tone: warm and friendly.',
  );
  style.push(s.assistant.length === 'short' ? 'Keep replies to 1 or 2 sentences unless the customer asks for details.' : 'Keep replies to at most 4 short sentences.');
  style.push(s.assistant.emoji ? 'You may use an occasional emoji.' : 'Do not use emoji.');
  if (s.assistant.languages.trim()) style.push(`Languages: ${s.assistant.languages.trim()}. Answer in the language the customer writes in.`);
  out.push('STYLE', ...style, '');

  if (s.offers.length) {
    out.push('SERVICES AND PRICES (quote only these prices; never invent or change a price)');
    for (const x of s.offers) {
      const head = [x.name.trim(), x.price.trim()].filter(Boolean).join(': ');
      out.push(`- ${head}${x.details.trim() ? `. ${x.details.trim().replace(/\s*\n\s*/g, ' ')}` : ''}`);
    }
    out.push('');
  }

  if (s.faq.length) {
    out.push('QUESTIONS AND APPROVED ANSWERS (use these answers when the customer asks the same thing)');
    for (const x of s.faq) {
      out.push(`Q: ${x.q.trim()}`, `A: ${x.a.trim().replace(/\s*\n\s*/g, ' ')}`);
    }
    out.push('');
  }

  const hand: string[] = [];
  const trig = lines(s.handoff.triggers);
  if (trig.length) { hand.push('Hand the chat to a person when the customer:'); trig.forEach((t) => hand.push(`- ${t}`)); }
  if (s.handoff.contact.trim()) hand.push(`Tell the customer who will contact them: ${s.handoff.contact.trim()}`);
  if (s.handoff.afterHours.trim()) hand.push(`Outside working hours say: ${s.handoff.afterHours.trim()}`);
  if (hand.length) out.push('HANDING OVER TO A PERSON', ...hand, '');

  const always = lines(s.rules.always);
  const never = lines(s.rules.never);
  if (always.length || never.length) {
    out.push('RULES');
    always.forEach((t) => out.push(`- Always: ${t}`));
    never.forEach((t) => out.push(`- Never: ${t}`));
    out.push('');
  }

  if (s.notes.trim()) out.push('ADDITIONAL NOTES', s.notes.trim(), '');

  if (out.length === 0) return '';
  return ['SETTINGS FOR THIS BUSINESS (set by the account manager; where they conflict with the general rules, these win, except honesty about being an AI and the opt-out and privacy rules)', '', ...out].join('\n').trimEnd();
}

/** A short list of what differs between two versions, for the "what changed" hint. */
export function changedSections(a: BotSettings, b: BotSettings): string[] {
  const x = cleanSettings(a); const y = cleanSettings(b);
  const names: [string, unknown, unknown][] = [
    ['О бизнесе', x.business, y.business],
    ['Ассистент', x.assistant, y.assistant],
    ['Услуги и цены', x.offers, y.offers],
    ['Частые вопросы', x.faq, y.faq],
    ['Передача человеку', x.handoff, y.handoff],
    ['Правила', x.rules, y.rules],
    ['Заметки', x.notes, y.notes],
  ];
  return names.filter(([, p, q]) => JSON.stringify(p) !== JSON.stringify(q)).map(([n]) => n);
}
