import datetime
from dataclasses import dataclass


@dataclass
class Days:
    weekdays: int
    worked: int
    office: int
    home: int


@dataclass
class Hours:
    sold: float
    lunch: float
    commute: float

    @property
    def held(self):
        return self.sold + self.lunch + self.commute


def weekdays(year):
    day = datetime.date(year, 1, 1)
    count = 0
    while day.year == year:
        count += day.weekday() < 5
        day += datetime.timedelta(days=1)
    return count


def days(schedule, year):
    total = weekdays(year)
    worked = total - schedule.get("public_holidays", 0) - schedule.get("leave_used", schedule.get("leave_days", 0))
    home = min(schedule.get("wfh_days", 0), worked)
    return Days(total, worked, worked - home, home)


def hours(schedule, year):
    d = days(schedule, year)
    return Hours(d.worked * schedule["day_hours"], d.office * schedule.get("lunch_hours", 0),
                 d.office * 2 * schedule.get("commute_minutes", 0) / 60)


def leave_left(schedule):
    return max(0, schedule.get("leave_days", 0) - schedule.get("leave_used", schedule.get("leave_days", 0)))


def leave_hour_price(schedule):
    return int(schedule.get("leave_bonus", 0) // schedule["day_hours"])
