import { getDialect } from "../shared/dialect";
import * as pg from "./pg/reading";
import * as sqlite from "./sqlite/reading";
export type { ReadingBook, NewReadingBook, ReadingCard, NewReadingCard } from "./pg/reading";
const impl = (getDialect() === "sqlite" || getDialect() === "d1" ? sqlite : pg) as typeof pg;
export const readingBook = impl.readingBook; export const readingCard = impl.readingCard;

export const readingDocument = impl.readingDocument;
export const readingDocumentVersion = impl.readingDocumentVersion;
export const readingSyncOperation = impl.readingSyncOperation;

export const readingImportSnapshot = impl.readingImportSnapshot;

export const readingWebPage = impl.readingWebPage;
export const readingWebImage = impl.readingWebImage;
