import test from 'node:test';
import assert from 'node:assert/strict';
import { greetingBand, resolveContextualGreeting, defaultGreetingPreferences, validTimezone, greetingPreferenceStorageKey, resolveGreetingSources, selectContextualInsight, isExamFocusActive } from '../src/lib/contextual-personalization.ts';
import { localDayStart, calendarGreetingOccasions, configuredGreetingOccasions } from '../src/lib/contextual-calendar-occasions.ts';

const prefs = { ...defaultGreetingPreferences, automatic: true };
const resolve = (date, extra = {}) => resolveContextualGreeting({ now: new Date(date), preferences: prefs, browserTimezone: 'UTC', ...extra });
test('all time boundaries and midnight', () => {
  assert.deepEqual([0, 4, 5, 11, 12, 16, 17, 20, 21, 23].map(greetingBand), ['night','night','morning','morning','afternoon','afternoon','evening','evening','late','late']);
  assert.equal(resolve('2026-12-17T00:00:00Z').band, 'night');
});
test('saved zone, invalid zone, DST and missing name', () => {
  assert.equal(validTimezone('not/a-zone'), undefined);
  assert.equal(resolve('2026-03-08T07:30:00Z', { savedTimezone: 'America/New_York' }).band, 'night');
  assert.equal(resolve('2026-03-08T10:00:00Z', { savedTimezone: 'America/New_York' }).band, 'morning');
  assert.equal(resolve('2026-12-17T12:00:00Z', { preferences: { ...prefs, timezone: 'bad' }, browserTimezone: undefined }).message, 'Welcome back');
});
test('explicit override, event opt-in and stable precedence', () => {
  const event = { id: 'a', kind: 'birthday', message: 'Happy birthday', startsAt: '2026-12-17T00:00:00Z', endsAt: '2026-12-18T00:00:00Z', verified: true, enabled: true, personal: true };
  const other = { ...event, id: 'b', message: 'Calendar event', personal: false };
  const options = { occasions: [other, event], preferences: { ...prefs, enabledEvents: ['a','b'] } };
  assert.equal(resolve('2026-12-17T09:00:00Z', options).message, 'Happy birthday');
  assert.equal(resolve('2026-12-17T09:00:00Z', { ...options, preferences: { ...options.preferences, override: 'Hello' } }).message, 'Hello');
  assert.equal(resolve('2026-12-17T09:00:00Z', { occasions: [event] }).message, 'Good morning');
});
test('unavailable calendar and disabled atmosphere remain neutral', () => {
  assert.equal(resolve('2026-12-17T09:00:00Z').event, undefined);
  assert.equal(resolve('2026-12-17T09:00:00Z').atmosphere, undefined);
});
test('local dates respect DST and reject invalid dates', () => {
  assert.equal(new Date(localDayStart('2026-03-08', 'America/New_York')).toISOString(), '2026-03-08T05:00:00.000Z');
  assert.equal(new Date(localDayStart('2026-03-09', 'America/New_York')).toISOString(), '2026-03-09T04:00:00.000Z');
  assert.equal(localDayStart('2026-02-30', 'UTC'), undefined);
});
test('exam phases require opt-in and never assume results', () => {
  const events = [{ sourceType: 'EXAM', sourceId: '1', startAt: '2026-12-17T10:00:00Z', endAt: '2026-12-17T11:00:00Z' }];
  assert.equal(calendarGreetingOccasions(events, new Date('2026-12-16T12:00:00Z'), []).length, 0);
  assert.equal(calendarGreetingOccasions(events, new Date('2026-12-16T12:00:00Z'), ['exam-preparation'])[0].kind, 'exam-preparation');
  assert.equal(calendarGreetingOccasions(events, new Date('2026-12-17T10:30:00Z'), []).length, 0);
  assert.equal(calendarGreetingOccasions(events, new Date('2026-12-17T10:30:00Z'), ['exam-day'])[0].kind, 'exam-day');
  assert.equal(calendarGreetingOccasions(events, new Date('2026-12-17T12:00:00Z'), ['exam-follow-up'])[0].kind, 'exam-follow-up');
});
test('configured occasions require explicit enabled dates', () => {
  const p = { ...prefs, configuredOccasions: [{ id: '1', kind: 'birthday', date: '2026-12-17', message: 'Hello', enabled: false }] };
  assert.equal(configuredGreetingOccasions(p, 'UTC').length, 0);
  p.configuredOccasions[0].enabled = true;
  assert.equal(configuredGreetingOccasions(p, 'UTC').length, 1);
});
test('reduced motion and explicit appearance preference', () => {
  const r = resolve('2026-12-17T09:00:00Z', { preferences: { ...prefs, atmosphere: false }, reducedMotion: true });
  assert.equal(r.atmosphere, undefined);
  assert.equal(r.motionAllowed, false);
});

