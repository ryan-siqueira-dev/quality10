'use client';

import Link from 'next/link';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export interface PeriodTabItem {
  value: string;
  label: string;
  href: string;
}

export function PeriodTabs({ items, value }: { items: PeriodTabItem[]; value: string }) {
  return (
    <Tabs value={value}>
      <TabsList variant="line" className="w-full justify-start gap-1">
        {items.map((item) => (
          <TabsTrigger key={item.value} value={item.value} nativeButton={false} render={<Link href={item.href} />}>
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
