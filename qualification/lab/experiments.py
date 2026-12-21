"""Rotate controlled experiments without changing the product catalogue."""
from __future__ import annotations

from copy import deepcopy
import re
from .codec import fields, names, need, number, sha

DEFAULT = {"pca":6, "last-bit":1, "trufor":1, "ela":6, "clones":1, "gradient":1,
           "workspace":2, "archives":1, "residence":1, "transforms":1}
STUDIO = {"resize":("inspection.histogram","color-chart"),
          "experimental":("ela.bitrate","color-chart"),
          "tutorial-ela":("ela.classic","tutorial-ela"), "pca-3d":("colors.pca","color-chart")}
VIEWS = ("map", "map_alternative", "neuron333")
ARCHIVE_TOOLS = ("colors.pca","inspection.histogram","ela.classic","detail.gradient","ela.bitrate")
GRADIENTS = ("sobel","krawetz","disk","central","prewitt","scharr","farid","gaussian","kirsch")
DENSE = ("clone-5","clone-6","clone-14","clone-17","clone-18","clone-19")
DIMENSIONS = {1:(1000,1000),10:(4000,2500),30:(6000,5000)}
TUTORIAL = ("6a9ccf18055dca0879f6f2aa03ce0c6ed21b18b9da1ca3b6e4cc9b17c0e9f840",
            "c3b956b65baa95b15b096d153d35b689a04519a6153366bd40b16262254f850d",
            "9aeebfae7f6e293d17da8c7dfa9f8f2c27a057d820f4b9d950cfa506618a95d3")


def options(raw, *, sampling=None, station=None, slot=None, cycle=None, stride=None, seed=None,
            per_configuration=None,take=None,picks=None,gradient=None,archive_mode=None):
    """CLI overrides go into the hashed profile, with no machine-specific path."""
    values = {k:v for k,v in dict(sampling=sampling,station=station,slot=slot,cycle=cycle,seed=seed,
              stride=stride,perConfiguration=per_configuration,gradient=gradient,archiveMode=archive_mode).items()
              if v is not None}
    if not values and not take and not picks:
        return raw
    need("families" in raw.get("select",{}) or per_configuration or
         "perConfiguration" in raw.get("rotation",{}),"Choose an experiment profile or --per-configuration")
    result = deepcopy(raw)
    opt=result.setdefault("rotation",{})
    opt.update(values)
    if sampling=="full":
        need(not take and not picks,"Cannot override counts in a full draw")
        opt.pop("picks",None)
        opt.pop("take",None)
    seen=set()
    for arg,items,other in (("take",take,"picks"),("picks",picks,"take")):
        for item in items or []:
            k,sep,v=item.partition("=")
            need(k and sep and v and k not in seen,"Use one family=value per family")
            seen.add(k)
            if arg=="take":
                need(re.fullmatch(r"[1-9][0-9]{0,4}",v),"Expected a positive sample count")
            opt.get(other,{}).pop(k,None)
            opt.setdefault(arg,{})[k]=int(v) if arg=="take" else v.split(",")
            opt["sampling"]="sample"
    return result


def _common(opt):
    need(opt.setdefault("sampling","sample") in ("sample","full"), "Unknown sampling strategy")
    if "station" in opt:
        need(isinstance(opt["station"],str) and re.fullmatch("[0-9a-f]{32}",opt["station"]),
             "Station should be a 32 digit opaque hexadecimal token")
    for field in ("slot","seed","cycle"):
        if field in opt:
            number(opt[field],field,0,2**32-1,integer=True)
    opt.setdefault("seed",112)
    opt.setdefault("cycle",0)
    if "stride" in opt:
        number(opt["stride"],"stride",1,100000,integer=True)
        need("slot" in opt and opt["slot"]<opt["stride"], "Use a zero-based --slot below --stride")


def normalize_catalog(spec):
    opt=spec["rotation"]
    fields(opt,("perConfiguration","sampling","station","slot","cycle","stride","seed"),"catalogue rotation")
    _common(opt)
    number(opt.get("perConfiguration"),"perConfiguration",1,10000,integer=True)
    sel=spec["select"]
    need(not set(sel).intersection(("families","nativePhotos","batchScenarios","samples","cases")) and
         not sel.get("onePerConfig") and not spec.get("elaPair") and not spec.get("portableControl"),
         "Select catalogue groups without fixed samples, cases, pairs or onePerConfig")


