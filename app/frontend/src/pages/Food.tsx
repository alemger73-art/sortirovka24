/** DÄM ALEM: menu, cart and checkout. The page keeps the order's state and rules, the screens live in components/dam. */
import { useState, useEffect, useMemo, useCallback, useLayoutEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Gift, Heart, MapPin, Store } from 'lucide-react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import RepeatSheet from '@/components/dam/RepeatSheet';
import { reviewRepeat, takeRepeat, type RepeatReview } from '@/lib/repeatOrder';
import LoadErrorState from '@/components/LoadErrorState';
import AddressSheet, { type AddressAnswer, type AddressForm } from '@/components/dam/AddressSheet';
import BonusSheet from '@/components/dam/BonusSheet';
import BonusSwitch, { bonusWord } from '@/components/dam/BonusSwitch';
import CartScreen, { type CartLineView } from '@/components/dam/CartScreen';
import CorporateSets, { setContents, shortSetName } from '@/components/dam/CorporateSets';
import CategoriesSheet from '@/components/dam/CategoriesSheet';
import CategoryBar, { type Category } from '@/components/dam/CategoryBar';
import CheckoutScreen from '@/components/dam/CheckoutScreen';
import ContactSheet from '@/components/dam/ContactSheet';
import DamNav from '@/components/dam/DamNav';
import DishCard, { type DishCardView } from '@/components/dam/DishCard';
import DishScreen from '@/components/dam/DishScreen';
import DoneScreen, { type DoneOrder } from '@/components/dam/DoneScreen';
import InfoSheet from '@/components/dam/InfoSheet';
import MenuSearch from '@/components/dam/MenuSearch';
import MenuSkeleton from '@/components/dam/MenuSkeleton';
import Offers, { type Offer } from '@/components/dam/Offers';
import ProfilePanel from '@/components/dam/ProfilePanel';
import Row from '@/components/dam/Row';
import Segmented from '@/components/dam/Segmented';
import StoreHeader, { type Kitchen } from '@/components/dam/StoreHeader';
import type { SummaryLine } from '@/components/dam/SummaryCard';
import TimeSheet from '@/components/dam/TimeSheet';
import { checkoutConfig, scheduleISO, useCheckoutConfig } from '@/components/damalem/PreorderFields';
import { LEGAL_OPERATOR, LEGAL_VERSION } from '@/content/legal';
import { useLanguage } from '@/contexts/LanguageContext';
import { useOverlay } from '@/hooks/useOverlay';
import { useStoreTranslations, storeCheckoutBlockReason } from '@/i18n/storeTranslations';
import { accountApi, getAccountToken, type SavedAddress } from '@/lib/accountApi';
import { track } from '@/lib/analytics';
import { client, withRetry } from '@/lib/api';
import { fetchWithCache } from '@/lib/cache';
import { apiUrl } from '@/lib/config';
import { splitAddress } from '@/lib/damAddress';
import { DAM_ALEM_BRAND, DAM_ALEM_TAGLINE, findDamAlemRestaurantId } from '@/lib/damAlem';
import { resolveDamAlemItemImage } from '@/lib/damAlemImages';
import { resolveFoodBannerAction, resolveLoyaltyGifts, resolvePromoCodes, type FoodBannerAction } from '@/lib/damAlemMarketing';
import { activeGroups, popularItems, publicMenu, type MenuCatalog, type MenuProduct, type MenuSelection } from '@/lib/damMenu';
import { slotIsFree, slotText } from '@/lib/damTime';
import { isOrderable, type CartItem, type CartItemSelection, type DamTab, type FoodCategory, type FoodItem, type PaymentMethod, type ReceiveMethod } from '@/lib/damTypes';
import { searchDishes } from '@/lib/dishSearch';
import { parseFeaturedSets, pickSets } from '@/lib/featuredSets';
import { fetchFoodRestaurantsList } from '@/lib/foodAdminApi';
import { foodBannerCtaLabel, isFoodBanner } from '@/lib/foodBannerActions';
import { saveFoodCart, loadFoodCart, clearFoodCartStorage, FOOD_MENU_VERSION_KEY } from '@/lib/foodCartStorage';
import { publicOrderErrorMessage } from '@/lib/foodCheckoutGuards';
import { saveFoodCheckoutReturn, takeFoodCheckoutReturn } from '@/lib/foodCheckoutReturn';
import { fetchFoodDeliveryQuote, validateFoodPromo, type FoodDeliveryQuote } from '@/lib/foodDeliveryApi';
import { loadFavoriteIds, saveFavoriteIds } from '@/lib/foodFavorites';
import { calcPromoDiscount, isPromoCurrent } from '@/lib/foodPromo';
import { parseDeliveryZones, DEFAULT_STORE, type DeliveryZone } from '@/lib/gastronomDelivery';
import { availableLoyaltyGiftChoices, isLoyaltyEnabled, nextLoyaltyGift } from '@/lib/gastronomLoyalty';
import { GeolocationError, requestCurrentPosition } from '@/lib/geolocation';
import { kitchenStatus as kitchenNow } from '@/lib/homeFood';
import { getAccountPrefill, isLoggedIn, pushCabinetItem, onAuthChanged, cacheAccountProfile } from '@/lib/localAuth';
import { promoChipLabel } from '@/lib/damAlemMarketing';
import { clientLoyalty, type MyLoyalty } from '@/lib/loyalty';
import { maskedPhone } from '@/lib/maskedPhone';
import { dishAvailable, parsePortionGroups, toDishes, type Dish } from '@/lib/portions';
import '@/styles/dam-night.css';

interface FoodBanner { id: number; title: string; subtitle?: string; banner_text?: string; image_url?: string; button_text?: string; button_url?: string }
interface ModifierGroup { id: number; name: string; type: string; is_required: boolean; min_select: number; max_select: number; sort_order: number; is_active: boolean; }
interface ModifierOption { id: number; group_id: number; name: string; price: number; sort_order: number; is_active: boolean; }
interface ItemModGroupLink { id: number; food_item_id: number; modifier_group_id: number; sort_order: number; }
interface Settings {
  whatsapp_number: string; hero_banner_title: string; hero_banner_subtitle: string;
  hero_banner_image: string; min_order_amount: string; delivery_price: string;
  delivery_zones: string; show_recommendations: string; promo_slides?: string;
  service_fee_rate?: string; free_delivery_from?: string; default_address?: string;
  apartment_delivery_price?: string; apartment_free_from?: string;
  loyalty_enabled?: string; loyalty_gifts?: string;
  delivery_city?: string; delivery_area?: string;
  delivery_time?: string; working_hours?: string; promo_codes?: string;
  store_lat?: string; store_lng?: string;
  [key: string]: string | undefined;
}

interface BrandProfile {
  id: number;
  name: string;
  photo?: string;
  description?: string;
  rating?: number;
  delivery_time?: string;
  min_order?: number;
  whatsapp_phone?: string;
}

interface CreatedOrder {
  id?: number;
  total_amount?: number;
  loyalty_snapshot?: { eligible_amount?: string; bonus_rate?: string; policy?: { earning_enabled?: boolean } } | null;
}

/** Bonuses the server adds after delivery, read from the saved order's own loyalty snapshot. */
function orderCashback(snapshot: CreatedOrder['loyalty_snapshot']): number | null {
  if (!snapshot) return null;
  if (snapshot.policy?.earning_enabled === false) return 0;
  const eligible = Number(snapshot.eligible_amount), rate = Number(snapshot.bonus_rate);
  return Number.isFinite(eligible) && Number.isFinite(rate) ? Math.round(eligible * rate / 100) : null;
}

type BonusRules = Awaited<ReturnType<typeof accountApi.bonusRules>>;
const NO_BONUS_RULES: BonusRules = { enabled: false, tenge_rate: 1, max_order_percent: 0 };

/** Paid on delivery or pickup: no invoices, no prepayment. */
const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: 'Наличными',
  kaspi_transfer: 'Kaspi переводом',
};

