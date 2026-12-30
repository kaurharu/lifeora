import { t } from '@/lib/i18n';
import { Pregnancy } from '@/screens/life';
import { Gate } from '@/screens/profile';

export default function Route() {
  return <Gate category="pregnancy" title={t('Pregnancy and motherhood')} backTo="/more"><Pregnancy /></Gate>;
}
