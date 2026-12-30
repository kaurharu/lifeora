import { t } from '@/lib/i18n';
import { PhoneCounting } from '@/screens/health';
import { Gate } from '@/screens/profile';

export default function Route() {
  return <Gate category="health" title={t('Health')} backTo="/more"><PhoneCounting /></Gate>;
}
