import { BOT_VIEWS, numberTag, type BotView } from '@/lib/botView';
import type { WaNumber } from '@/lib/types';
import { ChannelIcon } from '@/components/ChannelIcon';

interface Props {
  value: BotView;
  onChange: (view: BotView) => void;
  /** Chats each option would show. */
  counts: Record<BotView, number>;
  /** Radio group name; unique per instance so a second copy (the narrow-screen bar) does not share state. */
  name: string;
  className?: string;
  /** Numbers listed under each option, so it is clear which numbers each bot answers on. */
  numbersByBot?: Partial<Record<Exclude<BotView, 'all'>, WaNumber[]>>;
  /** The number whose chats are shown ('all' = no number picked); clicking a listed number picks it. */
  selectedNumber?: string;
  onSelectNumber?: (id: string, bot: Exclude<BotView, 'all'>) => void;
}

/** Radio buttons at the top of the inbox: which bot's chats to show. The highlight slides to the chosen option. */
export function BotViewSwitch({ value, onChange, counts, name, className = '', numbersByBot = {}, selectedNumber = 'all', onSelectNumber }: Props) {
  const index = Math.max(0, BOT_VIEWS.findIndex((o) => o.id === value));
  return (
    <div className={`min-w-56 flex-col ${className}`}>
    <div role="radiogroup" aria-label="Какой бот показывать" className="rounded-lg border bg-muted p-0.5 text-xs font-semibold">
      <div className="relative grid" style={{ gridTemplateColumns: `repeat(${BOT_VIEWS.length}, minmax(0, 1fr))` }}>
        {/* the sliding highlight; it sits under the labels */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 rounded-md bg-primary shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none"
          style={{ width: `${100 / BOT_VIEWS.length}%`, transform: `translateX(${index * 100}%)` }}
        />
        {BOT_VIEWS.map((o) => (
          <label key={o.id} className="relative z-10 cursor-pointer">
            <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} className="peer sr-only" />
            <span className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 text-muted-foreground transition-colors duration-200 hover:text-foreground peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
              {o.label}
              <span className="tabular-nums opacity-70">{counts[o.id]}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
    {BOT_VIEWS.some((o) => (numbersByBot[o.id]?.length ?? 0) > 0) && (
      <div className="mt-1 grid" style={{ gridTemplateColumns: `repeat(${BOT_VIEWS.length}, minmax(0, 1fr))` }}>
        {BOT_VIEWS.map((o) => (
          <ul key={o.id} aria-label={`Номера: ${o.label}`} className="flex flex-col items-center gap-0.5 text-[11px] leading-4 tabular-nums">
            {(numbersByBot[o.id] ?? []).map((n) => {
              const on = selectedNumber === n.id;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => onSelectNumber?.(on ? 'all' : n.id, o.id)}
                    title={on ? 'Показать все номера' : `Только диалоги: ${n.label}`}
                    className={`cursor-pointer whitespace-nowrap rounded-full border px-2 transition-colors ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-transparent text-muted-foreground underline decoration-dotted underline-offset-2 hover:bg-muted hover:text-foreground'}`}
                  >
                    <ChannelIcon channel={n.display_phone?.startsWith('@') ? 'instagram' : 'whatsapp'} className="mr-1 size-3 align-[-2px]" />
                    {n.display_phone ?? n.label}
                    {numberTag(n) && <span className="ml-1 opacity-80">({numberTag(n)})</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
      </div>
    )}
    </div>
  );
}
