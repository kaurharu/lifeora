import { t } from '@/lib/i18n';
import { Btn, H, P, Screen } from '@/ui/kit';

/** What Lifeora does with a person's information, in plain words. It can be read before signing in. */
export function Facts({ onBack }: { onBack?: () => void }) {
  return <Screen title={t('Your information')} backTo={onBack ? undefined : '/about'} foot={onBack ? <Btn onPress={onBack}>{t('Back')}</Btn> : undefined}>
    <H>{t('What is kept')}</H><P>{t('Your email, and what you type, choose or add as a picture. Lifeora shows no ads and does not sell anything about you.')}</P>
    <H>{t('Who can see it')}</H><P>{t('Only you, and the home or group you share something with. Health, pregnancy, children’s and journal details are locked before they are stored. Harinder Kaur, who runs this Lifeora, looks after the servers.')}</P>
    <H>{t('Where it is kept')}</H><P>{t('On servers in Singapore, run by Render, Neon and Supabase. Vercel shows the web page. Google sends your sign-in code by email. Open-Meteo gets your place only to give you the weather.')}</P>
    <H>{t('The AI assistant')}</H><P>{t('Nothing goes to an AI service unless the assistant is switched on and you agree first. Your journal and group chats never do.')}</P>
    <H>{t('Leaving')}</H><P>{t('You can download or delete everything in Profile, under Privacy and data. A deleted account is removed for good after 7 days.')}</P>
    <H>{t('Not medical advice')}</H><P>{t('Lifeora does not diagnose or treat. For any medical concern, talk to a doctor.')}</P>
  </Screen>;
}
