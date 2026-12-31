import { t } from '@/lib/i18n';
import { PrintJournal } from '@/screens/journal';
import { Gate } from '@/screens/profile';

export default function Route() {
  return <Gate title={t('Journal')}><PrintJournal /></Gate>;
}
