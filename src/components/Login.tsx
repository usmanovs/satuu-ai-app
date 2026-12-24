import { useState } from 'react';
import { Loader2, MessageSquareText } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function Login({ supabase, notice = null }: { supabase: SupabaseClient; notice?: string | null }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  function changeMode(reset: boolean) {
    setError(null);
    setPassword('');
    setResetSent(false);
    setResetMode(reset);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || resetSent) return;
    setBusy(true); setError(null);
    try {
      if (resetMode) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: new URL('/', window.location.origin).href,
        });
        if (error) {
          setError('Не удалось отправить ссылку. Попробуйте позже или обратитесь к владельцу аккаунта.');
        } else {
          setResetSent(true);
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) setError(error.message.toLowerCase().includes('invalid') ? 'Неверная почта или пароль.' : 'Не удалось войти. Попробуйте позже.');
      }
    } catch {
      setError('Не удалось подключиться. Проверьте интернет и попробуйте снова.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground"><MessageSquareText className="size-5" /></span>
          <div>
            <h1 className="text-lg font-bold leading-tight">Satuu AI</h1>
            <p className="text-sm text-muted-foreground">{resetMode ? 'Сброс пароля' : 'Входящие · вход для менеджера'}</p>
          </div>
        </div>
        {resetMode && !resetSent && <p className="text-sm text-muted-foreground">Введите почту своего аккаунта, чтобы получить ссылку для нового пароля.</p>}
        {!resetSent && <label className="block space-y-1.5 text-sm font-medium">Почта
          <Input type="email" autoComplete="username" required value={email} disabled={busy} onChange={(e) => setEmail(e.target.value)} />
        </label>}
        {!resetMode && <>
          <label className="block space-y-1.5 text-sm font-medium">Пароль
            <Input type="password" autoComplete="current-password" required value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <div className="flex justify-end">
            <button type="button" disabled={busy} onClick={() => changeMode(true)} className="rounded text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">Забыли пароль?</button>
          </div>
        </>}
        {notice && !resetMode && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">{notice}</p>}
        {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
        {resetSent ? (
          <p className="rounded-lg border border-primary/35 bg-accent p-3 text-sm" role="status">Если аккаунт существует, на указанную почту отправлена ссылка для сброса пароля. Проверьте входящие и папку «Спам».</p>
        ) : (
          <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{resetMode ? 'Отправить ссылку' : 'Войти'}</Button>
        )}
        {resetMode ? (
          <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => changeMode(false)}>Вернуться ко входу</Button>
        ) : (
          <p className="text-center text-xs text-muted-foreground">Регистрации нет. Доступ выдаёт владелец аккаунта.</p>
        )}
      </form>
    </div>
  );
}
