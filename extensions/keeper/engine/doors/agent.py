from ledger import store, told

NAME = "keeper"


class Agent:
    def __init__(self, path=store.STORE):
        self.path = path

    def session(self):
        with store.reading(self.path) as db:
            kept = db.execute("select session from chat where agent = ?", (NAME,)).fetchone()
        return {"session": kept and kept["session"]}

    def keep(self, session):
        if not isinstance(session, str) or not session.strip():
            raise ValueError("send the chat's session")
        with store.changing(self.path) as db:
            store.put(db, "chat", "agent", {"agent": NAME, "session": session})
        return {"session": session}

    def gone(self):
        facts = told.everything(self.path)
        standing = {f.id for f in told.standing(facts)}
        return {"ids": [f.id for f in facts if f.what != told.UNDO and f.id not in standing]}
