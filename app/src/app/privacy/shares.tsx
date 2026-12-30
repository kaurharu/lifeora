import { t } from '@/lib/i18n';
import { Gate, Shares } from '@/screens/profile';

export default function Route() {
  return <Gate title={t('Sharing')} backTo="/privacy"><Shares /></Gate>;
}
