import { router } from 'expo-router';
import { useState } from 'react';
import { countryOf, type DialCountry, readContact, weakPassword } from '@lifeora/shared';
import { t } from '@/lib/i18n';
import { api, changeMe, useStore } from '@/lib/store';
import { Btn, Card, Field, Note, P, Row, Screen, Small, Toggle, useAct } from '@/ui/kit';
import { deviceZone } from './start';

/** A password box that can be shown while typing, so that long passwords are easy. */
export function PasswordField({ label, value, onChange, fresh, onSubmit }: { label: string; value: string; onChange: (v: string) => void; fresh?: boolean; onSubmit?: () => void }) {
  const [shown, setShown] = useState(false);
  return <><Field label={label} value={value} onChange={onChange} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} maxLength={200} autoComplete={fresh ? 'new-password' : 'current-password'} textContentType={fresh ? 'newPassword' : 'password'} onSubmitEditing={onSubmit} /><Card><Toggle title={t('Show password')} on={shown} onChange={setShown} /></Card></>;
}
const CodeField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <Field label={t('Code')} value={value} onChange={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" />;
const back = () => (router.canGoBack() ? router.back() : router.replace('/setup/you?one=1' as any));

/** Sets the first password, or changes it. The old password or a code proves who is asking. */
export function Password() {
  const me = useStore((s) => s.me), to: string = me.email ?? me.phone, a = useAct(), [old, setOld] = useState(''), [next, setNext] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState(false), [byCode, setByCode] = useState(!me.hasPassword), [done, setDone] = useState(false);
  const weak = next ? weakPassword(next, [me.email, me.phone]) : null, title = me.hasPassword ? t('Change password') : t('Set a password'), send = () => a.run(async () => { await api('POST', '/auth/code', { to }); setCode(''); setSent(true); });
  if (done) return <Screen title={t('Password')} backTo="/setup/you?one=1"><Note title={t('Your password is saved')}>{t('Next time you can sign in with it. Any other device was signed out.')}</Note><Btn onPress={back}>{t('Done')}</Btn></Screen>;
  return <Screen title={title} backTo="/setup/you?one=1" foot={<Btn busy={a.busy} disabled={!next || !!weak || (byCode ? code.length < 6 : !old)} onPress={() => a.run(async () => { await changeMe('/me/password', { password: next, ...(byCode ? { code } : { old }) }); setDone(true); })}>{t('Save password')}</Btn>}>{a.note}
    <P>{t('You sign in as {to}.', { to })}</P>
    {!byCode && <><PasswordField label={t('Current password')} value={old} onChange={setOld} /><Btn kind="line" onPress={() => setByCode(true)}>{t('I forgot my password')}</Btn></>}
    {byCode && <><P>{t('First, we send you a code to make sure it is you.')}</P>{sent && <P>{t('We sent a 6-digit code to {to}.', { to })}</P>}<Btn kind="line" busy={a.busy} onPress={send}>{sent ? t('Send a new code') : t('Send me a code')}</Btn>{sent && <CodeField value={code} onChange={setCode} />}</>}
    <PasswordField fresh label={t('New password')} value={next} onChange={setNext} />
    {weak === 'easy' ? <Small>{t('This is easy to guess. Try three or four words that only you would put together.')}</Small> : <Small>{t('Use at least 10 characters. A few words together are easy to remember.')}</Small>}
  </Screen>;
}

/** For someone who signed up with a phone number: adds an email to the same account. */
export function AddEmail() {
  const a = useAct(), [typed, setTyped] = useState(''), [sent, setSent] = useState(''), [code, setCode] = useState(''), to = typed.includes('@') ? readContact(typed, 'AU') : null;
  return <Screen title={t('Add your email')} backTo="/setup/you?one=1" foot={sent ? <Btn busy={a.busy} disabled={code.length < 6} onPress={() => a.run(async () => { await changeMe('/me/contact', { to: sent, code }); back(); })}>{t('Save')}</Btn> : <Btn busy={a.busy} disabled={!to} onPress={() => a.run(async () => { await api('POST', '/auth/code', { to }); setSent(to!); })}>{t('Send me a code')}</Btn>}>{a.note}
    <P>{t('After this, your email and your phone number open the same account.')}</P>
    {sent ? <><P>{t('We sent a 6-digit code to {to}.', { to: sent })}</P><CodeField value={code} onChange={setCode} /><Btn kind="line" onPress={() => { setSent(''); setCode(''); }}>{t('Change')}</Btn></> : <Field label={t('Email')} value={typed} onChange={setTyped} autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address" />}
  </Screen>;
}

export const phoneOf = (typed: string, country: string) => readContact(typed, (['AU', 'IN', 'US', 'GB', 'CA', 'NZ', 'AE'].includes(country) ? country : countryOf(deviceZone())) as DialCountry);
/** Email, phone and password, at the top of "About you". */
export function HowYouSignIn({ phone, onPhone, bad, one }: { phone: string; onPhone: (v: string) => void; bad: boolean; one: boolean }) {
  const me = useStore((s) => s.me), add = one && !me.email && me.passwords;
  return <><Card>
    <Row icon="mail" title={t('Email')} sub={me.email ?? (add ? t('Add your email') : t('Not added'))} onPress={add ? () => router.push('/profile/email' as any) : undefined} />
    {me.phone ? <Row icon="phone" title={t('Phone number')} sub={me.phone} /> : null}
    {one && me.passwords ? <Row icon="lock" title={me.hasPassword ? t('Change password') : t('Set a password')} sub={me.hasPassword ? t('You can sign in with your password or a code') : t('You sign in with a code now')} onPress={() => router.push('/profile/password' as any)} /> : null}
  </Card>{me.phone ? null : <><Field label={t('Phone number')} value={phone} onChange={onPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={30} />{bad ? <Note bad title={t('Please check this')}>{t('This does not look like a full phone number. Check the digits, or start with + and the country code.')}</Note> : <Small>{t('Only you see this number. You cannot sign in with it.')}</Small>}</>}</>;
}
