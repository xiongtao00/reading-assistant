"use client";

import Link from 'next/link';
import { Globe, LogIn, Moon, Settings, Sun } from 'lucide-react';
import { authClientReact } from '@libs/auth/authClient';
import { useTheme } from '@libs/react-shared/hooks/use-theme';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@libs/react-shared/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@libs/react-shared/ui/avatar';
import { useTranslation } from '@/hooks/use-translation';

export function ReaderToolbarActions() {
  const { t, locale, locales, changeLocale } = useTranslation();
  const { data: session, isPending } = authClientReact.useSession();
  const { theme, setTheme } = useTheme();
  const user = session?.user;
  const languageLabel = t.header.mobile.languageSelection;
  const themeLabel = t.header.mobile.themeSettings;
  const languages = locales.map(value => <DropdownMenuItem key={value} onClick={() => changeLocale(value)} aria-current={locale === value ? 'true' : undefined}>{value === 'en' ? t.header.language.english : t.header.language.chinese}</DropdownMenuItem>);
  const themeAction = <DropdownMenuItem onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Sun size={16}/>{themeLabel}</DropdownMenuItem>;
  return <div className="reader-account-actions">
    {!user && <>
      <DropdownMenu><DropdownMenuTrigger asChild><button className="upload-button reading-icon-action" aria-label={languageLabel} title={languageLabel}><Globe size={16}/></button></DropdownMenuTrigger><DropdownMenuContent align="end">{languages}</DropdownMenuContent></DropdownMenu>
      <button className="upload-button reading-icon-action" aria-label={themeLabel} title={themeLabel} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={16}/> : <Moon size={16}/>}</button>
    </>}
    {isPending ? <span className="reader-account-pending" aria-busy="true"/> : user ? <DropdownMenu>
      <DropdownMenuTrigger asChild><button className="reader-avatar-trigger" aria-label={t.header.userMenu.personalSettings} title={user.name || user.email}>
        <Avatar className="h-7 w-7"><AvatarImage src={user.image || ''} alt=""/><AvatarFallback>{(user.name || user.email || '').slice(0, 1)}</AvatarFallback></Avatar>
      </button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{user.name || user.email}</DropdownMenuLabel>
        <DropdownMenuSeparator/><DropdownMenuLabel>{languageLabel}</DropdownMenuLabel>{languages}
        <DropdownMenuSeparator/>{themeAction}
        <DropdownMenuItem asChild><Link href={`/${locale}/dashboard`}><Settings size={16}/>{t.header.userMenu.personalSettings}</Link></DropdownMenuItem>
        <DropdownMenuSeparator/><DropdownMenuItem onClick={() => void authClientReact.signOut()}>{t.header.auth.signOut}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu> : <Link className="upload-button reading-icon-action" href={`/${locale}/signin`} aria-label={t.header.auth.signIn} title={t.header.auth.signIn}><LogIn size={16}/></Link>}
  </div>;
}
