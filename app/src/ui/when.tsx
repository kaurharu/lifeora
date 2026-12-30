import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { DateTime } from 'luxon';
import { Platform, Pressable, View } from 'react-native';
import { clock, date } from '@/lib/dates';
import { t } from '@/lib/i18n';
import { P } from './kit';
import { C } from './theme';
interface Props { label: string; value: string; onChange: (v: string) => void; optional?: boolean }
/** The phone's own date and time pickers. Values are plain "YYYY-MM-DD" and "HH:MM", with no time zone. */
function Pick({ label, value, onChange, optional, mode }: Props & { mode: 'date' | 'time' }) {
  const now = DateTime.local(), as = (mode === 'date' ? (value ? DateTime.fromISO(value) : now) : (value ? DateTime.fromISO(`2027-01-01T${value}`) : now.set({ minute: 0 }))).toJSDate();
  const put = (d?: Date) => d && onChange(DateTime.fromJSDate(d).toFormat(mode === 'date' ? 'yyyy-MM-dd' : 'HH:mm'));
  const ios = Platform.OS === 'ios';
  return <View style={{ gap: 4 }}><P size={13} w={600} c={C.muted}>{label}</P>
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 46, borderWidth: 1, borderColor: C.edge, borderRadius: 12, backgroundColor: C.white, paddingHorizontal: 8 }}>
      {ios && value ? <DateTimePicker accessibilityLabel={label} mode={mode} value={as} onChange={(e, d) => { if (e.type === 'set') put(d); }} themeVariant="light" accentColor={C.accent} /> : <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value || t('Not set')}`} style={{ flex: 1, minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}
        onPress={() => (ios ? put(as) : DateTimePickerAndroid.open({ mode, value: as, onChange: (e, d) => { if (e.type === 'set') put(d); } }))}><P>{value ? (mode === 'date' ? date(value) : clock(value)) : t('Not set')}</P></Pressable>}
      {optional && value ? <Pressable accessibilityRole="button" accessibilityLabel={t('Clear')} onPress={() => onChange('')} style={{ marginLeft: 'auto', padding: 10 }}><P c={C.muted}>✕</P></Pressable> : null}
    </View></View>;
}
export const DateField = (p: Props) => <Pick {...p} mode="date" />;
export const TimeField = (p: Props) => <Pick {...p} mode="time" />;
