import { BOT_VIEWS, numberTag, type BotView } from '@/lib/botView';
import type { WaNumber } from '@/lib/types';
import { ChannelIcon } from '@/components/ChannelIcon';
import { Layers, ChevronDown } from 'lucide-react';

type Product = Exclude<BotView, 'all'>;
type Counts = { total: number; unread: number };
interface Props {
  value: BotView;
  onChange: (view: BotView) => void;
  counts: Record<BotView, number>;
  name: string;
  className?: string;
  numbersByBot: Partial<Record<Product, WaNumber[]>>;
  selectedNumber: string;
  onSelectNumber: (id: string, bot: Product) => void;
  channelCounts: Record<string, Counts>;
  showBoth: boolean;
  compact?: boolean;
}

function channelName(n: WaNumber): string {
  if (n.display_phone?.startsWith('@')) return n.display_phone;
  const tag = numberTag(n);
  if (tag === 'main') return 'Основной номер';
  if (tag) return tag;
  const label = n.label.replace(/\s*\(\+?[\d\s()-]+\)\s*$/, '').trim();
  return label || n.display_phone || 'Номер';
}

/** Product and channel navigation. It uses only the numbers already authorized by the inbox backend. */
export function BotViewSwitch({ value, onChange, counts, name, className = '', numbersByBot, selectedNumber, onSelectNumber, channelCounts, showBoth, compact = false }: Props) {
  const options = BOT_VIEWS.filter((o) => showBoth || (numbersByBot[o.id]?.length ?? 0) > 0);
  const selectedBot = options.find((o) => o.id === value)?.id ?? options[0]?.id;
  if (!selectedBot) return null;
  const channels = numbersByBot[selectedBot] ?? [];
  const totalUnread = channels.reduce((sum, channel) => sum + (channelCounts[channel.id]?.unread ?? 0), 0);
  const activeChannel = channels.find((channel) => channel.id === selectedNumber);
  const channelValue = activeChannel?.id ?? 'all';
  const productSelector = (
    <div role="radiogroup" aria-label="Продукт" className={compact ? (options.length > 1 ? 'grid grid-cols-2 gap-1.5' : 'grid gap-1.5') : 'space-y-1.5'}>
      {options.map((option) => {
        const selected = option.id === selectedBot;
        return (
          <label key={option.id} className="block cursor-pointer">
            <input type="radio" name={name} checked={selected} onChange={() => onChange(option.id)} className="peer sr-only" />
            <span className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring ${selected
              ? option.id === 'salesbot' ? 'border-brand-ai bg-brand-ai text-brand-ai-foreground' : 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-muted/50 text-foreground hover:bg-muted'}`}>
              <span className="truncate">{option.label}</span>
              <span className="tabular-nums opacity-80">{counts[option.id]}</span>
            </span>
          </label>
        );
      })}
    </div>
  );

  if (compact) return (
    <div className={`space-y-2 ${className}`}>
      {productSelector}
      <div className="relative">
        <select aria-label="Канал продаж" value={channelValue}
          onChange={(e) => onSelectNumber(e.target.value, selectedBot)}
          className="w-full appearance-none rounded-lg border bg-card px-3 py-2 pr-9 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <option value="all">Все каналы · {counts[selectedBot]}{totalUnread > 0 ? ` · ${totalUnread} непрочит.` : ''}</option>
          {channels.map((n) => <option key={n.id} value={n.id}>{channelName(n)} · {channelCounts[n.id]?.total ?? 0}{(channelCounts[n.id]?.unread ?? 0) > 0 ? ` · ${(channelCounts[n.id]?.unread ?? 0)} непрочит.` : ''}</option>)}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  );

  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      <div className="shrink-0 border-b p-3">
        <h2 className="mb-2 text-xs font-semibold text-muted-foreground">Продукты</h2>
        {productSelector}
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
        <h2 className="mb-2 text-xs font-semibold text-muted-foreground">Каналы продаж</h2>
        <button type="button" aria-pressed={channelValue === 'all'} onClick={() => onSelectNumber('all', selectedBot)}
          className={`mb-1 flex w-full items-center gap-2 rounded-lg border px-2 py-2.5 text-left text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring ${channelValue === 'all' ? 'border-primary/40 bg-accent text-foreground' : 'border-transparent hover:bg-muted'}`}>
          <Layers aria-hidden className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 truncate">Все каналы</span>
          <span className="text-xs tabular-nums text-muted-foreground">{counts[selectedBot]}</span>
          {totalUnread > 0 && <span title={`Непрочитанные диалоги: ${totalUnread}`} className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-primary-foreground">{totalUnread}</span>}
        </button>
        <ul aria-label="Каналы" className="space-y-1">
          {channels.map((n) => {
            const c = channelCounts[n.id] ?? { total: 0, unread: 0 };
            const selected = channelValue === n.id;
            const instagram = n.display_phone?.startsWith('@');
            return (
              <li key={n.id}>
                <button type="button" aria-pressed={selected} onClick={() => onSelectNumber(selected ? 'all' : n.id, selectedBot)}
                  title={`${n.label} · ${c.total} диалогов · ${c.unread} непрочитанных`}
                  className={`flex w-full items-center gap-2 rounded-lg border px-2 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring ${selected ? 'border-primary/40 bg-accent' : 'border-transparent hover:bg-muted'}`}>
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
                    <ChannelIcon channel={instagram ? 'instagram' : 'whatsapp'} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{channelName(n)}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">{instagram ? 'Instagram' : n.display_phone || 'WhatsApp'}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 text-[11px] tabular-nums text-muted-foreground">
                    {c.total}
                    {c.unread > 0 && <span title={`Непрочитанные диалоги: ${c.unread}`} className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">{c.unread}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!channels.length && <p className="px-2 py-2 text-xs text-muted-foreground">Нет активных каналов</p>}
      </div>
    </div>
  );
}