test('account preferences have isolated browser keys and missing names stay neutral', () => {
  assert.notEqual(greetingPreferenceStorageKey('account-a'), greetingPreferenceStorageKey('account-b'));
  assert.equal(resolve('2026-12-17T09:00:00Z', { name: null }).message, 'Good morning');
  assert.equal(resolve('2026-12-17T09:00:00Z', { name: '   ' }).message, 'Good morning');
});

test('context source requests require both a user selection and a saved source permission', () => {
  assert.deepEqual(resolveGreetingSources(['exam-day', 'tasks', 'projects'], { ACADEMICS: true, TASKS: false, PROJECTS: true }), ['ACADEMICS', 'PROJECTS']);
  assert.deepEqual(resolveGreetingSources(['appointment', 'rest', 'achievement'], { ACADEMICS: true, TASKS: true, PROJECTS: true }), []);
});

test('context recommendations only use selected sources and dismissal prevents repetition', () => {
  const insights = [
    { id: 'nutrition', type: 'OVERDUE', evidence: [{ source: 'NUTRITION' }] },
    { id: 'task', type: 'UPCOMING', evidence: [{ source: 'TASKS' }] },
    { id: 'academic', type: 'OVERDUE', evidence: [{ source: 'ACADEMICS' }] },
  ];
  assert.equal(selectContextualInsight(insights, ['TASKS'], [])?.id, 'task');
  assert.equal(selectContextualInsight(insights, ['TASKS'], ['task']), undefined);
  assert.equal(selectContextualInsight(insights, ['TASKS', 'ACADEMICS'], [])?.id, 'academic');
});

test('user appearance choice overrides Studio atmosphere defaults', () => {
  assert.equal(resolve('2026-12-17T09:00:00Z', { studioAtmosphereDefault: true }).atmosphere, 'morning');
  assert.equal(resolve('2026-12-17T09:00:00Z', { preferences: { ...prefs, atmosphere: false }, studioAtmosphereDefault: true }).atmosphere, undefined);
  assert.equal(resolve('2026-12-17T09:00:00Z', { preferences: { ...prefs, atmosphere: true }, studioAtmosphereDefault: false }).atmosphere, 'morning');
});

test('message changes take effect immediately and event conflicts resolve consistently', () => {
  assert.equal(resolve('2026-12-17T09:00:00Z', { preferences: { ...prefs, messages: { morning: 'A' } } }).message, 'A');
  assert.equal(resolve('2026-12-17T09:00:00Z', { preferences: { ...prefs, messages: { morning: 'B' } } }).message, 'B');
  const first = { id: 'first', kind: 'custom', message: 'First', startsAt: '2026-12-17T00:00:00Z', endsAt: '2026-12-18T00:00:00Z', verified: true, enabled: true, personal: true };
  const second = { ...first, id: 'second', message: 'Second' };
  const selected = resolve('2026-12-17T09:00:00Z', { preferences: { ...prefs, enabledEvents: ['first', 'second'] }, occasions: [second, first] });
  assert.equal(selected.message, 'First');
  assert.equal(selected.event.id, 'first');
});

