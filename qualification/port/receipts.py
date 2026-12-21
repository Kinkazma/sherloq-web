"""Page channel events complement, but never replace, ordinary test evidence."""
import re
from lab.codec import need, json_equal
from lab.journal import State

PROTOCOL="sherloq.page-channel/1"
DRILLS=("none","before-commit","after-commit","lost-reply","silent","end-before-commit","end-after-commit")
TOKEN=re.compile("[a-f0-9]{32}")


def is_id(value):
    return isinstance(value,str) and TOKEN.fullmatch(value) is not None


def greeting(wire):
    return (isinstance(wire,dict) and set(wire)=={"schema","session","page"} and
            wire["schema"]==PROTOCOL and all(is_id(wire[k]) for k in ("session","page")))


def delivery(wire,session,attempt,stage,serial,retries):
    return (isinstance(wire,dict) and set(wire)=={"session","serial","attempt","kind","previousRetransmissions"}
            and wire["session"]==session and is_id(attempt) and wire["attempt"]==attempt and wire["kind"]==stage
            and type(wire["serial"]) is int and serial<wire["serial"]<2**53
            and type(wire["previousRetransmissions"]) is int
            and retries<=wire["previousRetransmissions"]<2**53)


class Journal(State):
    def __init__(self,*args,drill="none",**kwargs):
        super().__init__(*args,**kwargs)
        self.drill=drill
        self.channels=set()
        self.pages=set()
        self.drilled=None
        self.outstanding=None
        self.agent=None
        self.transport=None

    def append(self,kind,**data):
        agent=self.agent
        if kind=="session":
            need(agent and agent.handshake,"Session without a page handshake")
            data["sample"]=dict(data["sample"],pageChannel=agent.handshake)
        token=agent.pending if agent else None
        commit=bool(token and kind==token["kind"] and kind in ("checkpoint","end") and
                    data["attempt"]==token["attempt"] and
                    (kind=="checkpoint" or (data.get("result") or data.get("storageIncident") or {}).get("observation")))
        if commit:
            data["delivery"]=token
        super().append(kind,**data)  # includes the journal fsync and replay checks
        if commit:
            ack=agent.confirm(self.link)
            if ack:
                super().append("page-ack",ack=ack)

    def _apply(self,e):
        kind=e["kind"]
        token=e.get("delivery")
        if kind=="session":
            wire=dict(e["sample"]["pageChannel"])
            expected=self.drill if not self.sessions else "none"
            need(wire.pop("drill")==expected and greeting(wire) and wire["session"] not in self.channels
                 and wire["page"] not in self.pages,"Unbound or reused page")
            self.channels.add(wire["session"])
            self.pages.add(wire["page"])
            self.transport=dict(wire,drill=expected,confirmed=0,checkpoints=0,lastSerial=0,retransmissions=0)
            e=dict(e,sample=dict(e["sample"],pageChannel=self.transport))
        t=self.transport
        if kind in ("page-ack","page-drill"):
            need(token is None and t and "closed" not in self.device_samples[-1],"Late channel event")
            if kind=="page-ack":
                need(self.outstanding and json_equal(e["ack"],self.outstanding),"Wrong final page confirmation")
                self.outstanding=None
                t["confirmed"]+=1
                t["lastAcknowledged"]=e["ack"]["link"]
            else:
                d=e["incident"]
                name=d["drill"]
                number=d["serial"]
                need(not self.drilled and name==t["drill"]!="none" and d["session"]==t["session"] and
                     set(d)=={"session","serial","attempt","drill"} and type(number) is int and 0<=number<2**53,
                     "Wrong disruption")
                if name=="end-after-commit":
                    need(self.outstanding and d["attempt"]==self.outstanding["token"]["attempt"]
                         and number==t["lastSerial"],"Missing unconfirmed end")
                else:
                    need(self.active and d["attempt"]==self.active["attempt"],"Disruption outside its attempt")
                    if name in ("after-commit","lost-reply"):
                        need(self.active.get("receipts") and number==t["lastSerial"],"Wrong interrupted checkpoint")
                    elif name=="silent":
                        need(number==t["lastSerial"]==0,"Unexpected page activity")
                    else:
                        need(number>t["lastSerial"],"Reused disruption serial")
                self.drilled=d
                t["incident"]=d
            self.seq,self.link,self.updated=e["seq"],e["sha256"],e["at"]
            return
        need(not self.outstanding or kind in ("shutdown-error","stop"),"Missing final page confirmation")
        if kind=="closed":
            need(e.get("returncode") not in (74,75),"Failed page closure")
        if kind=="shutdown-error" and self.outstanding:
            need(e["error"]["code"] in ("shutdown-failed","unconfirmed-page-link"),
                 "Uncertain delivery must fail the page transport")
        if kind=="stop" and e["reason"]=="finished":
            need(not self.outstanding and (self.drill=="none" or self.drilled),"Unconfirmed session or missing drill")
        result=e.get("result") or e.get("storageIncident") or {}
        observation=result.get("observation")
        if token is not None:
            need(t and (kind=="checkpoint" or kind=="end" and observation) and
                 delivery(token,t["session"],e["attempt"],kind,t["lastSerial"],t["retransmissions"]),
                 "Unbound page receipt")
            t.update(lastSerial=token["serial"],retransmissions=token["previousRetransmissions"])
            if kind=="checkpoint":
                t["checkpoints"]+=1
            else:
                self.outstanding={"token":token,"link":e["sha256"]}
        else:
            need(kind!="checkpoint","Missing checkpoint token")
            if kind=="end" and observation:
                # The only terminal observation the page need not deliver is
                # an explicitly incomplete reconstruction from older receipts.
                need(not self.active.get("receipts") and self.proofs.get(e["job"]) and
                     all("fromReceipt" in m for m in observation["results"]) and
                     e["status"] not in ("PASSED","PASSED_WITH_RECOVERY"),"Missing terminal delivery")
        super()._apply(e)
