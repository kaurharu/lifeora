import { t } from '@/lib/i18n';
import { Journal } from '@/screens/journal';
import { Gate } from '@/screens/profile';

export default function Route() {
  return <Gate title={t('Journal')}><Journal /></Gate>;
}
