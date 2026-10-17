interface DayCounts {
  receivedToday: number;
  waiting: number;
  washing: number;
  completedToday: number;
  nearDelivery: number;
  late: number;
}

interface DayCardsProps {
  counts: DayCounts;
  warningMinutes: number;
}

const CARDS: { key: keyof DayCounts; label: string; hint?: (warning: number) => string }[] = [
  { key: 'receivedToday', label: 'Recebidos hoje' },
  { key: 'waiting', label: 'Aguardando' },
  { key: 'washing', label: 'Em lavagem' },
  { key: 'completedToday', label: 'Concluídos hoje' },
  {
    key: 'nearDelivery',
    label: 'Próximos da entrega',
    hint: (warning) => `previsão em até ${warning}min`,
  },
  { key: 'late', label: 'Atrasados' },
];

export function DayCards({ counts, warningMinutes }: DayCardsProps) {
  return (
    <div className="overflow-hidden rounded-md border border-border bg-card shadow-[var(--shadow-resting)]">
      <div className="-ml-px -mt-px grid grid-cols-2 lg:grid-cols-6">
        {CARDS.map((card) => {
          const isAlert = card.key === 'late' && counts[card.key] > 0;
          return (
            <div key={card.key} className="flex flex-col gap-1 border-l border-t border-border px-4 py-3">
              <p className="text-xs font-medium tracking-wider text-fg-muted uppercase">
                {card.label}
              </p>
              <p
                className={`text-2xl leading-none font-semibold tabular-nums ${
                  isAlert ? 'text-danger' : 'text-fg-default'
                }`}
              >
                {counts[card.key]}
              </p>
              {card.hint ? (
                <p className="text-xs text-fg-muted">{card.hint(warningMinutes)}</p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export type { DayCounts };
