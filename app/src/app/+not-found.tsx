import { router } from 'expo-router';
import { t } from '@/lib/i18n';
import { Btn, Empty, Screen } from '@/ui/kit';

export default function NotFound() {
  return <Screen title="Lifeora"><Empty title={t('This page is not here')} /><Btn onPress={() => router.replace('/')}>{t('Go to Today')}</Btn></Screen>;
}
