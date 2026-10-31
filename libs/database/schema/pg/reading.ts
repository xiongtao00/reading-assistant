import { InferSelectModel, InferInsertModel } from "drizzle-orm";
import { pgTable, text, timestamp, jsonb, integer, index, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./user";
export const readingBook = pgTable("reading_book", { id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), title: text("title").notNull(), format: text("format").notNull(), paragraphs: jsonb("paragraphs").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull() });
export const readingCard = pgTable("reading_card", { id: text("id").primaryKey(), userId: text("user_id").references(() => user.id, { onDelete: "cascade" }), bookId: text("book_id").notNull(), question: text("question").notNull(), answer: text("answer").notNull(), evaluation: jsonb("evaluation").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull() });
export type ReadingBook = InferSelectModel<typeof readingBook>; export type NewReadingBook = InferInsertModel<typeof readingBook>; export type ReadingCard = InferSelectModel<typeof readingCard>; export type NewReadingCard = InferInsertModel<typeof readingCard>;

export const readingDocument = pgTable("reading_document", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(),
  fingerprint: text("fingerprint").notNull(), storageKey: text("storage_key"), title: text("title").notNull(), format: text("format").notNull(),
  state: jsonb("state").notNull(), syncMode: text("sync_mode").notNull().default("local"), revision: integer("revision").notNull().default(0),
  deletedAt: timestamp("deleted_at", { withTimezone: true }), purgeAt: timestamp("purge_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const readingDocumentVersion = pgTable("reading_document_version", {
  id: text("id").primaryKey(), documentId: text("document_id").notNull().references(() => readingDocument.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [uniqueIndex("reading_document_version_content_idx").on(table.documentId, table.fingerprint)]);

// One immutable import per file identity. A future refreshed web document gets a new identity.
export const readingImportSnapshot = pgTable("reading_import_snapshot", {
  documentId: text("document_id").primaryKey().references(() => readingDocument.id, { onDelete: "cascade" }),
  snapshotId: text("snapshot_id").notNull(),
  parserId: text("parser_id").notNull(), parserVersion: text("parser_version").notNull(),
  modelVersion: integer("model_version").notNull(), payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
export const readingSyncOperation = pgTable("reading_sync_operation", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), documentId: text("document_id").notNull().references(() => readingDocument.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(), deletedIds: jsonb("deleted_ids").notNull().default([]), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("reading_sync_operation_document_idx").on(table.ownerId, table.documentId)]);

export const readingWebPage = pgTable("reading_web_page", {
  documentId: text("document_id").primaryKey().references(() => readingDocument.id, { onDelete: "cascade" }),
  url: text("url").notNull(), fetchedAt: text("fetched_at").notNull(), checkedAt: text("checked_at").notNull(),
}, table => [index("reading_web_page_url_idx").on(table.url)]);
export const readingWebImage = pgTable("reading_web_image", {
  id: text("id").primaryKey(), documentId: text("document_id").notNull().references(() => readingDocument.id, { onDelete: "cascade" }),
  path: text("path").notNull(), mediaType: text("media_type").notNull(), data: text("data").notNull(),
});
