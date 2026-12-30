import { t } from '@/lib/i18n';
import { ChildView } from '@/screens/life';
import { Gate } from '@/screens/profile';

export default function Route() {
  return <Gate category="children" title={t('Children')} backTo="/more"><ChildView /></Gate>;
}
