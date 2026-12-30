/** Bottom sheet of the DÄM ALEM screens; on a wide screen the same panel stands in the middle. */
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useStoreTranslations } from '@/i18n/storeTranslations';

interface Props { title: string; note?: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void; testId?: string }

export default function Sheet({ title, note, children, footer, onClose, testId }: Props) {
  const st = useStoreTranslations();
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dm-shade" />
        <Dialog.Content className="dm-sheet" data-testid={testId} aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}>
          <span className="dm-sheet-grip" aria-hidden="true" />
          <header><Dialog.Title>{title}</Dialog.Title><Dialog.Close aria-label={st('Закрыть')}><X aria-hidden="true" /></Dialog.Close></header>
          {note && <p className="dm-sheet-note">{note}</p>}
          <div className="dm-sheet-body">{children}</div>
          {footer && <footer>{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
