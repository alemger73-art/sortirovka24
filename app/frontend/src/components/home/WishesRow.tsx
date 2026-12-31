/** The door from the home page to «Карта желаний 2027». */
import { Link } from 'react-router-dom';
import { useSay } from '@/hooks/useSay';
import { useWishesOpen } from '@/hooks/useWishesOpen';

export default function WishesRow() {
  const say = useSay();
  if (!useWishesOpen()) return null;
  return (
    <Link to="/zhelaniya" className="hm-contest hm-wishes">
      <img src="/wishes/world/star.webp" alt="" width={150} height={150} />
      <span className="hm-contest-text"><b>{say('Карта желаний 2027', 'Тілек картасы 2027')}</b><small>{say('Загадайте желание на Новый год', 'Жаңа жылға тілек айтыңыз')}</small></span>
      <span className="hm-button">{say('Загадать', 'Тілек айту')}</span>
    </Link>
  );
}
