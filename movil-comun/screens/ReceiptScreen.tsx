// =============================================================
// Global Bank · screens/ReceiptScreen.tsx  (ruta "/comprobante/[code]", Pasos 7, 8 y 8.5)
// Comprobante de una operación, leído del servidor con get_receipt(p_code).
//
// Paso 8.5 · estructura de banco real con la identidad de Global Bank
// (lib/receipts/receiptLayout.ts, la MISMA para la pantalla, el PDF y el
// texto): título con ícono y color (verde entra, rojo coral sale) → Para/De →
// ¿Cuánto? → Cuenta destino/origen (••••1234) → ¿De qué banco? (lo recibido)
// → Fecha ("09 de noviembre de 2026 a las 2:18 p. m." + zona) → Referencia →
// ¿De dónde salió / A dónde llegó la plata? → Nota → QR verificable → PDF y
// compartir → aviso "Comprobante de simulación · Sin validez financiera".
//  - Los terceros SIEMPRE enmascarados (así vienen del servidor); lo propio
//    completo en la pantalla. Los saldos después solo en la pantalla.
//  - QR: "globalbank://comprobante/<código>" (react-native-qrcode-svg). Quien
//    lo escanea con la app solo ve el comprobante si es parte del movimiento.
//  - PDF (M-1 del Paso 8): números ••••1234 también el propio, SIN saldos, con
//    el QR como SVG dentro del HTML; "Comprobante-<código>.pdf" en la carpeta
//    propia del caché, que se borra al cerrar sesión.
//  - Texto compartido (B-3 del Paso 7): todo enmascarado, sin saldos.
//  - Reclamos (V2.7.0 · 27): "¿Algún problema con este movimiento?" abre el
//    formulario; si ya hay un reclamo abierto, se muestra su radicado y estado
//    con enlace al detalle.
//  - El código de la URL solo sirve para PEDIR el comprobante; "nuevo" solo
//    cambia el aviso de arriba (B-4: nada más se toma de la URL).
// =============================================================

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Logo from '../components/Logo';
import Notice from '../components/Notice';
import ReceiptIcon from '../components/ReceiptIcon';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { isReceiptCode } from '../lib/accounts/core.js';
import { receiptKindLabel } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { isClaimOpen } from '../lib/api/claimPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { claimStatusLabel } from '../lib/loans/labels';
import { placeReceiptPdf } from '../lib/receipts/pdfFiles';
import { qrSvgFor } from '../lib/receipts/qrMatrix';
import { receiptPdfHtml } from '../lib/receipts/receiptPdf';
import { receiptLayout, receiptShareText } from '../lib/receipts/receiptLayout';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';

type State =
  | { status: 'loading' }
  | { status: 'ready'; receipt: api.Receipt }
  | { status: 'notFound' }
  | { status: 'error'; error: unknown };

