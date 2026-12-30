-- Food and money. A row with a household is shared with it; a row without one is private.
create table recipe (
  id uuid primary key, owner_id uuid references person on delete cascade,      -- no owner: part of the Lifeora library
  household_id uuid references household on delete set null,
  title text not null, title_hi text, diet text not null check (diet in ('vegetarian', 'egg', 'non_vegetarian', 'vegan')),
  meals text[] not null default '{}', minutes int not null check (minutes > 0), servings numeric(6,2) not null check (servings > 0),
  ingredients jsonb not null, steps text[] not null default '{}', steps_hi text[], healthy_reason text,
  created_at timestamptz not null default now(), deleted_at timestamptz
);
create table recipe_favourite (person_id uuid not null references person on delete cascade, recipe_id uuid not null references recipe on delete cascade, primary key (person_id, recipe_id));
create table meal (
  id uuid primary key, owner_id uuid not null references person on delete cascade, household_id uuid references household on delete cascade,
  day date not null, meal text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snack')), recipe_id uuid references recipe on delete set null, title text not null,
  servings numeric(6,2) not null default 1, eaters uuid[] not null default '{}', cooked_at timestamptz, created_at timestamptz not null default now(), deleted_at timestamptz
);
create table pantry_item (
  id uuid primary key, owner_id uuid references person on delete set null, household_id uuid references household on delete cascade,
  name text not null, quantity numeric(12,3) not null default 1 check (quantity >= 0), unit text not null default 'piece', category text not null default 'other', expires_on date,
  remind_days int not null default 3 check (remind_days between 0 and 60), created_at timestamptz not null default now(), deleted_at timestamptz
);
create table shopping_list (
  id uuid primary key, owner_id uuid references person on delete set null, household_id uuid references household on delete cascade,
  name text not null, budget bigint check (budget >= 0), currency text not null, created_at timestamptz not null default now(), deleted_at timestamptz
);
create table list_item (
  id uuid primary key, list_id uuid not null references shopping_list on delete cascade, added_by uuid references person on delete set null,
  name text not null, quantity numeric(12,3) not null default 1, unit text not null default 'piece', category text not null default 'other',
  price bigint check (price >= 0), shop text not null default '', brand text not null default '',
  ticked_at timestamptz, ticked_by uuid references person on delete set null, updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on list_item (list_id);
create table purchase (                                   -- the price history of every product
  id uuid primary key, owner_id uuid references person on delete set null, household_id uuid references household on delete cascade,
  list_item_id uuid unique references list_item on delete set null, name text not null, quantity numeric(12,3) not null check (quantity > 0), unit text not null, price bigint not null check (price >= 0), currency text not null,
  shop text not null default '', brand text not null default '', category text not null default 'groceries', bought_on date not null, expires_on date,
  created_at timestamptz not null default now(), deleted_at timestamptz
);
create index on purchase (lower(name), bought_on desc);
create table expense (
  id uuid primary key, owner_id uuid references person on delete set null, household_id uuid references household on delete cascade,
  purchase_id uuid unique references purchase on delete cascade,
  amount bigint not null check (amount >= 0), currency text not null, category text not null, spent_on date not null, note text not null default '',
  paid_by uuid references person on delete set null, created_at timestamptz not null default now(), deleted_at timestamptz
);
create index on expense (owner_id, spent_on); create index on expense (household_id, spent_on);
create table expense_share (expense_id uuid not null references expense on delete cascade, person_id uuid not null references person on delete cascade, amount bigint not null check (amount >= 0), primary key (expense_id, person_id));
create table settlement (
  id uuid primary key, household_id uuid not null references household on delete cascade, from_id uuid not null references person on delete cascade, to_id uuid not null references person on delete cascade,
  amount bigint not null check (amount > 0), currency text not null, created_at timestamptz not null default now(), confirmed_at timestamptz, declined_at timestamptz, check (from_id <> to_id)
);
create table budget (
  id uuid primary key, owner_id uuid references person on delete cascade, household_id uuid references household on delete cascade,
  category text not null default '', amount bigint not null check (amount > 0), currency text not null, created_at timestamptz not null default now(), deleted_at timestamptz
);
create table bill (
  id uuid primary key, owner_id uuid references person on delete set null, household_id uuid references household on delete cascade,
  kind text not null default 'bill' check (kind in ('bill', 'subscription')), title text not null, amount bigint check (amount >= 0), currency text not null, category text not null default 'bills',
  due_on date not null, repeat jsonb, remind_days int not null default 3 check (remind_days between 0 and 60), rarely_used boolean not null default false, created_at timestamptz not null default now(), deleted_at timestamptz
);
create table bill_paid (bill_id uuid not null references bill on delete cascade, due_on date not null, amount bigint, paid_by uuid references person on delete set null, paid_at timestamptz not null default now(), primary key (bill_id, due_on));
create table receipt (
  id uuid primary key, owner_id uuid references person on delete set null, household_id uuid references household on delete cascade,
  shop text not null default '', bought_on date not null, file_key text not null, mime text not null, bytes int not null, created_at timestamptz not null default now(), deleted_at timestamptz
);

create function app.can_spend(h uuid) returns boolean language sql stable security definer set search_path = public as
$$ select app.manages(h) or (app.is_member(h) and (select members_can_spend from household where id = h)) $$;
create function app.sees_list(l uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from shopping_list where id = l and (case when household_id is null then owner_id = app.uid() else app.is_member(household_id) end)) $$;

do $$ declare t text; begin
  -- Everyone at home adds to and changes the food records.
  foreach t in array array['meal', 'pantry_item', 'shopping_list'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy ours on %I for all to lifeora_app using (case when household_id is null then owner_id = app.uid() else app.is_member(household_id) end) with check (case when household_id is null then owner_id = app.uid() else app.is_member(household_id) end)', t);
    execute format('grant select, insert, update on %I to lifeora_app', t);
    execute format('create index on %I (household_id)', t); execute format('create index on %I (owner_id)', t);
  end loop;
  -- Money records: everyone at home sees shared ones; adding needs permission; changing is for whoever added it, or a manager.
  foreach t in array array['purchase', 'expense', 'budget', 'bill', 'receipt'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy see on %I for select to lifeora_app using (case when household_id is null then owner_id = app.uid() else app.is_member(household_id) end)', t);
    execute format('create policy add on %I for insert to lifeora_app with check (owner_id = app.uid() and (household_id is null or app.can_spend(household_id)))', t);
    execute format('create policy change on %I for update to lifeora_app using (owner_id = app.uid() or app.manages(household_id)) with check (household_id is null and owner_id = app.uid() or app.can_spend(household_id))', t);
    execute format('grant select, insert, update on %I to lifeora_app', t);
  end loop;
  foreach t in array array['recipe', 'recipe_favourite', 'list_item', 'expense_share', 'settlement', 'bill_paid'] loop execute format('alter table %I enable row level security', t); end loop;
end $$;
create policy see on recipe for select to lifeora_app using (owner_id is null or owner_id = app.uid() or app.is_member(household_id));
create policy own on recipe for insert to lifeora_app with check (owner_id = app.uid() and (household_id is null or app.is_member(household_id)));
create policy change on recipe for update to lifeora_app using (owner_id = app.uid()) with check (owner_id = app.uid() and (household_id is null or app.is_member(household_id)));
create policy own on recipe_favourite for all to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid());
create policy ours on list_item for all to lifeora_app using (app.sees_list(list_id)) with check (app.sees_list(list_id));
create policy see on expense_share for select to lifeora_app using (exists (select 1 from expense e where e.id = expense_id));
create policy change on expense_share for all to lifeora_app using (exists (select 1 from expense e where e.id = expense_id and (e.owner_id = app.uid() or app.manages(e.household_id))))
  with check (exists (select 1 from expense e where e.id = expense_id and (e.owner_id = app.uid() or app.manages(e.household_id))));
create policy see on settlement for select to lifeora_app using (app.is_member(household_id));
create policy add on settlement for insert to lifeora_app with check (from_id = app.uid() and app.is_member(household_id) and confirmed_at is null);
create policy answer on settlement for update to lifeora_app using (to_id = app.uid() and confirmed_at is null and declined_at is null) with check (to_id = app.uid());
create policy see on bill_paid for select to lifeora_app using (exists (select 1 from bill b where b.id = bill_id));
create policy pay on bill_paid for all to lifeora_app using (exists (select 1 from bill b where b.id = bill_id and (b.owner_id = app.uid() or app.can_spend(b.household_id))))
  with check (exists (select 1 from bill b where b.id = bill_id and (b.owner_id = app.uid() or app.can_spend(b.household_id))));
grant select, insert, update on recipe, list_item, settlement to lifeora_app;
grant select, insert, delete on recipe_favourite, bill_paid, expense_share to lifeora_app;

-- What the people eating must avoid: restrictions only, never the reason, and only if they chose to share it.
create function app.food_rules(people uuid[]) returns table (person_id uuid, diet text, avoid_foods text[]) language sql stable security definer set search_path = public as $$
  select id, diet, avoid_foods from person where id = any(people)
    and (id = app.uid() or (app.shares_home(id) and coalesce(field_sharing ->> 'food', 'me') = 'household')) $$;

create policy deliver on bill for select to lifeora_worker using (true);
create policy deliver on bill_paid for select to lifeora_worker using (true);
create policy deliver on pantry_item for select to lifeora_worker using (true);
grant select on bill, bill_paid, pantry_item to lifeora_worker;
revoke execute on function app.can_spend, app.sees_list, app.food_rules from public;
grant execute on function app.can_spend, app.sees_list, app.food_rules to lifeora_app;
