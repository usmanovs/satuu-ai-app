import { cn } from '@/lib/utils';

export type Channel = 'whatsapp' | 'instagram';

const NAME: Record<Channel, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram' };

/** Which app a chat or number lives in, shown as that app's logo. */
export function ChannelIcon({ channel, className }: { channel: Channel; className?: string }) {
  const ig = channel === 'instagram';
  return (
    <span
      role="img" aria-label={NAME[channel]} title={NAME[channel]}
      className={cn('inline-grid size-4 shrink-0 place-items-center text-white', ig ? 'rounded-[5px]' : 'rounded-full bg-[#25D366]', className)}
      style={ig ? { background: 'radial-gradient(circle at 30% 107%, #fdf497 0%, #fd5949 45%, #d6249f 60%, #285AEB 90%)' } : undefined}
    >
      <svg viewBox="0 0 24 24" className="size-[72%]" aria-hidden>
        {ig ? (
          <g fill="none" stroke="currentColor" strokeWidth="2.2">
            <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
            <circle cx="12" cy="12" r="4.4" />
            <circle cx="17.6" cy="6.4" r="1.4" fill="currentColor" stroke="none" />
          </g>
        ) : (
          <path fill="currentColor" d="M6.6 2.8c.5-.1 1.1 0 1.4.5l2.1 4.6c.2.4.1.9-.2 1.3L8.4 10.8c1.200 2.500 2.800 4.100 5.000 5.000l1.600-1.700c.3-.4.8-.5 1.3-.3l4.500 2.100c.5.2.7.7.6 1.3-.3 2.200-2.200 4.000-4.500 4.000C9.000 21.200 2.800 15.000 2.800 7.100c0-2.200 1.600-4.000 3.800-4.300z" />
        )}
      </svg>
    </span>
  );
}
