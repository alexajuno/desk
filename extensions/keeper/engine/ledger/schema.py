FACTS = (
    """create table payment (
  id integer primary key, at text not null, spent integer not null, received integer not null, balance integer not null, text text not null
) strict""",
    """create table told (
  id integer primary key, said text not null, what text not null, at text, until text, use text, name text not null default '',
  subject text not null default '', amount integer not null default 0, "of" text not null default '', event text not null default ''
) strict""",
    """create table notification (
  id integer primary key, at text not null, app text not null, key text not null, title text not null, text text not null, gone integer not null
) strict""",
)

ANSWERS = (
    """create table answer (
  id integer primary key, at text not null, what text not null, price integer not null, line text not null, say text not null, why text not null,
  source text, until text, move integer not null default 0, need integer not null default 0, overruled integer not null default 0,
  portions integer not null default 0, wish integer not null default 0, gone integer not null default 0
) strict""",
    """create table pick (
  id integer primary key, kind text not null, "on" text not null, title text not null, why text not null, data text not null default '{}',
  said text, at text, shown real, unique (kind, "on")
) strict""",
    """create table wish (
  id integer primary key, since text not null, name text not null, price integer not null, lasts real not null, why text not null default '',
  worth integer, hours real not null default 0, saves integer not null default 0, state text not null default 'open', closed text, book text
) strict""",
    """create table part (
  name text primary key, source text not null, checked text not null, share real, amount real, fresh integer not null, gone integer not null default 0
) strict""",
    """create table price (
  name text primary key, base real not null, source text not null, checked text not null, currency text not null, parts text not null default '[]',
  fresh integer not null, gone integer not null default 0
) strict""",
    "create table checkin (month text primary key, savings integer not null, wallet integer not null, income integer, note text) strict",
)

CALENDAR = (
    """create table event (
  id text primary key, calendar text, title text not null, start text not null, "end" text not null, allDay integer, busy integer, location text,
  description text, link text, added integer, by text, gone integer not null default 0
) strict""",
    """create table outing (
  id integer primary key, day text not null, event text not null, title text not null, key text not null, start text not null, until text not null,
  minutes integer not null, guess integer not null, done integer not null, said text not null
) strict""",
)

DAYS = (
    "create table name (id integer primary key, text text not null unique) strict",
    """create table span (
  device integer not null references name, start integer not null, seconds integer not null, app integer not null references name,
  title integer references name, primary key (device, start)
) strict, without rowid""",
    "create table touch (device integer not null references name, at integer not null, primary key (device, at)) strict, without rowid",
)

CHAT = ("create table chat (agent text primary key, session text not null) strict",)

KEPT = tuple(
    f"create trigger {table}_{act} before {act} on {table} begin select raise(abort, 'a {table} row is never changed or deleted'); end"
    for table in ("payment", "told", "notification") for act in ("update", "delete"))

MIGRATIONS = ((*FACTS, *ANSWERS, *CALENDAR, *DAYS, *CHAT, *KEPT),)
