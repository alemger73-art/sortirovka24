/** Every service of the district in one list: the home tiles, the «Все сервисы» catalogue and the search all read it.
 *  A switched-off section either leads to the page that does the same job now or is not shown at all. */
import {
  AlertTriangle, Building2, Bug, Bus, Gift, HelpCircle, History, Home, Mail, Scissors, Shield, ShoppingBag, Store, Wine, Hammer, Cross,
  type LucideIcon,
} from 'lucide-react';
import { COMING_SOON, type ModuleKey } from '@/config/modules';

export type ServiceGroup = 'shopping' | 'district' | 'home' | 'project' | 'planned';
/** Either a drawn 3D picture from /home/icons or a line icon on a coloured plate. */
export type ServiceArt = { picture: string } | { icon: LucideIcon; tone: string };

export interface Service {
  id: string;
  ru: string;
  kz: string;
  to: string;
  group: ServiceGroup;
  art: ServiceArt;
  /** What people type when they look for it. */
  words: string;
}
interface Definition extends Service {
  module?: ModuleKey;
  /** Where the section leads while its module is off. */
  fallback?: { to: string; module?: ModuleKey };
}
export interface PlannedService { id: string; ru: string; kz: string; picture: string }

const picture = (name: string): ServiceArt => ({ picture: `/home/icons/${name}.webp` });
const line = (icon: LucideIcon, tone: string): ServiceArt => ({ icon, tone });

const SERVICES: Definition[] = [
  { id: 'food', ru: 'Еда', kz: 'Тамақ', to: '/food', module: 'food', group: 'shopping', art: picture('food'), words: 'поесть покушать кушать перекус обед ужин заказать пицца бургер манты лагман доставка еды меню dam alem дам алем кафе роллы чай обед ужин кола тамақ мәзір' },
  { id: 'shops', ru: 'Магазины', kz: 'Дүкендер', to: '/shops', module: 'business', group: 'shopping', art: picture('shops'), words: 'магазин купить товары цветы салют фейерверк подарок ракета cvetok дүкен гүл' },
  { id: 'gastronom', ru: 'Гастроном', kz: 'Гастроном', to: '/gastronom', module: 'gastronom', group: 'shopping', art: line(ShoppingBag, '#2e9e5b'), words: 'продукты супермаркет азық-түлік' },
  { id: 'pharmacy', ru: 'Аптека', kz: 'Дәріхана', to: '/apteka', module: 'pharmacy', group: 'shopping', art: line(Cross, '#1f9d8f'), words: 'лекарства таблетки дәрі' },
  { id: 'prorab', ru: 'Прораб', kz: 'Прораб', to: '/prorab', module: 'prorab', group: 'shopping', art: line(Hammer, '#b7791f'), words: 'стройматериалы инструмент құрылыс' },
  { id: 'volna', ru: 'Волна', kz: 'Волна', to: '/volna', module: 'volna', group: 'shopping', art: line(Wine, '#7c5cd6'), words: 'напитки сусын' },

  { id: 'news', ru: 'Новости', kz: 'Жаңалықтар', to: '/news', module: 'news', fallback: { to: '/useful' }, group: 'district', art: picture('news'), words: 'полезно знать события что нового законы выплаты жаңалық оқиға' },
  { id: 'announcements', ru: 'Объявления', kz: 'Хабарландыру', to: '/announcements', module: 'announcements', group: 'district', art: picture('ads'), words: 'продам куплю отдам барахолка работа вакансия подать объявление сатамын жұмыс' },
  { id: 'housing', ru: 'Жильё', kz: 'Тұрғын үй', to: '/real-estate', module: 'real_estate', fallback: { to: '/announcements?type=rent', module: 'announcements' }, group: 'district', art: picture('home'), words: 'квартира дом аренда сдам сниму недвижимость помещение комната пәтер үй жалға' },
  { id: 'masters', ru: 'Мастера', kz: 'Шеберлер', to: '/masters', module: 'masters', fallback: { to: '/announcements?type=services', module: 'announcements' }, group: 'district', art: picture('masters'), words: 'ремонт сантехник электрик услуги уборка грузчики шебер жөндеу қызмет' },
  { id: 'directory', ru: 'Справочник', kz: 'Анықтамалық', to: '/directory', module: 'directory', group: 'district', art: picture('directory'), words: 'телефоны адреса поликлиника больница школа аварийная организации телефон мекенжай' },
  { id: 'contest', ru: 'Новогодний конкурс', kz: 'Жаңажылдық байқау', to: '/konkurs', group: 'district', art: picture('cup'), words: 'конкурс голосовать новогодняя сортировка двор снеговик дауыс байқау' },
  { id: 'salons', ru: 'Салоны красоты', kz: 'Сұлулық салондары', to: '/salons', module: 'salons', group: 'district', art: line(Scissors, '#d2588d'), words: 'парикмахер маникюр стрижка шаштараз' },
  { id: 'transport', ru: 'Транспорт', kz: 'Көлік', to: '/transport', module: 'transport', group: 'district', art: line(Bus, '#2f8f6b'), words: 'автобус расписание маршрут кесте' },
  { id: 'inspectors', ru: 'Участковые', kz: 'Учаскелік', to: '/inspectors', module: 'inspectors', group: 'district', art: line(Shield, '#5b7086'), words: 'полиция участковый' },
  { id: 'complaints', ru: 'Жалобы жителей', kz: 'Тұрғындар шағымы', to: '/complaints', module: 'complaints', group: 'district', art: line(AlertTriangle, '#d25353'), words: 'жалоба проблема яма свет шағым' },
  { id: 'questions', ru: 'Вопросы и ответы', kz: 'Сұрақ-жауап', to: '/questions', module: 'questions', group: 'district', art: line(HelpCircle, '#2a93a8'), words: 'вопрос ответ сұрақ' },
  { id: 'history', ru: 'История района', kz: 'Аудан тарихы', to: '/history', module: 'history', group: 'district', art: line(History, '#8a7460'), words: 'история тарих' },

  { id: 'dom', ru: 'Мой дом', kz: 'Менің үйім', to: '/dom', group: 'home', art: line(Home, '#5a6be0'), words: 'соседи подъезд авария көрші' },
  { id: 'surveys', ru: 'Опросы за бонусы', kz: 'Бонусқа сауалнама', to: '/surveys', group: 'home', art: line(Gift, '#d9952b'), words: 'опрос бонусы сауалнама' },
  { id: 'toy', ru: 'Приглашение на той', kz: 'Тойға шақыру', to: '/toy', module: 'toy', group: 'home', art: line(Mail, '#cf5470'), words: 'свадьба приглашение шақыру' },

  { id: 'partners', ru: 'Партнёры района', kz: 'Аудан серіктестері', to: '/partners', module: 'business', group: 'project', art: line(Store, '#2e9e7a'), words: 'кровля крыша автошкола услуги рядом серіктес' },
  { id: 'business', ru: 'Для бизнеса', kz: 'Бизнеске', to: '/business', module: 'business', group: 'project', art: line(Building2, '#4f7de0'), words: 'реклама открыть магазин стать партнёром жарнама' },
  { id: 'problem', ru: 'Сообщить о проблеме', kz: 'Мәселе туралы хабарлау', to: '/report-problem', group: 'project', art: line(Bug, '#c98a2b'), words: 'ошибка не работает поддержка идея қате' },
];

