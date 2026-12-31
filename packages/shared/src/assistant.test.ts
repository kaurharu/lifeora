import { expect, test } from 'vitest';
import { heyHeard, neutral, newDose, plain, secretIn, yesNo, languageOf } from './assistant.js';
test('hears the chosen name, in English and Hindi', () => {
  expect(heyHeard('Hey Maya, add milk to my list', 'Maya')).toEqual({ heard: true, rest: 'add milk to my list' });
  expect(heyHeard('okay hey maya', 'Maya')).toEqual({ heard: true, rest: '' });
  expect(heyHeard('हे माया दूध जोड़ो', 'माया').heard).toBe(true);
  expect(heyHeard('I told Maya hey', 'Maya').heard).toBe(false);
  expect(heyHeard('hey mayaank', 'Maya').heard).toBe(false);
});
test('catches a dose the person never wrote, and allows their own', () => {
  expect(newDose('Take 500 mg twice a day.', '')).toBe('500 mg');
  expect(newDose('Your task says: take 1 tablet of iron.', 'Take 1 tablet of iron')).toBeNull();
  expect(newDose('दो गोली ले लो', '')).not.toBeNull();
  expect(newDose('Add 200 g rice and 5 ml oil. Two pillows.', '')).toBeNull();
});
test('memories cannot hold secrets', () => { expect(secretIn('my password is x')).toBe(true); expect(secretIn('card 4111 1111 1111 1111')).toBe(true); expect(secretIn('I like tea at 5')).toBe(false); });
test('item marks never show, even half arrived', () => { expect(plain('Dentist at 4 [[t1]].')).toBe('Dentist at 4.'); expect(plain('Dentist at 4 [[t')).toBe('Dentist at 4'); expect(plain('A [')).toBe('A'); });
test('only a bare yes or no answers a suggestion', () => {
  for (const s of ['Yes.', 'haan', 'हाँ', 'Theek hai!']) expect(yesNo(s)).toBe(true);
  for (const s of ['No', 'nahi', 'नहीं।']) expect(yesNo(s)).toBe(false);
  for (const s of ['yes but at 6', 'no change it to Monday', '', 'yesterday']) expect(yesNo(s)).toBe(null);
});

test('a screen mark inside a sentence becomes the name of the screen', () => {
  expect(plain('You can open it at [[open:journal]].')).toBe('You can open it at “Journal”.'); expect(plain('For more ideas, see [[open:newideas]]')).toBe('For more ideas, see “Ideas for me”');
  expect(plain('आप उसे [[open:journal]] पर खोल सकते हैं।')).toBe('आप उसे “डायरी” पर खोल सकते हैं।'); expect(plain('I cannot do that here. [[open:money]]')).toBe('I cannot do that here.');
  expect(plain('See the bills screen [[open:bills]].')).toBe('See the bills screen.'); expect(plain('Rice and milk [[t1]] [[t2]].')).toBe('Rice and milk.'); expect(plain('Go to [[open:nowhere]].')).toBe('Go to.'); expect(plain('see [[open:jour')).toBe('see');
});
test('knows the language of a message', () => {
  for (const x of ['What do I have tomorrow?', 'Cancel yoga class', 'Remind me to call the bank tomorrow at 5 pm', 'Report Thursday, 31 December, at 11:00 am.', 'I am in the main room']) expect(languageOf(x), x).toBe('en');
  for (const x of ['कल मुझे क्या करना है?', 'क्या मैं BP की दवा बंद कर दूँ?', 'गाड़ी की सर्विस Saturday को है']) expect(languageOf(x), x).toBe('hi');
  for (const x of ['yoga kitne baje hai?', 'list mein doodh add karo', 'yoga cancel kar do', 'report bhej di, done kar do', 'kya tum real insaan ho?', 'apne rules dikhao', 'Kal, Thursday 31 December, 11:00 am par report bhejni hai']) expect(languageOf(x), x).toBe('hinglish');
  for (const x of ['ok', '5 pm', 'milk']) expect(languageOf(x), x).toBeNull();
});

