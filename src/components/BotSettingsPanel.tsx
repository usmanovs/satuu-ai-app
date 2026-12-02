import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, Copy, History, Loader2, MessageSquare, Plus, RotateCcw, Send, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { supabase } from '@/lib/supabase';
import {
  cleanSettings, composeContacts, CONTACT_FIELDS, defaultSettings, describeChanges, LENGTH_LABEL, normalizeSettings, parseContacts, renderBotPrompt, TONE_LABEL,
  type BotSettings, type Length, type Tone,
} from '@/lib/botSettings';

interface Loaded { role: 'owner' | 'director'; settings: BotSettings; version: number; limit: number; changes: number; updatedAt: string | null }
interface LogItem { version: number; changed_at: string; changed_by_name: string | null; summary: string; settings: unknown }
interface Client { id: string; name: string }
interface Proposal { settings: BotSettings; summary: string; lines: string[]; state: 'open' | 'applied' | 'dismissed' }
interface ChatMsg { role: 'user' | 'assistant'; content: string; proposal?: Proposal }
interface TestMsg { role: 'user' | 'assistant'; content: string }
type Tab = 'assistant' | 'test' | 'edit' | 'preview' | 'history';

const TABS: [Tab, string][] = [['assistant', 'Помощник'], ['test', 'Тест бота'], ['edit', 'Настройки'], ['preview', 'Что видит бот'], ['history', 'История']];
const IDEAS = [
  'Сделай ответы короче и без эмодзи',
  'Добавь вопрос про парковку: она бесплатная',
  'Бот должен звать администратора, если просят скидку',
  'Бот слишком навязчивый, сделай мягче',
];

function errorText(e: unknown): string {
  const m = String((e as { message?: string } | null)?.message ?? e ?? '');
  if (m.includes('conflict')) return 'Эти настройки уже изменил кто-то другой. Обновите страницу, чтобы увидеть последнюю версию.';
  if (m.includes('summary_required')) return 'Коротко напишите, что вы изменили (до 300 символов).';
  if (m.includes('forbidden')) return 'У вас нет доступа к настройкам этого клиента.';
  if (m.includes('too_large')) return 'Настройки слишком большие. Сократите текст.';
  return 'Не удалось выполнить действие. Попробуйте ещё раз.';
}

function assistantErrorText(code: string): string {
  if (code === 'not_configured') return 'Помощник ещё не подключён: владельцу нужно добавить ключ ИИ в настройках сервера (Supabase → Edge Functions → Secrets → ANTHROPIC_API_KEY).';
  if (code === 'forbidden') return 'У вас нет доступа к этому клиенту.';
  if (code === 'ai_timeout') return 'ИИ отвечает слишком долго. Попробуйте ещё раз.';
  return 'Помощник сейчас недоступен. Попробуйте через минуту.';
}

function when(iso: string): string {
  try { return new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
}

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
      <div>
        <h2 className="text-[15px] font-bold">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[13px] font-medium">{label}</span>
      {children}
      {hint && <span className="block text-[12px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

const sel = 'h-9 w-full rounded-md border bg-card px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** The contact fields. They keep their own text while typing (so spaces are not lost) and re-read the saved text only when it changes from outside. */
function ContactFields({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [vals, setVals] = useState(() => parseContacts(value));
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { last.current = value; setVals(parseContacts(value)); } }, [value]);
  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] font-medium">Контакты для клиентов</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {CONTACT_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            <Input value={vals[f.key]} placeholder={f.placeholder} onChange={(e) => {
              const next = { ...vals, [f.key]: e.target.value };
              setVals(next);
              const text = composeContacts(next);
              last.current = text;
              onChange(text);
            }} />
          </Field>
        ))}
      </div>
      <p className="text-[12px] text-muted-foreground">Бот называет клиентам только заполненные поля. Несколько значений в одном поле можно писать через запятую.</p>
    </fieldset>
  );
}

