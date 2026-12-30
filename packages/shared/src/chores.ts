import type { ChoreInput } from './schemas.js';
import { occurrences } from './repeat.js';

export interface JobPlan { dueAt: Date; step: number; stepName: string; assigneeId: string | null; effort: number }

/** The jobs a chore creates in a period. Turns follow the position since the chore began, so they never depend on when this runs. */
export function planJobs(c: { startsAt: Date; timeZone: string; repeat?: ChoreInput['repeat']; assignees: string[]; steps: ChoreInput['steps']; effort: number }, from: Date, to: Date): JobPlan[] {
  const all = occurrences({ startsAt: c.startsAt, timeZone: c.timeZone, repeat: c.repeat }, c.startsAt, to);
  return all.flatMap((o, n) => {
    if (o.startsAt < from) return [];
    const turn = c.assignees.length ? c.assignees[n % c.assignees.length]! : null;
    if (!c.steps.length) return [{ dueAt: o.startsAt, step: 0, stepName: '', assigneeId: turn, effort: c.effort }];
    return c.steps.map((s, i) => ({
      dueAt: new Date(o.startsAt.getTime() + s.afterMinutes * 60_000), step: i, stepName: s.name,
      assigneeId: s.assignee ?? turn, effort: Math.round((c.effort / c.steps.length) * 100) / 100,
    }));
  });
}

export const CHORE_TEMPLATES = [
  { key: 'sweep', kind: 'cleaning', room: 'Living room', effort: 2, repeat: { freq: 'day' }, steps: [] },
  { key: 'dust', kind: 'cleaning', room: '', effort: 2, repeat: { freq: 'week' }, steps: [] },
  { key: 'dishes', kind: 'kitchen', room: 'Kitchen', effort: 2, repeat: { freq: 'day' }, steps: [] },
  { key: 'kitchen', kind: 'kitchen', room: 'Kitchen', effort: 3, repeat: { freq: 'week' }, steps: [] },
  { key: 'bathroom', kind: 'bathroom', room: 'Bathroom', effort: 4, repeat: { freq: 'week' }, steps: [] },
  { key: 'laundry', kind: 'laundry', room: '', effort: 4, repeat: { freq: 'week' },
    steps: [{ name: 'wash', afterMinutes: 0 }, { name: 'dry', afterMinutes: 60 }, { name: 'iron', afterMinutes: 480 }, { name: 'fold', afterMinutes: 540 }] },
  { key: 'garbage', kind: 'garbage', room: '', effort: 1, repeat: { freq: 'day' }, steps: [] },
  { key: 'filter', kind: 'maintenance', room: '', effort: 1, repeat: { freq: 'month', every: 3 }, steps: [] },
] as const;
