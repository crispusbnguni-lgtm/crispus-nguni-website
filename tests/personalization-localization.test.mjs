import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { useTranslation } from 'react-i18next';
import { browserPersonalizationLocale, personalizationLocale, supportedPersonalizationLocale, personalizationCatalogs } from '../src/lib/personalization-locales.ts';
import { personalizationText as t, personalizationInstance, formatPersonalizationDate, formatPersonalizationNumber } from '../src/lib/personalization-i18n.ts';
import { personalizationLocaleCookie } from '../src/lib/personalization-locale-cookie.ts';
import { contextualAtmosphere, defaultGreetingPreferences, resolveContextualGreeting, greetingPreferenceStorageKey } from '../src/lib/contextual-personalization.ts';
import { calendarGreetingOccasions } from '../src/lib/contextual-calendar-occasions.ts';

const translate = (key, values) => t('sw', key, values);
const prefs = { ...defaultGreetingPreferences, automatic: true };
const resolve = (extra = {}) => resolveContextualGreeting({ now: new Date('2026-12-17T09:00:00Z'), browserTimezone: 'UTC', preferences: prefs, translate, ...extra });
test('English and Kiswahili greetings', () => { assert.equal(t('en','band.morning'),'Good morning'); assert.equal(t('sw','band.morning'),'Habari za asubuhi'); });
test('locale aliases and unsupported languages', () => { assert.equal(supportedPersonalizationLocale('sw-KE'),'sw'); assert.equal(supportedPersonalizationLocale('fr-FR'),undefined); });
test('saved locale precedes browser and English fallback', () => { assert.equal(personalizationLocale('en','sw-KE'),'en'); assert.equal(personalizationLocale('bad','sw-KE'),'sw'); assert.equal(personalizationLocale(null,'fr'),'en'); });
test('browser quality and exclusions', () => { assert.equal(browserPersonalizationLocale('en;q=0.3, sw-KE;q=0.9'),'sw'); assert.equal(browserPersonalizationLocale('sw;q=0, en;q=0.8'),'en'); });
test('named interpolation keeps special characters for React escaping', () => { assert.equal(t('sw','named',{message:'Karibu',name:'A&B <C>'}),'Karibu, A&B <C>'); });
test('pluralization uses count', () => { assert.equal(t('en','occasionCount',{count:1}),'1 occasion'); assert.equal(t('sw','occasionCount',{count:2}),'Matukio 2'); });
test('missing keys recover without exposing keys', () => { assert.equal(t('sw','missing-key'),'Karibu tena'); });
test('catalogs have matching keys', () => { assert.deepEqual(Object.keys(personalizationCatalogs.en).sort(),Object.keys(personalizationCatalogs.sw).sort()); });
test('explicit selection and cookie are account scoped', () => { assert.notEqual(personalizationLocaleCookie('one'),personalizationLocaleCookie('two')); assert.notEqual(greetingPreferenceStorageKey('one'),greetingPreferenceStorageKey('two')); });
test('fixed language instances do not mutate each other', () => { assert.equal(personalizationInstance('en').language,'en'); assert.equal(personalizationInstance('sw').language,'sw'); });
test('server rendering uses the same fixed instance and escapes names', () => { function View(){ const {t:translate}=useTranslation('translation',{i18n:personalizationInstance('sw'),useSuspense:false}); return createElement('p',null,translate('named',{message:'Karibu',name:'A&B'})); } assert.equal(renderToString(createElement(View)),'<p>Karibu, A&amp;B</p>'); });
test('custom greeting and studio messages remain verbatim', () => { assert.equal(resolve({preferences:{...prefs,override:'My own text'}}).message,'My own text'); assert.equal(resolve({studioMessages:{morning:'Studio text'}}).message,'Studio text'); });
test('name and timezone boundaries remain contextual', () => { assert.equal(resolve({name:'Asha'}).message,'Habari za asubuhi, Asha'); assert.equal(resolve({now:new Date('2026-12-17T00:00:00Z')}).message,'Karibu tena'); });
test('exam stages translate titles without assuming outcomes', () => { const events=[{sourceType:'EXAM',sourceId:'a',title:'Algebra',startAt:'2026-12-17T10:00:00Z',endAt:'2026-12-17T11:00:00Z'}]; for(const [date,kind,expected] of [['2026-12-16T12:00:00Z','exam-preparation','Jiandae kwa Algebra'],['2026-12-17T10:30:00Z','exam-day','Algebra imepangwa leo'],['2026-12-17T12:00:00Z','exam-follow-up','Ukipenda, kagua mipango yako baada ya Algebra']]) { const occasions=calendarGreetingOccasions(events,new Date(date),[kind]); assert.equal(resolve({now:new Date(date),occasions,preferences:{...prefs,enabledEvents:occasions.map(o=>o.id)}}).message,expected); } });
test('simultaneous events preserve user override and missing information', () => { const o={id:'a',kind:'birthday',message:'My occasion',startsAt:'2026-12-17T00:00:00Z',endsAt:'2026-12-18T00:00:00Z',verified:true,enabled:true,personal:true}; assert.equal(resolve({occasions:[o],preferences:{...prefs,enabledEvents:['a'],override:'Hello'}}).message,'Hello'); assert.equal(resolve({occasions:[]}).event,undefined); });
test('locale formatting and reduced motion', () => { assert.equal(formatPersonalizationNumber('sw',1234),new Intl.NumberFormat('sw').format(1234)); assert.equal(formatPersonalizationDate('sw',new Date(0),'UTC'),new Intl.DateTimeFormat('sw',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(0))); assert.equal(resolve({reducedMotion:true}).motionAllowed,false); });
test('context atmosphere requires opt-in and a supported selected event', () => {
  for (const kind of ['exam-preparation','exam-day','achievement','appointment','rest']) {
    assert.equal(contextualAtmosphere(true,{kind}),kind);
    assert.equal(contextualAtmosphere(false,{kind}),undefined);
  }
  assert.equal(contextualAtmosphere(true,{kind:'birthday'}),undefined);
  assert.equal(contextualAtmosphere(true),undefined);
});
