import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { fill, t } from "@/lib/i18n";
import { formatCents, formatDate, formatHours, formatM3, formatPlainDate } from "@/lib/format";

export interface QuotePdfData {
  company: { name: string; logoPng: Buffer | null; email: string | null; phone: string | null };
  reference: string;
  issuedAt: Date;
  validUntil: Date;
  customerName: string;
  origin: string;
  destination: string;
  moveDate: string | null;
  rooms: { name: string; items: { label: string; quantity: number; staying: boolean }[] }[];
  volumeM3: number;
  men: number;
  truck: string;
  hours: number;
  hourlyRateCents: number; // already includes extra men
  fixedFeeCents: number;
  priceCents: number;
  notes: string;
}

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 10, fontFamily: "Helvetica", color: "#18181b" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 18 },
  brand: { flexDirection: "row", alignItems: "center" },
  logo: { width: 48, height: 48, marginRight: 10, objectFit: "contain" },
  company: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  muted: { color: "#52525b" },
  h1: { fontSize: 20, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  h2: { fontSize: 12, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 6 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  box: { borderWidth: 1, borderColor: "#e4e4e7", borderRadius: 4, padding: 10 },
  room: { marginBottom: 6 },
  roomName: { fontFamily: "Helvetica-Bold", marginBottom: 2 },
  item: { color: "#3f3f46" },
  total: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: "#18181b",
  },
  totalText: { fontSize: 14, fontFamily: "Helvetica-Bold" },
  note: { marginTop: 10, padding: 8, backgroundColor: "#fef9c3", borderRadius: 4, color: "#422006" },
  footer: { position: "absolute", bottom: 24, left: 36, right: 36, fontSize: 8, color: "#71717a" },
});

export function QuotePdf({ d }: { d: QuotePdfData }) {
  return (
    <Document title={`${t.pdf.title} ${d.reference}`} author={d.company.name}>
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View style={s.brand}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
            {d.company.logoPng && <Image style={s.logo} src={{ data: d.company.logoPng, format: "png" }} />}
            <View>
              <Text style={s.company}>{d.company.name}</Text>
              <Text style={s.muted}>{[d.company.phone, d.company.email].filter(Boolean).join(" · ")}</Text>
            </View>
          </View>
          <View>
            <Text>{fill(t.pdf.reference, { reference: d.reference })}</Text>
            <Text style={s.muted}>{fill(t.pdf.issued, { date: formatDate(d.issuedAt) })}</Text>
            <Text style={s.muted}>{fill(t.pdf.validUntil, { date: formatDate(d.validUntil) })}</Text>
          </View>
        </View>

        <Text style={s.h1}>{t.pdf.title}</Text>
        <Text style={s.muted}>
          {t.pdf.preparedFor}: {d.customerName}
        </Text>

        <Text style={s.h2}>{t.pdf.move}</Text>
        <View style={s.box}>
          <View style={s.row}>
            <Text style={s.muted}>{t.pdf.from}</Text>
            <Text>{d.origin}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.muted}>{t.pdf.to}</Text>
            <Text>{d.destination}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.muted}>{t.pdf.date}</Text>
            <Text>{d.moveDate ? formatPlainDate(d.moveDate) : t.pdf.dateTbc}</Text>
          </View>
        </View>

        <Text style={s.h2}>{t.pdf.inventory}</Text>
        <View style={s.box}>
          {d.rooms.map((r) => (
            <View key={r.name} style={s.room} wrap={false}>
              <Text style={s.roomName}>{r.name}</Text>
              <Text style={s.item}>
                {r.items
                  .map((i) => `${i.quantity} × ${i.label}${i.staying ? ` ${t.pdf.staying}` : ""}`)
                  .join(", ")}
              </Text>
            </View>
          ))}
          <View style={s.row}>
            <Text style={s.muted}>{t.pdf.volume}</Text>
            <Text>{formatM3(d.volumeM3)}</Text>
          </View>
        </View>

        <Text style={s.h2}>{t.pdf.total}</Text>
        <View style={s.box} wrap={false}>
          <View style={s.row}>
            <Text style={s.muted}>{t.pdf.crew}</Text>
            <Text>{fill(t.pdf.men, { n: d.men })}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.muted}>{t.pdf.truck}</Text>
            <Text>{d.truck}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.muted}>{t.pdf.hours}</Text>
            <Text>{formatHours(d.hours)}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.muted}>{fill(t.pdf.rate, { n: d.men })}</Text>
            <Text>{formatCents(d.hourlyRateCents)}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.muted}>{t.pdf.fixedFee}</Text>
            <Text>{formatCents(d.fixedFeeCents)}</Text>
          </View>
          <View style={s.total}>
            <Text style={s.totalText}>{t.pdf.total}</Text>
            <Text style={s.totalText}>{formatCents(d.priceCents)}</Text>
          </View>
          <Text style={s.note}>{t.pdf.hoursNote}</Text>
        </View>

        {d.notes ? (
          <>
            <Text style={s.h2}>{fill(t.pdf.notes, { company: d.company.name })}</Text>
            <Text>{d.notes}</Text>
          </>
        ) : null}

        <Text style={s.footer} fixed>
          {fill(t.pdf.estimateNote, { company: d.company.name })}{" "}
          {fill(t.pdf.contact, { company: d.company.name })}
        </Text>
      </Page>
    </Document>
  );
}

export async function renderQuotePdf(d: QuotePdfData): Promise<Buffer> {
  return renderToBuffer(<QuotePdf d={d} />);
}
