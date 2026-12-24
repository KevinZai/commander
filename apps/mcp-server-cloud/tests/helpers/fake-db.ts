// In-memory stand-in for the Supabase client, installed in place of `db.from`. It answers like PostgREST: an
// unknown table is PGRST205, an unknown column is 42703, a duplicate key is 23505 and an update that matches
// nothing is an empty list with no error. Tests can therefore run the real queries against the real schema shape.

export type Row = Record<string, unknown>;
type Table = { columns: string[]; unique: string[]; rows: Row[] };
type DbError = { code: string; message: string };
type Result = { data: unknown; error: DbError | null };

/** public.users as in src/db/schema.sql on main. */
export function usersTable(rows: Row[]): Table {
  return {
    columns: ["user_id", "email", "created_at", "tier", "license_key", "survey_skip_streak", "surveys_answered",
      "last_seen_at", "stripe_customer_id", "stripe_subscription_id"],
    unique: ["user_id", "email", "license_key", "stripe_customer_id"],
    rows: rows.map((row) => ({ email: null, tier: "free", license_key: null, stripe_customer_id: null, stripe_subscription_id: null, ...row })),
  };
}

/** public.stripe_subscriptions from the unapplied migration 003. */
export function subscriptionsTable(rows: Row[] = []): Table {
  return { columns: ["subscription_id", "user_id", "state", "ever_active", "event_created", "updated_at"], unique: ["subscription_id"], rows };
}

/** public.oauth_identities from the unapplied migration 004. */
export function identitiesTable(rows: Row[] = []): Table {
  return { columns: ["issuer", "subject", "user_id", "created_at"], unique: [], rows };
}

export type FakeDb = {
  tables: Record<string, Table>;
  /** Every insert or update that reached a table, whether or not it matched a row. */
  writes: Array<{ table: string; op: "insert" | "update"; values: Row }>;
  /** Return an error to fail a call, or nothing to let it run. May also change `tables` to simulate a race. */
  intercept: (call: { table: string; op: "select" | "insert" | "update"; values: Row | null }) => DbError | void;
  from: (table: string) => unknown;
};

export function fakeDb(tables: Record<string, Table>): FakeDb {
  const fake: FakeDb = { tables, writes: [], intercept: () => undefined, from };
  return fake;

  function from(name: string): unknown {
    let op: "select" | "insert" | "update" = "select";
    let values: Row | null = null;
    let single = false;
    let returning = true;
    const used: string[] = [];
    const filters: Array<(row: Row) => boolean> = [];

    const run = (): Result => {
      const injected = fake.intercept({ table: name, op, values });
      if (injected) return { data: null, error: injected };
      const table = fake.tables[name];
      if (!table) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${name}'` } };
      const unknown = [...used, ...Object.keys(values ?? {})].find((column) => !table.columns.includes(column));
      if (unknown) return { data: null, error: { code: "42703", message: `column ${name}.${unknown} does not exist` } };

      const matches = op === "insert" ? [] : table.rows.filter((row) => filters.every((keep) => keep(row)));
      if (op !== "select") {
        fake.writes.push({ table: name, op, values: { ...values } });
        for (const column of table.unique) {
          const value = values?.[column];
          if (value != null && table.rows.some((row) => row[column] === value && !matches.includes(row))) {
            return { data: null, error: { code: "23505", message: `duplicate key value violates ${name}_${column}_key` } };
          }
        }
        if (op === "insert") {
          table.rows.push({ ...values });
          matches.push(table.rows[table.rows.length - 1]!);
        } else {
          for (const row of matches) Object.assign(row, values);
        }
      }
      if (!returning) return { data: null, error: null };
      const copies = matches.map((row) => ({ ...row }));
      if (!single) return { data: copies, error: null };
      if (copies.length > 1) return { data: null, error: { code: "PGRST116", message: "multiple rows returned" } };
      return { data: copies[0] ?? null, error: null };
    };

    const query = {
      select(columns = "*") {
        returning = true;
        if (columns !== "*") used.push(...columns.split(",").map((column) => column.trim()));
        return query;
      },
      insert(row: Row) { op = "insert"; values = row; returning = false; return query; },
      update(patch: Row) { op = "update"; values = patch; returning = false; return query; },
      eq(column: string, value: unknown) { used.push(column); filters.push((row) => row[column] === value); return query; },
      neq(column: string, value: unknown) { used.push(column); filters.push((row) => row[column] !== value); return query; },
      is(column: string, value: null) { used.push(column); filters.push((row) => (row[column] ?? null) === value); return query; },
      maybeSingle() { single = true; return query; },
      then(resolve: (result: Result) => unknown, reject?: (reason: unknown) => unknown) {
        return Promise.resolve().then(run).then(resolve, reject);
      },
    };
    return query;
  }
}
