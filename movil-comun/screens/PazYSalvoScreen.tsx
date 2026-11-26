// =============================================================
// Global Bank · screens/PazYSalvoScreen.tsx  (ruta "/paz-y-salvo/[id]", Paso 8.5)
// Paz y salvo de un crédito pagado (paz_y_salvo_prestamo): titular, documento
// enmascarado, crédito, fechas, total pagado, intereses, último comprobante y
// código de verificación del servidor. "Guardar o compartir PDF" con
// expo-print + expo-sharing, igual que los comprobantes (archivo en la carpeta
// propia del caché, que se borra al cerrar sesión). Aviso de simulación.
// =============================================================

import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Logo from '../components/Logo';
import Notice from '../components/Notice';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import * as api from '../lib/api';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { placeReceiptPdf } from '../lib/receipts/pdfFiles';
import { pazYSalvoHtml, pazYSalvoRows, pazYSalvoStatement } from '../lib/receipts/pazYSalvoPdf';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import { InfoRow } from './loans/LoanParts';

type State = { status: 'loading' } | { status: 'ready'; cert: api.PazYSalvo } | { status: 'notFound' } | { status: 'error'; error: unknown };

export default function PazYSalvoScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' && /^[0-9a-f-]{36}$/i.test(params.id) ? params.id : '';
  const [state, setState] = useState<State>({ status: 'loading' });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<'unavailable' | 'error' | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async () => {
    if (!id) { setState({ status: 'notFound' }); return; }
    setState({ status: 'loading' });
    try {
      const cert = await api.getPazYSalvo(id);
      if (mounted.current) setState({ status: 'ready', cert });
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (!mounted.current) return;
      if (err instanceof AppError && err.key === 'errors.loanNotFound') setState({ status: 'notFound' });
      else setState({ status: 'error', error: err });
    }
  }, [id, bank]);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => { loadRef.current().catch(() => {}); }, [id]);

  const done = () => (router.canGoBack() ? router.back() : router.replace('/creditos'));

  const sharePdf = async (cert: api.PazYSalvo) => {
    if (running.current) return;
    running.current = true;
    touchActivity();
    setPdfError(null);
    setPdfBusy(true);
    try {
      if (!(await Sharing.isAvailableAsync())) { if (mounted.current) setPdfError('unavailable'); return; }
      const printed = await Print.printToFileAsync({ html: pazYSalvoHtml(cert, t, lang) });
      const uri = placeReceiptPdf(printed.uri, cert.code, 'PazYSalvo');
      if (!mounted.current) return;
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: t('loans.certTitle') });
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (mounted.current && !msg.includes('cancel')) setPdfError('error');
    } finally {
      running.current = false;
      if (mounted.current) setPdfBusy(false);
      touchActivity();
    }
  };

  let body;
  if (state.status === 'loading') body = <LoadingState />;
  else if (state.status === 'notFound') body = <EmptyState title={t('errors.loanNotFound')} actionLabel={t('common.back')} onAction={done} />;
  else if (state.status === 'error') body = <ErrorState message={errorText(state.error, t)} onRetry={() => { load().catch(() => {}); }} />;
  else {
    const c = state.cert;
    body = (
      <>
        <View style={styles.card}>
          <View style={styles.head}>
            <Logo size={28} />
            <Text style={styles.kind}>{t('loans.certKind')}</Text>
          </View>
          <Text style={styles.title} accessibilityRole="header">{t('loans.certTitle')}</Text>
          <Text style={styles.statement}>{pazYSalvoStatement(c, t)}</Text>
          {pazYSalvoRows(c, t, lang).map((r) => <InfoRow key={r.label} label={r.label} value={r.value} />)}
          <Text style={styles.simulation}>{t('loans.certSimulation')}</Text>
        </View>
        {pdfError === 'unavailable' ? <Notice kind="warn" text={t('receipt.pdfUnavailable')} /> : null}
        {pdfError === 'error' ? <Notice kind="error" text={t('receipt.pdfError')} /> : null}
        <View style={styles.actions}>
          <Button
            label={t('receipt.sharePdf')}
            loadingLabel={t('receipt.sharePdfBusy')}
            loading={pdfBusy}
            variant="secondary"
            onPress={() => { sharePdf(c).catch(() => {}); }}
          />
          <Button label={t('receipt.done')} onPress={done} />
        </View>
      </>
    );
  }

  return <AppScreen title={t('loans.certTitle')} onBack={done}>{body}</AppScreen>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    borderTopWidth: 4, borderTopColor: colors.primary, padding: spacing.lg, marginBottom: spacing.lg,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  kind: {
    fontSize: 12, fontFamily: fonts.semibold, color: colors.primary700, backgroundColor: colors.primary50,
    paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, overflow: 'hidden',
  },
  title: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text },
  statement: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20, marginVertical: spacing.md },
  simulation: {
    marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border,
    fontSize: 12, fontFamily: fonts.semibold, color: colors.muted, textAlign: 'center',
  },
  actions: { gap: spacing.md },
});
