"""Fair, bounded admission by remaining budget, attempt and original order."""
from __future__ import annotations

import heapq
from collections import defaultdict


class Ready:
    """Group jobs by granted budget, with retries behind independent jobs at equal opportunity."""
    def __init__(self, state, *, estimate=None):
        self.state = state
        self.estimate = estimate or (lambda job: state.remaining(job))
        self.order = {identifier: i for i, identifier in enumerate(state.jobs)}
        self.groups = defaultdict(list)
        self.count = 0

    def add(self, job):
        priority = (len(self.state.history.get(job.id, [])), self.order[job.id], job.id)
        heapq.heappush(self.groups[self.estimate(job)], priority)
        self.count += 1

    def fill(self, halt=lambda: False):
        for job in self.state.pending():
            if halt():
                return
            reason = job.blocked()
            if reason:
                self.state.append("skip", job=job.id, status=reason[0], reason=reason[1])
            else:
                self.add(job)

    def pop(self, available, halt=lambda: False):
        while self.groups:
            if halt():
                return None
            slots = [(group[0], duration) for duration, group in self.groups.items() if duration <= available]
            if not slots:
                return None
            (_, _, key), duration = min(slots)
            group = self.groups[duration]
            heapq.heappop(group)
            if not group:
                del self.groups[duration]
            self.count -= 1
            job = self.state.jobs[key]
            if self.state.quarantined(job):
                self.state.append("skip", job=key, status="QUARANTINED",
                                  reason="repeated-failure-on-same-configuration-and-modes")
                continue
            return job
        return None

    def minimum(self):
        return min(self.groups, default=0)

    def __bool__(self):
        return self.count > 0
