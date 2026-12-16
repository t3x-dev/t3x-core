export const changeMarkers = {
  added: { symbol: '+', label: 'Added' },
  modified: { symbol: '~', label: 'Modified' },
  removed: { symbol: '−', label: 'Removed' },
  unchanged: { symbol: '=', label: 'Unchanged' },
} as const;

export function ChangeMarker({ kind }: { kind: keyof typeof changeMarkers }) {
  const { symbol, label } = changeMarkers[kind];
  return (
    <>
      <span aria-hidden="true">{symbol}</span> {label}
    </>
  );
}
