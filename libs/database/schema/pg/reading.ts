import { InferSelectModel, InferInsertModel } from "drizzle-orm";
import { pgTable, text, timestamp, jsonb, integer } from "drizzle-orm/pg-core";
import { user } from "./user";
export const readingBook = pgTable("reading_book", { id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), title: text("title").notNull(), format: text("format").notNull(), paragraphs: jsonb("paragraphs").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull() });
export const readingCard = pgTable("reading_card", { id: text("id").primaryKey(), userId: text("user_id").references(() => user.id, { onDelete: "cascade" }), bookId: text("book_id").notNull(), question: text("question").notNull(), answer: text("answer").notNull(), evaluation: jsonb("evaluation").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull() });
export type ReadingBook = InferSelectModel<typeof readingBook>; export type NewReadingBook = InferInsertModel<typeof readingBook>; export type ReadingCard = InferSelectModel<typeof readingCard>; export type NewReadingCard = InferInsertModel<typeof readingCard>;

export const readingDocument = pgTable("reading_document", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(),
  fingerprint: text("fingerprint").notNull(), title: text("title").notNull(), format: text("format").notNull(),
  state: jsonb("state").notNull(), revision: integer("revision").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// One immutable import per file identity. A future refreshed web document gets a new identity.
export const readingImportSnapshot = pgTable("reading_import_snapshot", {
  documentId: text("document_id").primaryKey().references(() => readingDocument.id, { onDelete: "cascade" }),
  snapshotId: text("snapshot_id").notNull(),
  parserId: text("parser_id").notNull(), parserVersion: text("parser_version").notNull(),
  modelVersion: integer("model_version").notNull(), payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
