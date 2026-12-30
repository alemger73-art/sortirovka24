/** The shape of the menu while it loads: nothing jumps when the dishes arrive. */
export default function MenuSkeleton() {
  return (
    <div className="dm-menu dm-skeleton" aria-busy="true">
      <i className="is-title" /><i className="is-bar" /><i className="is-bar" /><i className="is-bar" />
      <div className="dm-grid">{[0, 1, 2, 3].map((k) => <i key={k} className="is-card" />)}</div>
    </div>
  );
}