def catalog_decks(spec,catalog):
    from .plan import select_rows
    regular={k:v for k,v in spec.items() if k!="rotation"}
    decks={}
    for row in select_rows(regular,catalog,{}):
        family="deck."+row["kind"]+"."+row["config"]
        decks.setdefault((family,row["sizeMP"]),{})[row["id"]]=row
    return decks


def sample_catalog(spec,catalog,samples):
    need(not samples,"Catalogue rotation cannot discard explicit input bindings")
    opt=spec["rotation"]
    rows=[]
    for (family,size),choices in catalog_decks(spec,catalog).items():
        deck=shuffled(choices,opt,family+"-"+str(size))
        take=min(opt["perConfiguration"],len(deck))
        selected=list(choices) if opt["sampling"]=="full" else draw(deck,take,lane(opt))
        digest=sha(sorted(choices))
        for key in selected:
            rows.append(dict(choices[key],experiment=dict(family=family,requestedMP=size,members=[key],
                             population=len(choices),deck=digest)))
    return rows


def normalized(spec):
    sel = spec["select"]
    fields(sel, ("families","sizes","eligibleOnly","onePerConfig"), "experiment selection")
    groups = names(sel["families"],"experiment families",DEFAULT)
    sizes = sel.setdefault("sizes",[1])
    need(isinstance(sizes,list) and sizes and all(type(k) is int and k in DIMENSIONS for k in sizes)
         and len(set(sizes)) == len(sizes), "Invalid experiment sizes")
    need(not sel.get("onePerConfig") and not sel.get("eligibleOnly") and
         not any(spec.get(k) for k in ("series","portableControl","elaPair","overrides")),
         "Incompatible experiment switches")
    if any(f in groups for f in ("workspace","residence","transforms")):
        need(sizes==[1], "These scenarios have their own fixed dimensions")
    if "archives" in groups:
        need(spec["modes"]==["cpu"] and len(groups)==1, "Archive experiments use one CPU recipe per method")
    if "residence" in groups:
        need(spec["modes"]==["cpu"] and len(groups)==1, "Residence is an ordered CPU experiment")
    if "workspace" in groups or "trufor" in groups:
        need(spec["modes"]==["auto"], "Interface experiments use automatic mode only")
    opt = spec.setdefault("rotation",{})
    fields(opt, ("sampling","station","slot","cycle","stride","seed","take","picks","gradient","archiveMode","archiveTake"), "rotation")
    _common(opt)
    for field in ("take","picks"):
        fields(opt.setdefault(field,{}),groups,field)
    for group,n in opt["take"].items():
        number(n,group,1,10000,integer=True)
    for group,items in opt["picks"].items():
        names(items, group)
        need(group not in opt["take"],"Choose a count or explicit members for a family")
    need(not opt["picks"] or opt["sampling"]=="sample","Explicit picks require sampled mode")
    if "archives" in groups:
        need(opt.setdefault("archiveMode","both") in ("grouped","isolated","both","combined"), "Unknown archive mode")
        if "archiveTake" in opt:
            number(opt["archiveTake"],"archiveTake",1,len(ARCHIVE_TOOLS),integer=True)
        if opt["archiveMode"]=="combined":
            need(sizes==[1,10,30],"Combined archive needs all three sizes exactly once in order")
        need("gradient" not in opt or opt["gradient"] in GRADIENTS, "Unknown gradient method")
    else:
        need(not any(k in opt for k in ("archiveMode","archiveTake","gradient")), "Unexpected archive parameters")
    return spec


def lane(opt):
    # An assigned slot gives adjacent workers disjoint slices until wraparound.
    # An opaque site token is useful when there is no central allocation.
    base = opt.get("slot")
    if base is None:
        base = int(sha(["station",opt["station"]])[:12],16) if "station" in opt else 0
    return base + opt["cycle"]*opt.get("stride",1)


def shuffled(values, opt, domain):
    return sorted(values, key=lambda x:sha(["rotation-v1",opt["seed"],domain,x]))


def draw(deck, count, turn):
    return [deck[(turn*count+i)%len(deck)] for i in range(count)]