export const PLANNED: (PlannedService & { live: 'taxi' | 'pharmacy' | 'gastronom' })[] = [
  { id: 'taxi', ru: 'Такси', kz: 'Такси', picture: '/home/icons/taxi.webp', live: 'taxi' },
  { id: 'pharmacy-delivery', ru: 'Доставка из аптек', kz: 'Дәріханадан жеткізу', picture: '/home/icons/pharmacy.webp', live: 'pharmacy' },
  { id: 'grocery-delivery', ru: 'Доставка продуктов', kz: 'Азық-түлік жеткізу', picture: '/home/icons/grocery.webp', live: 'gastronom' },
];

/** Tiles of the home screen; the last one, «Все сервисы», opens the catalogue. Masters and housing wait there until their sections open. */
export const HOME_TILES = ['food', 'shops', 'announcements', 'news', 'directory'];

type IsEnabled = (module: ModuleKey | null) => boolean;

/** The sections open right now, with switched-off ones replaced or left out. */
export function availableServices(isEnabled: IsEnabled): Service[] {
  return SERVICES.flatMap(({ module, fallback, ...service }) => {
    if (!module || isEnabled(module)) return [service];
    if (fallback && (!fallback.module || isEnabled(fallback.module))) return [{ ...service, to: fallback.to }];
    return [];
  });
}

/** Announced sections that are being filled («Скоро»). */
export function upcomingServices(isEnabled: IsEnabled): Service[] {
  return SERVICES.filter((s) => s.module && !isEnabled(s.module) && COMING_SOON[s.module]);
}

const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е').trim();

/** Services whose name or synonyms contain every typed word («пицц» → «Еда»); names go first. */
export function findServices(services: Service[], query: string): Service[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const inName = (s: Service) => words.every((w) => plain(`${s.ru} ${s.kz}`).includes(w));
  const inWords = (s: Service) => { const all = plain(`${s.ru} ${s.kz} ${s.words}`); return words.every((w) => all.includes(w)); };
  return [...services.filter(inName), ...services.filter((s) => !inName(s) && inWords(s))];
}