export default function ReceiptScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ code?: string; nuevo?: string }>();
  const code = typeof params.code === 'string' ? params.code.trim().toUpperCase() : '';
  const [state, setState] = useState<State>({ status: 'loading' });
  const [shareError, setShareError] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<'unavailable' | 'error' | null>(null);
  const [pdfDetail, setPdfDetail] = useState('');
  const mounted = useRef(true);
  const sharing = useRef(false);
  // Evita crear dos PDF si se toca dos veces antes de que cambie el estado
  const pdfRunning = useRef(false);

  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async (quiet = false) => {
    // Código con forma inválida: ni se pregunta al servidor
    if (!isReceiptCode(code)) { setState({ status: 'notFound' }); return; }
    if (!quiet) setState({ status: 'loading' });
    try {
      const receipt = await api.getReceipt(code);
      if (mounted.current) setState({ status: 'ready', receipt });
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (!mounted.current) return;
      if (err instanceof AppError && err.key === 'errors.receiptNotFound') setState({ status: 'notFound' });
      else if (!quiet) setState({ status: 'error', error: err });
    }
  }, [code, bank]);

  // Se carga una vez por código y, sin indicador, al volver (p. ej. tras radicar un reclamo)
  const loadRef = useRef(load);
  loadRef.current = load;
  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    loadRef.current(!first.current).catch(() => {});
    first.current = false;
  }, [code]));

  const done = () => (router.canGoBack() ? router.back() : router.replace('/'));

  let body;
  if (state.status === 'loading') {
    body = <LoadingState label={t('receipt.loading')} />;
  } else if (state.status === 'notFound') {
    body = <EmptyState title={t('errors.receiptNotFound')} actionLabel={t('receipt.done')} onAction={done} />;
  } else if (state.status === 'error') {
    body = <ErrorState message={errorText(state.error, t)} onRetry={() => { load().catch(() => {}); }} />;
  } else {
    const r = state.receipt;
    const own = bank.accounts;
    const layout = receiptLayout(r, t, lang, { mode: 'screen', ownAccounts: own });
    const claim = r.claim;
    const claimOpen = !!claim && isClaimOpen(claim.status);

    const share = async () => {
      if (sharing.current) return;
      sharing.current = true;
      touchActivity();
      setShareError(false);
      try {
        await Share.share({ title: `${t('common.appName')} · ${r.code}`, message: receiptShareText(r, t, lang, own) });
      } catch {
        if (mounted.current) setShareError(true);
      } finally {
        sharing.current = false;
      }
    };

    // ---------- PDF (M-1: números enmascarados y sin saldos; QR en SVG) ----------
    const sharePdf = async () => {
      if (pdfRunning.current) return;
      pdfRunning.current = true;
      touchActivity();
      setPdfError(null);
      setShareError(false);
      setPdfBusy(true);
      setPdfDetail('');
      let stage = 'disponible';
      try {
        if (!(await Sharing.isAvailableAsync())) {
          if (mounted.current) setPdfError('unavailable');
          return;
        }
        stage = 'pdf';
        const html = receiptPdfHtml(r, t, lang, { ownAccounts: own, qrSvg: layout.qrText ? qrSvgFor(layout.qrText) : '' });
        let printed;
        try {
          printed = await Print.printToFileAsync({ html });
        } catch {
          // Respaldo: el mismo comprobante sin el QR (algunos visores fallan con SVG grandes)
          stage = 'pdf-sin-qr';
          printed = await Print.printToFileAsync({ html: receiptPdfHtml(r, t, lang, { ownAccounts: own, qrSvg: '' }) });
        }
        if (!mounted.current) return;
        stage = 'compartir';
        const opts = { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: t('receipt.pdfDialogTitle', { code: r.code }) };
        const uri = placeReceiptPdf(printed.uri, r.code);
        try {
          await Sharing.shareAsync(uri, opts);
        } catch (e) {
          // Respaldo: compartir el archivo original que creó el sistema
          if (uri === printed.uri || (e instanceof Error && e.message.toLowerCase().includes('cancel'))) throw e;
          stage = 'compartir-original';
          await Sharing.shareAsync(printed.uri, opts);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (mounted.current && !msg.toLowerCase().includes('cancel')) {
          setPdfError('error');
          setPdfDetail(`${stage}: ${msg}`.slice(0, 160));   // motivo técnico para el soporte
        }
      } finally {
        pdfRunning.current = false;
        if (mounted.current) setPdfBusy(false);
        touchActivity();
      }
    };

    const toneStyle = layout.tone === 'in' ? styles.toneIn : layout.tone === 'out' ? styles.toneOut : null;

    body = (
      <>
        {params.nuevo === '1' ? <Notice kind="success" text={t('receipt.success')} /> : null}
        {params.nuevo === '2' ? <Notice kind="info" text={t('receipt.duplicate')} /> : null}

        <View style={styles.card}>
          <View style={styles.head}>
            <Logo size={28} />
            <Text style={styles.kind}>{receiptKindLabel(r.kind, t)}</Text>
          </View>

          {/* 1. Título con ícono y color según tipo y dirección */}
          <View style={styles.titleBox} accessible accessibilityLabel={t('receipt.amountA11y', { title: layout.title, amount: layout.amountText })}>
            <ReceiptIcon name={layout.icon} tone={layout.tone} />
            <Text style={[styles.title, toneStyle]} accessibilityRole="header">{layout.title}</Text>
            <Text style={[styles.amount, toneStyle]} adjustsFontSizeToFit numberOfLines={1}>{layout.amountText}</Text>
          </View>

          {/* 2 a 9: filas en el orden de banco real */}
          <View style={styles.rows}>
            {layout.rows.map((row) => (
              <Row key={row.id} label={row.label} value={row.value} sub={row.sub} spell={row.id === 'reference'} />
            ))}
          </View>

          {/* 10. QR verificable */}
          {layout.qrText ? (
            <View style={styles.qr} accessible accessibilityLabel={t('receipt.qrA11y', { code: r.code })}>
              <QRCode value={layout.qrText} size={150} color={colors.text} backgroundColor={colors.surface} ecl="M" />
              <Text style={styles.qrCaption}>{t('receipt.qrCaption')}</Text>
            </View>
          ) : null}

          {/* 12. Aviso obligatorio en cada comprobante (CLAUDE.md, Avisos de simulación) */}
          <Text style={styles.simulation} accessibilityRole="text">{layout.simulation}</Text>
        </View>

        {r.reversedBy ? <Notice kind="warn" text={t('receipt.reversedNote')} /> : null}

        {/* Reclamos (V2.7.0): uno abierto se muestra; si no, el enlace para radicar */}
        {claim && claimOpen ? (
          <View style={styles.claimBox}>
            <Notice kind="info" text={t('receipt.claimOpen', { radicado: claim.radicado, status: claimStatusLabel(claim.status, t) })} />
            <Button label={t('receipt.claimView')} variant="link" onPress={() => router.push({ pathname: '/reclamo/[id]', params: { id: claim.id } })} />
          </View>
        ) : (
          <Button
            label={t('receipt.claimLink')}
            variant="link"
            accessibilityHint={t('receipt.claimLinkA11y')}
            onPress={() => router.push({ pathname: '/reclamar/[code]', params: { code: r.code } })}
          />
        )}

        {shareError ? <Notice kind="error" text={t('receipt.shareError')} /> : null}
        {pdfError === 'unavailable' ? <Notice kind="warn" text={t('receipt.pdfUnavailable')} /> : null}
        {pdfError === 'error' ? <Notice kind="error" text={t('receipt.pdfError') + (pdfDetail ? `
(${pdfDetail})` : '')} /> : null}

        {/* 11. Compartir y PDF */}
        <View style={styles.actions}>
          <Button
            label={t('receipt.sharePdf')}
            loadingLabel={t('receipt.sharePdfBusy')}
            loading={pdfBusy}
            variant="secondary"
            accessibilityHint={t('receipt.sharePdfA11y')}
            onPress={() => { sharePdf().catch(() => {}); }}
          />
          <Button
            label={t('receipt.shareText')}
            variant="link"
            accessibilityHint={t('receipt.shareTextA11y')}
            disabled={pdfBusy}
            onPress={() => { share().catch(() => {}); }}
          />
          <Button label={t('receipt.scanOther')} variant="link" onPress={() => router.push('/escanear')} />
          <Button label={t('claims.myClaims')} variant="link" onPress={() => router.push('/reclamos')} />
          <Button label={t('receipt.done')} onPress={done} />
        </View>
      </>
    );
  }

  return (
    <AppScreen title={t('receipt.title')} onBack={done}>
      {body}
    </AppScreen>
  );
}

