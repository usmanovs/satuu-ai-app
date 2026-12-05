import { BOT_VIEWS, type BotView } from '@/lib/botView';

interface Props {
  value: BotView;
  onChange: (view: BotView) => void;
  /** Chats each option would show. */
  counts: Record<BotView, number>;
  /** Radio group name; unique per instance so a second copy (the narrow-screen bar) does not share state. */
  name: string;
  className?: string;
}

/** Radio buttons at the top of the inbox: which bot's chats to show. */
export function BotViewSwitch({ value, onChange, counts, name, className = '' }: Props) {
  return (
    <div role="radiogroup" aria-label="Какой бот показывать" className={`items-center rounded-lg border bg-muted p-0.5 text-xs font-semibold ${className}`}>
      {BOT_VIEWS.map((o) => (
        <label key={o.id} className="cursor-pointer">
          <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} className="peer sr-only" />
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-muted-foreground transition-colors hover:text-foreground peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
            {o.label}
            <span className="tabular-nums opacity-70">{counts[o.id]}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
