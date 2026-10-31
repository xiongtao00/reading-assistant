# Reading Assistant Mobile

This is the Capacitor host for the shared Next.js reading client. Run the
Next.js production export first, then `pnpm --dir apps/mobile sync` and open
the iOS project with `pnpm --dir apps/mobile open:ios`.

Native capabilities are intentionally kept behind the shared platform adapter:
file import uses Filesystem, sharing uses Share, and login uses Browser with a
validated app deep link. The web app remains the source of the reader UI and
API client.
