import json,urllib.request,sys,os
B="https://www.nationsreportcard.gov/nqt/api"; S=sys.argv[1]
def call(p,body=None):
    r=urllib.request.Request(B+p,data=json.dumps(body).encode() if body is not None else None,headers={"content-type":"application/json","user-agent":"Mozilla/5.0"})
    return json.load(urllib.request.urlopen(r,timeout=60))
for sub,gr in [("CIV","12"),("CIV","8"),("ECN","12"),("GEO","12"),("HIS","12"),("HIS","8"),("GEO","8"),("MAT","12"),("MAT","8"),("RED","12"),("SCI","12"),("SCI","8")]:
    g=call("/querypanel/subjectgradeinfo",{"SubjectCode":sub,"GradeStr":gr,"SystemID":"1"})
    sg=[x for x in g["subjectGradeInfo"] if x["isSelected"]]
    for y in g["yearsInfo"]: y["isSelected"]=True
    body={"SubjectCode":sub,"GradeStr":gr,"SystemID":"1","SubjectGradeInfo":sg,"YearsInfo":g["yearsInfo"],"LimitToOnlineItems":False,"ContentClassifications":g["contentClassifications"],"ItemTypes":g["itemTypes"],"DifficultyInfo":g["difficultyInfo"],"BookmarkedTab":0}
    try:
        t=call("/queryresults/getTabular",body); json.dump(t,open(f"{S}/{sub}{gr}.json","w")); 
        print(sub,gr,t.get("itemCount"),list(t.keys()),str(g["itemTypes"])[:300] if sub=="CIV" else "", len(json.dumps(t)))
    except Exception as e: print(sub,gr,"ERR",e, getattr(e,'read',lambda:b'')()[:300])
