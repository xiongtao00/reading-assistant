"use client";
import { createContext, useContext, type ReactNode } from 'react';
import { en } from '../i18n/locales/en';

const ReadingTranslations = createContext<typeof en>(en);

export function ReadingTranslationProvider({ translations, children }: { translations: typeof en; children: ReactNode }) {
  return <ReadingTranslations.Provider value={translations}>{children}</ReadingTranslations.Provider>;
}

export function useTranslation() {
  return { t: useContext(ReadingTranslations) };
}
