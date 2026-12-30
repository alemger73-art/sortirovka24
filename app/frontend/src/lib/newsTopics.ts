import { Bus, CalendarDays, ChartNoAxesColumn, CloudSun, House, Info, Trophy, type LucideIcon } from 'lucide-react';

export type TopicId = 'transport' | 'events' | 'useful' | 'utilities' | 'weather' | 'sport' | 'polls';
export interface Topic { id: TopicId; ru: string; kz: string; icon: LucideIcon }

/** The same ids as in backend/services/useful.py. */
export const TOPICS: Topic[] = [
  { id: 'transport', ru: 'Транспорт', kz: 'Көлік', icon: Bus },
  { id: 'events', ru: 'События', kz: 'Оқиғалар', icon: CalendarDays },
  { id: 'useful', ru: 'Полезно знать', kz: 'Білген жөн', icon: Info },
  { id: 'utilities', ru: 'ЖКХ', kz: 'ТҮКШ', icon: House },
  { id: 'weather', ru: 'Погода', kz: 'Ауа райы', icon: CloudSun },
  { id: 'sport', ru: 'Спорт', kz: 'Спорт', icon: Trophy },
  { id: 'polls', ru: 'Опросы', kz: 'Сауалнама', icon: ChartNoAxesColumn },
];

export const readTopics = (raw: string | null): TopicId[] => TOPICS.filter((t) => (raw || '').split(',').includes(t.id)).map((t) => t.id);
