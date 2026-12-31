/** «Карта желаний» is shown on the home page and in the cabinet once it is opened to residents. */
import { useEffect, useState } from 'react';
import { wishesApi } from '@/lib/wishes';

export function useWishesOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    wishesApi.view().then((v) => { if (live) setOpen(v.open); }, () => { /* the pages work without it */ });
    return () => { live = false; };
  }, []);
  return open;
}
