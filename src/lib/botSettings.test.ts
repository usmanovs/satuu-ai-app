import { describe, expect, it } from 'vitest';
import { changedSections, defaultSettings, describeChanges, normalizeSettings, renderBotPrompt } from '@/lib/botSettings';

describe('normalizeSettings', () => {
  it('turns an empty object into complete defaults', () => {
    const s = normalizeSettings({});
    expect(s.offers).toEqual([]);
    expect(s.assistant.tone).toBe('friendly');
  });
  it('drops unknown tone values and non-object input', () => {
    expect(normalizeSettings({ assistant: { tone: 'rude' } }).assistant.tone).toBe('friendly');
    expect(normalizeSettings(null).faq).toEqual([]);
  });
});

describe('renderBotPrompt', () => {
  it('leaves empty fields and blank rows out', () => {
    const s = defaultSettings();
    s.offers = [{ name: '', price: '', details: '' }, { name: 'Standard room', price: '3 500 som', details: 'Breakfast included' }];
    const t = renderBotPrompt(s);
    expect(t).toContain('- Standard room: 3 500 som. Breakfast included');
    expect(t).not.toContain('- : ');
    expect(t).not.toContain('Address:');
  });
  it('keeps the bot honest about being an AI when it has a name', () => {
    const s = defaultSettings();
    s.assistant.name = 'Aida';
    expect(renderBotPrompt(s)).toContain('never claim to be a human');
  });
  it('writes hand-over triggers and rules as lists', () => {
    const s = defaultSettings();
    s.handoff.triggers = 'asks for a discount\nwants a group booking';
    s.rules.never = 'promise a free upgrade';
    const t = renderBotPrompt(s);
    expect(t).toContain('- asks for a discount');
    expect(t).toContain('- wants a group booking');
    expect(t).toContain('- Never: promise a free upgrade');
  });
});

describe('changedSections', () => {
  it('names only the sections that differ', () => {
    const a = defaultSettings(); const b = defaultSettings();
    b.faq = [{ q: 'Parking?', a: 'Free parking.' }];
    expect(changedSections(a, b)).toEqual(['Частые вопросы']);
    expect(changedSections(a, a)).toEqual([]);
  });
});

describe('describeChanges', () => {
  it('says what was added, changed and removed', () => {
    const a = defaultSettings(); const b = defaultSettings();
    a.faq = [{ q: 'Parking?', a: 'No.' }, { q: 'Pets?', a: 'No.' }];
    b.faq = [{ q: 'Parking?', a: 'Yes, free.' }, { q: 'Wi-Fi?', a: 'Yes.' }];
    b.business.hours = '09:00-21:00';
    const lines = describeChanges(a, b);
    expect(lines).toContain('Часы работы: пусто → «09:00-21:00»');
    expect(lines).toContain('Изменено (вопрос): Parking?');
    expect(lines).toContain('Добавлено (вопрос): Wi-Fi?');
    expect(lines).toContain('Удалено (вопрос): Pets?');
  });
  it('returns nothing when the versions are the same', () => {
    expect(describeChanges(defaultSettings(), defaultSettings())).toEqual([]);
  });
});