function Row({ label, value, sub, spell = false }: { label: string; value: string; sub?: string; spell?: boolean }) {
  // La referencia se lee carácter por carácter en el lector de pantalla
  const said = spell ? value.split('').join(' ') : value;
  return (
    <View style={styles.row} accessible accessibilityLabel={[label, said, sub].filter(Boolean).join(': ')}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowValues}>
        <Text style={[styles.rowValue, spell && styles.code]} selectable={spell}>{value}</Text>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
      </View>
    </View>
  );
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
  titleBox: { alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  title: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text, textAlign: 'center' },
  amount: { fontSize: 32, fontFamily: fonts.bold, color: colors.text },
  toneIn: { color: colors.inText },
  toneOut: { color: colors.outText },
  rows: { marginTop: spacing.md },
  row: {
    flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.md,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  rowLabel: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, maxWidth: '42%' },
  rowValues: { flex: 1, alignItems: 'flex-end' },
  rowValue: { textAlign: 'right', fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  rowSub: { textAlign: 'right', fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  code: { fontFamily: fonts.bold, letterSpacing: 0.5 },
  qr: { alignItems: 'center', marginTop: spacing.lg, gap: spacing.sm },
  qrCaption: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, textAlign: 'center', maxWidth: 260 },
  simulation: {
    marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border,
    fontSize: 12, fontFamily: fonts.semibold, color: colors.muted, textAlign: 'center',
  },
  claimBox: { marginBottom: spacing.sm },
  actions: { gap: spacing.md, marginTop: spacing.md },
});
