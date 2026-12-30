/** Routes where the global mobile bottom tab bar is hidden. */
const HIDDEN_BOTTOM_NAV_PREFIXES = [
  '/admin',
  '/account',
  '/login',
  '/register',
  '/auth/callback',
  '/login/google/callback',
  '/gastronom',
  '/volna',
  '/apteka',
  '/food/courier',
  '/food/park',
  '/legal',
];

export function shouldShowBottomNav(pathname: string): boolean {
  return !HIDDEN_BOTTOM_NAV_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export type TabId = 'home' | 'food' | 'favorites' | 'profile';

/** Which bottom tab the page belongs to; sections opened from the home tiles highlight none. */
export function activeTab(pathname: string): TabId | null {
  if (['/', '/services', '/more'].includes(pathname) || pathname.startsWith('/useful')) return 'home';
  if (pathname === '/favorites') return 'favorites';
  if (pathname.startsWith('/food')) return 'food';
  if (pathname.startsWith('/cabinet')) return 'profile';
  return null;
}
