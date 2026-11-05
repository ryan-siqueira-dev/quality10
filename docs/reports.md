# Relatórios — fórmulas e regras

Os relatórios diário, semanal, mensal e semestral usam os veículos consultados no banco, o fuso
configurado em `business_settings.timezone` (padrão `America/Sao_Paulo`) e os dias e horas de
funcionamento configurados. As fórmulas estão em `packages/shared/src/reports.ts`; o carregamento
da web está em `apps/web/lib/report-data.ts`.

## Definições

- **Recebido no período:** `received_at` dentro do intervalo.
- **Concluído no período:** `status = 'ready'` e `completed_at` dentro do intervalo, mesmo que o
  veículo tenha sido recebido antes dele.
- **Pendente no diário:** veículo recebido no dia cujo status atual é diferente de `ready`.
- Os intervalos incluem o início e excluem o fim. A semana começa na segunda-feira; o semestre é
  janeiro–junho ou julho–dezembro. A série diária dos relatórios periódicos cobre todo o intervalo.
- Cada linha da tabela é um atendimento. Um mesmo chassi pode aparecer em mais de um atendimento e
  cada atendimento conta separadamente.

## Indicadores

| Indicador | Cálculo e condições |
| --- | --- |
| Média por hora no diário | Conclusões do dia divididas por `workday_hours`; calculada apenas em dia de funcionamento e com pelo menos cinco conclusões. |
| Média por dia trabalhado | Conclusões divididas pelos dias de funcionamento do período já iniciados até hoje; fica `null` sem conclusões ou dias trabalhados. |
| No prazo e atrasados | Comparam `completed_at` e `predicted_delivery_at`; conclusão igual ou anterior à previsão conta no prazo. Ficam `null` se nenhum concluído tiver previsão. |
| Pontualidade | `no prazo ÷ (no prazo + atrasados) × 100`; fica `null` sem conclusões com previsão. |
| Tempo médio de lavagem | Média de `completed_at − washing_started_at`, em minutos, apenas para conclusões com os dois horários. Fica `null` sem amostra. |
| Evolução | `(conclusões atuais − conclusões anteriores) ÷ conclusões anteriores × 100`; fica `null` se o período anterior tiver zero conclusões. |
| Distribuição de atrasos | Adiantado, exatamente no prazo, até 30 minutos, até 60 minutos ou acima de 60 minutos; considera somente conclusões com previsão. |

Médias e percentuais são arredondados a uma casa decimal. No relatório semestral também são
calculados a pontualidade por mês e os dois meses com mais conclusões.

## Amostra insuficiente

Com menos de cinco conclusões, o relatório adiciona um aviso em `sampleWarnings`. Esse limite impede
**apenas a média por hora do diário**: as contagens de pontualidade, a taxa, a média de lavagem e a
média por dia trabalhado continuam sendo calculadas quando há dados suficientes para suas fórmulas.

## Exportações

- **CSV** (`/api/export/csv`): indicadores e, nos relatórios periódicos, série diária; usa
  `reportToCsv`.
- **PDF** (`/api/export/pdf`): nome da lavação, período, resumo derivado dos indicadores, KPIs,
  avisos e, nos relatórios periódicos, série e comparação com o período anterior.

Ambas as rotas exigem sessão autenticada, aceitam `period` e `anchor` validados e usam o mesmo
carregamento e as mesmas fórmulas da tela. Os formatos não incluem necessariamente os mesmos campos.
