import json,urllib.request,sys,os,glob,time
from concurrent.futures import ThreadPoolExecutor
B="https://www.nationsreportcard.gov/nqt/api/queryresults/"; S=sys.argv[1]
def get(u):
    for k in range(3):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={"user-agent":"Mozilla/5.0"}),timeout=60))
        except json.JSONDecodeError: return None
        except Exception as e: time.sleep(1+k)
    return None
def gett(u):
    for k in range(3):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers={"user-agent":"Mozilla/5.0"}),timeout=60).read().decode()
        except Exception as e: time.sleep(1+k)
    return ""
def one(a):
    key,it=a; i=it["itemTableID"]; p=f"{S}/items/{i}.json"
    if os.path.exists(p): return
    d=get(B+"GetItem?tableID="+i); g=gett(B+"GetItemScoreGuide?tableID="+i)
    json.dump({"key":key,"meta":it,"item":d,"guide":g},open(p,"w"))
todo=[]
for f in sorted(glob.glob(S+"/naep/*.json")):
    key=os.path.basename(f)[:-5]
    for it in json.load(open(f))["gridItemsList"]:
        if it["type"] not in("MC","SCR","ECR"): continue
        if key=="MAT8" and (it["yearAsInt"]<2003 or it["type"]!="MC"): continue
        todo.append((key,it))
print(len(todo))
with ThreadPoolExecutor(5) as ex: list(ex.map(one,todo))
print(len(os.listdir(S+"/items")))