def pca_order(opt):
    modes = shuffled(["distance","project","crossprod"],opt,"pca-modes")
    components = shuffled([0,1,2],opt,"pca-components")
    flip = int(sha(["pca-equalization",opt["seed"]])[-1],16)%2
    deck=[]
    for i in range(18):
        view = modes[i%3]+"-"+str(components[(i+i//3)%3])
        deck.append(view+("-eq" if (i+flip)%2 else ""))
    deck.append("3d")
    shift = int(sha(["pca-start",opt["seed"]])[:4],16)%len(deck)
    return deck[shift:]+deck[:shift]


def choose(group, choices, opt):
    need(opt["take"].get(group,1)<=len(choices), "Sample larger than "+group+" population")
    if opt["sampling"]=="full":
        return list(choices)
    if group in opt["picks"]:
        return names(opt["picks"][group],group,choices)
    n = opt["take"].get(group,DEFAULT[group])
    need(n<=len(choices), "Sample larger than "+group+" population")
    turn = lane(opt)
    if group=="clones" and n==1:
        # Probe both descriptors and the extended passes once. Coverage of
        # individual presets stays pending until an independent control.
        return ["clone-19"]
    if group=="ela" and n>=5:
        strata = {}
        for k,r in choices.items():
            strata.setdefault(r["stratum"],[]).append(k)
        allocations={k:1 for k in strata}
        for _ in range(n-len(strata)):
            k=max(strata,key=lambda s:len(strata[s])/allocations[s])
            allocations[k]+=1
        return [v for k,deck in strata.items()
                for v in draw(shuffled(deck,opt,k),allocations[k],turn)]
    order = pca_order(opt) if group=="pca" else shuffled(choices,opt,group)
    return draw(order,n,turn)


def scenario(group, label, size, config, operation, fixture, kind, params):
    native = fixture=="tutorial-ela"
    actual = 5284*3523/1e6 if native else size
    stem = "batch.archive" if kind=="archive" else group
    return dict(id=f"{stem}-{label}-"+("native" if native else f"{size}mp"),
                kind=kind, config=config, operation=operation, catalogOperation=operation,
                fixture=fixture, fixtureSource="lesson" if native else "synthetic",
                variant=label, tier="experiment", sizeMP=actual, params=params,
                gpu=group=="trufor", gpuOnly=group=="trufor", runnable=True,
                **({"native":[5284,3523],"inputHashes":[TUTORIAL[0]]} if native else {}))


def choices_for(group, size, index, opt):
    def row(config,variant="default"):
        return deepcopy(index[config,variant,size])
    def studio(key):
        config,fixture=STUDIO[key]
        return scenario(group,key,size,config,config,fixture,"studio",{"scenario":key})
    if group=="pca":
        choices={}
        for name in pca_order(opt):
            if name=="3d":
                choices[name]=studio("pca-3d")
            else:
                r=row("colors.pca",name.removesuffix("-eq"))
                if name.endswith("-eq"):
                    r["params"]["equalize"]=True
                    r.update(id=f"colors.pca-{name}-{size}mp",variant=name,tier="experiment")
                choices[name]=r
        return choices
    if group=="last-bit":
        return {"removed-1":row("ela.bitrate")}
    if group=="trufor":
        return dict.fromkeys(VIEWS)
    if group=="clones":
        return {key:row(key) for key in DENSE}
    if group=="transforms":
        return {key:dict(row("clone-19"),id=f"clone-19-{key}-1mp",variant=key,tier="experiment")
                for key in ("shift","mirror-x","rotate-90","scale-125")}
    if group=="workspace":
        return {key:studio(key) for key in ("resize","tutorial-ela","experimental")}
    if group=="gradient":
        return {method:row("detail.gradient","default" if method=="krawetz" else method)
                for method in GRADIENTS}
    if group=="archives":
        gradient=opt.get("gradient") or draw(shuffled(GRADIENTS,opt,"archive-gradient"),1,lane(opt))[0]
        variant=opt["archiveMode"]
        details=dict(scenario=variant,gradient=gradient)
        if "archiveTake" in opt:
            choices=draw(shuffled(ARCHIVE_TOOLS,opt,"archive-tools"),opt["archiveTake"],lane(opt))
            details["members"]=[v for v in ARCHIVE_TOOLS if v in choices]
        if variant=="combined":
            return {variant:scenario(group,variant,41,"batch.archive","batch.archive","color-chart",
                                     "archive",dict(details,sizes=[1,10,30]))}
        return {variant:scenario(group,variant,size,"batch.archive","batch.archive","color-chart",
                                 "archive",details)}
    if group=="residence":
        return {"aba":scenario(group,"aba",size,"colors.pca","colors.pca","color-chart","residence",
                               dict(scenario="aba",sizes=[1,10,1]))}
    if group=="ela":
        result={}
        for (config,key,s),r in index.items():
            if config!="ela.classic" or s!=size:
                continue
            method = key.removeprefix("codec-") if key.startswith("codec-") else key
            if key=="default":
                method="classic"
            stratum = ("codec" if key.startswith(("codec-","lossless")) else
                       "equalization" if "equalization" in r["params"] else "classic")
            result[method]=dict(deepcopy(r),stratum=stratum)
            if key=="default" or key.startswith("codec-"):
                name = method+"-linear"
                result[name]=dict(deepcopy(r),variant=name,stratum=stratum,
                    params=dict(r["params"],linear=True),id=f"ela.classic-{name}-{size}mp",tier="experiment")
        for key in ("energy","biomes"):
            result[key]=dict(row("ela."+key),stratum="related")
        for key in ("auto","synthesis"):
            result[key]=dict(scenario(group,key,size,"ela.classic","ela.classic","jpeg-edit","views",
                                      {"scenario":"ela-"+key}),stratum="workflow")
        return result
    raise AssertionError(group)

def experiments(spec, catalog):
    sel, opt = spec["select"], spec["rotation"]
    index = {(r["config"],r["variant"],r["sizeMP"]):r for r in catalog if r["kind"]=="analysis"}
    result=[]
    for group in sel["families"]:
        for size in ([41] if group=="archives" and opt.get("archiveMode")=="combined" else sel["sizes"]):
            choices=choices_for(group,size,index,opt)
            chosen=choose(group,choices,opt)
            need(chosen and len(set(chosen))==len(chosen) and set(chosen)<=set(choices), "Invalid experiment deck")
            if group=="trufor":
                # Render views from a single result object. Never infer the
                # presence of an optional field from the operation's name.
                name="-".join(chosen)
                rows=[(chosen,scenario(group,name,size,"m2.trufor-v3","m2.trufor-v3",
                      "jpeg-edit","views",dict(scenario="trufor",views=chosen)))]
            else:
                rows=[([label],choices[label]) for label in chosen]
                if group=="pca":
                    for label in chosen:
                        raw=label.removesuffix("-eq")
                        if raw in chosen and raw+"-eq" in chosen:
                            choices[label]["pcaPair"]=True
            for labels,r in rows:
                if r["kind"] in ("studio","views"):
                    need("auto" in spec["modes"],"Include auto to evaluate views and UI controls")
                r["experiment"]={"family":group, "members":labels, "population":len(choices),
                                 "deck":sha(sorted(choices)), "requestedMP":size}
                if group=="archives" and "members" in r["params"]:
                    r["experiment"].update(members=r["params"]["members"],population=len(ARCHIVE_TOOLS),
                                           deck=sha(sorted(ARCHIVE_TOOLS)))
                if "stratum" in r:
                    r["experiment"]["stratum"]=r.pop("stratum")
                result.append(r)
    need(len(result)==len({r["id"] for r in result}), "Two experiment names request the same case")
    return result


def selection(plan, jobs):
    """Report actual assigned views, also for a shard or a replay with fewer members."""
    opt = plan.profile.get("rotation")
    if not opt:
        return {}
    buckets={}
    for job in jobs:
        r=job.row
        info=r["experiment"]
        key=info["family"],info["requestedMP"]
        item=buckets.setdefault(key,dict(family=key[0],requestedMP=key[1],sizeMP=r["sizeMP"],
              population=info["population"],selection=[],tasks=0,deck=info["deck"]))
        if item["sizeMP"]!=r["sizeMP"]:
            item["sizeMP"]=None
        item["tasks"]+=1
        for member in info["members"]:
            if member not in item["selection"]:
                item["selection"].append(member)
        if r["kind"]=="archive":
            members=r["params"].get("members",list(ARCHIVE_TOOLS))
            item["gradient"]=r["params"]["gradient"] if "detail.gradient" in members else None
            how=r["params"]["scenario"]
            item.update(tools=members,scenario=how,calculations=len(members)*(3 if how=="combined" else 1),
                        exports=(0 if how=="isolated" else 1)+(len(members) if how in ("both","isolated") else 0))
    return dict(strategy=opt["sampling"], seed=opt["seed"], cycle=opt["cycle"], stride=opt.get("stride",1),
                position=lane(opt), stationBound="station" in opt, groups=list(buckets.values()),
                plannedMembers=sum(len(v["selection"]) for v in buckets.values()),
                plannedTasks=len(jobs), productOperationsExecuted=0)
