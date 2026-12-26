"""UTC scheduling; recurring wall-clock windows are defined by their starting weekday."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time as at, timedelta
from math import inf
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .codec import Invalid, fields, iso, names, need

DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def instant(value):
    need(isinstance(value, str), "Timestamp must include date, time and offset")
    try:
        # The planner and isolated recorder can use different Python versions.
        # Convert the accepted spellings to the same input for Python 3.10+.
        stamp = re.fullmatch(
            r"(\d{4})(-?)(?:(\d{2})\2(\d{2})|W(\d{2})\2([1-7]))[Tt ]"
            r"(\d{2})(:?)(\d{2})(?:\8(\d{2})(?:[.,](\d{1,6}))?)?"
            r"(Z|[+-]\d{2}:?\d{2})", value, re.ASCII)
        need(stamp is not None, "Use a date and time with a UTC offset or Z")
        year,_,month,day,week,weekday,hour,_,minute,second,fraction,zone = stamp.groups()
        date = (datetime.fromisocalendar(int(year),int(week),int(weekday)).date().isoformat()
                if week else f"{year}-{month}-{day}")
        zone = "+00:00" if zone=="Z" else zone[:3]+":"+zone[-2:]
        need(int(zone[-2:])<60, "Invalid offset minutes")
        tail = (fraction or "").ljust(6,"0")
        dt = datetime.fromisoformat(f"{date}T{hour}:{minute}:{second or '00'}.{tail}{zone}")
    except ValueError as exc:
        raise Invalid("Invalid ISO timestamp") from exc
    need(dt.tzinfo is not None, "Use an absolute timestamp with a UTC offset or Z")
    return dt.timestamp()


def _minute(value):
    need(isinstance(value, str) and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value),
         "Expected HH:MM (00:00 to 23:59)")
    return at.fromisoformat(value)


@dataclass(frozen=True)
class Slot:
    start: float
    end: float

    def includes(self, now):
        return self.start <= now < self.end

    def info(self, now):
        return {"open": self.includes(now),
                "opensAt": iso(self.start) if self.start != -inf else None,
                "closesAt": iso(self.end) if self.end != inf else None}


class Calendar:
    def __init__(self, spec):
        fields(spec, ("timezone", "windows", "notBefore", "until"), "schedule")
        zone = spec.get("timezone", "UTC")
        need(isinstance(zone, str), "Invalid timezone")
        try:
            self.zone = ZoneInfo(zone)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise Invalid("Timezone unavailable. Check the IANA name and the tzdata installation") from exc
        self.lower = instant(spec["notBefore"]) if "notBefore" in spec else -inf
        self.upper = instant(spec["until"]) if "until" in spec else inf
        need(self.lower < self.upper, "The schedule is empty")
        self.windows = []
        if "windows" in spec:
            raw = spec["windows"]
            need(isinstance(raw, list) and 1 <= len(raw) <= 64, "Use one to 64 windows")
            for item in raw:
                fields(item, ("days", "start", "end"), "window")
                days = names(item.get("days", list(DAYS)), "days", DAYS)
                start, end = _minute(item.get("start")), _minute(item.get("end"))
                need(start != end, "Ambiguous all-day window. Omit windows for continuous work")
                self.windows.append((days, start, end))

    def _boundary(self, date, minute, opening):
        # If a civil minute occurs twice, use the inner bounds. In a spring gap,
        # clip the opening or closing to the transition, never to an invented time.
        wall = datetime.combine(date, minute)
        for _ in range(24 * 60 + 1):
            valid = []
            for fold in (0, 1):
                ts = wall.replace(tzinfo=self.zone, fold=fold).timestamp()
                back = datetime.fromtimestamp(ts, self.zone).replace(tzinfo=None)
                if back == wall:
                    valid.append(ts)
            if valid:
                return max(valid) if opening else min(valid)
            wall += timedelta(minutes=1)
        raise Invalid("Unresolvable local time")

    def slots(self, now):
        if now >= self.upper:
            return []
        if not self.windows:
            return [Slot(self.lower, self.upper)]
        origin = datetime.fromtimestamp(max(self.lower, now), self.zone).date()
        intervals = []
        # Include the overnight window started yesterday and the next full week.
        for offset in range(-1, 16):
            date = origin + timedelta(days=offset)
            for days, start, end in self.windows:
                if DAYS[date.weekday()] not in days:
                    continue
                last = date + timedelta(days=int(end < start))
                a = max(self.lower, self._boundary(date, start, True))
                b = min(self.upper, self._boundary(last, end, False))
                if b > a and b > now:
                    intervals.append((a, b))
        merged = []
        for a, b in sorted(intervals):
            if merged and a <= merged[-1].end:
                merged[-1] = Slot(merged[-1].start, max(merged[-1].end, b))
            else:
                merged.append(Slot(a, b))
        return merged

    def next(self, now, duration=0):
        """First slot which can hold duration seconds from now or from its opening."""
        return next((s for s in self.slots(now) if s.end - max(s.start, now) >= duration), None)
