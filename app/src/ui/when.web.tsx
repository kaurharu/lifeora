import { useState } from 'react';
import { View } from 'react-native';
import { C, font } from './theme';
import { P } from './kit';
import { useLang } from '@/lib/i18n';
interface Props { label: string; value: string; onChange: (v: string) => void; optional?: boolean }
/** A required date or time that is emptied goes back to what it was when the person leaves the field. */
function In({ label, value, onChange, optional, type }: Props & { type: string }) {
  const hi = useLang() === 'hi', [blank, setBlank] = useState(false);
  return <View style={{ gap: 4 }}><P size={13} w={600} c={C.muted}>{label}</P><input aria-label={label} type={type} value={blank ? '' : value} onBlur={() => setBlank(false)} onChange={(e) => { const v = e.target.value, hold = !v && !optional; setBlank(hold); if (!hold) onChange(v); }} style={{ border: `1px solid ${C.edge}`, borderRadius: 12, background: C.white, padding: '10px 12px', fontSize: 16, color: C.ink, minHeight: 46, boxSizing: 'border-box', width: '100%', fontFamily: font(400, hi) }} /></View>;
}
export const DateField = (p: Props) => <In {...p} type="date" />;
export const TimeField = (p: Props) => <In {...p} type="time" />;
