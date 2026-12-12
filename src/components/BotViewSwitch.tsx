import { BOT_VIEWS, type BotView } from '@/lib/botView';
import type { WaNumber } from '@/lib/types';

interface Props {
  value: BotView;
  onChange: (view: BotView) => void;
  /** Chats each option would show. */
  counts: Record<BotView, number>;
  /** Radio group name; unique per instance so a second copy (the narrow-screen bar) does not share state. */
  name: string;
  className?: string;
  /** Listed under the "Курс" option, so it is clear which numbers that bot answers on. */
  courseNumbers?: WaNumber[];
}

/** Radio buttons at the top of the inbox: which bot's chats to show. The highlight slides to the chosen option. */
export function BotViewSwitch({ value, onChange, counts, name, className = '', courseNumbers = [] }: Props) {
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
    {courseNumbers.length > 0 && (
      <ul aria-label="Номера бота курса" className="mt-1 w-1/2 text-center text-[11px] leading-4 tabular-nums text-muted-foreground">
        {courseNumbers.map((n) => <li key={n.id} title={n.label} className="whitespace-nowrap">{n.display_phone ?? n.label}</li>)}
      </ul>
    )}
    </div>
  );
}
