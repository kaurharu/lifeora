import { t } from '@/lib/i18n';
import { WorkoutWeek } from '@/screens/plans';
import { Gate } from '@/screens/profile';

export default function Route() {
  return <Gate category="health" title={t('Health')} backTo="/more"><WorkoutWeek /></Gate>;
}
