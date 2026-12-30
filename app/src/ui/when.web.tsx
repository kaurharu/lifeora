import { View } from 'react-native';
import { C, font } from './theme';
import { P } from './kit';
import { useLang } from '@/lib/i18n';
interface Props { label: string; value: string; onChange: (v: string) => void; optional?: boolean }
function In({ label, value, onChange, type }: Props & { type: string }) {
  const hi = useLang() === 'hi';
  return <View style={{ gap: 4 }}><P size={13} w={600} c={C.muted}>{label}</P><input aria-label={label} type={type} value={value} onChange={(e) => onChange(e.target.value)} style={{ border: `1px solid ${C.edge}`, borderRadius: 12, background: C.white, padding: '10px 12px', fontSize: 16, color: C.ink, minHeight: 46, boxSizing: 'border-box', width: '100%', fontFamily: font(400, hi) }} /></View>;
}
export const DateField = (p: Props) => <In {...p} type="date" />;
export const TimeField = (p: Props) => <In {...p} type="time" />;
