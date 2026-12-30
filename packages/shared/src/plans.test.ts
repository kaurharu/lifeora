import { expect, test } from 'vitest';
import { unsafeFor } from './food.js';
import { MEAL_IDEAS, planWeek, planWorkout, type WorkoutInput } from './plans.js';
const week = (rules: any[], x = {}) => planWeek({ from: '2027-01-04', days: 7, meals: ['breakfast', 'lunch', 'snack', 'dinner'], ideas: MEAL_IDEAS, rules, ...x });
test('a full week for each diet, with nothing repeated on one day', () => {
  for (const diet of ['vegan', 'vegetarian', 'egg', 'non_vegetarian', null]) { const w = week([{ diet, avoidFoods: [] }]); expect(w.length).toBe(28); for (let d = 0; d < 7; d++) expect(new Set(w.slice(d * 4, d * 4 + 4).map((x) => x.title)).size).toBe(4); }
});
test('never a food that anyone eating avoids', () => {
  for (const avoid of ['milk', 'egg', 'wheat', 'peanut', 'soy', 'fish', 'rice', 'gluten', 'dairy']) for (const x of week([{ diet: null, avoidFoods: [] }, { diet: null, avoidFoods: [avoid] }])) { const i = MEAL_IDEAS.find((y) => y.title === x.title)!; expect([i.title, ...i.foods].some((f) => unsafeFor(f, [avoid])), `${x.title} with ${avoid}`).toBe(false); }
  expect(week([{ diet: 'vegan', avoidFoods: [] }, { diet: 'non_vegetarian', avoidFoods: [] }]).every((x) => MEAL_IDEAS.find((y) => y.title === x.title)!.diet === 'vegan')).toBe(true);
});
test('keeps meals already planned, and uses what is in the pantry', () => {
  expect(week([{ diet: null, avoidFoods: [] }], { taken: new Set(['2027-01-04:lunch']) }).some((x) => x.day === '2027-01-04' && x.meal === 'lunch')).toBe(false);
  const ideas = [...MEAL_IDEAS, { id: 'r1', title: 'Pantry soup', titleHi: '', diet: 'vegan' as const, meals: ['dinner' as const], foods: ['carrot'], match: 1 }]; expect(week([{ diet: null, avoidFoods: [] }], { ideas }).some((x) => x.recipeId === 'r1')).toBe(true);
});
test('workouts fit the time, the job and sore places', () => {
  const who = { wakeAt: '06:30', workDays: [1, 2, 3, 4, 5], mental: 3, physical: 2, drives: false };
  for (const level of ['new', 'some', 'fit'] as const) for (const place of ['home', 'outside', 'gym'] as const) for (const minutes of [15, 30, 45] as const) for (const aim of ['active', 'strong', 'bendy'] as const) for (const sore of [[], ['knees'], ['back'], ['shoulders'], ['knees', 'back', 'shoulders']] as WorkoutInput['sore'][]) {
    const p = planWorkout({ level, place, minutes, aim, sore, days: 5, unwell: false }, who, false), total = p.steps.reduce((s, x) => s + x.minutes, 0);
    expect(p.steps.length).toBeGreaterThan(2); expect(Math.abs(total - minutes), JSON.stringify({ level, place, minutes, aim, sore, total })).toBeLessThanOrEqual(2); if (sore.includes('knees')) expect(p.steps.some((s) => /squat|lunge|jog|knee/i.test(s.text))).toBe(false); expect(p.days.length).toBeLessThanOrEqual(level === 'new' ? 4 : 5);
  }
  const hard = planWorkout({ level: 'fit', place: 'home', minutes: 45, aim: 'strong', sore: [], days: 5, unwell: false }, { ...who, physical: 5 }, false); expect(hard.days.length).toBe(3); expect(hard.steps.reduce((s, x) => s + x.minutes, 0)).toBeLessThanOrEqual(31); expect(hard.at).toBe('07:00');
});
