import type { ServiceArt } from '@/lib/services';

/** A drawn 3D picture, or a line icon on a glossy plate for sections that have no picture yet. */
export default function ServiceIcon({ art, className = '' }: { art: ServiceArt; className?: string }) {
  if ('picture' in art) return <img className={`hm-art ${className}`} src={art.picture} alt="" width={150} height={150} decoding="async" />;
  const Icon = art.icon;
  return <span className={`hm-art is-line ${className}`} style={{ '--tone': art.tone } as React.CSSProperties} aria-hidden="true"><Icon strokeWidth={1.9} /></span>;
}
