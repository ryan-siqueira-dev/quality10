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
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {CARDS.map((card) => {
        const isAlert = card.key === 'late' && counts[card.key] > 0;
        return (
          <div
            key={card.key}
            className={`rounded-lg border bg-card p-3 ${isAlert ? 'border-destructive/50 bg-destructive/10' : ''}`}
          >
            <p className="text-xs text-muted-foreground">{card.label}</p>
            <p className={`text-2xl font-semibold ${isAlert ? 'text-destructive' : ''}`}>
              {counts[card.key]}
            </p>
            {card.hint ? (
              <p className="text-[11px] text-muted-foreground">{card.hint(warningMinutes)}</p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export type { DayCounts };
