"""Checked runner choices shared by the planner, workers and receipt verifier."""
import hashlib
import re
from ci.photo_link import pack, require
from lab.codec import decode

DEFAULTS = dict(arch="both", system="26.04", power="max", limits="{}", machines="[]")
SYSTEMS = ("22.04", "24.04", "26.04")
PRESETS = {"max": (None, None), "tiny": (1, 2048), "low": (1, 4096),
           "modest": (2, 4096), "medium": (2, 8192), "standard": (4, 12288)}
MOBILE = {f"mobile-{gib}gib": (None, gib * 1024) for gib in (2, 4, 6, 8)}
PROFILES = {**PRESETS, **MOBILE}
GROUPS = {"compare": tuple(PRESETS), "compare-mobile": ("max", *MOBILE)}
SLIM_MINUTES = 15
MAX_SLOTS = 20


def custom_limits(limits):
    require(limits and limits.keys() <= {"cpus", "memoryMiB"})
    cpus, ram = limits.get("cpus"), limits.get("memoryMiB")
    if "cpus" in limits:
        require(type(cpus) is int and 1 <= cpus <= 4)
    if "memoryMiB" in limits:
        require(type(ram) is int and 1 <= ram <= 16384)
    return cpus, ram


def hardware(arch, system, power, limits):
    require(type(limits) is dict and type(power) is str)
    if arch == "slim":
        require(system == "auto" and power == "max" and not limits)
        return "ubuntu-slim", None, None
    require(arch in ("x64", "arm64") and system in SYSTEMS)
    if power == "custom":
        cpus, ram = custom_limits(limits)
    else:
        require(power in PROFILES and not limits)
        cpus, ram = PROFILES[power]
    return "ubuntu-" + system + ("-arm" if arch == "arm64" else ""), cpus, ram


def expand(fields):
    require(set(fields) == set(DEFAULTS) and all(type(v) is str for v in fields.values()))
    limits = decode(fields["limits"].encode())
    machines = decode(fields["machines"].encode())
    require(fields["arch"] in ("x64", "arm64", "both", "slim") and fields["system"] in SYSTEMS)
    require(type(machines) is list and type(limits) is dict)
    require(fields["power"] in (*PROFILES, "custom", *GROUPS))
    require(bool(limits) == (fields["power"] == "custom"))
    if fields["power"] == "custom":
        # Check the whole form even if every row overrides a global value.
        custom_limits(limits)
    if machines:
        # A list assigns individual architectures. It cannot change the runner pool.
        require(fields["arch"] == "both")
    else:
        machines = [{"arch": fields["arch"]}]
    rows = []
    for m in machines:
        require(type(m) is dict and "arch" in m and
                m.keys() <= {"arch","system","power","limits","work","suite"})
        arch = m["arch"]
        require(arch in ("both","x64","arm64","slim"))
        work, suite = m.get("work",0), m.get("suite","")
        require(type(work) is int and 0 <= work < MAX_SLOTS)
        require(type(suite) is str and (not suite or re.fullmatch("[a-z][a-z0-9-]{0,59}",suite)))
        require(not ("work" in m and "suite" in m) and suite not in ("private","custom"))
        system = m.get("system","auto" if arch == "slim" else fields["system"])
        power = m.get("power",fields["power"])
        custom = m.get("limits",{})
        require(type(power) is str and type(custom) is dict and (not custom or power == "custom"))
        if power == fields["power"] == "custom":
            custom = {**limits,**custom}
        for a in (("x64","arm64") if arch == "both" else (arch,)):
            for p in GROUPS.get(power, (power,)):
                label, cpu, ram = hardware(a,system,p,custom)
                rows.append(dict(slot=f"m{len(rows)+1:02d}", label=label, arch=a, power=p,
                                 cpus=cpu, memoryMiB=ram, work=work, suite=suite))
                require(len(rows) <= MAX_SLOTS)
    return rows


def split(inputs):
    fleet = {k:inputs.get(k,v) for k,v in DEFAULTS.items()}
    return expand(fleet), {k:v for k,v in inputs.items() if k not in DEFAULTS}


class RoutingError(ValueError):
    """Fixed diagnostic for an unnormalized public dispatch."""


def check_dispatch(rows,order,action):
    # The receiver binds normalized work indexes. A suite override in the
    # public preview still needs translation before it can become a run.
    assignments = list(dict.fromkeys(row["work"] for row in rows))
    if action=="run" and (any(row["suite"] for row in rows) or
                          assignments != list(range(len(assignments)))):
        raise RoutingError("Use the private launcher to normalize per-machine suites before dispatch")
    for row in rows:
        row_order(order,row)


def row_order(order,row):
    if order["suite"]=="private":
        require(not row["suite"])
        return order
    require(row["work"]==0)
    return dict(order,suite=row["suite"] or order["suite"])


def digest(rows,ids):
    return hashlib.sha256(pack(dict(machines=rows,programs=ids))).hexdigest()


def slim_check(order,materials):
    # The unprivileged runner receives no attachments or private replay data.
    require(not {"album","documents"}.intersection(order) and order["browser"]=="chromium" and order["suite"] not in ("custom","private"))
    options=decode(order["options"].encode())
    require(not materials and type(options) is dict)
    require(not {"station","wave","expect-plan","definition"}.intersection(options))


def fingerprints(items):
    return hashlib.sha256(pack([item["sha256"] for item in items])).hexdigest()


def notice(rows):
    if any(r["arch"]=="slim" for r in rows):
        print(f"Ubuntu Slim has a {SLIM_MINUTES}-minute limit for the entire job, including setup. "
              "Use Chromium and public fixtures. Model size alone does not determine runtime.",flush=True)
