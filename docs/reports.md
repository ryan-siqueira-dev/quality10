# Relatórios — fórmulas e regras

Todos os cálculos usam dados reais do banco, fuso `America/Sao_Paulo` (configurável em
`business_settings.timezone`) e os dias/horas de funcionamento configurados. Implementação:
`packages/shared/src/reports.ts`.

## Definições base

- **Recebido no período**: `received_at` dentro do período.
- **Concluído no período**: `status = 'ready'` **e** `completed_at` dentro do período. Um veículo
  nunca é contado duas vezes (uma linha = um veículo).

- **Concluído sem horário** (`completedNoTimestamp`): veículos `ready` sem `completed_at`,
  contados no dia do recebimento e reportados à parte para transparência.
- **Pendente**: recebidos no período com `status ≠ 'ready'`.
- **Período**: end-exclusive; dia = 00:00→24:00 local; semana = segunda→domingo; mês = 1º→fim do
  mês; semestre = jan–jun ou jul–dez.

## Indicadores

| Indicador | Fórmula | Condições |
| --- | --- | --- |
| Média por hora (diário) | `conclusões do dia ÷ workday_hours` | amostra ≥ 5 **e** dia de funcionamento |
| Média por dia trabalhado | `conclusões ÷ dias trabalhados do período` | dias trabalhados = dias de `working_days` do período já iniciados até hoje (dias corridos ≠ trabalhados) |
| Entregas no prazo | `completed_at ≤ predicted_delivery_at` | só com ambos os horários |
| Entregas atrasadas | `completed_at > predicted_delivery_at` | idem |
| Pontualidade | `no prazo ÷ (no prazo + atrasadas) × 100` | `null` sem amostra |
| Tempo médio de lavagem | `média(completed_at − washing_started_at)` em minutos | só com ambos os horários |
| Evolução % | `(atual − anterior) ÷ anterior × 100` | `null` se anterior = 0 |
| Distribuição de atrasos | adiantado / no prazo / até 30 min / até 60 min / > 60 min | só conclusões com previsão |

## Amostra insuficiente

Indicadores que dependem de média/pontualidade só aparecem com **amostra mínima de 5** conclusões
relevantes (`MIN_SAMPLE`); caso contrário o relatório exibe aviso `sampleWarnings` e os campos
ficam `null` — **nada é estimado ou inventado**.

## Regras de negócio aplicadas

- Somente veículos registrados como prontos contam como concluídos.
- Tempo de lavagem **não** é calculado sem horário de início e conclusão.
- Períodos futuros aparecem com zeros na série; não são fabricados.

## Exportações

- **CSV** (`/api/export/csv`): indicadores + série diária, gerado por `reportToCsv`.
- **PDF** (`/api/export/pdf`): nome da lavação, período, resumo executivo derivado dos
  indicadores reais, KPIs, tabelas, barras vetoriais, comparações com o período anterior e data
  de geração (`@react-pdf/renderer`).

Ambas exigem sessão autenticada e reproduzem exatamente os números da tela.
