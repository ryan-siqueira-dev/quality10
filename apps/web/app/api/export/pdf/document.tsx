import { renderToBuffer } from '@react-pdf/renderer';
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer';

const styles = StyleSheet.create({
  page: {
    padding: 32,
    fontSize: 10,
    fontFamily: 'Helvetica',
    color: '#111827',
  },
  title: {
    fontSize: 18,
    fontFamily: 'Helvetica-Bold',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 11,
    color: '#4b5563',
    marginBottom: 2,
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: 'Helvetica-Bold',
    marginTop: 16,
    marginBottom: 6,
  },
  summary: {
    fontSize: 10,
    lineHeight: 1.5,
    marginBottom: 8,
    textAlign: 'justify',
  },
  kpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  kpiBox: {
    width: '31%',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 4,
    padding: 6,
  },
  kpiLabel: {
    fontSize: 8,
    color: '#6b7280',
  },
  kpiValue: {
    fontSize: 12,
    fontFamily: 'Helvetica-Bold',
    marginTop: 2,
  },
  tableHeader: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#d1d5db',
    paddingBottom: 3,
    marginBottom: 3,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 2,
    borderBottomWidth: 0.5,
    borderBottomColor: '#f3f4f6',
  },
  colDate: { width: '25%' },
  colNumber: { width: '25%', textAlign: 'right' },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 3,
  },
  barLabel: {
    width: 70,
    fontSize: 8,
    color: '#4b5563',
  },
  barTrack: {
    flex: 1,
    height: 10,
    backgroundColor: '#f3f4f6',
    borderRadius: 2,
    justifyContent: 'center',
  },
  barFill: {
    height: 10,
    backgroundColor: '#2563eb',
    borderRadius: 2,
  },
  barValue: {
    width: 30,
    fontSize: 8,
    textAlign: 'right',
  },
  warning: {
    fontSize: 9,
    color: '#b45309',
    marginBottom: 2,
  },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 32,
    right: 32,
    fontSize: 8,
    color: '#9ca3af',
    textAlign: 'center',
  },
});

export interface PdfKpi {
  label: string;
  value: string;
}

export interface PdfTableRow {
  date: string;
  received: number;
  completed: number;
}

export interface PdfBar {
  label: string;
  value: number;
}

export interface ReportPdfModel {
  businessName: string;
  periodTitle: string;
  generatedAt: string;
  summary: string;
  kpis: PdfKpi[];
  rows: PdfTableRow[];
  bars: PdfBar[];
  comparisons: PdfKpi[];
  warnings: string[];
}

export function ReportDocument({ model }: { model: ReportPdfModel }) {
  const maxBar = Math.max(1, ...model.bars.map((bar) => bar.value));

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <Text style={styles.title}>{model.businessName}</Text>
        <Text style={styles.subtitle}>Relatório operacional de lavagem</Text>
        <Text style={styles.subtitle}>{model.periodTitle}</Text>
        <Text style={styles.subtitle}>Gerado em {model.generatedAt}</Text>

        <Text style={styles.sectionTitle}>Resumo executivo</Text>
        <Text style={styles.summary}>{model.summary}</Text>

        <Text style={styles.sectionTitle}>Indicadores</Text>
        <View style={styles.kpiRow}>
          {model.kpis.map((kpi) => (
            <View key={kpi.label} style={styles.kpiBox}>
              <Text style={styles.kpiLabel}>{kpi.label}</Text>
              <Text style={styles.kpiValue}>{kpi.value}</Text>
            </View>
          ))}
        </View>

        {model.comparisons.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>Comparação com o período anterior</Text>
            <View style={styles.kpiRow}>
              {model.comparisons.map((item) => (
                <View key={item.label} style={styles.kpiBox}>
                  <Text style={styles.kpiLabel}>{item.label}</Text>
                  <Text style={styles.kpiValue}>{item.value}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {model.rows.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>Série diária</Text>
            <View style={styles.tableHeader}>
              <Text style={styles.colDate}>Data</Text>
              <Text style={styles.colNumber}>Recebidos</Text>
              <Text style={styles.colNumber}>Concluídos</Text>
            </View>
            {model.rows.map((row) => (
              <View key={row.date} style={styles.tableRow}>
                <Text style={styles.colDate}>{row.date}</Text>
                <Text style={styles.colNumber}>{row.received}</Text>
                <Text style={styles.colNumber}>{row.completed}</Text>
              </View>
            ))}
          </>
        ) : null}

        {model.bars.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>Conclusões por dia</Text>
            {model.bars.map((bar) => (
              <View key={bar.label} style={styles.barRow}>
                <Text style={styles.barLabel}>{bar.label}</Text>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${(bar.value / maxBar) * 100}%` }]} />
                </View>
                <Text style={styles.barValue}>{bar.value}</Text>
              </View>
            ))}
          </>
        ) : null}

        {model.warnings.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>Avisos</Text>
            {model.warnings.map((warning) => (
              <Text key={warning} style={styles.warning}>
                {warning}
              </Text>
            ))}
          </>
        ) : null}

        <Text style={styles.footer}>
          {model.businessName} — relatório gerado automaticamente pelo Quality 10
        </Text>
      </Page>
    </Document>
  );
}

export async function renderReportPdf(model: ReportPdfModel): Promise<ArrayBuffer> {
  const buffer = await renderToBuffer(<ReportDocument model={model} />);
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  return copy.buffer;
}
