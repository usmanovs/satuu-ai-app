import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ChatPanel } from './ChatPanel';

function chat(hours: number, state = 'human_handling', connected = true, id = 'ig:12345') {
  const now = Date.now();
  const props = {
    now, members: [], messages: [], role: 'manager', templateTopic: 'course',
    integration: { send_configured: connected, template_configured: true },
    conv: { state, contacts: { wa_id: id }, lead_score: null,
      last_inbound_at: new Date(now - hours * 3600000).toISOString() },
  } as unknown as ComponentProps<typeof ChatPanel>;
  return renderToStaticMarkup(createElement(ChatPanel, props));
}

it('enables Instagram text replies during manager takeover', () => {
  const html = chat(1);
  expect(html).toContain('Ответить в Instagram');
  expect(html).not.toMatch(/<textarea[^>]* disabled=/);
  expect(html).toContain('Вернуть AI');
});
it('requires takeover and a connected sender', () => {
  for (const html of [chat(1, 'ai_active'), chat(1, 'human_handling', false)])
    expect(html).toMatch(/<textarea[^>]* disabled=/);
});
it('closes Instagram at 24 hours and keeps templates exclusive to WhatsApp', () => {
  expect(chat(24)).toMatch(/<textarea[^>]* disabled=/);
  expect(chat(24)).toContain('дождитесь нового сообщения');
  expect(chat(24)).not.toContain('Отправить напоминание');
  expect(chat(25, 'human_handling', true, '12345')).toContain('Отправить напоминание');
});
