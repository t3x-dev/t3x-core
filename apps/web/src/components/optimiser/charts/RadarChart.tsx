'use client';

import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart as RechartsRadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { ScoreTooltip } from '@/components/optimiser/charts/ScoreTooltip';

export interface DimensionScores {
  task_completion: number;
  tool_use: number;
  trajectory_efficiency: number;
  cost_efficiency: number;
  latency: number;
}

interface RadarChartProps {
  scores: DimensionScores;
  className?: string;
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
    fullMark: 100,
  }));
}

export function RadarChart({ scores, className }: RadarChartProps) {
  const data = transformScores(scores);

  return (
    <div className={className}>
      <ResponsiveContainer width="100%" height={240}>
        <RechartsRadarChart cx="50%" cy="50%" outerRadius="70%" data={data}>
          <PolarGrid stroke="var(--stroke-divider)" strokeDasharray="3 3" />
          <PolarAngleAxis
            dataKey="dimension"
            tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
            tickLine={false}
          />
          <PolarRadiusAxis
            angle={90}
            domain={[0, 100]}
            tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }}
            tickCount={5}
            axisLine={false}
          />
          <Tooltip content={<ScoreTooltip />} />
          <Radar
            name="Score"
            dataKey="value"
            stroke="var(--accent-conversation)"
            fill="var(--accent-conversation)"
            fillOpacity={0.3}
            strokeWidth={2}
            dot={{
              r: 4,
              fill: 'var(--accent-conversation)',
              strokeWidth: 0,
            }}
            activeDot={{
              r: 6,
              fill: 'var(--accent-conversation)',
              stroke: '#fff',
              strokeWidth: 2,
            }}
          />
        </RechartsRadarChart>
      </ResponsiveContainer>
    </div>
  );
}
