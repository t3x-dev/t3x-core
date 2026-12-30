// Get color based on score value
export function getScoreColor(value: number): string {
  if (value >= 70) return 'var(--status-success)';
  if (value >= 40) return 'var(--status-warning)';
  return 'var(--status-error)';
}

// Custom tooltip component
export function ScoreTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: { dimension: string; value: number } }>;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const data = payload[0].payload;
  return (
    <div className="rounded-lg border bg-background px-3 py-2 shadow-lg">
      <p className="text-sm font-medium">{data.dimension}</p>
      <p className="text-lg font-bold" style={{ color: getScoreColor(data.value) }}>
        {data.value}%
      </p>
    </div>
  );
}
