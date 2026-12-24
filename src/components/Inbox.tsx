import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Bot, ChartColumn, LogOut, MessageSquareText, Moon, Radio, Sun, Timer, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChatPanel } from '@/components/ChatPanel';
import { ConversationList, type Filter } from '@/components/ConversationList';
import { AnalyticsPanel } from '@/components/AnalyticsPanel';
import { TeamPanel } from '@/components/TeamPanel';
import { BotSettingsPanel } from '@/components/BotSettingsPanel';
import { BotViewSwitch } from '@/components/BotViewSwitch';
import { botNumbers, countByBot, excludeOtherWorkspaces, filterByBot, hasBothBots, readBotView, saveBotView, type BotView } from '@/lib/botView';
import { displayName, formatAgo, hotWaitingMin, isHotAlert, isUnread, needsManager } from '@/lib/format';
import type { BotAlert, Conversation, InboxBackend, IntegrationStatus, Me, Member, Message, Outcome, PurchasedOption, SendInput, SendResult, WaNumber } from '@/lib/types';

interface Props {
  backend: InboxBackend;
  businessName?: string;
  onSignOut?: () => void;
  onChangePassword?: (password: string) => Promise<string | null>;
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

type Theme = 'light' | 'dark';
function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try { localStorage.setItem('theme', next); } catch { /* private mode: the choice just is not remembered */ }
      return next;
    });
  }, []);
  return [theme, toggle];
}

const errText = (e: unknown) => (e instanceof Error ? e.message : 'неизвестная ошибка');

type View = 'inbox' | 'team' | 'analytics' | 'bot';
const PATHS: Record<View, string> = { inbox: '/', team: '/team', analytics: '/analytics', bot: '/bot' };
function viewFromPath(): View {
  const p = window.location.pathname.replace(/\/+$/, '');
  return p === '/analytics' ? 'analytics' : p === '/team' ? 'team' : p === '/bot' ? 'bot' : 'inbox';
}

