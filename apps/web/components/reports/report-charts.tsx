'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDayKey, formatMonthKey } from '@/lib/format';

export interface DailyPointView {
  date: string;
  received: number;
  completed: number;
}

export interface PunctualityPointView {
  month: string;
  punctualityRate: number | null;
}

export interface DelayPointView {
  label: string;
  value: number;
}

const AXIS_TICK = { fontSize: 11, fill: 'var(--fg-muted)' };
const GRID_PROPS = { stroke: 'var(--border-muted)', strokeDasharray: '3 3' };
const TOOLTIP_STYLE = {
  contentStyle: {
    background: 'var(--canvas-default)',
    border: '1px solid var(--border-default)',
    borderRadius: 'var(--radius)',
    fontSize: 12,
    color: 'var(--fg-default)',
    boxShadow: 'var(--shadow-overlay)',
  },
  labelStyle: { color: 'var(--fg-muted)' },
  itemStyle: { color: 'var(--fg-default)' },
  cursor: { fill: 'var(--canvas-subtle)' },
};

export function DailySeriesChart({ points }: { points: DailyPointView[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis
            dataKey="date"
            tickFormatter={(value: string) => formatDayKey(value)}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: 'var(--border-default)' }}
          />
          <YAxis
            allowDecimals={false}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={32}
          />
          <Tooltip
            {...TOOLTIP_STYLE}
            labelFormatter={(value) => `Dia ${formatDayKey(String(value))}`}
            formatter={(value, name) => [
              value,
              name === 'received' ? 'Recebidos' : 'Concluídos',
            ]}
          />
          <Bar dataKey="received" fill="var(--color-chart-1)" name="Recebidos" radius={[3, 3, 0, 0]} />
          <Bar dataKey="completed" fill="var(--color-chart-2)" name="Concluídos" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PunctualityLineChart({ points }: { points: PunctualityPointView[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis
            dataKey="month"
            tickFormatter={(value: string) => formatMonthKey(value)}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: 'var(--border-default)' }}
          />
          <YAxis
            domain={[0, 100]}
            tickFormatter={(value: number) => `${value}%`}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip
            {...TOOLTIP_STYLE}
            labelFormatter={(value) => `Mês ${formatMonthKey(String(value))}`}
            formatter={(value) => [`${value}%`, 'Pontualidade']}
          />
          <Line
            type="monotone"
            dataKey="punctualityRate"
            stroke="var(--color-chart-2)"
            strokeWidth={2}
            connectNulls
            name="Pontualidade"
            dot={{ r: 3, fill: 'var(--color-chart-2)', strokeWidth: 0 }}
            activeDot={{ r: 4, fill: 'var(--color-chart-2)', strokeWidth: 0 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DelayDistributionChart({ points }: { points: DelayPointView[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis
            dataKey="label"
            tick={{ ...AXIS_TICK, fontSize: 10 }}
            interval={0}
            tickLine={false}
            axisLine={{ stroke: 'var(--border-default)' }}
          />
          <YAxis
            allowDecimals={false}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={32}
          />
          <Tooltip {...TOOLTIP_STYLE} formatter={(value) => [value, 'Veículos']} />
          <Bar dataKey="value" fill="var(--color-chart-3)" name="Veículos" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