/** A small chat: a list of bubbles and one input. Enter sends, Shift+Enter starts a new line. */
function ChatBox({ children, onSend, busy, placeholder, prefill, onPrefillUsed, disabled }: {
  children: React.ReactNode; onSend: (text: string) => void; busy: boolean; placeholder: string; prefill?: string; onPrefillUsed?: () => void; disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); });
  useEffect(() => {
    if (prefill) { setText(prefill); onPrefillUsed?.(); inputRef.current?.focus(); }
  }, [prefill, onPrefillUsed]);
  function submit() {
    const t = text.trim();
    if (!t || busy || disabled) return;
    setText(''); onSend(t);
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto px-1 py-2">
        {children}
        <div ref={endRef} />
      </div>
      <div className="flex items-end gap-2 border-t pt-3">
        <Textarea ref={inputRef} rows={2} aria-label={placeholder} placeholder={placeholder} value={text} disabled={disabled}
          onChange={(e) => setText(e.target.value)} maxLength={2000}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
        <Button type="button" size="icon" onClick={submit} disabled={busy || disabled || text.trim() === ''} aria-label="Отправить">
          {busy ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </div>
    </div>
  );
}

const Bubble = ({ mine, children }: { mine: boolean; children: React.ReactNode }) => (
  <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
    <div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-[14px] leading-snug ${mine ? 'bg-primary text-primary-foreground' : 'border bg-card'}`}>{children}</div>
  </div>
);

export function BotSettingsPanel() {
  const [clients, setClients] = useState<Client[] | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<BotSettings>(defaultSettings());
  const [log, setLog] = useState<LogItem[]>([]);
  const [tab, setTab] = useState<Tab>('assistant');
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [limitInput, setLimitInput] = useState('');
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [test, setTest] = useState<TestMsg[]>([]);
  const [testBusy, setTestBusy] = useState(false);
  const [prefill, setPrefill] = useState<string | undefined>(undefined);
  const clearPrefill = useCallback(() => setPrefill(undefined), []);

  useEffect(() => {
    if (!supabase) { setClients([]); return; }
    supabase.from('businesses').select('id, name').order('name').then(({ data }) => {
      const list = (data ?? []) as Client[];
      setClients(list);
      setClientId((cur) => cur ?? list[0]?.id ?? null);
    });
  }, []);

  const apply = (r: any): Loaded => ({
    role: r.role, settings: normalizeSettings(r.settings), version: r.version ?? 0,
    limit: r.monthly_change_limit ?? 2, changes: r.changes_this_month ?? 0, updatedAt: r.updated_at ?? null,
  });

  const load = useCallback(async (id: string) => {
    if (!supabase) return;
    setLoading(true); setMsg(null); setLoaded(null); setChat([]); setTest([]);
    const [a, b] = await Promise.all([
      supabase.rpc('get_bot_settings', { p_business: id }),
      supabase.rpc('list_bot_settings_log', { p_business: id, p_limit: 30 }),
    ]);
    setLoading(false);
    if (a.error) { setMsg({ ok: false, text: errorText(a.error) }); return; }
    const l = apply(a.data);
    setLoaded(l); setDraft(l.settings); setLimitInput(String(l.limit)); setSummary('');
    setLog(Array.isArray(b.data) ? (b.data as LogItem[]) : []);
  }, []);

  useEffect(() => { if (clientId) void load(clientId); }, [clientId, load]);

  const dirty = useMemo(() => loaded !== null && JSON.stringify(cleanSettings(draft)) !== JSON.stringify(cleanSettings(loaded.settings)), [draft, loaded]);
  const prompt = useMemo(() => renderBotPrompt(draft), [draft]);

  const set = <K extends keyof BotSettings>(k: K, v: BotSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const setIn = <K extends 'business' | 'assistant' | 'handoff' | 'rules'>(k: K, patch: Partial<BotSettings[K]>) => setDraft((d) => ({ ...d, [k]: { ...d[k], ...patch } }));

  async function callAssistant(mode: 'tune' | 'test', messages: { role: string; content: string }[], extra: Record<string, unknown>): Promise<{ ok: true; data: any } | { ok: false; error: string }> {
    if (!supabase || !clientId) return { ok: false, error: 'server_error' };
    const { data, error } = await supabase.functions.invoke('bot-assistant', { body: { business_id: clientId, mode, messages, ...extra } });
    if (error) {
      let code = 'server_error';
      try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) code = String(j.error); } catch { /* not JSON */ }
      return { ok: false, error: code };
    }
    return { ok: true, data };
  }

  async function sendToAssistant(text: string) {
    const history: ChatMsg[] = [...chat, { role: 'user', content: text }];
    setChat(history); setChatBusy(true);
    const r = await callAssistant('tune', history.map((m) => ({ role: m.role, content: m.content })), { settings: cleanSettings(draft) });
    setChatBusy(false);
    if (!r.ok) { setChat([...history, { role: 'assistant', content: assistantErrorText(r.error) }]); return; }
    let proposal: Proposal | undefined;
    if (r.data.settings) {
      const next = normalizeSettings(r.data.settings);
      const lines = describeChanges(draft, next);
      if (lines.length > 0) proposal = { settings: next, summary: String(r.data.summary ?? ''), lines, state: 'open' };
    }
    setChat([...history, { role: 'assistant', content: String(r.data.reply ?? ''), proposal }]);
  }

  function setProposal(i: number, state: Proposal['state']) {
    setChat((c) => c.map((m, j) => (j === i && m.proposal ? { ...m, proposal: { ...m.proposal, state } } : m)));
  }

  function applyProposal(i: number) {
    const p = chat[i]?.proposal;
    if (!p) return;
    setDraft(p.settings);
    setSummary((cur) => {
      const parts = [cur.trim(), p.summary.trim()].filter(Boolean);
      return parts.join('; ').slice(0, 300);
    });
    setProposal(i, 'applied');
  }

  async function sendTest(text: string) {
    const history: TestMsg[] = [...test, { role: 'user', content: text }];
    setTest(history); setTestBusy(true);
    const r = await callAssistant('test', history, { prompt_text: renderBotPrompt(draft) });
    setTestBusy(false);
    setTest([...history, { role: 'assistant', content: r.ok ? String(r.data.reply ?? '') : assistantErrorText(r.error) }]);
  }

  async function save() {
    if (!supabase || !clientId || !loaded) return;
    setBusy(true); setMsg(null);
    const clean = cleanSettings(draft);
    const { data, error } = await supabase.rpc('save_bot_settings', {
      p_business: clientId, p_settings: clean, p_prompt_text: renderBotPrompt(clean), p_summary: summary, p_base_version: loaded.version,
    });
    setBusy(false);
    if (error) { setMsg({ ok: false, text: errorText(error) }); return; }
    const l = apply(data);
    setLoaded(l); setDraft(l.settings); setSummary('');
    setMsg({ ok: true, text: 'Сохранено. Бот будет использовать новые настройки.' });
    const r = await supabase.rpc('list_bot_settings_log', { p_business: clientId, p_limit: 30 });
    setLog(Array.isArray(r.data) ? (r.data as LogItem[]) : []);
  }

  async function saveLimit() {
    if (!supabase || !clientId) return;
    const n = Number(limitInput);
    if (!Number.isInteger(n) || n < 0 || n > 100) { setMsg({ ok: false, text: 'Введите целое число от 0 до 100.' }); return; }
    const { data, error } = await supabase.rpc('set_bot_change_limit', { p_business: clientId, p_limit: n });
    if (error) { setMsg({ ok: false, text: errorText(error) }); return; }
    setLoaded((cur) => (cur ? { ...cur, limit: apply(data).limit } : cur));
    setMsg({ ok: true, text: 'Лимит изменений обновлён.' });
  }

  async function copyPrompt() {
    try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  }

  if (clients === null) return <div className="grid h-full place-items-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  if (clients.length === 0) return <div className="p-6 text-sm text-muted-foreground">Нет клиентов, к которым у вас есть доступ.</div>;

  const over = loaded ? loaded.changes >= loaded.limit : false;
  // On a wide screen the assistant is always on the left, so the right side never shows it.
  const rightTab: Exclude<Tab, 'assistant'> = tab === 'assistant' ? 'test' : tab;

  const assistantPane = loaded && !loading && (
    <div className="flex h-[70dvh] min-h-[22rem] flex-col rounded-xl border bg-card p-3 shadow-sm lg:h-[calc(100dvh-16rem)]">
      <div className="mb-1 flex items-center gap-2 text-[15px] font-bold"><Sparkles className="size-4 text-primary" />Помощник по настройке</div>
      <p className="mb-2 text-[13px] text-muted-foreground">Напишите, что изменить, как в обычном чате. Помощник предложит правку, а вы решите, применять ли её.</p>
      <ChatBox onSend={sendToAssistant} busy={chatBusy} placeholder="Например: добавь, что завтрак с 7 до 10" prefill={prefill} onPrefillUsed={clearPrefill}>
        {chat.length === 0 && (
          <div className="space-y-2">
            <p className="text-[13px] text-muted-foreground">Можно начать с готовой фразы:</p>
            <div className="flex flex-wrap gap-2">
              {IDEAS.map((t) => (
                <button key={t} type="button" onClick={() => void sendToAssistant(t)} disabled={chatBusy}
                  className="rounded-full border bg-background px-3 py-1.5 text-left text-[13px] hover:bg-muted">{t}</button>
              ))}
            </div>
          </div>
        )}
        {chat.map((m, i) => (
          <div key={i} className="space-y-2">
            <Bubble mine={m.role === 'user'}>{m.content}</Bubble>
            {m.proposal && (
              <div className="ml-0 max-w-[92%] space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[13px] text-emerald-950">
                <div className="flex items-center gap-1.5 font-semibold"><Wand2 className="size-3.5" />Предлагаю изменить</div>
                <ul className="list-disc space-y-0.5 pl-4">{m.proposal.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                {m.proposal.state === 'open' && (
                  <div className="flex gap-2">
                    <Button type="button" size="sm" onClick={() => applyProposal(i)}><Check />Применить</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setProposal(i, 'dismissed')}>Не нужно</Button>
                  </div>
                )}
                {m.proposal.state === 'applied' && <p className="font-medium">Применено. Проверьте в тесте и нажмите «Сохранить» внизу.</p>}
                {m.proposal.state === 'dismissed' && <p className="text-muted-foreground">Отклонено.</p>}
              </div>
            )}
          </div>
        ))}
        {chatBusy && <Bubble mine={false}><Loader2 className="size-4 animate-spin" /></Bubble>}
      </ChatBox>
    </div>
  );

  return (
    <div className="scroll-thin h-full min-h-0 overflow-y-auto bg-background px-4 py-5 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-4 pb-28">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-bold">Настройка бота</h1>
          {clients.length > 1 ? (
            <select aria-label="Клиент" className={`${sel} w-auto max-w-[16rem]`} value={clientId ?? ''} onChange={(e) => { setClientId(e.target.value); setTab('assistant'); }}>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          ) : (
            <Badge tone="neutral">{clients[0].name}</Badge>
          )}
          {loaded && (
            <Badge tone={over ? 'amber' : 'emerald'} title="Сколько изменений сохранено в этом месяце и сколько входит в тариф">
              Изменений в этом месяце: {loaded.changes} из {loaded.limit}
            </Badge>
          )}
        </div>

        {loaded && over && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900" role="status">
            Лимит изменений на этот месяц использован. Сохранить всё равно можно, но дополнительные изменения стоит согласовать с клиентом.
          </p>
        )}
        {msg && (
          <p className={`rounded-md border px-3 py-2 text-[13px] ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-800'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>
        )}

        <div role="tablist" className="flex flex-wrap gap-1 border-b">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`-mb-px border-b-2 px-3 py-2 text-[13px] font-medium ${id === 'assistant' ? 'lg:hidden' : ''} ${(id === tab || (tab === 'assistant' && id === 'test')) ? (tab === id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground lg:border-primary lg:text-foreground') : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
              {label}{id === 'history' && log.length > 0 ? ` (${log.length})` : ''}
            </button>
          ))}
        </div>

        {loading && <div className="grid place-items-center py-10"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>}

        {loaded && !loading && (
          <div className="grid gap-4 lg:grid-cols-[minmax(320px,2fr)_3fr]">
            <div className={tab === 'assistant' ? 'block' : 'hidden lg:block'}>{assistantPane}</div>

            <div className={`${tab === 'assistant' ? 'hidden lg:block' : 'block'} min-w-0 space-y-4`}>
              {rightTab === 'test' && (
                <div className="flex h-[70dvh] min-h-[22rem] flex-col rounded-xl border bg-card p-3 shadow-sm lg:h-[calc(100dvh-16rem)]">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[15px] font-bold"><MessageSquare className="size-4 text-primary" />Тест: вы пишете как клиент</div>
                    {test.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => setTest([])}><RotateCcw />Начать заново</Button>}
                  </div>
                  <p className="mb-2 text-[13px] text-muted-foreground">Бот отвечает по настройкам на этой странице, даже по ещё не сохранённым. Это пробный режим: настоящий бот в WhatsApp подключится к настройкам отдельно.</p>
                  <ChatBox onSend={sendTest} busy={testBusy} placeholder="Напишите сообщение, как клиент" >
                    {test.length === 0 && <p className="text-[13px] text-muted-foreground">Например: «Сколько стоит номер на двоих?» или «Можно со скидкой?»</p>}
                    {test.map((m, i) => (
                      <div key={i} className="space-y-1">
                        <Bubble mine={m.role === 'user'}>{m.content}</Bubble>
                        {m.role === 'assistant' && (
                          <button type="button" className="ml-1 inline-flex items-center gap-1 text-[12px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                            onClick={() => { setPrefill(`Бот ответил: «${m.content.slice(0, 300)}». Нужно, чтобы он `); setTab('assistant'); }}>
                            <Wand2 className="size-3" />Исправить этот ответ
                          </button>
                        )}
                      </div>
                    ))}
                    {testBusy && <Bubble mine={false}><Loader2 className="size-4 animate-spin" /></Bubble>}
                  </ChatBox>
                </div>
              )}

              {rightTab === 'edit' && (
                <div className="space-y-4">
                  <Card title="О бизнесе" hint="Факты, которые бот может называть клиентам.">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Название"><Input value={draft.business.name} onChange={(e) => setIn('business', { name: e.target.value })} /></Field>
                      <Field label="Часы работы" hint="Например: ежедневно 09:00–21:00"><Input value={draft.business.hours} onChange={(e) => setIn('business', { hours: e.target.value })} /></Field>
                      <Field label="Адрес"><Input value={draft.business.address} onChange={(e) => setIn('business', { address: e.target.value })} /></Field>
                    </div>
                    <ContactFields value={draft.business.contact} onChange={(v) => setIn('business', { contact: v })} />
                    <Field label="Коротко о бизнесе" hint="2–4 предложения: чем занимаетесь и чем отличаетесь.">
                      <Textarea rows={3} value={draft.business.about} onChange={(e) => setIn('business', { about: e.target.value })} />
                    </Field>
                  </Card>

                  <Card title="Ассистент" hint="Как бот общается с клиентами.">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Имя ассистента" hint="Он всегда честно говорит, что он ассистент, а не человек."><Input value={draft.assistant.name} onChange={(e) => setIn('assistant', { name: e.target.value })} /></Field>
                      <Field label="Языки"><Input value={draft.assistant.languages} onChange={(e) => setIn('assistant', { languages: e.target.value })} /></Field>
                      <Field label="Тон">
                        <select className={sel} value={draft.assistant.tone} onChange={(e) => setIn('assistant', { tone: e.target.value as Tone })}>
                          {(Object.keys(TONE_LABEL) as Tone[]).map((k) => <option key={k} value={k}>{TONE_LABEL[k]}</option>)}
                        </select>
                      </Field>
                      <Field label="Длина ответов">
                        <select className={sel} value={draft.assistant.length} onChange={(e) => setIn('assistant', { length: e.target.value as Length })}>
                          {(Object.keys(LENGTH_LABEL) as Length[]).map((k) => <option key={k} value={k}>{LENGTH_LABEL[k]}</option>)}
                        </select>
                      </Field>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={draft.assistant.emoji} onChange={(e) => setIn('assistant', { emoji: e.target.checked })} className="size-4" />
                      Можно использовать эмодзи
                    </label>
                  </Card>

                  <Card title="Услуги и цены" hint="Бот называет только эти цены и ничего не выдумывает.">
                    {draft.offers.length === 0 && <p className="text-[13px] text-muted-foreground">Пока ничего нет.</p>}
                    {draft.offers.map((o, i) => (
                      <div key={i} className="space-y-2 rounded-md border p-3">
                        <div className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
                          <Input aria-label="Название" placeholder="Название" value={o.name} onChange={(e) => set('offers', draft.offers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                          <Input aria-label="Цена" placeholder="Цена" value={o.price} onChange={(e) => set('offers', draft.offers.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
                          <Button type="button" variant="ghost" size="icon" aria-label="Удалить строку" onClick={() => set('offers', draft.offers.filter((_, j) => j !== i))}><Trash2 /></Button>
                        </div>
                        <Textarea aria-label="Что входит" rows={2} placeholder="Что входит, условия" value={o.details} onChange={(e) => set('offers', draft.offers.map((x, j) => (j === i ? { ...x, details: e.target.value } : x)))} />
                      </div>
                    ))}
                    <Button type="button" variant="outline" size="sm" onClick={() => set('offers', [...draft.offers, { name: '', price: '', details: '' }])}><Plus />Добавить услугу</Button>
                  </Card>

                  <Card title="Частые вопросы" hint="Если клиент спрашивает то же самое, бот отвечает по этому тексту.">
                    {draft.faq.length === 0 && <p className="text-[13px] text-muted-foreground">Пока ничего нет.</p>}
                    {draft.faq.map((f, i) => (
                      <div key={i} className="space-y-2 rounded-md border p-3">
                        <div className="flex gap-2">
                          <Input aria-label="Вопрос" placeholder="Вопрос клиента" value={f.q} onChange={(e) => set('faq', draft.faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
                          <Button type="button" variant="ghost" size="icon" aria-label="Удалить вопрос" onClick={() => set('faq', draft.faq.filter((_, j) => j !== i))}><Trash2 /></Button>
                        </div>
                        <Textarea aria-label="Ответ" rows={2} placeholder="Ответ" value={f.a} onChange={(e) => set('faq', draft.faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
                      </div>
                    ))}
                    <Button type="button" variant="outline" size="sm" onClick={() => set('faq', [...draft.faq, { q: '', a: '' }])}><Plus />Добавить вопрос</Button>
                  </Card>

                  <Card title="Передача человеку" hint="Когда бот должен позвать сотрудника.">
                    <Field label="Когда звать человека" hint="Каждый случай с новой строки.">
                      <Textarea rows={3} placeholder={'просит скидку\nхочет групповое бронирование\nжалуется'} value={draft.handoff.triggers} onChange={(e) => setIn('handoff', { triggers: e.target.value })} />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Кто свяжется с клиентом"><Input value={draft.handoff.contact} onChange={(e) => setIn('handoff', { contact: e.target.value })} /></Field>
                      <Field label="Что сказать вне рабочих часов"><Input value={draft.handoff.afterHours} onChange={(e) => setIn('handoff', { afterHours: e.target.value })} /></Field>
                    </div>
                  </Card>

                  <Card title="Правила" hint="Каждое правило с новой строки.">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Всегда"><Textarea rows={3} value={draft.rules.always} onChange={(e) => setIn('rules', { always: e.target.value })} /></Field>
                      <Field label="Никогда"><Textarea rows={3} placeholder="обещать скидки, которых нет в списке" value={draft.rules.never} onChange={(e) => setIn('rules', { never: e.target.value })} /></Field>
                    </div>
                  </Card>

                  <Card title="Заметки для бота" hint="Всё остальное, что важно знать.">
                    <Textarea rows={4} aria-label="Заметки" value={draft.notes} onChange={(e) => set('notes', e.target.value)} />
                  </Card>

                  {loaded.role === 'owner' && (
                    <Card title="Лимит изменений (только владелец)" hint="Сколько изменений в месяц входит в тариф клиента: Стандарт 2, Премиум 4.">
                      <div className="flex items-end gap-2">
                        <Input aria-label="Изменений в месяц" type="number" min={0} max={100} className="w-24" value={limitInput} onChange={(e) => setLimitInput(e.target.value)} />
                        <Button type="button" variant="outline" size="sm" onClick={saveLimit}>Сохранить лимит</Button>
                      </div>
                    </Card>
                  )}
                </div>
              )}

              {rightTab === 'preview' && (
                <Card title="Что видит бот" hint="Этот текст бот получает после сохранения. Пустые поля в него не попадают.">
                  {prompt ? (
                    <>
                      <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-[12.5px] leading-relaxed">{prompt}</pre>
                      <Button type="button" variant="outline" size="sm" onClick={copyPrompt}>{copied ? <Check /> : <Copy />}{copied ? 'Скопировано' : 'Копировать'}</Button>
                    </>
                  ) : <p className="text-[13px] text-muted-foreground">Заполните настройки, и здесь появится текст.</p>}
                </Card>
              )}

              {rightTab === 'history' && (
                <Card title="История изменений" hint="Каждое сохранение записывается. Любую версию можно вернуть в форму и сохранить заново.">
                  {log.length === 0 && <p className="text-[13px] text-muted-foreground">Изменений пока не было.</p>}
                  <ul className="space-y-2">
                    {log.map((l) => (
                      <li key={l.version} className="flex flex-wrap items-start gap-2 rounded-md border p-3 text-[13px]">
                        <History className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">{l.summary}</div>
                          <div className="text-muted-foreground">Версия {l.version} · {when(l.changed_at)}{l.changed_by_name ? ` · ${l.changed_by_name}` : ''}</div>
                        </div>
                        {l.version !== loaded.version && (
                          <Button type="button" variant="outline" size="sm" onClick={() => { setDraft(normalizeSettings(l.settings)); setSummary(`Вернули версию ${l.version}`); setTab('edit'); }}>
                            <RotateCcw />Вернуть
                          </Button>
                        )}
                        {l.version === loaded.version && <Badge tone="emerald">текущая</Badge>}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          </div>
        )}
      </div>

      {loaded && !loading && dirty && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/95 px-4 py-3 backdrop-blur sm:px-8" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}>
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
            <Bot className="hidden size-4 text-muted-foreground sm:block" />
            <Input aria-label="Что изменили" className="h-9 min-w-0 flex-1 basis-56" placeholder="Что вы изменили? (коротко, для истории)" maxLength={300} value={summary} onChange={(e) => setSummary(e.target.value)} />
            <Button type="button" onClick={save} disabled={busy || summary.trim() === ''}>
              {busy ? <Loader2 className="animate-spin" /> : null}Сохранить
            </Button>
            <Button type="button" variant="ghost" onClick={() => { if (loaded) { setDraft(loaded.settings); setSummary(''); } }}>Отменить правки</Button>
          </div>
        </div>
      )}
    </div>
  );
}
