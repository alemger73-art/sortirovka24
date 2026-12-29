import { useCallback } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';

/** Two languages side by side: `say('Мои заказы', 'Тапсырыстарым')`. */
export function useSay(): (ru: string, kz: string) => string {
  const { lang } = useLanguage();
  return useCallback((ru, kz) => (lang === 'kz' ? kz : ru), [lang]);
}
