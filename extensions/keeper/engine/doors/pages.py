from budget import endowment
from budget import plan as planner
from budget import real
from decisions import outings, wishes
from doors import analytics_page, entries, inbox, money_page, page, payments
from ledger import book


def ledger_for(plan, paths=None):
    deliveries = plan.get("notifications", {}).get("order", {})
    return book.Ledger(endowment.subjects(plan), plan.get("logs", {}), deliveries, paths)


class Pages:
    def __init__(self, plan=planner.PLAN, paths=None, desk=None):
        self.plan_path, self.paths, self.desk = plan, paths or book.Paths(), desk or outings.Desk()

    def parts(self):
        plan = planner.load(self.plan_path)
        return plan, ledger_for(plan, self.paths)

    def page(self, span, on, at):
        _, ledger = self.parts()
        return page.view(ledger, span, on, at)

    def analytics(self, span, on, at):
        plan, ledger = self.parts()
        return analytics_page.view(plan, ledger, span, on, at)

    def tell(self, body, at):
        return entries.tell(self.paths.db, at, body)

    def take_back(self, body, at):
        return entries.take_back(self.paths.db, at, int(body["id"]))

    def add_event(self, body):
        return entries.add_event(self.paths.db, self.desk, body)

    def drop_event(self, body):
        return entries.drop_event(self.paths.db, self.desk, body["id"])

    def spend(self, body, at):
        return entries.spend(self.paths.db, at, body)

    def unspend(self, body, at):
        return entries.unspend(self.paths.db, at, int(body["id"]))

    def untell(self, body, at):
        return entries.untell(self.paths.db, at, int(body["id"]))

    def retell(self, body, at):
        return entries.retell(self.paths.db, at, int(body["id"]))

    def wish(self, body, at):
        return entries.wish(self.paths.db, at, body)

    def unwish(self, body, at):
        return entries.unwish(self.paths.db, at, int(body["id"]))

    def weigh(self, body, at):
        return entries.weigh(self.paths.db, int(body["id"]), body["worth"])

    def wishes(self, at):
        plan, ledger = self.parts()
        return entries.wished(plan, wishes.load(self.paths.db), ledger.counted, ledger.diary, at)

    def money(self, at, on=None, only=(), negate=False):
        plan, ledger = self.parts()
        return money_page.view(plan, real.load(self.paths.db), ledger.money(at), ledger.counted, ledger.diary, ledger.told, at, on, only, negate)

    def payments(self, at, **asked):
        _, ledger = self.parts()
        return payments.view(ledger.money(at), **asked)

    def week(self, at):
        plan, ledger = self.parts()
        return money_page.week_of(plan, ledger.counted, ledger.diary, at)

    def decision(self, at, live):
        plan, ledger = self.parts()
        return {"decision": inbox.view(plan, ledger, real.load(self.paths.db), at, keep=live), "next": inbox.NEXT}

    def answer(self, id, said, at):
        _, ledger = self.parts()
        return inbox.answer(ledger, id, said, at)