export function Inbox({ backend, onSignOut, onChangePassword }: Props) {
  const now = useNow(15_000);
  const [theme, toggleTheme] = useTheme();
  const [allConvs, setConvs] = useState<Conversation[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [sortByLead, setSortByLead] = useState(false);
  const [view, setViewState] = useState<View>(viewFromPath);
  // Each view has its own address (/analytics, /team) so it can be bookmarked and shared.
  const setView = useCallback((next: View) => {
    setViewState(next);
    const path = PATHS[next];
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
  }, []);
  useEffect(() => {
    const onPop = () => setViewState(viewFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [me, setMe] = useState<Me | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [numbers, setNumbers] = useState<WaNumber[]>([]);
  // this inbox is Satuu AI only: chats of the Jannat hotel number live on its own dashboard
  const convs = useMemo(() => (allConvs === null ? null : excludeOtherWorkspaces(allConvs, numbers)), [allConvs, numbers]);
  const [assignee, setAssignee] = useState('all');
  const [numberFilter, setNumberFilter] = useState('all'); // 'all' | wa_number id (owner/director, several numbers)
  const [outcomeBusy, setOutcomeBusy] = useState<string | null>(null);
  const [outcomeError, setOutcomeError] = useState<Record<string, string>>({});
  const [integration, setIntegration] = useState<IntegrationStatus | null>(null);
  const [live, setLive] = useState<'connecting' | 'on' | 'off'>('connecting');
  const [botAlerts, setBotAlerts] = useState<BotAlert[]>([]);
  const [pending, setPending] = useState<Record<string, 'takeover' | 'resume'>>({});
  const [actionError, setActionError] = useState<Record<string, string>>({});
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;

  const refreshList = useCallback(async () => {
    try { setConvs(await backend.listConversations()); setLoadError(null); } catch (e) { setLoadError(errText(e)); }
  }, [backend]);

  const refreshMessages = useCallback(async (id: string) => {
    try {
      const rows = await backend.listMessages(id);
      if (selectedRef.current === id) setMessages(rows);
    } catch { /* keep what we have; realtime/next refresh will retry */ }
  }, [backend]);

  const refreshMembers = useCallback(async () => {
    try { setMembers(await backend.listTeam()); } catch { /* names fall back to "Сотрудник" */ }
  }, [backend]);

  const refreshNumbers = useCallback(async () => {
    try { setNumbers(await backend.listNumbers()); } catch { /* the chat list works without numbers */ }
  }, [backend]);

  const refreshStatus = useCallback(async () => {
    try { setIntegration(await backend.integrationStatus()); } catch { setIntegration(null); }
    try { setBotAlerts(await backend.listBotAlerts()); } catch { /* the banner just stays as it was */ }
  }, [backend]);

  // initial load + realtime + slow polling as a safety net
  useEffect(() => {
    void refreshList(); void refreshStatus(); void refreshMembers(); void refreshNumbers();
    backend.me().then(setMe).catch(() => setMe(null));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = backend.subscribe(
      (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          void refreshList();
          if (e.table === 'messages' && e.conversationId && e.conversationId === selectedRef.current) void refreshMessages(e.conversationId);
        }, 200);
      },
      (s) => setLive(s),
    );
    const poll = setInterval(() => { void refreshList(); void refreshStatus(); if (selectedRef.current) void refreshMessages(selectedRef.current); }, 30_000);
    return () => { unsubscribe(); clearInterval(poll); clearTimeout(timer); };
  }, [backend, refreshList, refreshMembers, refreshNumbers, refreshMessages, refreshStatus]);

  // phones: opening a chat adds a history step, so the system Back gesture returns to the list instead of leaving the app
  useEffect(() => {
    if (selectedId) {
      if (window.history.state?.chat !== selectedId) window.history.pushState({ chat: selectedId }, '');
    }
  }, [selectedId]);
  useEffect(() => {
    const onPop = () => setSelectedId(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const closeChat = useCallback(() => {
    if (window.history.state?.chat) window.history.back(); else setSelectedId(null);
  }, []);

  const selected = useMemo(() => convs?.find((c) => c.id === selectedId) ?? null, [convs, selectedId]);

  // Which bot's chats to show: the course bot or the bot that sells the Satuu AI bot. The product belongs to the number.
  // Only owner/director see the switch (a manager cannot read numbers they do not own), and only when both bots exist.
  const [botView, setBotViewState] = useState<BotView>(readBotView);
  const showBotSwitch = me !== null && me.role !== 'manager' && hasBothBots(numbers);
  const activeBotView: BotView = showBotSwitch ? botView : 'all';
  /** The header names the bot being looked at; with a single bot (or on the other tabs) it keeps the course title. */
  const showSatuu = activeBotView === 'salesbot' && view === 'inbox';
  const setBotView = useCallback((next: BotView) => {
    setBotViewState(next);
    saveBotView(next);
    setSelectedId(null); // the open chat may belong to the other bot
    setNumberFilter('all'); // the chosen number may belong to the other bot
  }, []);
  // Picking a number under the switch also brings up the chats of that number's bot.
  const pickNumber = useCallback((id: string, bot: Exclude<BotView, 'all'>) => {
    if (botView !== bot) setBotView(bot);
    setNumberFilter(id);
    setSelectedId(null);
  }, [botView, setBotView]);
  const viewConvs = useMemo(() => (convs === null ? null : filterByBot(convs, numbers, activeBotView)), [convs, numbers, activeBotView]);
  const numbersByBot = useMemo(() => ({ course: botNumbers(numbers, 'course'), salesbot: botNumbers(numbers, 'salesbot') }), [numbers]);
  const botCounts = useMemo(() => countByBot(convs ?? [], numbers), [convs, numbers]);
  const showChannels = me !== null && me.role !== 'manager' &&
    (showBotSwitch || numbersByBot.course.length + numbersByBot.salesbot.length > 0);
  const channelCounts = useMemo(() => {
    const totals: Record<string, { total: number; unread: number }> = {};
    for (const c of convs ?? []) {
      const entry = totals[c.wa_number_id] ?? (totals[c.wa_number_id] = { total: 0, unread: 0 });
      entry.total += 1;
      if (isUnread(c)) entry.unread += 1;
    }
    return totals;
  }, [convs]);
  const channelConvs = useMemo(() => numberFilter === 'all' ? viewConvs :
    viewConvs?.filter((c) => c.wa_number_id === numberFilter) ?? null, [viewConvs, numberFilter]);

  // opening a chat loads history and marks it read. Reading never changes the AI state.
  useEffect(() => {
    setMessages(null);
    if (!selectedId) return;
    void refreshMessages(selectedId);
  }, [selectedId, refreshMessages]);

  const needsRead = selected ? isUnread(selected) || needsManager(selected) : false;
  useEffect(() => {
    if (selectedId && needsRead) void backend.action(selectedId, 'mark_read').then(refreshList);
  }, [selectedId, needsRead, backend, refreshList]);

  async function runAction(id: string, action: 'takeover' | 'resume') {
    setPending((p) => ({ ...p, [id]: action }));
    setActionError((e) => { const { [id]: _drop, ...rest } = e; return rest; });
    const r = await backend.action(id, action);
    setPending((p) => { const { [id]: _drop, ...rest } = p; return rest; });
    if (!r.ok) setActionError((e) => ({ ...e, [id]: r.error }));
    await refreshList(); // the UI shows only what the server confirms
    if (selectedRef.current === id) await refreshMessages(id);
  }

  async function assignTo(id: string, userId: string | null): Promise<string | null> {
    const r = await backend.assign(id, userId);
    await refreshList(); // the UI shows only what the server confirms
    return r.ok ? null : r.error;
  }

  async function runOutcome(id: string, outcome: Outcome | 'open', option?: PurchasedOption) {
    setOutcomeBusy(id);
    setOutcomeError((e) => { const { [id]: _drop, ...rest } = e; return rest; });
    const r = await backend.setOutcome(id, outcome);
    let error: string | null = r.ok ? null : r.error;
    if (r.ok && outcome === 'won' && option) {
      const o = await backend.setPurchasedOption(id, option);
      if (!o.ok) error = o.error;
    }
    setOutcomeBusy(null);
    if (error) setOutcomeError((e) => ({ ...e, [id]: error }));
    await refreshList(); // shown only after the server confirms
  }

  async function send(input: SendInput): Promise<SendResult> {
    const r = await backend.sendReply(input);
    await Promise.all([refreshMessages(input.conversationId), refreshList()]);
    return r;
  }

  // Header counters follow the chosen product and channel; notifications still watch every chat.
  const unreadCount = (channelConvs ?? []).filter(isUnread).length;
  const hotCount = (channelConvs ?? []).filter(isHotAlert).length;
  const waitingCount = (channelConvs ?? []).filter((c) => hotWaitingMin(c, now) !== null).length;
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'none'>(typeof Notification === 'undefined' ? 'none' : Notification.permission);
  const seenHot = useRef<Set<string> | null>(null);
  // a new hot lead appears: show a browser notification (only after the first load, and only if allowed)
  useEffect(() => {
    if (!convs) return;
    const hotNow = convs.filter((c) => hotWaitingMin(c, Date.now()) !== null);
    if (seenHot.current === null) { seenHot.current = new Set(hotNow.map((c) => c.id)); return; }
    for (const c of hotNow) {
      if (seenHot.current.has(c.id)) continue;
      seenHot.current.add(c.id);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try { new Notification('🔥 Горячий лид ждёт человека', { body: `${displayName(c)}${c.lead_reason ? `: ${c.lead_reason}` : ''}` }); } catch { /* notifications are optional */ }
      }
    }
  }, [convs]);
  const managerCount = (channelConvs ?? []).filter(needsManager).length;
  const [alertsOpen, setAlertsOpen] = useState(false);

  return (
    <div className="flex h-dvh flex-col">
      {botAlerts.length > 0 && me?.role !== 'manager' && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-1.5 text-[13px] text-red-900" role="alert">
          <button type="button" onClick={() => setAlertsOpen((v) => !v)} aria-expanded={alertsOpen} className="flex w-full items-center gap-2 text-left">
            <span aria-hidden>⚠️</span>
            <span className="min-w-0 flex-1 truncate"><b>Проблемы с ботом ({botAlerts.length}):</b> {botAlerts.map((a) => a.title).join(' · ')}</span>
            <span className="shrink-0 text-xs text-red-700">{alertsOpen ? 'Скрыть' : 'Подробнее'}</span>
          </button>
          {alertsOpen && (
            <div className="mt-1.5 max-h-48 space-y-1.5 overflow-y-auto">
              {botAlerts.map((a) => (
                <div key={a.id}>
                  <p><span aria-hidden>{a.kind === 'tests_failed' ? '🧪' : '⚠️'}</span> <b>{a.title}</b> <span className="text-xs text-red-700/80">{a.occurrences > 1 ? `${a.occurrences} раз · ` : ''}последний раз {formatAgo(a.last_seen_at, now)}</span></p>
                  {a.detail && <p className="line-clamp-3 break-words text-xs text-red-800/90">{a.detail}</p>}
                </div>
              ))}
              <p className="text-xs text-red-700/80">Предупреждение исчезнет само: когда бот снова ответит клиенту или автотесты пройдут.</p>
            </div>
          )}
        </div>
      )}
      <header className={`${selectedId ? 'hidden md:flex' : 'flex'} flex-wrap items-center gap-3 border-b bg-card px-4 py-2.5`}>
        <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground"><MessageSquareText className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-bold leading-tight">{showSatuu ? 'Satuu AI' : 'GetForce Courses'}</h1>
          <p className="truncate text-xs text-muted-foreground">Sales Inbox{unreadCount > 0 && ` · непрочитано: ${unreadCount}`}</p>
        </div>
        <div className="ml-auto flex max-w-full min-w-0 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {managerCount > 0 && (
            <button
              onClick={() => { setFilter('needs_manager'); setView('inbox'); setSelectedId(null); }}
              title="AI просит подключить менеджера: нажмите, чтобы показать такие диалоги"
              className="manager-pill inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-violet-300 bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-800"
            >
              <span className="wave text-sm" role="img" aria-label="Нужен менеджер">🙋</span>
              {managerCount}<span className="hidden lg:inline"> {managerCount === 1 ? 'нужен менеджер' : 'нужны менеджеру'}</span>
            </button>
          )}
          {waitingCount > 0 && (
            <button
              onClick={() => { setSortByLead(true); setView('inbox'); setSelectedId(null); }}
              title="Горячие лиды (80+), которым ещё не написал человек: напишите или отправьте голосовое в течение 15 минут"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-800"
            >
              <Timer className="size-3.5" />{waitingCount}<span className="hidden lg:inline"> горячих без человека</span>
            </button>
          )}
          {notifPerm === 'default' && (
            <Button variant="ghost" size="icon" aria-label="Включить уведомления о горячих лидах" title="Уведомления о горячих лидах" onClick={() => { void Notification.requestPermission().then(setNotifPerm); }}>
              <Bell />
            </Button>
          )}
          {hotCount > 0 && (
            <button
              onClick={() => { setSortByLead(true); setView('inbox'); setSelectedId(null); }}
              title="Горячие лиды готовы купить: нажмите, чтобы показать их первыми"
              className="fire-pill inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-bold text-orange-800"
            >
              <span className="fire text-sm" role="img" aria-label="Горячие лиды">🔥</span>
              {hotCount}<span className="hidden lg:inline"> {hotCount === 1 ? 'горячий лид' : 'горячих'}</span>
            </button>
          )}
          {live === 'off' && (
            <Badge tone="amber" title="Новые сообщения не приходят в реальном времени: обновите страницу">
              <Radio className="size-3" />Нет связи
            </Badge>
          )}
          {me && (
            <>
              {me.role !== 'manager' && (
                <Button variant={view === 'bot' ? 'default' : 'outline'} size="sm" onClick={() => setView(view === 'bot' ? 'inbox' : 'bot')}>
                  <Bot />{view === 'bot' ? 'К диалогам' : 'Настройка бота'}
                </Button>
              )}
              <Button variant={view === 'analytics' ? 'default' : 'outline'} size="sm" onClick={() => setView(view === 'analytics' ? 'inbox' : 'analytics')}>
                <ChartColumn />{view === 'analytics' ? 'К диалогам' : 'Аналитика'}
              </Button>
              {me.role === 'owner' && (
                <>
                  <Button variant={view === 'team' ? 'default' : 'outline'} size="sm" onClick={() => setView(view === 'team' ? 'inbox' : 'team')}>
                    <Users />{view === 'team' ? 'К диалогам' : 'Команда'}
                  </Button>
                </>
              )}
            </>
          )}
          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'} title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}>
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
          {onSignOut && <Button variant="ghost" size="sm" onClick={onSignOut}><LogOut />Выйти</Button>}
        </div>
      </header>
      {showChannels && view === 'inbox' && (
        <div className={`${selectedId ? 'hidden md:block' : 'block'} border-b bg-card px-3 py-2 lg:hidden`}>
          <BotViewSwitch name="bot-view-narrow" value={activeBotView} onChange={setBotView} counts={botCounts}
            numbersByBot={numbersByBot} selectedNumber={numberFilter} onSelectNumber={pickNumber}
            channelCounts={channelCounts} showBoth={showBotSwitch} compact />
        </div>
      )}

      {view === 'bot' && me && me.role !== 'manager' ? (
        <main className="min-h-0 flex-1">
          <BotSettingsPanel />
        </main>
      ) : view === 'analytics' && me ? (
        <main className="min-h-0 flex-1">
          <AnalyticsPanel backend={backend} me={me} />
        </main>
      ) : view === 'team' && me?.role === 'owner' ? (
        <main className="min-h-0 flex-1">
          <TeamPanel backend={backend} me={me} members={members} onMembersChanged={() => { void refreshMembers(); void refreshList(); void refreshNumbers(); }} numbers={numbers} onNumbersChanged={() => { void refreshNumbers(); void refreshList(); }} onChangePassword={onChangePassword} />
        </main>
      ) : (
      <main className={`min-h-0 flex-1 md:grid md:grid-cols-[minmax(300px,360px)_minmax(0,1fr)] ${showChannels ? 'lg:grid-cols-[224px_minmax(300px,360px)_minmax(0,1fr)]' : ''}`}>
        {showChannels && (
          <aside aria-label="Каналы продаж" className="hidden min-h-0 min-w-0 flex-col overflow-hidden border-r bg-card lg:flex">
            <BotViewSwitch name="bot-view-sidebar" value={activeBotView} onChange={setBotView} counts={botCounts}
              numbersByBot={numbersByBot} selectedNumber={numberFilter} onSelectNumber={pickNumber}
              channelCounts={channelCounts} showBoth={showBotSwitch} className="h-full min-h-0" />
          </aside>
        )}
        <div key={activeBotView} className={`${selectedId ? 'hidden md:block' : 'block'} bot-swap h-full min-h-0 min-w-0`}>
          <ConversationList
            conversations={viewConvs} loadError={loadError} selectedId={selectedId} onSelect={setSelectedId}
            filter={filter} onFilter={setFilter} query={query} onQuery={setQuery} now={now}
            sortByLead={sortByLead} onSortByLead={setSortByLead}
            members={members} numbers={numbers} canFilterByAssignee={me !== null && me.role !== 'manager'} assignee={assignee} onAssignee={setAssignee}
            numberFilter={numberFilter}
          />
        </div>
        <section className={`${selectedId ? 'block' : 'hidden md:block'} h-full min-h-0 min-w-0`}>
          {selected ? (
            <ChatPanel
              key={selected.id}
              conv={selected} messages={messages} integration={integration} now={now}
              templateTopic={numbers.find((n) => n.id === selected.wa_number_id)?.product ?? 'course'}
              pendingAction={pending[selected.id]} actionError={actionError[selected.id]}
              onTakeover={() => runAction(selected.id, 'takeover')}
              onResume={() => runAction(selected.id, 'resume')}
              onSend={send}
              role={me?.role ?? 'manager'} members={members} onAssign={(u) => assignTo(selected.id, u)}
              onOutcome={(o, option) => runOutcome(selected.id, o, option)}
              onOption={async (option) => { const r = await backend.setPurchasedOption(selected.id, option); await refreshList(); return r.ok ? null : r.error; }}
              onLostReason={async (reason) => { const r = await backend.setLostReason(selected.id, reason); await refreshList(); return r.ok ? null : r.error; }}
              outcomeBusy={outcomeBusy === selected.id} outcomeError={outcomeError[selected.id]}
              onBack={closeChat}
            />
          ) : (
            <div className="hidden h-full place-items-center text-center text-muted-foreground md:grid">
              <div><MessageSquareText className="mx-auto mb-3 size-10 opacity-40" /><p className="text-sm">Выберите диалог слева</p></div>
            </div>
          )}
        </section>
      </main>
      )}
    </div>
  );
}
