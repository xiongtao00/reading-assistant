import { InferSelectModel, InferInsertModel } from "drizzle-orm";
import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./user";
export const readingBook = sqliteTable("reading_book", { id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), title: text("title").notNull(), format: text("format").notNull(), paragraphs: text("paragraphs", { mode: "json" }).notNull(), createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()) });
export const readingCard = sqliteTable("reading_card", { id: text("id").primaryKey(), userId: text("user_id").references(() => user.id, { onDelete: "cascade" }), bookId: text("book_id").notNull(), question: text("question").notNull(), answer: text("answer").notNull(), evaluation: text("evaluation", { mode: "json" }).notNull(), createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()) });
export type ReadingBook = InferSelectModel<typeof readingBook>; export type NewReadingBook = InferInsertModel<typeof readingBook>; export type ReadingCard = InferSelectModel<typeof readingCard>; export type NewReadingCard = InferInsertModel<typeof readingCard>;

export const readingDocument = sqliteTable("reading_document", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(),
  fingerprint: text("fingerprint").notNull(), storageKey: text("storage_key"), title: text("title").notNull(), format: text("format").notNull(),
  state: text("state", { mode: "json" }).notNull(), syncMode: text("sync_mode").notNull().default("local"), revision: integer("revision").notNull().default(0),
  deletedAt: integer("deleted_at", { mode: "timestamp" }), purgeAt: integer("purge_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

export const readingDocumentVersion = sqliteTable("reading_document_version", {
  id: text("id").primaryKey(), documentId: text("document_id").notNull().references(() => readingDocument.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(), createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, table => [uniqueIndex("reading_document_version_content_idx").on(table.documentId, table.fingerprint)]);

// One immutable import per file identity. A future refreshed web document gets a new identity.
export const readingImportSnapshot = sqliteTable("reading_import_snapshot", {
  documentId: text("document_id").primaryKey().references(() => readingDocument.id, { onDelete: "cascade" }),
  snapshotId: text("snapshot_id").notNull(),
  parserId: text("parser_id").notNull(), parserVersion: text("parser_version").notNull(),
  modelVersion: integer("model_version").notNull(), payload: text("payload", { mode: "json" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});
export const readingSyncOperation = sqliteTable("reading_sync_operation", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), documentId: text("document_id").notNull().references(() => readingDocument.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(), deletedIds: text("deleted_ids", { mode: "json" }).notNull().$default(() => []), createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, table => [index("reading_sync_operation_document_idx").on(table.ownerId, table.documentId)]);

export const readingWebPage = sqliteTable("reading_web_page", {
  documentId: text("document_id").primaryKey().references(() => readingDocument.id, { onDelete: "cascade" }),
  url: text("url").notNull(), fetchedAt: text("fetched_at").notNull(), checkedAt: text("checked_at").notNull(),
}, table => [index("reading_web_page_url_idx").on(table.url)]);
export const readingWebImage = sqliteTable("reading_web_image", {
  id: text("id").primaryKey(), documentId: text("document_id").notNull().references(() => readingDocument.id, { onDelete: "cascade" }),
  path: text("path").notNull(), mediaType: text("media_type").notNull(), data: text("data").notNull(),
});
