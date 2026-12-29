/** Grey cards of the right size while the list is on its way. */
export default function Skeleton({ rows = 3, height }: { rows?: number; height: number }) {
  return <div className="ac-skeleton" role="status" aria-label="…">{Array.from({ length: rows }, (_, i) => <i key={i} style={{ height }} />)}</div>;
}
