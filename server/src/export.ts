import type { Tx } from './db.js';
export type Exporter = (t: Tx, me: string) => Promise<unknown>;
/** Each module adds its own part, so an export always covers everything a person owns. */
export const EXPORTERS: Record<string, Exporter> = {
  profile: (t, me) => t.one('select * from person where id = $1', me),
  consents: (t, me) => t.all('select category, granted, wording_version, at from consent where person_id = $1 order by id', me),
  households: (t, me) => t.all('select h.name, m.role, m.joined_at from membership m join household h on h.id = m.household_id where m.person_id = $1', me),
  notes: (t, me) => t.all('select body, created_at from household_note where author_id = $1', me),
  tasks: (t, me) => t.all('select * from task where owner_id = $1', me),
  tasksDone: (t, me) => t.all('select task_id, occurs_on, done_at from task_done where done_by = $1', me),
  reminders: (t, me) => t.all('select * from reminder where person_id = $1', me),
  chores: (t, me) => t.all('select c.title, c.room, j.due_at, j.step_name, j.done_at from chore_job j join chore c on c.id = j.chore_id where $1 in (j.assignee_id, j.done_by, j.owner_id)', me),
  alerts: (t, me) => t.all('select type, title, state, planned_for from alert where person_id = $1', me),
};
export async function exportEverything(t: Tx, me: string) {
  const data: Record<string, unknown> = {};
  for (const [name, read] of Object.entries(EXPORTERS)) data[name] = await read(t, me);
  return { app: 'Lifeora', madeAt: new Date().toISOString(), data };
}
