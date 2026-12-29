import { useEffect, useState } from 'react';
import { shopCabinet, type MyShop } from '@/lib/partnerShop';

/** Partner shops whose confirmed number is this account's number; empty for everybody else. */
export function useMyShops(): MyShop[] {
  const [shops, setShops] = useState<MyShop[]>([]);
  useEffect(() => {
    let live = true;
    shopCabinet.mine().then((items) => { if (live) setShops(items); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return shops;
}
