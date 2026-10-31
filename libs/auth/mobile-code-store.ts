import { and, eq, gt } from 'drizzle-orm';
import { db, verification } from '@libs/database';
import type { MobileCodeRecord, MobileCodeStore } from './mobile-code';

export const mobileCodeStore: MobileCodeStore = {
  async put(key, value) {
    await db.insert(verification).values({ id: `reading-mobile:${key}`, identifier: value.challenge, value: JSON.stringify(value), expiresAt: new Date(value.expiresAt), createdAt: new Date(), updatedAt: new Date() });
  },
  async consume(key, challenge, now) {
    // DELETE ... RETURNING makes concurrent redemption single-use across workers.
    const rows = await db.delete(verification).where(and(eq(verification.id, `reading-mobile:${key}`), eq(verification.identifier, challenge), gt(verification.expiresAt, new Date(now)))).returning({ value: verification.value });
    if (!rows[0]) return null;
    return JSON.parse(rows[0].value) as MobileCodeRecord;
  },
};
