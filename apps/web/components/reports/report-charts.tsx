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

export function DailySeriesChart({ points }: { points: DailyPointView[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="date"
            tickFormatter={(value: string) => formatDayKey(value)}
            tick={{ fontSize: 11 }}
          />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip
            labelFormatter={(value) => `Dia ${formatDayKey(String(value))}`}
            formatter={(value, name) => [
              value,
              name === 'received' ? 'Recebidos' : 'Concluídos',
            ]}
          />
          <Bar dataKey="received" fill="var(--chart-1)" name="Recebidos" radius={[4, 4, 0, 0]} />
          <Bar dataKey="completed" fill="var(--chart-2)" name="Concluídos" radius={[4, 4, 0, 0]} />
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
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="month"
            tickFormatter={(value: string) => formatMonthKey(value)}
            tick={{ fontSize: 11 }}
          />
          <YAxis
            domain={[0, 100]}
            tickFormatter={(value: number) => `${value}%`}
            tick={{ fontSize: 11 }}
          />
          <Tooltip
            labelFormatter={(value) => `Mês ${formatMonthKey(String(value))}`}
            formatter={(value) => [`${value}%`, 'Pontualidade']}
          />
          <Line
            type="monotone"
            dataKey="punctualityRate"
            stroke="var(--chart-2)"
            strokeWidth={2}
            connectNulls
            name="Pontualidade"
            dot={{ r: 3 }}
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
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={0} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip
            formatter={(value) => [value, 'Veículos']}
            cursor={{ fill: 'var(--muted)' }}
          />
          <Bar dataKey="value" fill="var(--chart-3)" name="Veículos" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