function slugifyFoodCategory(text: string): string {
  const s = (text || '')
    .trim()
    .toLowerCase()
    .replace(/[^\w\u0400-\u04FF\s-]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return s || 'category';
}

function categorySlugOf(cat: FoodCategory): string {
  const raw = (cat.slug || '').trim();
  if (raw && raw !== 'category') return raw;
  const fromName = slugifyFoodCategory(cat.name || '');
  if (fromName && fromName !== 'category') return fromName;
  return `cat-${cat.id}`;
}

const DAM_TABS: DamTab[] = ['menu', 'cart', 'checkout', 'favorites', 'profile'];
const parseDamTab = (raw: string | null): DamTab => (DAM_TABS.includes(raw as DamTab) ? (raw as DamTab) : 'menu');

/** «Комбо» is built from the combo flag, «Хиты» from sales: neither is a category of the admin panel. */
const COMBO_ID = -1;
const HITS_ID = 0;
const HITS_SHOWN = 6;
const NEW_DAYS_MS = 14 * 86_400_000;

export default function Food() {
  const st = useStoreTranslations();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseDamTab(searchParams.get('tab'));
  const { t, localized, lang } = useLanguage();
  const kz = lang === 'kz';
  const [sheet, openSheet, closeSheet] = useOverlay('sheet');
  const [dishParam, openDish, closeDish] = useOverlay('dish');
  const [timeNotice, setTimeNotice] = useState('');
  const { data: config, error: configError } = useCheckoutConfig();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const lastChipTap = useRef(0);
  const [categories, setCategories] = useState<FoodCategory[]>([]);
  const [items, setItems] = useState<FoodItem[]>([]);
  const [modOptions, setModOptions] = useState<ModifierOption[]>([]);
  const [repeat, setRepeat] = useState<RepeatReview | null>(null);
  const modGroupsRef = useRef<ModifierGroup[]>([]);
  const modOptionsRef = useRef<ModifierOption[]>([]);
  const itemGroupLinksRef = useRef<ItemModGroupLink[]>([]);
  const [settings, setSettings] = useState<Settings>({
    whatsapp_number: '+77470304096',
    hero_banner_title: DAM_ALEM_BRAND,
    hero_banner_subtitle: DAM_ALEM_TAGLINE,
    hero_banner_image: '',
    min_order_amount: '2000',
    delivery_price: '500',
    delivery_zones: '[]',
    show_recommendations: 'true',
  });
  const cartHydratedRef = useRef(false);
  const menuVersionRef = useRef<string | null>(null);
  const modifiersLoadedRef = useRef(false);
  const modifiersLoadingRef = useRef<Promise<void> | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartAvailabilityNotice, setCartAvailabilityNotice] = useState('');
  const [popularIds, setPopularIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [brandProfile, setBrandProfile] = useState<BrandProfile | null>(null);
  const [promoBanners, setPromoBanners] = useState<FoodBanner[]>([]);
  const [damAlemRestaurantId, setDamAlemRestaurantId] = useState<number | null>(null);
  // Checkout form
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [apartment, setApartment] = useState('');
  const [deliverToApartment, setDeliverToApartment] = useState(false);
  const [comment, setComment] = useState('');
  const [courierNote, setCourierNote] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [preorder,setPreorder]=useState(false),[schedule,setSchedule]=useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<ReceiveMethod>('delivery');
  const [cashGiven, setCashGiven] = useState('');
  const [payment, setPayment] = useState<PaymentMethod>('cash');
  const [orderSuccess, setOrderSuccess] = useState<DoneOrder | null>(null);
  const [orderStatus, setOrderStatus] = useState('new');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryQuote, setDeliveryQuote] = useState<FoodDeliveryQuote | null>(null);
  const [deliveryQuoteLoading, setDeliveryQuoteLoading] = useState(false);
  const [deliveryQuoteError, setDeliveryQuoteError] = useState<string | null>(null);
  const quoteRequestId = useRef(0);
  const quotedAddress = useRef('');
  const [favoriteIds, setFavoriteIds] = useState<number[]>(() => loadFavoriteIds());
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discount: number;
    free_delivery: boolean;
    label: string;
    pending?: boolean;
  } | null>(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const [bonusBalance, setBonusBalance] = useState(0);
  useEffect(() => {
    const code = new URLSearchParams(location.search).get('ref');
    if (code && /^[A-Za-z0-9_-]{16,48}$/.test(code)) sessionStorage.setItem('dam_referral', code);
    const pending = sessionStorage.getItem('dam_referral');
    if (pending && getAccountToken()) void clientLoyalty('/referral', {code:pending}).then(() => sessionStorage.removeItem('dam_referral')).catch(() => { /* Client cabinet exposes the explicit retry and reason. */ });
  }, []);

  const [useBonuses, setUseBonusesState] = useState(false);
  // Bonuses are the customer's money: they are applied by default once the balance is known, until the person
  // unticks them (or a promo code replaces them) — then their choice stands.
  const bonusChoiceMade = useRef(false);
  const setUseBonuses = useCallback((on: boolean) => { bonusChoiceMade.current = true; setUseBonusesState(on); }, []);
  const [selectedGiftId, setSelectedGiftId] = useState<string | null>(null);
  const [bonusRules, setBonusRules] = useState<BonusRules>(NO_BONUS_RULES);
  const BONUS_MAX_PERCENT = bonusRules.max_order_percent;
  const checkoutAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const returnDeliveryAddress = useRef<string | null>(null);
  // Back from sign-in with a full cart: people took the WhatsApp sign-in message for the order itself (23.11.2026),
  // so the order screen says plainly that one step is left and brings them to the address.
  const [justSignedIn, setJustSignedIn] = useState(false);

  useEffect(() => { loadData(); }, []);

  useEffect(() => {
    if (searchParams.get('checkout') !== 'resume' || !isLoggedIn() || loading || cart.length === 0) return;
    const form = takeFoodCheckoutReturn();
    if (form) {
      setDeliveryMethod(form.deliveryMethod === 'delivery' ? 'delivery' : 'pickup');
      setCustomerName(form.customerName);
      setCustomerPhone(form.customerPhone);
      setDeliveryAddress(form.deliveryAddress);
      returnDeliveryAddress.current = form.deliveryMethod === 'delivery' ? form.deliveryAddress : null;
      setApartment(form.apartment);
      setDeliverToApartment(form.deliverToApartment);
      setComment(form.comment);
      setCourierNote(form.courierNote ?? '');
      setPreorder(form.preorder);
      setSchedule(form.schedule);
      setCashGiven(form.cashGiven);
      setPayment(form.payment);
      setSelectedGiftId(form.selectedGiftId);
    }
    const params = new URLSearchParams(searchParams);
    params.delete('checkout');
    setSearchParams(params, { replace: true });
    setJustSignedIn(true);
  }, [searchParams, setSearchParams, loading, cart.length]);

  // Rules are public: the guest also sees the cashback and what signing in would take off this order.
  useEffect(() => { accountApi.bonusRules().then(setBonusRules).catch(() => setBonusRules(NO_BONUS_RULES)); }, []);
  useEffect(() => {
    if (!getAccountToken()) {
      setBonusBalance(0);
      setUseBonusesState(false);
      return;
    }
    clientLoyalty<MyLoyalty>('/me')
      .then((me) => {
        const balance = Number(me?.balance || 0);
        setBonusBalance(balance);
        if (balance > 0 && !bonusChoiceMade.current) setUseBonusesState(true);
      })
      .catch(() => setBonusBalance(0));
  }, [activeTab]);

  useEffect(() => {
    try {
      menuVersionRef.current = localStorage.getItem(FOOD_MENU_VERSION_KEY);
    } catch {
      /* ignore */
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === FOOD_MENU_VERSION_KEY) loadData();
    };
    const onFocus = () => {
      try {
        const v = localStorage.getItem(FOOD_MENU_VERSION_KEY);
        if (v && v !== menuVersionRef.current) {
          menuVersionRef.current = v;
          loadData();
        }
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (!cartHydratedRef.current || items.length === 0) return;
    saveFoodCart(cart);
  }, [cart, items.length]);

  useEffect(() => {
    if (items.length === 0) return;
    if (!cartHydratedRef.current) {
      const restored = loadFoodCart(items);
      if (restored.length > 0) {
        setCart(restored);
        if (restored.some(ci => Object.keys(ci.selections).length > 0)) {
          void loadModifiers();
        }
      }
      cartHydratedRef.current = true;
      return;
    }
    const unavailable = cart.filter(ci => !items.some(i => i.id === ci.item.id && isOrderable(i)));
    if (unavailable.length) setCartAvailabilityNotice(st('Эти блюда закончились и удалены из корзины: {0}. Выберите замену в меню.', [unavailable.map(ci => ci.item.name).join(', ')]));
    setCart(prev => {
      const byId = new Map(items.map(i => [i.id, i]));
      const next = prev
        .map(ci => {
          const fresh = byId.get(ci.item.id);
          if (!fresh || !isOrderable(fresh)) return null;
          return { ...ci, item: fresh };
        })
        .filter(Boolean) as CartItem[];
      return next;
    });
  }, [items]);

  // A signed-in customer is never asked for name and phone again: they come from the account.
  useEffect(() => {
    const apply = () => {
      const prefill = getAccountPrefill();
      if (prefill.name) setCustomerName((v) => v || prefill.name);
      if (prefill.phone) setCustomerPhone((v) => v || prefill.phone);
      return prefill;
    };
    const first = apply();
    if ((!first.name || !first.phone) && getAccountToken()) {
      accountApi.me().then(me => {
        if (me?.id) cacheAccountProfile({ id: me.id, name: me.name, phone: me.phone, email: me.email, avatar: me.avatar });
        apply();
      }).catch(() => { /* the fields stay editable */ });
    }
    return onAuthChanged(() => { apply(); });
  }, []);

  function installMenuModifiers(catalog:MenuCatalog) {
    const groups=catalog.groups as ModifierGroup[];
    const options=catalog.options as ModifierOption[];
    const links=catalog.links;
    modGroupsRef.current=groups;modOptionsRef.current=options;itemGroupLinksRef.current=links;
    setModOptions(options);modifiersLoadedRef.current=true;
  }
  function applyMenuCatalog(c:MenuCatalog) {
    installMenuModifiers(c);
    setCategories(c.categories.map(p=>({...p,icon:'🍽',is_active:true,sort_order:('sort_order' in p?Number(p.sort_order):0)})));
    setItems(c.products.filter(p=>!p.staff_only && !p.archived_at).map(p=>({...p,category_id:p.category_id || 0,description:p.description || '',image_url:p.image_url || '',is_active:p.is_active!==false,is_recommended:!!p.is_popular,weight:p.weight || '',sort_order:p.sort_order || 0})));
  }
  useEffect(()=>{
    const refresh=()=>{if(document.visibilityState==='visible')void publicMenu().then(applyMenuCatalog).catch(()=>{});};
    const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);
    return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);};
  },[]);
  function selectionOf(ci:CartItem):MenuSelection {
    const counts=new Map<number,number>();Object.values(ci.selections).flat().forEach(id=>counts.set(id,(counts.get(id)||0)+1));
    return {choices:ci.choices || [],modifiers:[...counts].map(([option_id,quantity])=>({option_id,quantity}))};
  }
  function productForSelection(item:FoodItem):MenuProduct {
    return item.modifier_groups ? item : {...item,modifier_groups:getGroupsForItem(item.id).map(g=>({...g,options:getOptionsForGroup(g.id)}))};
  }
  function choicePrice(ci:CartItem) {return (ci.choices || []).reduce((sum,c)=>sum+Number(ci.item.combo?.groups.find(g=>g.id===c.group_id)?.options.find(o=>o.item_id===c.item_id)?.surcharge || 0),0);}
  /** «Пепперони ×2, Соус Сырный»: what the customer chose in a set. */
  function choiceNames(ci: CartItem): string[] {
    const counts = new Map<string, number>();
    for (const c of ci.choices || []) {
      const option = ci.item.combo?.groups.find(g => g.id === c.group_id)?.options.find(o => o.item_id === c.item_id);
      if (option?.name) counts.set(option.name, (counts.get(option.name) || 0) + option.quantity);
    }
    return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
  }
  async function loadModifiers(force = false) {
    if (!force && modifiersLoadedRef.current) return;
    if (modifiersLoadingRef.current) {
      await modifiersLoadingRef.current;
      return;
    }

    const CACHE_TTL = 5 * 60 * 1000;
    const cq = (key: string, fn: () => Promise<any>) => fetchWithCache(`food_${key}`, () => withRetry(fn), CACHE_TTL);

    const task = (async () => {
      try {
        const results = await Promise.allSettled([
          cq('mod_groups', () => client.entities.modifier_groups.query({ sort: 'sort_order', limit: 200 })),
          cq('mod_options', () => client.entities.modifier_options.query({ sort: 'sort_order', limit: 1000 })),
          cq('item_groups', () => client.entities.item_modifier_groups.query({ limit: 2000 })),
        ]);
        const extract = (r: PromiseSettledResult<any>) => (r.status === 'fulfilled' ? (r.value?.data?.items || []) : []);

        const groups = extract(results[0])
          .filter((g: ModifierGroup) => g.is_active)
          .map((g: ModifierGroup) => ({
            ...g,
            type: g.type === 'single' ? 'radio' : (g.type === 'multiple' || g.type === 'quantity') ? 'checkbox' : g.type,
          }));
        const options = extract(results[1]).filter((o: ModifierOption) => o.is_active);
        const links = extract(results[2]);
        modGroupsRef.current = groups;
        modOptionsRef.current = options;
        itemGroupLinksRef.current = links;
        
        setModOptions(options);
        
        modifiersLoadedRef.current = true;
      } catch (e) {
        console.warn('[Food] modifiers load failed:', e);
      } finally {
        modifiersLoadingRef.current = null;
      }
    })();

    modifiersLoadingRef.current = task;
    await task;
  }

  async function loadData() {
    modifiersLoadedRef.current = false;
    setLoading(true);
    setLoadError(false);
    const CACHE_TTL = 5 * 60 * 1000;
    const cq = (key: string, fn: () => Promise<any>) => fetchWithCache(`food_${key}`, () => withRetry(fn), CACHE_TTL);
    const catalogHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'App-Host': typeof globalThis !== 'undefined' && (globalThis as any).window?.location?.origin
        ? (globalThis as any).window.location.origin
        : '',
    };
    try {
      const restaurants = await fetchFoodRestaurantsList();
      const rid = findDamAlemRestaurantId(restaurants);
      setDamAlemRestaurantId(rid);
      const brand = rid != null ? restaurants.find(r => r.id === rid) : restaurants[0];
      if (brand) setBrandProfile(brand);

      const restaurantQs = rid != null ? `?restaurant_id=${rid}` : '';
      let configuredCatalog: MenuCatalog | null = null;
      try { configuredCatalog = await publicMenu(); } catch (e) { if ((e as Error & {status?:number}).status!==404) throw e; }
      let cats: FoodCategory[] | null = null;
      let foodItems: FoodItem[] | null = null;
      try {
        const [cRes, pRes] = await Promise.all([
          fetch(apiUrl(`/api/categories${restaurantQs}`), { headers: catalogHeaders }),
          fetch(apiUrl(`/api/products${restaurantQs}`), { headers: catalogHeaders }),
        ]);
        if (cRes.ok && pRes.ok) {
          const cj = await cRes.json();
          const pj = await pRes.json();
          const rawCats = Array.isArray(cj.categories) ? cj.categories : [];
          const mappedCats: FoodCategory[] = rawCats
            .filter((c: any) => {
              const t = String(c.category_type || '').toLowerCase();
              return t !== 'delivery' && t !== 'seasonal' && t !== 'service';
            })
            .map((c: any) => {
            const base: FoodCategory = {
              id: c.id,
              name: c.name,
              slug: c.slug,
              image: c.image,
              icon: (c.image && String(c.image).trim()) ? '' : '🍽',
              sort_order: typeof c.order === 'number' ? c.order : 0,
              is_active: true,
            };
            return { ...base, slug: categorySlugOf(base) };
          });
          const slugById: Record<number, string> = {};
          for (const c of mappedCats) slugById[c.id] = categorySlugOf(c);
          const rawProds = Array.isArray(pj.products) ? pj.products : [];
          foodItems = rawProds
            .filter((p: any) => p.available !== false && !p.staff_only)
            .map((p: any) => ({
              id: p.id,
              category_id: p.category_id,
              name: p.title,
              description: p.description || '',
              price: Number(p.price) || 0,
              image_url: p.image || '',
              is_active: true,
              is_recommended: !!(p.is_popular),
              is_popular: !!(p.is_popular),
              is_combo: !!(p.is_combo),
              weight: p.weight || '',
              sort_order: typeof p.sort_order === 'number' ? p.sort_order : 0,
              category_slug: slugById[p.category_id] || (p.category_slug as string) || '',
            }));
          cats = mappedCats;
        }
      } catch (e) {
        console.warn('[Food] catalog API:', e);
      }

      const results = await Promise.allSettled([
        cats
          ? Promise.resolve({ data: { items: [] as FoodCategory[] } })
          : cq('categories', () => client.entities.food_categories.query({ sort: 'sort_order', limit: 200 })),
        foodItems
          ? Promise.resolve({ data: { items: [] as FoodItem[] } })
          : cq('items', () => client.entities.food_items.query({ sort: 'sort_order', limit: 500 })),
        cq('settings', () => client.entities.food_settings.query({ limit: 50 })),
        cq('banners', () => client.entities.banners.query({ query: { active: true }, sort: '-id', limit: 2000 })),
      ]);
      const extract = (r: PromiseSettledResult<any>) => (r.status === 'fulfilled' ? (r.value?.data?.items || []) : []);

      const filterByRestaurant = <T extends { restaurant_id?: number | null }>(rows: T[]) =>
        rid != null ? rows.filter(r => r.restaurant_id == null || r.restaurant_id === rid) : rows;

      if (configuredCatalog) {
        applyMenuCatalog(configuredCatalog);
      } else if (cats && foodItems) {
        setCategories(cats);
        setItems(foodItems);
      } else {
        const ecats: FoodCategory[] = filterByRestaurant(extract(results[0]) as FoodCategory[]).filter((c: FoodCategory) => {
          if (c.is_active === false) return false;
          const t = String(c.category_type || '').toLowerCase();
          return t !== 'delivery' && t !== 'seasonal' && t !== 'service';
        });
        const eitems: FoodItem[] = filterByRestaurant(extract(results[1]) as FoodItem[])
          .filter((i: FoodItem) => i.is_active !== false && i.available !== false && Number(i.price) > 0)
          .map((i: FoodItem) => ({
            ...i,
            is_popular: i.is_popular ?? i.is_recommended,
            is_combo: i.is_combo ?? false,
          }));
        const slugById: Record<number, string> = {};
        for (const c of ecats) slugById[c.id] = categorySlugOf(c);
        setCategories(ecats);
        setItems(
          eitems.map(it => ({
            ...it,
            category_slug: it.category_slug || slugById[it.category_id] || '',
          }))
        );
      }

      const settingsArr = extract(results[2]);
      const s: Record<string, string> = {};
      settingsArr.forEach((item: any) => {
        if (item.setting_key != null) s[item.setting_key] = item.setting_value ?? '';
      });
      setSettings(prev => ({ ...prev, ...s }));

      const rawBanners = extract(results[3]) as Array<FoodBanner & { link_url?: string; banner_type?: string; active?: boolean }>;
      setPromoBanners(rawBanners
        .filter(b => b.active !== false && isFoodBanner(b))
        // The portal's «DAM ALEM — Доставка еды» shop card only links back here: not needed on this page.
        .filter(b => b.banner_type !== 'shop')
        .map(b => ({
          id: b.id, title: b.title, subtitle: b.subtitle, banner_text: b.banner_text,
          image_url: b.image_url, button_text: b.button_text, button_url: b.button_url || b.link_url,
        })));

      if (!configuredCatalog) void loadModifiers(true);
    } catch (e) {
      console.error('Error loading food data:', e);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  // Parse delivery zones (polygon + legacy radius_km)
  const storeLatNum = useMemo(
    () => parseFloat(settings.store_lat || '') || DEFAULT_STORE[0],
    [settings.store_lat],
  );
  const storeLngNum = useMemo(
    () => parseFloat(settings.store_lng || '') || DEFAULT_STORE[1],
    [settings.store_lng],
  );
  const mapDeliveryZones: DeliveryZone[] = useMemo(
    () => parseDeliveryZones(settings.delivery_zones, storeLatNum, storeLngNum),
    [settings.delivery_zones, storeLatNum, storeLngNum],
  );
  const hasDeliveryZones = mapDeliveryZones.length > 0;

  useEffect(() => { track('food_view'); popularItems().then(setPopularIds).catch(() => { /* the menu order stays */ }); }, []);
  // What people look for in the menu (and don't find) — sent once typing stops.
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    const timer = window.setTimeout(() => {
      const low = q.toLowerCase();
      const results = items.filter(i => `${i.name} ${i.description || ''}`.toLowerCase().includes(low)).length;
      track('search', { area: 'меню', q: q.slice(0, 60), results });
    }, 1500);
    return () => clearTimeout(timer);
  }, [searchQuery, items]);

  const configuredPromos = useMemo(
    () => resolvePromoCodes(settings.promo_codes).filter((promo) => isPromoCurrent(promo)),
    [settings.promo_codes],
  );
  const promoDeepLinkRef = useRef('');
  const [promoDeepLinkCode, setPromoDeepLinkCode] = useState('');
  useEffect(() => {
    const hash = typeof window !== 'undefined'
      ? new URLSearchParams(window.location.hash.replace(/^#\??/, ''))
      : new URLSearchParams();
    const code = (
      searchParams.get('promo') ||
      searchParams.get('code') ||
      hash.get('promo') ||
      hash.get('code') ||
      ''
    ).trim().toUpperCase();
    if (!code || promoDeepLinkRef.current === code) return;
    promoDeepLinkRef.current = code;
    setPromoDeepLinkCode(code);
  }, [searchParams]);

  // Sets for a party: their own section right after the hits (food setting `featured_sets`).
  const featuredSets = useMemo(() => parseFeaturedSets(settings.featured_sets), [settings.featured_sets]);
  const featuredItems = useMemo(() => pickSets(featuredSets, categories, items), [featuredSets, categories, items]);
  const menuCategorySections = useMemo(() => {
    const dishPriority = (name: string) => /лагман|лағман/i.test(name) ? 0 : /манты|манти|мәнті/i.test(name) ? 1 : 2;
    const compareDishes = (a: FoodItem, b: FoodItem) => dishPriority(a.name) - dishPriority(b.name) || (a.sort_order || 0) - (b.sort_order || 0);
    const party = new Set(featuredItems.map(item => item.id));
    const combos = items.filter(item => item.is_combo && !party.has(item.id)).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    const sections = categories.map(category => ({
      category,
      items: items.filter(item => item.category_id === category.id && !item.is_combo && !party.has(item.id)).sort(compareDishes),
    })).filter(section => section.items.length > 0);
    if (combos.length) sections.push({ category: { id: COMBO_ID, name: 'Комбо', slug: 'combo', icon: '', sort_order: -1, is_active: true }, items: combos });
    const sectionPriority = (section: typeof sections[number]) => /горячие\s+блюда|ыстық\s+тағам|вторые\s+блюда/i.test(section.category.name) || section.items.some(item => dishPriority(item.name) < 2) ? 0 : section.category.id === COMBO_ID ? 1 : 2;
    sections.sort((a, b) => sectionPriority(a) - sectionPriority(b) || (a.category.sort_order || 0) - (b.category.sort_order || 0));
    const partyCategory = featuredItems.some(isOrderable) && categories.find(c => c.id === featuredItems[0].category_id);
    return partyCategory ? [{ category: partyCategory, items: featuredItems }, ...sections] : sections;
  }, [categories, items, featuredItems]);
  const portionGroups = useMemo(() => parsePortionGroups(settings.portion_groups), [settings.portion_groups]);
  const nameOf = useCallback((i: FoodItem) => localized(i, 'name') || i.name, [localized]);
  /** Cards of a list: portions of one dish joined, what cannot be ordered now goes last. */
  const dishesOf = useCallback((list: FoodItem[]) => {
    const dishes = toDishes(list, portionGroups, nameOf);
    return [...dishes.filter(dishAvailable), ...dishes.filter(d => !dishAvailable(d))];
  }, [portionGroups, nameOf]);
  // «Хиты»: the owner's marks first, then the best sellers of the last month, then simply the top of the menu.
  const hits = useMemo(() => {
    const byId = new Map(items.map(i => [i.id, i]));
    const ranked = [...items.filter(i => i.is_popular), ...popularIds.flatMap(id => byId.get(id) ?? []), ...menuCategorySections.flatMap(section => section.items).filter(i => !featuredItems.includes(i))];
    const all = toDishes(items, portionGroups, nameOf);
    const seen = new Set<string>();
    return ranked.flatMap(i => {
      const dish = all.find(d => d.portions.some(p => p.id === i.id));
      if (!dish || seen.has(dish.key) || !dishAvailable(dish)) return [];
      seen.add(dish.key);
      return [dish];
    }).slice(0, HITS_SHOWN);
  }, [items, popularIds, menuCategorySections, featuredItems, portionGroups, nameOf]);
  const patchSearch = useCallback((patch: (p: URLSearchParams) => void, replace = false) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      patch(next);
      return next;
    }, { replace });
  }, [setSearchParams]);

  const setActiveTab = useCallback((tab: DamTab, replace = false) => {
    patchSearch(p => {
      p.delete('sheet');
      p.delete('dish');
      if (tab === 'menu') p.delete('tab');
      else p.set('tab', tab);
    }, replace);
  }, [patchSearch]);

  /** Puts a menu section right under the sticky header and chips. With `settle`, keeps it there while
   *  photos and banners above finish loading (the page grows), unless the person starts scrolling. */
  const scrollToSection = useCallback((categoryId: number, settle = false) => {
    let tries = 0;
    let stopped = false;
    const stop = () => { stopped = true; };
    if (settle) {
      window.addEventListener('wheel', stop, { once: true, passive: true });
      window.addEventListener('touchstart', stop, { once: true, passive: true });
    }
    const go = () => {
      if (stopped) return;
      const el = document.getElementById(`dam-category-${categoryId}`);
      if (el) {
        lastChipTap.current = Date.now(); // keep this chip highlighted while the page moves
        const pills = document.getElementById('dam-market-categories');
        // Where the sticky chips end once they are stuck: their own `top` + height.
        const stickyTop = pills ? (parseFloat(getComputedStyle(pills).top) || 0) : 0;
        const offset = (pills ? stickyTop + pills.getBoundingClientRect().height : 120) + 12;
        const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset);
        if (Math.abs(window.scrollY - top) > 4) window.scrollTo({ top, behavior: tries === 0 && !settle ? 'smooth' : 'auto' });
      }
      tries += 1;
      if (settle && tries < 10) window.setTimeout(go, tries < 4 ? 200 : 400);
      else if (settle) { window.removeEventListener('wheel', stop); window.removeEventListener('touchstart', stop); }
    };
    window.setTimeout(go, 30); // not requestAnimationFrame: it never fires in background or embedded views
  }, []);

  const openCatalog = useCallback((categoryId?: number | null, settle = false) => {
    // Combos of any category stand in «Комбо»: a link to such a category leads to where its dishes are shown.
    const section = categoryId == null || menuCategorySections.some(({ category }) => category.id === categoryId) ? categoryId
      : menuCategorySections.find(s => s.items.some(i => i.category_id === categoryId))?.category.id ?? categoryId;
    setSelectedCategoryId(section === undefined ? selectedCategoryId : section);
    setActiveTab('menu');
    if (section != null) scrollToSection(section, settle);
  }, [selectedCategoryId, setActiveTab, scrollToSection, menuCategorySections]);
  // /food?category=pizza-30 (home page circles, banners): open exactly that section.
  // Wait until the section really exists — categories arrive before the dishes.
  const categoryDeepLinkRef = useRef('');
  useEffect(() => {
    if (menuCategorySections.length === 0 || typeof window === 'undefined') return;
    const hash = new URLSearchParams(window.location.hash.replace(/^#\??/, ''));
    const slug = (searchParams.get('category') || hash.get('category') || hash.get('cat') || '').trim();
    if (!slug || categoryDeepLinkRef.current === slug) return;
    const section = menuCategorySections.find(({ category }) => categorySlugOf(category) === slug || (slug === 'combo' && category.id === COMBO_ID));
    if (!section) return;
    categoryDeepLinkRef.current = slug;
    openCatalog(section.category.id, true);
  }, [menuCategorySections, openCatalog, searchParams]);

  useEffect(() => {
    if (activeTab !== 'menu' || searchQuery.trim() || menuCategorySections.length === 0) return;
    const sections = [HITS_ID, ...menuCategorySections.map(({ category }) => category.id)]
      .map(id => document.getElementById(`dam-category-${id}`))
      .filter(Boolean) as HTMLElement[];
    // The highlighted chip is the last section whose title has passed under the sticky header + chips.
    // (lastChipTap: a chip tapped by the person stays highlighted while the page scrolls to it.)
    let frame = 0;
    const update = () => {
      frame = 0;
      if (Date.now() - lastChipTap.current < 1200) return;
      const pills = document.getElementById('dam-market-categories');
      const line = (pills ? pills.getBoundingClientRect().bottom : 200) + 16;
      let current = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= line) current = section; else break;
      }
      // At the very bottom a short last section never reaches the line.
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom) current = sections[sections.length - 1];
      if (current) setSelectedCategoryId(Number(current.id.replace('dam-category-', '')));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [activeTab, menuCategorySections, searchQuery]);

  // Get modifier groups for a food item
  const getGroupsForItem = useCallback((itemId: number): ModifierGroup[] => {
    const groupIds = itemGroupLinksRef.current
      .filter(l => l.food_item_id === itemId)
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
      .map(l => l.modifier_group_id);
    return groupIds.map(gid => modGroupsRef.current.find(g => g.id === gid)).filter(Boolean) as ModifierGroup[];
  }, []);

  const getOptionsForGroup = useCallback((groupId: number): ModifierOption[] => {
    return modOptionsRef.current
      .filter(o => o.group_id === groupId)
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }, []);

  const itemHasGroups = useCallback((itemId: number): boolean => {
    return itemGroupLinksRef.current.some(l => l.food_item_id === itemId);
  }, []);

  function calcSelectionsPrice(selections: CartItemSelection): number {
    let total = 0;
    for (const groupId of Object.keys(selections)) {
      const optionIds = selections[Number(groupId)];
      for (const optId of optionIds) {
        const opt = modOptionsRef.current.find(o => o.id === optId);
        if (opt) total += opt.price;
      }
    }
    return total;
  }

  function getSelectionNames(selections: CartItemSelection): string[] {
    const counts = new Map<number, number>();
    Object.values(selections).flat().forEach(id => counts.set(id, (counts.get(id) || 0) + 1));
    return [...counts].flatMap(([id, n]) => {
      const name = modOptionsRef.current.find(o => o.id === id)?.name;
      return name ? [n > 1 ? `${name} ×${n}` : name] : [];
    });
  }

  function selectionsKey(selections: CartItemSelection): string {
    const sorted: string[] = [];
    for (const gid of Object.keys(selections).sort()) {
      const opts = (selections[Number(gid)] || []).sort();
      sorted.push(`${gid}:${opts.join(',')}`);
    }
    return sorted.join('|');
  }

  const cartTotal = useMemo(() => cart.reduce((sum, ci) => {
    const modTotal = calcSelectionsPrice(ci.selections);
    return sum + (ci.item.price + choicePrice(ci) + modTotal) * ci.quantity;
  }, 0), [cart, modOptions]);

  const cartCount = useMemo(() => cart.reduce((sum, ci) => sum + ci.quantity, 0), [cart]);
  const serviceFeeRate = useMemo(() => {
    const raw = settings.service_fee_rate;
    if (raw == null || raw === '') return 0.1;
    const v = parseFloat(raw);
    if (Number.isNaN(v)) return 0.1;
    return v > 1 ? v / 100 : v;
  }, [settings.service_fee_rate]);
  const serviceFeeAmount = useMemo(() => Math.round(cartTotal * serviceFeeRate), [cartTotal, serviceFeeRate]);
  const cartTotalWithService = cartTotal + serviceFeeAmount;
  const serviceFeePercent = Math.round(serviceFeeRate * 100);
  const serviceFeeLabel = `${t('food.serviceFeeBase')} (${serviceFeePercent}%)`;

  const freeDeliveryFrom = useMemo(
    // Same as the server: an empty setting means there is no free-delivery threshold.
    () => Math.max(0, Number(settings.free_delivery_from || 0)),
    [settings.free_delivery_from],
  );
  const apartmentDeliveryPrice = useMemo(
    () => Math.max(0, Number(settings.apartment_delivery_price || 300)),
    [settings.apartment_delivery_price],
  );
  const apartmentFreeFrom = useMemo(
    () => Math.max(0, Number(settings.apartment_free_from || settings.free_delivery_from || 0)),
    [settings.apartment_free_from, settings.free_delivery_from],
  );
  const loyaltyGifts = useMemo(
    () => resolveLoyaltyGifts(settings.loyalty_gifts, isLoyaltyEnabled(settings)).filter(gift =>
      !gift.product_id && !gift.product_name || items.some(item => gift.product_id ? item.id === gift.product_id : item.name === gift.product_name)),
    [settings.loyalty_gifts, settings.loyalty_enabled, items],
  );
  const availableGiftChoices = useMemo(
    () => availableLoyaltyGiftChoices(cartTotal, loyaltyGifts),
    [cartTotal, loyaltyGifts],
  );
  const loyaltyGift = useMemo(
    () => availableGiftChoices.find((gift) => gift.id === selectedGiftId) ?? null,
    [availableGiftChoices, selectedGiftId],
  );
  const nextGift = useMemo(
    () => nextLoyaltyGift(cartTotal, loyaltyGifts),
    [cartTotal, loyaltyGifts],
  );

  // The gift is picked for the customer as soon as the threshold is reached; «Сменить» goes through the others.
  useEffect(() => {
    setSelectedGiftId((current) =>
      current && availableGiftChoices.some((gift) => gift.id === current) ? current : availableGiftChoices[0]?.id ?? null,
    );
  }, [availableGiftChoices]);
  const nextGiftChoice = useCallback(() => {
    const index = availableGiftChoices.findIndex((gift) => gift.id === selectedGiftId);
    setSelectedGiftId(availableGiftChoices[(index + 1) % availableGiftChoices.length]?.id ?? null);
  }, [availableGiftChoices, selectedGiftId]);
  const productDeepLinkRef = useRef(0);
  useEffect(() => {
    if (items.length === 0 || typeof window === 'undefined') return;
    const id = Number(new URLSearchParams(window.location.hash.replace(/^#\??/, '')).get('product'));
    if (!id || productDeepLinkRef.current === id) return;
    const item = items.find(i => i.id === id);
    if (!item) return;
    productDeepLinkRef.current = id;
    openItemModal(item);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  const sectionDeepLinkRef = useRef('');
  useEffect(() => {
    if (items.length === 0 || typeof window === 'undefined') return;
    const action = window.location.hash.replace(/^#/, '').split(/[?&]/)[0];
    if (!['gifts', 'popular'].includes(action) || sectionDeepLinkRef.current === action) return;
    sectionDeepLinkRef.current = action;
    if (action === 'popular') {
      requestAnimationFrame(() => {
        (document.getElementById(`dam-category-${HITS_ID}`) || document.getElementById('dam-menu'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return;
    }
    const firstGift = loyaltyGifts.filter((gift) => gift.is_active).sort((a, b) => a.min_amount - b.min_amount)[0];
    if (cartCount > 0) {
      setActiveTab('cart');
    } else if (firstGift) {
      toast.info(st("Соберите заказ от {0} ₸ и выберите подарок", [firstGift.min_amount.toLocaleString('ru-RU')]));
      requestAnimationFrame(() => {
        (document.getElementById('dam-market-categories') || document.getElementById('dam-menu'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [st, items.length, loyaltyGifts, cartCount, setActiveTab]);

  const kitchenStatus = useMemo(() => {
    const now: Kitchen = kitchenNow(settings) ?? { open: true, opensAt: '', closesAt: '', preorder: false };
    // The checkout settings of the server decide about preorders as soon as they are here.
    return config ? { ...now, preorder: config.policy.enabled && config.days.some(d => d.slots.length > 0) } : now;
  }, [settings, config]);
  const deliveryTimeLabel = useMemo(() => {
    const raw = String(settings.delivery_time || brandProfile?.delivery_time || '').trim();
    if (!raw) return st("35–45 мин");
    // «20-30» → «20–30 мин»: a bare range is unclear to customers.
    return /^\d+\s*[-–]\s*\d+$/.test(raw) ? `${raw.replace(/\s*[-–]\s*/, '–')} ${st('мин')}` : raw;
  }, [settings.delivery_time, brandProfile?.delivery_time, st]);

  // Kitchen closed: the order can only be prepared later, so start with «Выбрать дату и время».
  useEffect(() => { if (!kitchenStatus.open) setPreorder(true); }, [kitchenStatus.open]);
  // Every section keeps its own place: «назад в меню» returns to the same dish.
  const scrolls = useRef<Partial<Record<DamTab, number>>>({});
  const lastTab = useRef(activeTab);
  useEffect(() => {
    const remember = () => { scrolls.current[lastTab.current] = window.scrollY; };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, []);
  useLayoutEffect(() => {
    if (lastTab.current === activeTab) return;
    lastTab.current = activeTab;
    window.scrollTo(0, activeTab === 'menu' || activeTab === 'favorites' ? scrolls.current[activeTab] ?? 0 : 0);
  }, [activeTab]);

  const promoDiscountAmount = appliedPromo?.discount ?? 0;
  const promoFreeDelivery = appliedPromo?.free_delivery ?? false;

  const effectiveAddress = useMemo(
    () => deliveryAddress.trim() || settings.default_address?.trim() || '',
    [deliveryAddress, settings.default_address],
  );

  const runDeliveryQuote = useCallback(async (
    body: { address?: string; lat?: number; lng?: number },
    options?: { notify?: boolean },
  ): Promise<FoodDeliveryQuote | null> => {
    const reqId = ++quoteRequestId.current;
    setDeliveryQuoteLoading(true);
    setDeliveryQuoteError(null);
    try {
      const quote = await fetchFoodDeliveryQuote({ ...body, cart_subtotal: cartTotal });
      if (reqId !== quoteRequestId.current) return quote;
      setDeliveryQuote(quote);
      if (quote.location_warning) {
        setDeliveryQuoteError(quote.location_warning);
        if (options?.notify) toast.warning(quote.location_warning);
      } else if (!quote.available) {
        const msg = quote.message || st("Доставка по этому адресу недоступна");
        setDeliveryQuoteError(msg);
        if (options?.notify) toast.error(msg);
      }
      return quote;
    } catch (e) {
      if (reqId !== quoteRequestId.current) return null;
      setDeliveryQuote(null);
      const msg = e instanceof Error ? e.message : st("Не удалось рассчитать доставку");
      setDeliveryQuoteError(msg);
      if (options?.notify) toast.error(msg);
      return null;
    } finally {
      if (reqId === quoteRequestId.current) setDeliveryQuoteLoading(false);
    }
  }, [st, cartTotal]);

  useEffect(() => {
    const address = returnDeliveryAddress.current;
    if (!address || loading || cart.length === 0) return;
    returnDeliveryAddress.current = null;
    void runDeliveryQuote({ address });
  }, [loading, cart.length, runDeliveryQuote]);

  /** GPS often lands on a neighbouring house: it only fills the form, the customer checks the number. */
  const locate = useCallback(async (): Promise<{ address: string } | null> => {
    try {
      const coords = await requestCurrentPosition();
      const quote = await fetchFoodDeliveryQuote({ lat: coords.lat, lng: coords.lng, cart_subtotal: cartTotal });
      if (quote.display_address) return { address: quote.display_address };
      toast.error(st("Не удалось определить адрес. Введите его вручную."));
    } catch (err) {
      toast.error(err instanceof GeolocationError && err.code === 'denied'
        ? st("Разрешите доступ к геолокации в настройках телефона")
        : st("Не удалось получить GPS. Введите адрес вручную."));
    }
    return null;
  }, [st, cartTotal]);

  const applySavedAddress = useCallback((saved: SavedAddress) => {
    setDeliveryAddress(saved.address);
    quotedAddress.current = saved.address;
    void runDeliveryQuote({ address: saved.address, ...(saved.lat != null && saved.lng != null ? { lat: saved.lat, lng: saved.lng } : {}) });
  }, [runDeliveryQuote]);
  // Addresses of the cabinet: the default one is taken at once, so a regular customer does not type anything.
  const addressesLoaded = useRef(false);
  useEffect(() => {
    if (addressesLoaded.current || loading || !getAccountToken()) return;
    addressesLoaded.current = true;
    accountApi.listAddresses().then(raw => {
      const list = Array.isArray(raw) ? raw : [];
      setSavedAddresses(list);
      const usual = list.find(a => a.is_default) ?? list[0];
      if (usual && !deliveryAddress.trim() && !returnDeliveryAddress.current) applySavedAddress(usual);
    }).catch(() => { /* the address can always be typed */ });
  }, [loading, applySavedAddress, deliveryAddress]);

  async function submitAddress(form: AddressForm): Promise<AddressAnswer> {
    const place = { address: form.address, ...(form.lat != null && form.lng != null ? { lat: form.lat, lng: form.lng } : {}) };
    if (hasDeliveryZones) {
      const quote = await runDeliveryQuote(place);
      if (!quote) return { ok: false, message: st("Не удалось рассчитать доставку. Проверьте интернет и попробуйте ещё раз") };
      if (quote.location_warning || !quote.available) return { ok: false, message: quote.location_warning || quote.message || settings.outside_zone_message || st("Сюда пока не доставляем") };
    }
    quotedAddress.current = form.address;
    setDeliveryAddress(form.address);
    setApartment(form.details);
    setDeliverToApartment(form.toDoor);
    setCourierNote(form.courierNote);
    setDeliveryMethod('delivery');
    if (form.save) {
      accountApi.createAddress({ address: form.address, comment: form.details || undefined, is_default: savedAddresses.length === 0 })
        .then(saved => setSavedAddresses(list => [...list, saved])).catch(() => toast.error(st("Адрес не сохранился в кабинете, но для заказа выбран")));
    }
    return { ok: true };
  }

  // One address line: the zone and price are checked once the person stops typing (or leaves the field).
  const quoteTypedAddress = useCallback(() => {
    const address = deliveryAddress.trim();
    if (deliveryMethod !== 'delivery' || !hasDeliveryZones || address.length < 5 || address === quotedAddress.current) return;
    quotedAddress.current = address;
    void runDeliveryQuote({ address });
  }, [deliveryAddress, deliveryMethod, hasDeliveryZones, runDeliveryQuote]);
  useEffect(() => {
    const timer = window.setTimeout(quoteTypedAddress, 900);
    return () => window.clearTimeout(timer);
  }, [quoteTypedAddress]);

  useEffect(() => {
    if (deliveryQuote?.lat != null && deliveryQuote?.lng != null && cartTotal >= 0) {
      void runDeliveryQuote({ lat: deliveryQuote.lat, lng: deliveryQuote.lng });
    }
  }, [cartTotal]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const def = settings.default_address?.trim();
    if (def && !deliveryAddress.trim() && hasDeliveryZones) {
      setDeliveryAddress(def);
    }
  }, [settings.default_address, hasDeliveryZones]); // eslint-disable-line react-hooks/exhaustive-deps

  const deliveryFeeKnown = useMemo(() => {
    if (deliveryMethod !== 'delivery') return true;
    if (promoFreeDelivery || (freeDeliveryFrom > 0 && cartTotal >= freeDeliveryFrom)) return true;
    if (hasDeliveryZones) return deliveryQuote?.available === true;
    return true;
  }, [deliveryMethod, promoFreeDelivery, cartTotal, freeDeliveryFrom, hasDeliveryZones, deliveryQuote]);

  const activeDeliveryPrice = useMemo(() => {
    if (deliveryMethod !== 'delivery') return 0;
    if (promoFreeDelivery || (freeDeliveryFrom > 0 && cartTotal >= freeDeliveryFrom)) return 0;
    if (hasDeliveryZones) {
      if (!deliveryQuote?.available) return 0;
      return Number(deliveryQuote.delivery_fee ?? 0);
    }
    return parseInt(settings.delivery_price) || 0;
  }, [deliveryMethod, promoFreeDelivery, cartTotal, freeDeliveryFrom, hasDeliveryZones, deliveryQuote, settings.delivery_price]);

  const minOrder = useMemo(() => {
    if (brandProfile?.min_order && brandProfile.min_order > 0) return brandProfile.min_order;
    return parseInt(settings.min_order_amount) || 0;
  }, [brandProfile, settings.min_order_amount]);

  const deliveryReady = useMemo(() => {
    if (deliveryMethod !== 'delivery') return true;
    if (deliveryQuoteLoading) return false;
    const addr = effectiveAddress.trim();
    if (addr.length < 5) return false;
    if (hasDeliveryZones) {
      return deliveryQuote?.available === true && !deliveryQuote?.location_warning;
    }
    return true;
  }, [deliveryMethod, deliveryQuoteLoading, deliveryQuote, effectiveAddress, hasDeliveryZones]);

  const deliveryUnavailableMessage = useMemo(() => {
    if (deliveryMethod !== 'delivery' || deliveryQuoteLoading) return null;
    if (deliveryQuote?.location_warning) return deliveryQuote.location_warning;
    if (deliveryQuote && deliveryQuote.available === false) {
      return deliveryQuote.message || settings.outside_zone_message || st("Адрес вне зоны доставки");
    }
    return null;
  }, [st, deliveryMethod, deliveryQuoteLoading, deliveryQuote, settings.outside_zone_message]);

  const checkoutBlockReason = useMemo(() => {
    return storeCheckoutBlockReason({
      kitchenOpen: preorder || kitchenStatus.open,
      kitchenMessage: st('Временно не принимаем заказы'),
      cartTotal,
      minOrder,
      deliveryMethod,
      deliveryReady,
      deliveryQuoteLoading,
      deliveryAddress: effectiveAddress,
      deliveryQuoteError,
      deliveryUnavailableMessage,
      deliverToApartment,
      apartment,
      customerName,
      customerPhone,
    }, st);
  }, [st,
    kitchenStatus, preorder, cartTotal, minOrder, deliveryMethod, deliveryReady, deliveryQuoteLoading,
    deliveryQuote, effectiveAddress, deliveryQuoteError, deliveryUnavailableMessage,
    deliverToApartment, apartment, customerName, customerPhone,
  ]);
  const giftSelectionRequired = availableGiftChoices.length > 1 && !loyaltyGift;
  const checkoutFinalBlockReason = preorder && !scheduleISO(schedule) ? st('Выберите время предзаказа') : giftSelectionRequired
    ? st("Выберите один бесплатный подарок")
    : checkoutBlockReason;

  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (activeTab !== 'checkout') { checkoutTracked.current = false; return; }
    if (cartCount === 0 || checkoutTracked.current) return;
    checkoutTracked.current = true;
    track('checkout_open', { items: cart.length, total: cartTotal });
  }, [activeTab, cartCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const apartmentDeliveryFee = useMemo(
    () => (
      deliveryMethod === 'delivery' &&
      deliverToApartment &&
      !(apartmentFreeFrom > 0 && cartTotal >= apartmentFreeFrom) &&
      !promoFreeDelivery
        ? apartmentDeliveryPrice
        : 0
    ),
    [
      deliveryMethod,
      deliverToApartment,
      apartmentFreeFrom,
      cartTotal,
      promoFreeDelivery,
      apartmentDeliveryPrice,
    ],
  );

  /** Сумма к оплате до списания бонусов */
  const checkoutTotalBeforeBonus = useMemo(() => {
    const base = deliveryMethod === 'delivery'
      ? cartTotalWithService + activeDeliveryPrice + apartmentDeliveryFee
      : cartTotalWithService;
    return Math.max(0, base - promoDiscountAmount);
  }, [deliveryMethod, cartTotalWithService, activeDeliveryPrice, apartmentDeliveryFee, promoDiscountAmount]);

  const maxBonusPoints = useMemo(() => {
    if (!getAccountToken() || bonusBalance <= 0 || !bonusRules.enabled || bonusRules.tenge_rate <= 0) return 0;
    const capBySubtotal = Math.max(0, cartTotal - promoDiscountAmount) * (bonusRules.max_order_percent / 100) / bonusRules.tenge_rate;
    return Math.floor(Math.max(0, Math.min(bonusBalance, capBySubtotal, checkoutTotalBeforeBonus / bonusRules.tenge_rate)) * 100) / 100;
  }, [bonusBalance, cartTotal, checkoutTotalBeforeBonus, promoDiscountAmount, bonusRules]);

  const bonusDiscountAmount = useMemo(
    () => (useBonuses && maxBonusPoints > 0 ? Math.round(maxBonusPoints * bonusRules.tenge_rate * 100) / 100 : 0),
    [useBonuses, maxBonusPoints, bonusRules.tenge_rate],
  );

  /** Сумма к оплате: позиции + сервис + доставка + до квартиры − промокод − бонусы */
  const checkoutGrandTotal = useMemo(
    () => Math.max(0, checkoutTotalBeforeBonus - bonusDiscountAmount),
    [checkoutTotalBeforeBonus, bonusDiscountAmount],
  );

  /** Cashback the order will earn: the published rate on food after promo and bonuses (the server's formula). */
  const expectedCashback = Math.round(Math.max(0, cartTotal - promoDiscountAmount - bonusDiscountAmount) * (bonusRules.earn?.percent ?? 0) / 100);
  /** What a guest's sign-in would take off this order: the welcome bonus, within the spending limit. */
  const signInBonus = bonusRules.enabled
    ? Math.min(bonusRules.registration?.points ?? 0, Math.floor(Math.max(0, cartTotal - promoDiscountAmount) * bonusRules.max_order_percent / 100))
    : 0;

  // «Заказ принят» follows the real status while the customer is signed in (the guest has no order access).
  useEffect(() => {
    if (!orderSuccess?.id || orderSuccess.guest) return;
    let alive = true;
    const refresh = () => {
      if (document.hidden) return;
      accountApi.orderDetail('food', orderSuccess.id)
        .then(order => { if (alive && order?.status) setOrderStatus(String(order.status)); })
        .catch(() => { /* the last known status stays */ });
    };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [orderSuccess?.id, orderSuccess?.guest]);

  const weightOf = (i: FoodItem) => (/^\d+(?:[.,]\d+)?$/.test(i.weight.trim()) ? `${i.weight.trim()} г` : i.weight.trim());
  /** «Жареные манты» + «5 шт» for a linked portion, otherwise the product's own name. */
  const titleOf = (item: FoodItem) => {
    const group = portionGroups.find(g => g.ids.includes(item.id));
    return group ? { name: group.name, portion: weightOf(item) } : { name: nameOf(item), portion: '' };
  };

  function addToCart(item: FoodItem, selections: CartItemSelection = {}) {
    if (!isOrderable(item)) return;
    track('add_to_cart', { name: item.name, price: item.price });
    setCart(prev => {
      const key = selectionsKey(selections);
      const existing = prev.find(ci => ci.item.id === item.id && selectionsKey(ci.selections) === key);
      if (existing) return prev.map(ci => ci === existing ? { ...ci, quantity: ci.quantity + 1 } : ci);
      return [...prev, { item, quantity: 1, selections }];
    });
  }

  /** A dish with an obligatory choice cannot go to the cart by one tap. */
  function mustChoose(item: FoodItem): boolean {
    const product = productForSelection(item);
    return activeGroups(product).some(g => g.is_required || g.min_select > 0) || !!product.combo?.groups.some(g => g.min_select > 0);
  }

  function openItemModal(item: FoodItem) {
    track('dish_view', { name: item.name });
    void loadModifiers();
    openDish(String(item.id));
  }

  const lineKey = (ci: CartItem) => `${ci.item.id}#${selectionsKey(ci.selections)}#${(ci.choices || []).map(c => `${c.group_id}:${c.item_id}`).sort().join(',')}`;

  /** The dish screen's answer: a new line, more of the same line or an edited one. */
  function confirmDish(item: FoodItem, value: MenuSelection, quantity: number, index: number | null) {
    const selections: CartItemSelection = {};
    for (const m of value.modifiers) {
      const option = modOptionsRef.current.find(o => o.id === m.option_id);
      if (option) selections[option.group_id] = [...(selections[option.group_id] || []), ...Array(m.quantity || 1).fill(m.option_id)];
    }
    const line: CartItem = { item, quantity, selections, choices: value.choices };
    if (index === null) track('add_to_cart', { name: item.name, price: item.price });
    setCart(prev => {
      const rest = index === null ? prev : prev.filter((_, i) => i !== index);
      const same = rest.findIndex(ci => lineKey(ci) === lineKey(line));
      if (same >= 0) return rest.map((ci, i) => (i === same ? { ...ci, quantity: ci.quantity + quantity } : ci));
      return index === null ? [...rest, line] : [...rest.slice(0, index), line, ...rest.slice(index)];
    });
    closeDish();
  }

  function quickRemove(itemId: number) {
    const index = cart.map(ci => ci.item.id).lastIndexOf(itemId);
    if (index >= 0) updateQuantity(index, -1);
  }

  function updateQuantity(index: number, delta: number) {
    const line = cart[index];
    if (!line) return;
    if (line.quantity + delta > 0) {
      setCart(prev => prev.map((ci, i) => (i === index ? { ...ci, quantity: ci.quantity + delta } : ci)));
      return;
    }
    setCart(prev => prev.filter((_, i) => i !== index));
    toast(st('Убрали: {0}', [nameOf(line.item)]), {
      action: { label: st('Вернуть'), onClick: () => setCart(prev => [...prev.slice(0, index), line, ...prev.slice(index)]) },
    });
  }

  /** Sign-in from the order screen: the cart and the form are kept and the same screen comes back. */
  function signInKeepingCart() {
    saveFoodCheckoutReturn({
      step: 1, deliveryMethod, customerName, customerPhone,
      deliveryAddress, apartment, deliverToApartment, comment, courierNote, preorder,
      schedule, cashGiven, payment, selectedGiftId,
    });
    const params = new URLSearchParams(searchParams);
    params.set('tab', 'cart');
    params.set('checkout', 'resume');
    if (appliedPromo?.code) params.set('promo', appliedPromo.code);
    navigate(`/login?redirect=${encodeURIComponent(`/food?${params}`)}`);
  }

  async function submitOrder() {
    if (submittingRef.current) return;
    if (customerName.trim().length < 2 || !customerPhone.trim()) { toast.error(st('Укажите имя и телефон')); return; }
    if (payment === 'cash' && cashGiven !== '' && (!Number.isFinite(Number(cashGiven)) || Number(cashGiven) < checkoutGrandTotal)) {toast.error(st('Проверьте сумму наличных для сдачи')); return;}
    if (checkoutFinalBlockReason) { toast.error(checkoutFinalBlockReason); return; }
    submittingRef.current = true;
    setSubmitting(true);
    if (preorder) {
      // The half-hour could have been taken or passed while the form was open; the server checks it once more.
      const fresh = await checkoutConfig().catch(() => null);
      if (fresh && !slotIsFree(fresh, schedule)) {
        submittingRef.current = false;
        setSubmitting(false);
        setSchedule('');
        setTimeNotice(st('Это время уже занято. Выберите другое'));
        openSheet('time');
        return;
      }
    }

    const aptPart = apartment.trim() ? `, ${apartment.trim()}` : '';
    const toAptNote = deliverToApartment ? ' (до квартиры)' : ' (до подъезда)';
    // The order carries the address the customer typed. The geocoder's match only prices the delivery:
    // on long Sortirovka streets it lands on another house (Локомотивная 149 became 41).
    const fullAddress = deliveryMethod === 'delivery'
      ? `${effectiveAddress}${aptPart}${toAptNote}`
      : '';

    // The comment belongs to the customer. Gifts, promos, bonuses and delivery
    // fees are stored in structured order fields and may change later when an
    // operator edits the receipt. Duplicating them in the comment leaves stale
    // information in the customer's cabinet after a valid recalculation.
    const orderComment = [comment.trim(), deliveryMethod === 'delivery' && courierNote.trim() ? `Курьеру: ${courierNote.trim()}` : ''].filter(Boolean).join('\n');

    const orderItems = cart.map(ci => ({id:ci.item.id,name:ci.item.name,price:ci.item.price+choicePrice(ci),quantity:ci.quantity,...selectionOf(ci),modTotal:calcSelectionsPrice(ci.selections)}));
    const total = checkoutGrandTotal;
    const paymentLabel = PAYMENT_LABELS[payment];
    try {
      const orderData = {
            legal_accepted: true,
            legal_version: LEGAL_VERSION,
            legal_language: lang,
            scheduled_for:preorder?scheduleISO(schedule):undefined,
            restaurant_id: damAlemRestaurantId ?? 1,
            restaurant_name: settings.hero_banner_title || brandProfile?.name || DAM_ALEM_BRAND,
            restaurant_phone: settings.whatsapp_number || brandProfile?.whatsapp_phone || '',
            order_items: JSON.stringify(orderItems),
            total_amount: total,
            delivery_fee: deliveryMethod === 'delivery' ? activeDeliveryPrice : 0,
            service_fee: serviceFeeAmount,
            ...(appliedPromo?.code && !appliedPromo.pending ? { promo_code: appliedPromo.code } : {}),
            ...(loyaltyGift ? { selected_gift_id: loyaltyGift.id } : {}),
            ...(bonusDiscountAmount > 0 ? { bonus_points_to_use: maxBonusPoints } : {}),
            ...(deliveryMethod === 'delivery' && deliverToApartment
              ? { deliver_to_apartment: true, apartment_delivery_fee: apartmentDeliveryFee }
              : {}),
            ...(deliveryMethod === 'delivery' && deliveryQuote?.lat != null && deliveryQuote?.lng != null
              ? { delivery_lat: deliveryQuote.lat, delivery_lng: deliveryQuote.lng }
              : {}),
            customer_name: customerName,
            customer_phone: customerPhone,
            delivery_address: fullAddress,
            comment: orderComment,
            delivery_method: deliveryMethod,
            payment_method: payment,
            cash_given_amount: payment === 'cash' && cashGiven !== '' ? Number(cashGiven) : undefined,
      };
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(orderData)));
      const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      try {
        if (!checkoutAttempt.current) checkoutAttempt.current = JSON.parse(sessionStorage.getItem('dam-checkout-attempt') || 'null');
      } catch { /* Storage may be unavailable in private mode. */ }
      if (checkoutAttempt.current?.fingerprint !== fingerprint) checkoutAttempt.current = { fingerprint, key: crypto.randomUUID() };
      try { sessionStorage.setItem('dam-checkout-attempt', JSON.stringify(checkoutAttempt.current)); } catch { /* Keep the in-memory retry key. */ }
      const created = await client.entities.food_orders.create({ data: { ...orderData, request_key: checkoutAttempt.current.key } });
      checkoutAttempt.current = null;
      try { sessionStorage.removeItem('dam-checkout-attempt'); } catch { /* Order is already saved. */ }
      const createdAny = created as { data?: CreatedOrder } & CreatedOrder | undefined;
      const createdOrder = createdAny?.data ?? createdAny;
      const orderId = Number(createdOrder?.id ?? 0);
      track('order_placed', { total: checkoutGrandTotal, payment, method: deliveryMethod, items: cart.length });
      setJustSignedIn(false);
      pushCabinetItem('foodOrders', {
        title: `Заказ #${orderId || '—'} · ${total.toLocaleString('ru-RU')} ₸`,
        subtitle: deliveryMethod === 'delivery' ? fullAddress : 'Самовывоз',
        status: 'Новый',
      });
      clearFoodCartStorage();
      setCart([]);
      setOrderStatus('new');
      setOrderSuccess({
        id: orderId,
        total: Number(createdOrder?.total_amount ?? total),
        payment: paymentLabel,
        name: customerName,
        phone: customerPhone,
        address: deliveryMethod === 'delivery' ? fullAddress : [config?.pickup.address, config?.pickup.instructions].filter(Boolean).join(', '),
        method: deliveryMethod,
        time: preorder ? slotText(schedule, kz) : deliveryTimeLabel,
        lines: cart.map(ci => ({ name: [titleOf(ci.item).name, titleOf(ci.item).portion, ...choiceNames(ci), ...getSelectionNames(ci.selections)].filter(Boolean).join(', '), quantity: ci.quantity })),
        gift: loyaltyGift?.title,
        cashback: orderCashback(createdOrder?.loyalty_snapshot) ?? expectedCashback,
        guest: !isLoggedIn(),
      });
      setPreorder(!kitchenStatus.open);
      setSchedule('');
      window.scrollTo({ top: 0 });
      // Keep the account name and phone for the next order.
      setCustomerName(getAccountPrefill().name || customerName);
      setCustomerPhone(getAccountPrefill().phone || customerPhone);
      setApartment('');
      setDeliveryAddress('');
      setDeliveryQuote(null);
      quotedAddress.current = '';
      setComment('');
      setCourierNote('');
      setDeliverToApartment(false);
      setPayment('cash');setCashGiven('');
    } catch (e) {
      console.error('Error creating order:', e);
      toast.error(publicOrderErrorMessage(e, st));
      track('order_failed', { reason: publicOrderErrorMessage(e, st).slice(0, 150), payment, method: deliveryMethod });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function openWhatsAppForOrder(order: DoneOrder) {
    const text = [`🍽 *${DAM_ALEM_BRAND} — заказ #${order.id || '—'}*`, '', `👤 ${order.name}`, `📞 ${order.phone}`,
      order.method === 'delivery' ? `📍 ${order.address}` : '🏪 Самовывоз', `💳 Оплата: ${order.payment}`, '', `*Итого: ${formatPrice(order.total)}*`].join('\n');
    window.open(`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(text)}`, '_blank');
  }

  function formatPrice(price: number) { return `${price.toLocaleString('ru-RU')} ₸`; }
  function getItemImage(item: FoodItem): string {
    return resolveDamAlemItemImage({
      id: item.id,
      name: localized(item, 'name') || item.name,
      categorySlug: item.category_slug || categorySlugOf(
        categories.find(c => c.id === item.category_id) || {
          id: item.category_id,
          name: '',
          icon: '',
          sort_order: 0,
          is_active: true,
          slug: '',
        },
      ),
      imageUrl: item.image_url,
    });
  }

  const deliveryFromPrice = useMemo(() => {
    if (mapDeliveryZones.length > 0) {
      return Math.min(...mapDeliveryZones.map(z => z.price));
    }
    return parseInt(settings.delivery_price) || 0;
  }, [mapDeliveryZones, settings.delivery_price]);

  function toggleFavorite(ids: number[]) {
    const on = ids.some(id => favoriteIds.includes(id));
    const next = on ? favoriteIds.filter(id => !ids.includes(id)) : [...favoriteIds, ids[0]];
    setFavoriteIds(next);
    saveFavoriteIds(next);
  }

  const applyPromoByCode = useCallback(async (raw: string) => {
    const code = raw.trim().toUpperCase();
    if (!code) return;
    setPromoInput(code);
    setPromoLoading(true);
    const local = configuredPromos.find((candidate) => candidate.code === code);
    try {
      const result = await validateFoodPromo({ code, cart_subtotal: cartTotal });
      setAppliedPromo({
        code: result.code,
        discount: result.discount,
        free_delivery: result.free_delivery,
        label: result.label,
        pending: false,
      });
      setUseBonuses(false);
      toast.success(st("Промокод {0} применён", [result.code]));
    } catch (e) {
      const message = e instanceof Error ? e.message : st("Промокод недействителен");
      const belowMin = /действует от|минимал|соберите|добавьте/i.test(message)
        || (local?.min_order != null && cartTotal < (local.min_order || 0));
      if (local && belowMin) {
        const calc = calcPromoDiscount(Math.max(cartTotal, local.min_order || 0), local);
        setAppliedPromo({
          code: local.code,
          discount: 0,
          free_delivery: false,
          label: calc.label || local.label || local.code,
          pending: true,
        });
        toast.info(
          local.min_order && local.min_order > cartTotal
            ? st("Код {0} сохранён. Добавьте ещё {1} ₸", [local.code, (local.min_order - cartTotal).toLocaleString('ru-RU')])
            : st("Код {0} сохранён", [local.code]),
        );
        return;
      }
      setAppliedPromo(null);
      toast.error(message);
    } finally {
      setPromoLoading(false);
    }
  }, [st, cartTotal, configuredPromos]);

  useEffect(() => {
    if (!promoDeepLinkCode) return;
    void applyPromoByCode(promoDeepLinkCode);
    setPromoDeepLinkCode('');
  }, [promoDeepLinkCode, applyPromoByCode]);

  async function applyPromoCode() {
    await applyPromoByCode(promoInput);
  }

  function handleBannerAction(action: FoodBannerAction) {
    setSearchQuery('');
    if (action.type === 'product') {
      const item = items.find(candidate => candidate.id === action.itemId && isOrderable(candidate));
      if (!item) { toast.info(st("Это комбо сейчас недоступно")); return; }
      openItemModal(item);
      return;
    }
    if (action.type === 'promo') {
      void applyPromoByCode(action.code);
      if (action.categorySlug) {
        const cat = categories.find(c => categorySlugOf(c) === action.categorySlug);
        if (cat) openCatalog(cat.id);
      }
      return;
    }
    if (action.type === 'category') {
      const cat = categories.find(c => categorySlugOf(c) === action.slug);
      if (cat) openCatalog(cat.id);
      else { toast.info(st("Категория сейчас недоступна — выберите блюдо в меню")); document.getElementById('dam-menu')?.scrollIntoView({ behavior: 'smooth' }); }
      return;
    }
    if (action.type === 'popular') {
      (document.getElementById(`dam-category-${HITS_ID}`) || document.getElementById('dam-menu'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (action.type === 'gifts') {
      const firstGift = loyaltyGifts
        .filter((gift) => gift.is_active)
        .sort((a, b) => a.min_amount - b.min_amount)[0];
      if (!firstGift) { toast.info(st("Сейчас подарков к заказу нет. Посмотрите другие предложения.")); return; }
      if (firstGift) {
        toast.info(
          cartTotal >= firstGift.min_amount
            ? st("Подарок уже доступен — выберите его в корзине")
            : st("Добавьте блюда ещё на {0} и выберите подарок", [formatPrice(firstGift.min_amount - cartTotal)]),
        );
      }
      setActiveTab(cartCount > 0 ? 'cart' : 'menu');
      if (cartCount === 0) {
        (document.getElementById('dam-market-categories') || document.getElementById('dam-menu'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    if (action.type === 'link') {
      if (action.url.startsWith('/')) navigate(action.url);
      else window.open(action.url, '_blank', 'noopener,noreferrer');
      return;
    }
    (document.getElementById('dam-market-categories') || document.getElementById('dam-menu'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  useEffect(() => {
    const code = appliedPromo?.code;
    if (!code) return;
    if (cartTotal <= 0) {
      const local = configuredPromos.find((candidate) => candidate.code === code);
      if (local) {
        setAppliedPromo({
          code: local.code,
          discount: 0,
          free_delivery: false,
          label: local.label || local.code,
          pending: true,
        });
      }
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      validateFoodPromo({ code, cart_subtotal: cartTotal })
        .then(result => {
          if (cancelled) return;
          setAppliedPromo(current => current?.code === code
            ? {
                code: result.code,
                discount: result.discount,
                free_delivery: result.free_delivery,
                label: result.label,
                pending: false,
              }
            : current);
        })
        .catch(() => {
          if (cancelled) return;
          const local = configuredPromos.find((candidate) => candidate.code === code);
          if (local && local.min_order && cartTotal < local.min_order) {
            setAppliedPromo({
              code: local.code,
              discount: 0,
              free_delivery: false,
              label: local.label || local.code,
              pending: true,
            });
            return;
          }
          setAppliedPromo(null);
          setPromoInput('');
          toast.info(st("Промокод больше не подходит к текущей корзине"));
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [st, cartTotal, appliedPromo?.code, configuredPromos]);

  // «Повторить» in the cabinet leads here: only this page knows today's menu and prices.
  useEffect(() => {
    if (items.length === 0) return;
    const payload = takeRepeat();
    if (!payload) return;
    void loadModifiers().then(() => setRepeat(reviewRepeat(payload, {
      items,
      groupOf: id => { const option = modOptionsRef.current.find(o => o.id === id); return option && option.is_active !== false ? option.group_id : undefined; },
      productOf: productForSelection,
      priceOf: ci => ci.item.price + choicePrice(ci) + calcSelectionsPrice(ci.selections),
    })));
  }, [items]);

  // Nothing to tell and nothing to lose: the order goes straight to the cart.
  useEffect(() => {
    if (repeat && repeat.lines.length > 0 && !repeat.changed.length && !repeat.missing.length && cart.length === 0) applyRepeat('replace');
  }, [repeat]);

  function applyRepeat(mode: 'add' | 'replace') {
    if (!repeat) return;
    setCart(prev => repeat.lines.reduce((next, line) => {
      const same = next.findIndex(ci => lineKey(ci) === lineKey(line));
      return same < 0 ? [...next, line] : next.map((ci, i) => (i === same ? { ...ci, quantity: ci.quantity + line.quantity } : ci));
    }, mode === 'replace' ? [] : prev));
    const { method, address, toDoor } = repeat.delivery;
    if (mode === 'replace' || cart.length === 0) {
      setDeliveryMethod(method === 'delivery' ? 'delivery' : 'pickup');
      if (method === 'delivery' && address) { setDeliveryAddress(address); setApartment(''); setDeliverToApartment(toDoor); }
    }
    setRepeat(null);
    setActiveTab('cart');
    toast.success(st("Заказ добавлен в корзину — можно оформить снова"));
  }

  if (loading) return <Layout hideHeader hideBottomNav hideFooter tone="night"><div className="dm"><MenuSkeleton /></div></Layout>;
  if (loadError) return <Layout hideHeader hideBottomNav hideFooter tone="night"><div className="dm"><LoadErrorState onRetry={() => loadData()} /></div></Layout>;

  const loggedIn = isLoggedIn();
  const accepting = kitchenStatus.open || kitchenStatus.preorder;
  const whatsappDigits = (settings.whatsapp_number || brandProfile?.whatsapp_phone || '').replace(/\D/g, '');
  const percentOf = (part: number, whole: number) => Math.min(100, Math.round((part / whole) * 100));

  // ── Menu ──
  const inCart = (ids: number[]) => cart.reduce((n, ci) => (ids.includes(ci.item.id) ? n + ci.quantity : n), 0);
  const cardOf = (dish: Dish): DishCardView => {
    const [first] = dish.portions;
    const several = dish.portions.length > 1;
    const portion = several ? '' : weightOf(first);
    const fresh = !!first.created_at && Date.now() - new Date(first.created_at).getTime() < NEW_DAYS_MS;
    // «Манты жареные - 5 шт» with the portion «5 шт»: the portion has its own line.
    const name = portion && dish.name.endsWith(portion) ? dish.name.slice(0, -portion.length).replace(/[\s,–—-]+$/, '') || dish.name : dish.name;
    return {
      key: dish.key, name, portion,
      price: several ? st('от {0}', [formatPrice(first.price)]) : formatPrice(first.price),
      image: getItemImage(first), available: dishAvailable(dish),
      badge: dish.portions.some(p => p.is_popular || popularIds.slice(0, 3).includes(p.id)) ? st('Хит') : fresh ? st('Новинка') : undefined,
      choose: several || mustChoose(first), inCart: inCart(dish.portions.map(p => p.id)), favorite: dish.portions.some(p => favoriteIds.includes(p.id)),
    };
  };
  const dishGrid = (dishes: Dish[], eager = false) => (
    <div className="dm-grid">
      {dishes.map((dish, i) => (
        <DishCard key={dish.key} dish={cardOf(dish)} eager={eager && i < 4} onOpen={() => openItemModal(dish.portions.find(isOrderable) ?? dish.portions[0])}
          onAdd={() => addToCart(dish.portions[0])} onRemove={() => quickRemove(dish.portions[0].id)} onFavorite={() => toggleFavorite(dish.portions.map(p => p.id))} />
      ))}
    </div>
  );
  const partyId = menuCategorySections[0]?.items === featuredItems && featuredItems.length ? menuCategorySections[0].category.id : null;
  const sections = menuCategorySections.map(({ category, items: list }) => ({ id: category.id, name: category.id === partyId ? st('На корпоратив') : category.id === COMBO_ID ? st('Комбо') : category.name, dishes: dishesOf(list) }));
  const categoryChips: Category[] = [
    ...(hits.length ? [{ id: String(HITS_ID), label: st('Хиты'), count: hits.length }] : []),
    ...sections.map(s => ({ id: String(s.id), label: s.name, count: s.dishes.length })),
  ];
  const activeCategory = String(selectedCategoryId ?? categoryChips[0]?.id ?? '');
  const query = searchQuery.trim();
  const found = query ? searchDishes(dishesOf(items), query, d => d.name, d => [...d.portions.map(p => `${nameOf(p)} ${localized(p, 'description') || p.description}`), categories.find(c => c.id === d.portions[0].category_id)?.name].join(' ')) : [];

  const featuredIds = new Set(featuredItems.map(i => i.id));
  const offers: Offer[] = [
    ...promoBanners.flatMap((b): Offer[] => {
      const action = resolveFoodBannerAction(b);
      const product = action.type === 'product' ? items.find(i => i.id === action.itemId) : undefined;
      // The sets already have their own section; a dish that is over is not advertised.
      if (action.type === 'product' && (!product || !isOrderable(product) || featuredIds.has(product.id))) return [];
      return [{
        id: String(b.id), title: product ? nameOf(product) : b.title, note: product ? undefined : b.subtitle || b.banner_text,
        action: product ? formatPrice(product.price) : st(foodBannerCtaLabel(action, b.button_text)), image: product ? getItemImage(product) : b.image_url,
        onOpen: () => handleBannerAction(action),
      }];
    }),
    ...configuredPromos.filter(p => !promoBanners.some(b => { const a = resolveFoodBannerAction(b); return a.type === 'promo' && a.code === p.code; })).map(p => ({
      // The terms come from the promo code itself, not from its free-form label.
      id: `promo-${p.code}`, title: p.type === 'free_delivery' ? st('Бесплатная доставка') : promoChipLabel({ ...p, label: undefined }),
      note: [p.min_order ? st('На заказ от {0}', [formatPrice(p.min_order)]) : '', p.type === 'percent' && p.max_discount ? st('Скидка до {0}', [formatPrice(p.max_discount)]) : ''].filter(Boolean).join(' · ') || undefined,
      action: appliedPromo?.code === p.code ? st('Применён') : st('Применить {0}', [p.code]), onOpen: () => void applyPromoByCode(p.code),
    })),
  ];

  // ── Receiving ──
  const priceFrom = deliveryFromPrice === 0 ? st('бесплатно') : hasDeliveryZones ? st('от {0}', [formatPrice(deliveryFromPrice)]) : formatPrice(deliveryFromPrice);
  const hasAddress = effectiveAddress.trim().length >= 5;
  const addressProblem = hasAddress ? deliveryQuoteError || deliveryUnavailableMessage : null;
  const feeText = !deliveryFeeKnown ? st('По адресу') : activeDeliveryPrice === 0 ? st('бесплатно') : formatPrice(activeDeliveryPrice);
  const readyNote = kitchenStatus.open ? deliveryTimeLabel : st('Предзаказ с {0}', [kitchenStatus.opensAt]);
  const place = deliveryMethod === 'pickup'
    ? { title: config?.pickup.address || st('Самовывоз'), note: [config?.pickup.instructions, st('бесплатно')].filter(Boolean).join(' · ') }
    : !hasAddress
      ? { title: st('Указать адрес'), note: `${st('Доставка')} ${priceFrom}${kitchenStatus.open ? ` · ${deliveryTimeLabel}` : ''}` }
      : { title: [effectiveAddress, apartment.trim()].filter(Boolean).join(', '), warn: !!addressProblem,
          note: deliveryQuoteLoading ? st('Считаем доставку…') : addressProblem || `${st('Доставка')} ${feeText}${kitchenStatus.open ? ` · ${deliveryTimeLabel}` : ''}` };
  const timeChosen = preorder && !!scheduleISO(schedule);
  const time = timeChosen
    ? { title: slotText(schedule, kz), note: st('Предзаказ') }
    : kitchenStatus.open ? { title: st('Как можно скорее'), note: deliveryTimeLabel } : { title: st('Выбрать время'), note: readyNote };
  const askTime = () => { setTimeNotice(''); openSheet('time'); };
  const hasContact = customerName.trim().length >= 2 && customerPhone.replace(/\D/g, '').length >= 10;

  // ── Money ──
  const cartLines: CartLineView[] = cart.map((ci, index) => ({
    key: `${lineKey(ci)}-${index}`,
    name: titleOf(ci.item).name, image: getItemImage(ci.item), quantity: ci.quantity,
    note: [titleOf(ci.item).portion, ...choiceNames(ci), ...getSelectionNames(ci.selections)].filter(Boolean).join(', ') || undefined,
    price: formatPrice((ci.item.price + choicePrice(ci) + calcSelectionsPrice(ci.selections)) * ci.quantity),
    editable: activeGroups(productForSelection(ci.item)).length > 0 || !!ci.item.combo?.groups.length || portionGroups.some(g => g.ids.includes(ci.item.id)),
  }));
  const summary: SummaryLine[] = [
    { label: st('Блюда'), value: formatPrice(cartTotal) },
    ...(loyaltyGift ? [{ label: st('Подарок: {0}', [loyaltyGift.title]), value: formatPrice(0) }] : []),
    ...(serviceFeeAmount > 0 ? [{ label: serviceFeeLabel, value: formatPrice(serviceFeeAmount) }] : []),
    ...(deliveryMethod === 'delivery' ? [{ label: st('Доставка'), value: feeText }] : []),
    ...(apartmentDeliveryFee > 0 ? [{ label: st('До квартиры'), value: formatPrice(apartmentDeliveryFee) }] : []),
    ...(appliedPromo && !appliedPromo.pending && (promoDiscountAmount > 0 || promoFreeDelivery)
      ? [{ label: st('Промокод {0}', [appliedPromo.code]), value: promoDiscountAmount > 0 ? `−${formatPrice(promoDiscountAmount)}` : st('доставка бесплатно'), discount: true }] : []),
    ...(bonusDiscountAmount > 0 ? [{ label: st('Бонусы'), value: `−${formatPrice(bonusDiscountAmount)}`, discount: true }] : []),
  ];
  const total = { label: deliveryFeeKnown ? st('Итого') : st('Без доставки'), value: formatPrice(checkoutGrandTotal) };
  const bonusCard = maxBonusPoints >= 1 ? <BonusSwitch points={maxBonusPoints} percent={bonusRules.max_order_percent} balance={bonusBalance} on={useBonuses} onToggle={setUseBonuses} /> : null;
  const cashbackText = expectedCashback <= 0 ? undefined : loggedIn
    ? st('После выполнения начислим {0} {1}', [expectedCashback, bonusWord(expectedCashback)])
    : st('За этот заказ {0} {1} — если войти', [expectedCashback, bonusWord(expectedCashback)]);

  /** The one button of the cart: the first thing that is still missing, or the way to checkout. */
  const cartAction = !accepting ? { label: st('Временно не принимаем заказы'), onClick: () => undefined, disabled: true }
    : cartTotal < minOrder ? { label: st('Добавьте ещё на {0}', [formatPrice(minOrder - cartTotal)]), onClick: () => setActiveTab('menu') }
      : deliveryMethod === 'delivery' && deliveryQuoteLoading ? { label: st('Считаем доставку…'), onClick: () => undefined, disabled: true }
        : deliveryMethod === 'delivery' && !hasAddress ? { label: st('Указать адрес'), onClick: () => openSheet('address') }
          : deliveryMethod === 'delivery' && !deliveryReady ? { label: st('Изменить адрес'), onClick: () => openSheet('address') }
            : preorder && !timeChosen ? { label: st('Выбрать время'), onClick: askTime }
              : !hasContact ? { label: st('Указать контакты'), onClick: () => openSheet('contact') }
                : { label: st('К оформлению · {0}', [total.value]), onClick: () => setActiveTab('checkout') };

  // The order as text for the DÄM ALEM WhatsApp: for people who would rather write than fill in a form.
  const whatsappOrder = whatsappDigits ? {
    href: `https://wa.me/${whatsappDigits}?text=${encodeURIComponent([
      `Здравствуйте! Заказ в ${DAM_ALEM_BRAND}:`,
      ...cartLines.map(l => `• ${l.name}${l.note ? ` (${l.note})` : ''} × ${l.quantity} — ${l.price}`),
      ...(loyaltyGift ? [`Подарок: ${loyaltyGift.title}`] : []),
      deliveryMethod === 'delivery' ? `Доставка: ${[effectiveAddress, apartment.trim()].filter(Boolean).join(', ')}` : 'Самовывоз',
      ...(timeChosen ? [`Время: ${slotText(schedule, false)}`] : []),
      [customerName.trim(), customerPhone.trim()].filter(Boolean).join(', '),
      `Оплата при получении: ${PAYMENT_LABELS[payment].toLowerCase()}`,
      `${deliveryFeeKnown ? 'Итого' : 'Без доставки'}: ${formatPrice(checkoutGrandTotal)}`,
    ].filter(Boolean).join('\n'))}`,
    onClick: () => {
      track('order_whatsapp', { items: cart.length, total: checkoutGrandTotal });
      toast.info(st('Отправьте сообщение в WhatsApp — заказ примет оператор. Кнопку «Оформить» нажимать уже не нужно'), { duration: 9000 });
    },
  } : null;

  const nav = <DamNav active={activeTab} cartCount={cartCount} onPick={setActiveTab} />;
  const login = (to: string) => navigate(`/login?redirect=${encodeURIComponent(to)}`);

  // ── Dish on the whole screen: `dish=74` from the menu, `dish=line-0` to edit the cart ──
  const editIndex = dishParam?.startsWith('line-') ? Number(dishParam.slice(5)) : null;
  const editLine = editIndex === null ? undefined : cart[editIndex];
  const openItem = editLine?.item ?? items.find(i => String(i.id) === dishParam);
  const openGroup = openItem && toDishes(items, portionGroups, nameOf).find(d => d.portions.some(p => p.id === openItem.id));

  const legal = (
    <p className="dm-legal">
      {kz ? 'Батырманы басу арқылы сіз ' : 'Нажимая кнопку, вы принимаете '}<Link to="/legal/food-terms" target="_blank" rel="noopener noreferrer">{kz ? 'тапсырыс шарттарын' : 'условия заказа'}</Link>{kz ? ' қабылдайсыз' : ''} · <Link to="/legal/privacy" target="_blank" rel="noopener noreferrer">{kz ? 'Құпиялылық' : 'Конфиденциальность'}</Link> · {LEGAL_OPERATOR.name}, <a href={`tel:${LEGAL_OPERATOR.phoneHref}`}>{LEGAL_OPERATOR.phone}</a>
    </p>
  );

  if (orderSuccess) return (
    <Layout hideHeader hideBottomNav hideFooter tone="night">
      <div className="dm">
        <DoneScreen order={orderSuccess} status={orderStatus} contact={whatsappDigits} onWhatsApp={() => openWhatsAppForOrder(orderSuccess)}
          onMenu={() => { setOrderSuccess(null); setActiveTab('menu'); }} onLogin={() => login('/cabinet')} />
      </div>
    </Layout>
  );

  return (
    <Layout hideHeader hideBottomNav hideFooter tone="night">
      <div className={`dm is-${activeTab}${cartCount > 0 ? ' has-cart' : ''}`} data-testid="dam-page">
        {activeTab === 'menu' && (
          <main className="dm-menu">
            <StoreHeader kitchen={kitchenStatus} onInfo={() => openSheet('info')} />
            <div className="dm-receive">
              <Segmented<ReceiveMethod> label={st('Способ получения')} value={deliveryMethod} onChange={setDeliveryMethod} options={[{ id: 'delivery', label: st('Доставка') }, { id: 'pickup', label: st('Самовывоз') }]} />
              <Row icon={deliveryMethod === 'delivery' ? MapPin : Store} title={place.title} note={deliveryMethod === 'pickup' ? `${place.note} · ${readyNote}` : place.note} tone={'warn' in place && place.warn ? 'warn' : undefined}
                onClick={() => openSheet(deliveryMethod === 'delivery' ? 'address' : 'info')} testId="dam-place" />
            </div>
            <MenuSearch value={searchQuery} onChange={setSearchQuery} />
            {query ? (
              <section className="dm-section" aria-live="polite">
                {found.length ? <><h2>{st('Нашли: {0}', [found.length])}</h2>{dishGrid(found)}</> : (
                  <div className="dm-empty is-small"><h2>{st('Такого блюда пока нет')}</h2><p>{st('Попробуйте другой запрос')}</p><button type="button" className="dm-soft" onClick={() => setSearchQuery('')}>{st('Показать всё меню')}</button></div>
                )}
              </section>
            ) : (
              <>
                <CategoryBar items={categoryChips} active={activeCategory} onAll={() => openSheet('categories')} onPick={id => { lastChipTap.current = Date.now(); openCatalog(Number(id)); }} />
                {hits.length > 0 && <section className="dm-section" id={`dam-category-${HITS_ID}`}><h2>{st('Хиты')}</h2>{dishGrid(hits, true)}</section>}
                {partyId !== null && featuredSets && (
                  <CorporateSets id={`dam-category-${partyId}`} title={st('На корпоратив')} note={featuredSets.note} sets={featuredItems.map(i => ({
                    id: i.id, name: shortSetName(nameOf(i)), contents: setContents(localized(i, 'description') || i.description), price: formatPrice(i.price),
                    image: getItemImage(i), available: isOrderable(i), inCart: inCart([i.id]), onOpen: () => openItemModal(i),
                  }))} />
                )}
                <Offers offers={offers} />
                {bonusRules.enabled && (
                  <Row icon={Gift} title={st('До {0}% заказа бонусами', [bonusRules.max_order_percent])} note={loggedIn ? st('На счету {0}', [Math.floor(bonusBalance).toLocaleString('ru-RU')]) : undefined} onClick={() => openSheet('bonus')} testId="dam-bonus-row" />
                )}
                <div id="dam-menu">
                  {sections.filter(s => s.id !== partyId).map(s => <section key={s.id} className="dm-section" id={`dam-category-${s.id}`}><h2>{s.name}</h2>{dishGrid(s.dishes)}</section>)}
                </div>
              </>
            )}
          </main>
        )}

        {activeTab === 'cart' && (
          <CartScreen lines={cartLines} onQuantity={updateQuantity} onEdit={i => openDish(`line-${i}`)} onMenu={() => setActiveTab('menu')}
            notice={cartAvailabilityNotice || undefined} onNoticeRead={() => setCartAvailabilityNotice('')} resumed={loggedIn && justSignedIn}
            guest={loggedIn ? null : { onLogin: signInKeepingCart, text: signInBonus > 0 ? st('Войдите — с этого заказа спишем {0} {1}', [signInBonus, bonusWord(signInBonus)]) : st('Войдите — бонусы за заказ придут в кабинет') }}
            method={deliveryMethod} onMethod={setDeliveryMethod} place={place} onPlace={deliveryMethod === 'delivery' ? () => openSheet('address') : undefined}
            time={time} onTime={askTime}
            gift={loyaltyGifts.length && (loyaltyGift || nextGift) ? { title: loyaltyGift?.title ?? null, canChange: availableGiftChoices.length > 1, left: nextGift ? formatPrice(nextGift.min_amount - cartTotal) : '', progress: nextGift ? percentOf(cartTotal, nextGift.min_amount) : 100 } : null}
            onGift={nextGiftChoice} bonus={bonusCard} summary={summary} total={total} hint={accepting && cartTotal < minOrder ? st('Минимальный заказ — {0}', [formatPrice(minOrder)]) : undefined} action={cartAction} nav={nav} />
        )}

        {activeTab === 'checkout' && (cart.length === 0
          ? loadFoodCart(items).length === 0 && <CartScreenRedirect onGo={() => setActiveTab('cart', true)} /> // a saved cart is on its way after a reload
          : <CheckoutScreen lines={cartLines} method={deliveryMethod} onBack={() => setActiveTab('cart')}
            place={{ ...place, onClick: deliveryMethod === 'delivery' ? () => openSheet('address') : undefined }} time={{ ...time, onClick: askTime }}
            contact={{ title: customerName.trim() || st('Указать контакты'), note: maskedPhone(customerPhone.trim(), 2) || st('Имя и телефон'), warn: !hasContact, onClick: () => openSheet('contact') }}
            payment={payment} onPayment={setPayment} totalAmount={checkoutGrandTotal} cash={cashGiven} onCash={setCashGiven}
            promo={{ value: promoInput, applied: appliedPromo?.code ?? null, note: appliedPromo?.label, busy: promoLoading, onChange: setPromoInput, onApply: () => void applyPromoCode(), onClear: () => { setAppliedPromo(null); setPromoInput(''); } }}
            comment={comment} onComment={setComment} bonus={bonusCard} summary={summary} total={total} cashback={cashbackText} legal={legal}
            block={checkoutFinalBlockReason} submitting={submitting} submitLabel={timeChosen ? st('Оформить предзаказ · {0}', [total.value]) : st('Оформить заказ · {0}', [total.value])}
            onSubmit={() => void submitOrder()} whatsapp={whatsappOrder} />)}

        {activeTab === 'favorites' && (favoriteIds.some(id => items.some(i => i.id === id)) ? (
          <main className="dm-page"><h1>{st('Избранное')}</h1>{dishGrid(dishesOf(items).filter(d => d.portions.some(p => favoriteIds.includes(p.id))))}</main>
        ) : (
          <main className="dm-empty"><Heart aria-hidden="true" /><h1>{st('Здесь пока пусто')}</h1><p>{st('Нажмите ♥ на блюде, чтобы добавить в избранное')}</p><button type="button" className="dm-cta" onClick={() => setActiveTab('menu')}>{st('Перейти в меню')}</button></main>
        ))}

        {activeTab === 'profile' && <ProfilePanel loggedIn={loggedIn} balance={bonusBalance} onBonuses={() => openSheet('bonus')} onLogin={() => login('/food?tab=profile')} />}

        {activeTab !== 'checkout' && !(activeTab === 'cart' && cart.length > 0) && (
          <footer className="dm-dock">
            {activeTab !== 'cart' && cartCount > 0 && (
              <button type="button" className="dm-bar" onClick={() => setActiveTab('cart')} data-testid="dam-cart-bar"><span>{st('Корзина · {0}', [cartCount])}</span><b key={cartTotalWithService}>{formatPrice(cartTotalWithService)}</b></button>
            )}
            {nav}
          </footer>
        )}

        {openItem && openGroup && (editIndex === null || editLine) && (
          <DishScreen key={dishParam} name={cardOf(openGroup).name} portions={openGroup.portions} start={openItem.id} productOf={productForSelection} imageOf={getItemImage}
            optionImage={id => { const option = items.find(i => i.id === id); return option && getItemImage(option); }}
            description={(localized(openItem, 'description') || openItem.description || '').trim()}
            initial={editLine && selectionOf(editLine)} initialQuantity={editLine?.quantity} editing={!!editLine}
            hint={kitchenStatus.open || !kitchenStatus.preorder ? undefined : readyNote}
            favorite={openGroup.portions.some(p => favoriteIds.includes(p.id))} onFavorite={() => toggleFavorite(openGroup.portions.map(p => p.id))}
            onClose={closeDish} onConfirm={(item, selection, quantity) => confirmDish(item, selection, quantity, editIndex)} />
        )}
        {repeat && (repeat.changed.length > 0 || repeat.missing.length > 0 || cart.length > 0 || repeat.lines.length === 0) && <RepeatSheet review={repeat} cartCount={cartCount} onApply={applyRepeat} onClose={() => setRepeat(null)} />}
        {sheet === 'info' && <InfoSheet hours={config?.working_hours || `${kitchenStatus.opensAt} – ${kitchenStatus.closesAt}`} pickup={config?.pickup} phone={whatsappDigits} deliveryTime={deliveryTimeLabel} deliveryPrice={priceFrom}
          freeFrom={freeDeliveryFrom > 0 ? st('бесплатно от {0}', [formatPrice(freeDeliveryFrom)]) : ''} minOrder={minOrder > 0 ? formatPrice(minOrder) : ''} zones={mapDeliveryZones} store={[storeLatNum, storeLngNum]} money={formatPrice} onClose={closeSheet} />}
        {sheet === 'categories' && <CategoriesSheet items={categoryChips} active={activeCategory} onClose={closeSheet} onPick={id => { closeSheet(); window.setTimeout(() => { lastChipTap.current = Date.now(); setSelectedCategoryId(Number(id)); scrollToSection(Number(id)); }, 60); }} />}
        {sheet === 'bonus' && <BonusSheet rules={bonusRules} loggedIn={loggedIn} onLogin={() => login('/food')} onClose={closeSheet} />}
        {sheet === 'address' && <AddressSheet value={{ address: deliveryAddress || effectiveAddress, details: apartment, toDoor: deliverToApartment, courierNote }} saved={savedAddresses} canSave={loggedIn && !savedAddresses.some(a => splitAddress(a.address).street === deliveryAddress)}
          toDoorPrice={apartmentDeliveryPrice > 0 && !(apartmentFreeFrom > 0 && cartTotal >= apartmentFreeFrom) ? `+${formatPrice(apartmentDeliveryPrice)}` : st('бесплатно')}
          onLocate={locate} onSubmit={submitAddress} onPickup={() => { setDeliveryMethod('pickup'); closeSheet(); }} onClose={closeSheet} />}
        {sheet === 'time' && <TimeSheet config={config} error={configError} value={preorder ? schedule : ''} canAsap={kitchenStatus.open} asapText={deliveryTimeLabel} notice={timeNotice || undefined}
          onPick={value => { setPreorder(value !== '' || !kitchenStatus.open); setSchedule(value); }} onClose={closeSheet} />}
        {sheet === 'contact' && <ContactSheet name={customerName} phone={customerPhone} onSave={(name, phone) => { setCustomerName(name); setCustomerPhone(phone); }} onClose={closeSheet} />}
      </div>
    </Layout>
  );
}

/** Checkout opened without dishes (a reload after the order, an old link) leads to the cart. */
function CartScreenRedirect({ onGo }: { onGo: () => void }) {
  useEffect(onGo, [onGo]);
  return null;
}
