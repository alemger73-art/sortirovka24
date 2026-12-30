/** After a vote: the rink is open, DAM ALEM is next to it. Real dishes of the menu, only while the kitchen takes orders. */
import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSay } from '@/hooks/useSay';
import { track } from '@/lib/analytics';
import { kitchenStatus, loadHomeMenu, money, type HomeDish } from '@/lib/homeFood';
import '@/styles/after-vote-food.css';

const RINK = { opens: 12, closes: 22 };
const almatyHour = () => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Almaty' }).format(new Date()));

/** Dishes to show, or null: no kitchen now, no menu — nothing to offer. */
export function useAfterVoteFood(): HomeDish[] | null {
  const [dishes, setDishes] = useState<HomeDish[] | null>(null);
  useEffect(() => {
    let live = true;
    loadHomeMenu().then((menu) => {
      if (live && kitchenStatus(menu.settings)?.open && menu.dishes.length) setDishes(menu.dishes.slice(0, 3));
    }).catch(() => { /* the vote page works without the menu */ });
    return () => { live = false; };
  }, []);
  return dishes;
}

export default function AfterVoteFood({ dishes, place }: { dishes: HomeDish[]; /** Where it is shown, for the statistics. */ place: 'sheet' | 'page' }) {
  const say = useSay();
  const hour = almatyHour();
  const rink = hour >= RINK.opens && hour < RINK.closes;
  useEffect(() => { track('vote_food_shown', { place }); }, [place]);
  const clicked = (dish?: string) => () => track('vote_food_click', { place, dish });
  return (
    <section className="avf" data-testid="after-vote-food">
      <h3>{rink ? say('Каток открыт до 22:00', 'Мұз айдыны 22:00-ге дейін ашық') : say('Проголодались?', 'Қарныңыз ашты ма?')}</h3>
      <p>{rink ? say('Горячая еда и чай — в DAM ALEM рядом со льдом. Или закажите домой.', 'Ыстық тамақ пен шай — мұз айдынының жанындағы DAM ALEM-де. Немесе үйге тапсырыс беріңіз.')
        : say('DAM ALEM готовит прямо сейчас и привезёт домой.', 'DAM ALEM дәл қазір дайындап, үйге жеткізеді.')}</p>
      <ul>
        {dishes.map((d) => (
          <li key={d.id}><Link to={`/food#product=${d.id}`} onClick={clicked(d.name)}><img src={d.image} alt="" loading="lazy" /><span>{d.name}</span><b>{money(d.price)}</b></Link></li>
        ))}
      </ul>
      <Link className="avf-menu" to="/food" onClick={clicked()}>{say('Открыть меню', 'Мәзірді ашу')}<ChevronRight aria-hidden="true" /></Link>
    </section>
  );
}
