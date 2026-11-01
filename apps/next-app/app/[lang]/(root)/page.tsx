"use client";
import { ReaderToolbarActions } from "@/components/reader-toolbar-actions";
import { Logo } from "@/components/ui/logo";
import { authClientReact } from '@libs/auth/authClient';
import { ReadingWorkspaceView } from '@libs/reading-ui/workspace-view';
import { ReadingTranslationProvider } from '@libs/reading-ui/translation';
import { useTranslation } from '@/hooks/use-translation';

export default function Home() {
  const { data: session, isPending } = authClientReact.useSession();
  const { t } = useTranslation();
  return <ReadingTranslationProvider translations={t}><ReadingWorkspaceView accountId={session?.user?.id} sessionPending={isPending} showHeader={false} toolbarLogo={<Logo size="sm" variant="icon-only" />} toolbarActions={<ReaderToolbarActions />}/></ReadingTranslationProvider>;
}
