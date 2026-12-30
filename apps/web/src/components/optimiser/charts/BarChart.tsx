'use client';

import {
  Bar,
  Cell,
  LabelList,
  BarChart as RechartsBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getScoreColor, ScoreTooltip } from '@/components/optimiser/charts/ScoreTooltip';

export interface DimensionScores {
  task_completion: number;
  tool_use: number;
  trajectory_efficiency: number;
  cost_efficiency: number;
  latency: number;
}

interface BarChartProps {
  scores: DimensionScores;
  className?: string;
}

interface CustomLabelProps {
  x?: unknown;
  y?: unknown;
  width?: unknown;
  height?: unknown;
  value?: unknown;
}

// Map dimension keys to display labels
const DIMENSION_LABELS: Record<keyof DimensionScores, string> = {
  task_completion: 'Task',
  tool_use: 'Tool Use',
  trajectory_efficiency: 'Efficiency',
  cost_efficiency: 'Cost',
  latency: 'Latency',
};

// Transform scores to chart data format
function transformScores(scores: DimensionScores) {
  return Object.entries(scores).map(([key, value]) => ({
    dimension: DIMENSION_LABELS[key as keyof DimensionScores],
    value: Math.round(value * 100),
    originalValue: value,
  }));
}

function renderCustomLabel(props: CustomLabelProps) {
  const x = typeof props.x === 'number' ? props.x : 0;
  const y = typeof props.y === 'number' ? props.y : 0;
  const width = typeof props.width === 'number' ? props.width : 0;
  const height = typeof props.height === 'number' ? props.height : 0;
  const value = typeof props.value === 'number' ? props.value : 0;
  return (
    <text
      x={x + width + 8}
      y={y + height / 2}
      fill={getScoreColor(value)}
      fontSize={12}
      fontWeight={600}
      fontFamily="monospace"
      dominantBaseline="middle"
    >
      {value}%
    </text>
  );
}

export function BarChart({ scores, className }: BarChartProps) {
  const data = transformScores(scores);

  return (
    <div className={className}>
      <ResponsiveContainer width="100%" height={240}>
        <RechartsBarChart
          data={data}
          layout="vertical"
          margin={{ top: 10, right: 50, left: 70, bottom: 10 }}
        >
          <XAxis
            type="number"
            domain={[0, 100]}
            tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }}
            tickLine={false}
            axisLine={{ stroke: 'var(--stroke-divider)' }}
          />
          <YAxis
            type="category"
            dataKey="dimension"
            tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
            tickLine={false}
            axisLine={false}
            width={65}
          />
          <Tooltip content={<ScoreTooltip />} cursor={{ fill: 'var(--surface-app)' }} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={24}>
            {data.map((entry) => (
              <Cell key={`cell-${entry.dimension}`} fill={getScoreColor(entry.value)} />
            ))}
            <LabelList dataKey="value" content={renderCustomLabel} />
          </Bar>
        </RechartsBarChart>
      </ResponsiveContainer>
    </div>
  );
}
