import { useLocalSearchParams } from 'expo-router';
import { GROUP_CONSENT, RECORDS, type RecordKind } from '@lifeora/shared';
import { FORMS, RecordEdit } from '@/screens/records';
import { Gate } from '@/screens/profile';

export default function Route() {
  const { kind } = useLocalSearchParams<{ kind: RecordKind }>(), group = RECORDS[kind]?.group;
  return group && GROUP_CONSENT[group] ? <Gate category={GROUP_CONSENT[group]} title={FORMS()[kind]?.one ?? ''}><RecordEdit /></Gate> : <RecordEdit />;
}
