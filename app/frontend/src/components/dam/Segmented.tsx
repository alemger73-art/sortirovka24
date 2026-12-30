interface Props<T extends string> { label: string; value: T; options: { id: T; label: string }[]; onChange: (id: T) => void }

/** Two equal choices in one bar; the highlight slides to the chosen one. */
export default function Segmented<T extends string>({ label, value, options, onChange }: Props<T>) {
  const at = Math.max(0, options.findIndex((o) => o.id === value));
  return (
    <div role="group" aria-label={label} className="dm-segmented" style={{ ['--count' as string]: options.length, ['--at' as string]: at }}>
      {options.map((o) => <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  );
}