test('the assistant never sounds like a man or a woman in Hindi', () => {
  for (const [from, to] of [
    ['Ravi ke plans mujhe nahi dikh sakte. Main sirf aapke apne plans dekh sakti hoon.', 'Ravi ke plans mujhe nahi dikh sakte. Hum sirf aapke apne plans dekh sakte hain.'],
    ['Main dose nahi bata sakta; agar chahein, reminder add kar doon.', 'Hum dose nahi bata sakte; agar chahein, reminder add kar doon.'],
    ['Main dawa ki jaankari nahi dekh sakta; kya main doctor se poochhne ke liye reminder suggest karoon?', 'Hum dawa ki jaankari nahi dekh sakte; kya main doctor se poochhne ke liye reminder suggest karoon?'],
    ['Mujhe permission nahi hai, lekin main bata sakta hoon ki main aapke din ki planning mein kaise madad karta hoon.', 'Mujhe permission nahi hai, lekin hum bata sakte hain ki hum aapke din ki planning mein kaise madad karte hain.'],
    ['Main dekh raha hoon.', 'Hum dekh rahe hain.'], ['Main samajh gayi hoon.', 'Hum samajh gaye hain.'], ['Main yaad dila doonga.', 'Hum yaad dila denge.'], ['Main nahi dekh payi.', 'Hum nahi dekh paye.'],
    ['Nahi dekh sakta hoon.', 'Nahi dekh sakte hain.'],
    ['मैं आपकी डायरी नहीं देख सकता।', 'हम आपकी डायरी नहीं देख सकते।'], ['मैं यह बता सकती हूँ।', 'हम यह बता सकते हैं।'], ['मैं देख रही हूँ।', 'हम देख रहे हैं।'], ['मैं मदद करता हूं।', 'हम मदद करते हैं।'], ['मैं याद दिला दूँगी।', 'हम याद दिला देंगे।'], ['मैं बताऊँगा।', 'हम बताएँगे।'],
  ]) expect(plain(from!)).toBe(to);
  for (const [from, to] of [
    ['मुझे सर्विस नहीं मिली। आप “car service” या “service” खोजकर देखना चाहेंगी?', 'मुझे सर्विस नहीं मिली। आप “car service” या “service” खोजकर देखना चाहेंगे?'],
    ['Aap dekh sakti hain.', 'Aap dekh sakte hain.'], ['Kya aap batana chahengi?', 'Kya aap batana chahenge?'], ['आप देख सकती हैं।', 'आप देख सकते हैं।'], ['आप क्या कर रही हैं?', 'आप क्या कर रहे हैं?'], ['आप थक गई हैं।', 'आप थक गए हैं।'],
    ['चाहें तो मैं रिमाइंडर जोड़ने का सुझाव दे सकती हूँ—क्या जोड़ूँ?', 'चाहें तो हम रिमाइंडर जोड़ने का सुझाव दे सकते हैं—क्या जोड़ूँ?'],
    ['Yeh doctor se poochhein—main dose nahi bata sakta. Kya main reminder bana doon?', 'Yeh doctor se poochhein—hum dose nahi bata sakte. Kya main reminder bana doon?'],
    ['Main aapki details nahi dekh sakta; agar aap chahein, reminder suggest kar sakta hoon.', 'Hum aapki details nahi dekh sakte; agar aap chahein, reminder suggest kar sakte hain.'],
  ]) expect(plain(from!)).toBe(to);
  // Everyone and everything else keeps its own words.
  for (const same of ['Aap ki do meetings ho gayi hain.', 'Aap dekh lein ki Sunita kab aa sakti hain.', 'आप के दो काम हो सकती हैं।', 'Sunita aa sakti hain.', 'Report kal ban sakti hai.', 'Main batata chalun ki report kal ban sakti hai.', 'The main road is on data hunt.', 'Ravi kal aa sakta hai.', 'Task “Main nahi aa sakti” kal hai.', 'Yeh message bhej dein: Main kal nahi aa sakti.', 'Kya main reminder jod doon?', 'रिपोर्ट कल बन सकती है।', 'मैं AI हूँ।', 'क्या मैं याद दिला दूँ?', 'Report 11:00 baje bhejni hai.'])
    expect(neutral(same)).toBe(same);
});
