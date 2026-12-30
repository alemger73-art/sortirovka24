import { useParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import NewsArticle from '@/components/news/NewsArticle';
import NewsFeed from '@/components/news/NewsFeed';
import '@/styles/dam-night.css';
import '@/styles/account.css';
import '@/styles/district-news.css';

export default function UsefulPage() {
  const { slug } = useParams();
  return <Layout tone="night">{slug ? <NewsArticle slug={slug} /> : <NewsFeed />}</Layout>;
}
