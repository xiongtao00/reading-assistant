import type { ReadingFormat } from '../../config/reading';
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, readingCard } from "@libs/database";
import { eq } from "drizzle-orm";

type Book = { id: string; title: string; format: ReadingFormat; paragraphs: Array<{ id: string; text: string; locator?: { page?: number; href?: string } }>; createdAt: string };
type Card = { id: string; bookId: string; question: string; answer: string; evaluation: unknown; favorite: boolean; createdAt: string };
type Store = { books: Book[]; cards: Card[] };

const filePath = path.join(process.cwd(), "data", "reading.json");
async function load(): Promise<Store> { try { return JSON.parse(await readFile(filePath, "utf8")) as Store; } catch { return { books: [], cards: [] }; } }
async function save(store: Store) { await mkdir(path.dirname(filePath), { recursive: true }); await writeFile(filePath, JSON.stringify(store, null, 2)); }
export async function saveBook(book: Omit<Book, "id" | "createdAt">) { const store = await load(); const item = { ...book, id: crypto.randomUUID(), createdAt: new Date().toISOString() }; store.books.push(item); await save(store); return item; }
export async function listBooks() { return (await load()).books; }
export async function saveCard(card: Omit<Card, "id" | "createdAt">) {
  try {
    const existing = await db.select().from(readingCard).where(eq(readingCard.question, card.question)).limit(1);
    const evaluation = { ...(card.evaluation as Record<string, unknown>), favorite: card.favorite };
    if (existing[0]) {
      const [updated] = await db.update(readingCard).set({ answer: card.answer, evaluation }).where(eq(readingCard.id, existing[0].id)).returning();
      return { ...updated, favorite: card.favorite };
    }
    const [created] = await db.insert(readingCard).values({ id: crypto.randomUUID(), bookId: card.bookId, question: card.question, answer: card.answer, evaluation }).returning();
    return { ...created, favorite: card.favorite };
  } catch {
    const store = await load(); const existing = store.cards.find((item) => item.bookId === card.bookId && item.question === card.question); if (existing) { Object.assign(existing, card); await save(store); return existing; } const item = { ...card, id: crypto.randomUUID(), createdAt: new Date().toISOString() }; store.cards.push(item); await save(store); return item;
  }
}
export async function listCards() { try { const rows = await db.select().from(readingCard); return rows.map((row) => ({ ...row, favorite: Boolean((row.evaluation as Record<string, unknown>)?.favorite) })); } catch { return (await load()).cards; } }