test('repeated recommendation IDs are filtered after a dismiss and exam stages stay distinct', () => {
  const recommendation = { id: 'upcoming:exam-1', type: 'UPCOMING', evidence: [{ source: 'ACADEMICS' }] };
  assert.equal(selectContextualInsight([recommendation, recommendation], ['ACADEMICS'], []).id, recommendation.id);
  assert.equal(selectContextualInsight([recommendation], ['ACADEMICS'], [recommendation.id]), undefined);
  const exam = { sourceType: 'EXAM', sourceId: 'exam-1', startAt: '2026-12-17T10:00:00Z', endAt: '2026-12-17T11:00:00Z' };
  assert.equal(calendarGreetingOccasions([exam], new Date('2026-12-16T12:00:00Z'), ['exam-preparation'])[0].kind, 'exam-preparation');
  assert.equal(calendarGreetingOccasions([exam], new Date('2026-12-17T10:30:00Z'), ['exam-day'])[0].kind, 'exam-day');
  assert.equal(calendarGreetingOccasions([exam], new Date('2026-12-17T12:00:00Z'), ['exam-follow-up'])[0].kind, 'exam-follow-up');
});

test('exam day starts at local midnight and preparation respects DST', () => {
  const exam = { sourceType: 'EXAM', sourceId: 'math', title: 'Mathematics', timezone: 'America/New_York', startAt: '2026-03-08T15:00:00Z', endAt: '2026-03-08T16:00:00Z' };
  const enabled = ['exam-preparation', 'exam-day', 'exam-follow-up'];
  const at = date => calendarGreetingOccasions([exam], new Date(date), enabled);
  assert.equal(at('2026-03-08T04:59:59Z')[0].kind, 'exam-preparation');
  assert.equal(at('2026-03-08T05:00:00Z')[0].message, 'Mathematics is scheduled today');
  assert.equal(at('2026-03-08T14:59:59Z')[0].kind, 'exam-day');
  assert.equal(at('2026-03-08T16:00:00Z')[0].kind, 'exam-follow-up');
  assert.equal(calendarGreetingOccasions([{ ...exam, status: 'CANCELLED' }], new Date('2026-03-08T15:30:00Z'), enabled).length, 0);
});

test('explicit rest windows reject ambiguous times and respect local boundaries', () => {
  const rest = { id: 'rest', kind: 'rest', date: '2026-11-01', message: 'Scheduled break', enabled: true, startTime: '01:15', endTime: '02:00' };
  assert.equal(configuredGreetingOccasions({ ...prefs, configuredOccasions: [rest] }, 'America/New_York').length, 0);
  const valid = configuredGreetingOccasions({ ...prefs, configuredOccasions: [{ ...rest, startTime: '03:00', endTime: '04:00' }] }, 'America/New_York');
  assert.equal(valid[0].startsAt, '2026-11-01T08:00:00.000Z');
  assert.equal(valid[0].endsAt, '2026-11-01T09:00:00.000Z');
  assert.equal(configuredGreetingOccasions({ ...prefs, configuredOccasions: [{ ...rest, startTime: '04:00', endTime: '03:00' }] }, 'UTC').length, 0);
  assert.equal(configuredGreetingOccasions({ ...prefs, configuredOccasions: [rest] }, 'UTC', new Date('2026-11-02T00:00:00Z')).length, 0);
});

test('recorded milestones and confirmed appointments require explicit selection', () => {
  const milestone = { sourceType: 'WORKSPACE_MILESTONE', sourceId: 'm', title: 'Report', status: 'COMPLETED', startAt: '2026-12-17T09:00:00Z', timezone: 'UTC' };
  const appointment = { sourceType: 'CONSULTATION', sourceId: 'a', title: 'Appointment', startAt: '2026-12-17T12:00:00Z', endAt: '2026-12-17T13:00:00Z' };
  const now = new Date('2026-12-17T11:30:00Z');
  assert.equal(calendarGreetingOccasions([milestone, appointment], now, []).length, 0);
  assert.deepEqual(calendarGreetingOccasions([milestone, appointment], now, ['achievement', 'appointment']).map(item => item.kind), ['achievement', 'appointment']);
  assert.equal(calendarGreetingOccasions([{ ...appointment, status: 'CANCELLED' }], now, ['appointment']).length, 0);
});

test('exam focus requires an enabled preference and an active exam stage', () => {
  assert.equal(isExamFocusActive(true, { kind: 'exam-preparation' }), true);
  assert.equal(isExamFocusActive(false, { kind: 'exam-day' }), false);
  assert.equal(isExamFocusActive(true, { kind: 'exam-follow-up' }), false);
  assert.equal(isExamFocusActive(true, undefined), false);
});
