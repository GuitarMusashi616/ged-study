"""Build practice-test JSON from released NAEP items.

Usage:
  python3 tools/naep/build.py <raw-items-dir> dump <test-id>   # print readable text for review
  python3 tools/naep/build.py <raw-items-dir> build            # write content/practice/** and images
  python3 tools/naep/build.py <raw-items-dir> written          # write content/written/** from tools/naep/written.json

<raw-items-dir> holds one JSON per item as written by fetch_items.py:
  {"key": "CIV12", "meta": {...grid row...}, "item": {"itemHTML": ...}, "guide": "<score guide html>"}

NAEP Questions Tool copyright policy: material is in the public domain (excluding any
third-party copyrighted material it may contain); an acknowledgment of the source is requested.
Only passages that are themselves public domain or NAEP-authored are selected.
"""

import hashlib
import html
import json
import os
import re
import sys
import urllib.request
from html.parser import HTMLParser

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ASSET_DIR = os.path.join(ROOT, "public", "assets", "naep")
ASSET_URL = "/assets/naep/"
SUBJECT_NAMES = {"CIV": "Civics", "ECN": "Economics", "GEO": "Geography", "HIS": "U.S. History",
                 "MAT": "Mathematics", "RED": "Reading", "SCI": "Science"}

ALLOWED = {
    "div", "span", "p", "br", "b", "strong", "i", "em", "u", "sup", "sub", "table", "thead", "tbody",
    "tr", "td", "th", "caption", "ul", "ol", "li", "img", "blockquote", "pre", "h3", "h4",
    "math", "mrow", "mi", "mn", "mo", "mfrac", "msup", "msub", "msqrt", "mroot", "mtext", "mspace",
    "mtable", "mtr", "mtd", "mstyle", "mfenced", "munder", "mover", "munderover", "msubsup", "menclose", "mpadded",
}
ALLOWED_ATTR = {"img": {"src", "alt", "width", "height"}, "td": {"colspan", "rowspan"}, "th": {"colspan", "rowspan"},
                "mo": {"stretchy", "form"}, "mfrac": {"linethickness"}, "mstyle": {"displaystyle"}, "menclose": {"notation"},
                "math": {"display"}}
VOID = {"br", "img", "mspace"}
CLASS_MAP = {"stressed_text_1": "em", "stressed_text_2": "strong"}


class Cleaner(HTMLParser):
    """Allow-list sanitizer that keeps structure, drops scripts/links/handlers, rewrites images."""

    def __init__(self, image_cb):
        super().__init__(convert_charrefs=True)
        self.out, self.stack, self.image_cb = [], [], image_cb
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("script", "style"):
            self.skip += 1
            return
        if self.skip:
            return
        if tag == "hr" and "responseline" in (a.get("class") or ""):
            return
        if tag not in ALLOWED:
            self.stack.append(None)
            return
        keep = []
        for k in ALLOWED_ATTR.get(tag, ()):  # deterministic order
            if k in a and a[k] is not None:
                v = a[k]
                if tag == "img" and k == "src":
                    v = self.image_cb(v)
                    if not v:
                        continue
                keep.append(f'{k}="{html.escape(v.replace(chr(13), ""), quote=True)}"')
        cls = (a.get("class") or "").split()
        css = [c for c in cls if c in ("paragraph", "stimulus", "stimlabel", "stimleadin", "blockq", "prose1", "poem", "stdaln_img", "inln_img")]
        if css:
            keep.append('class="' + " ".join("naep-" + c for c in css) + '"')
        if tag == "span":
            for c in cls:
                if c in CLASS_MAP:
                    tag = CLASS_MAP[c]
        self.out.append(f"<{tag}{(' ' + ' '.join(keep)) if keep else ''}>")
        if tag not in VOID:
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
            return
        if self.skip or tag in VOID or tag == "hr":
            return
        if self.stack:
            t = self.stack.pop()
            if t:
                self.out.append(f"</{t}>")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(html.escape(data, quote=False))

    def result(self):
        while self.stack:
            t = self.stack.pop()
            if t:
                self.out.append(f"</{t}>")
        s = "".join(self.out)
        s = re.sub(r"<div[^>]*>\s*</div>", "", s)
        s = re.sub(r"<span>\s*</span>", "", s)
        return s.strip()


def fetch_image(url):
    if not url.startswith("https://www.nationsreportcard.gov/"):
        return None
    os.makedirs(ASSET_DIR, exist_ok=True)
    name = hashlib.sha1(url.lower().encode()).hexdigest()[:16]
    for ext in (".png", ".gif", ".jpg", ".svg"):
        if os.path.exists(os.path.join(ASSET_DIR, name + ext)):
            return ASSET_URL + name + ext
    req = urllib.request.Request(url, headers={"user-agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
        ctype = r.headers.get("content-type", "")
    ext = ".png" if data[:4] == b"\x89PNG" else ".gif" if data[:3] == b"GIF" else ".jpg" if data[:2] == b"\xff\xd8" else ".svg" if b"<svg" in data[:300] else None
    if not ext:
        raise RuntimeError(f"unexpected image type {ctype} for {url}")
    with open(os.path.join(ASSET_DIR, name + ext), "wb") as f:
        f.write(data)
    return ASSET_URL + name + ext


def clean(fragment, images=True):
    c = Cleaner(fetch_image if images else (lambda u: u))
    c.feed(fragment)
    c.close()
    return c.result()


def text(fragment):
    fragment = re.sub(r'<img[^>]*alt="([^"]*)"[^>]*>', lambda m: "\n[IMAGE: " + html.unescape(m.group(1)) + "]\n", fragment)
    fragment = re.sub(r"<math.*?</math>", lambda m: "[MATH: " + re.sub(r"<[^>]+>", " ", m.group(0)) + "]", fragment, flags=re.S)
    fragment = re.sub(r"<(div|p|br|li|tr)[^>]*>", "\n", fragment)
    fragment = re.sub(r"<[^>]+>", "", fragment)
    return re.sub(r"\n\s*\n+", "\n", re.sub(r"[ \t]+", " ", html.unescape(fragment))).strip()


def split_item(item_html):
    """Return (body_html, [choice_html...]) for a multiple-choice item."""
    m = re.search(r'<div class="distractors">(.*)</div>\s*</div>\s*$', item_html, re.S)
    if not m:
        return item_html, []
    body = item_html[: m.start()] + "</div></div>"
    parts = re.split(r"<div[^>]*>\s*[A-E]\.\s*", m.group(1))
    choices = [re.sub(r"</div>\s*$", "", p.strip()) for p in parts[1:]]
    # NAEP appends a survey prompt about calculator use after the last choice
    choices = [re.split(r"<div[^>]*>\s*Did you use the calculator", c)[0].strip() for c in choices]
    choices = [re.sub(r"(</div>\s*)+$", "", c) for c in choices]
    return body, choices


def alt_choices(item_html):
    """Screenshot-style items keep their whole text in the image alt; pull A-D choices from it."""
    m = re.search(r'alt="([^"]*)"', item_html)
    if not m:
        return []
    alt = html.unescape(m.group(1)).replace("\r", "")
    found = re.findall(r"(?m)^\s*([A-E])\.\s*(.+?)\s*$", alt)
    letters = [l for l, _ in found]
    if letters[: len(letters)] == list("ABCDE"[: len(letters)]) and len(found) >= 3:
        return [html.escape(t) for _, t in found]
    return []


def answer_letter(guide):
    m = re.search(r"correct answer is:\s*<div[^>]*>\s*([A-E])\.", guide or "")
    return m.group(1) if m else None


def load(raw, item_id):
    with open(os.path.join(raw, f"{item_id}.json")) as f:
        return json.load(f)


def source_of(d):
    m = d["meta"]
    subj = SUBJECT_NAMES.get(d["key"].rstrip("0123456789"), d["key"])
    return {
        "label": f"NAEP {m['year']} {subj}, Grade {m['grade']} · {m['questionID']}",
        "naepId": m["naepId"],
        "url": "https://www.nationsreportcard.gov/nqt/searchquestions",
        "acknowledgment": f"SOURCE: U.S. Department of Education, Institute of Education Sciences, National Center for Education Statistics, National Assessment of Educational Progress (NAEP), {m['year']} {subj} Assessment.",
    }


def split_stimulus(body):
    """Pull the shared reading passage / stimulus <div class="stimulus"> out of an item body."""
    m = re.search(r'<div class="stimulus">', body)
    if not m:
        return None, body
    depth = 0
    for t in re.finditer(r"<(/?)div\b[^>]*>", body[m.start():]):
        depth += -1 if t.group(1) else 1
        if depth == 0:
            end = m.start() + t.end()
            return body[m.start():end], body[: m.start()] + body[end:]
    return None, body


def passage_override(name):
    with open(os.path.join(ROOT, "tools", "naep", "passages", name)) as f:
        return f.read()


def build_question(raw, item_id, topic, notes, passages):
    d = load(raw, item_id)
    h = d["item"]["itemHTML"]
    body, choices = split_item(h)
    stim, body = split_stimulus(body)
    if stim and re.search(r'class="stimlabel">\s*(Additional Material|Video)\s*<', stim):
        stim = None  # on-screen tools (ruler/protractor) or a video player, not a passage
    screenshot = False
    n = notes.get(item_id) or {}
    if not choices:
        choices = [html.escape(c) for c in n.get("choices", [])] or alt_choices(h)
        screenshot = bool(choices)
    if not choices:
        raise RuntimeError(f"{item_id}: could not find answer choices")
    letter = answer_letter(d["guide"])
    if not letter:
        raise RuntimeError(f"{item_id}: no answer key")
    ans = "ABCDE".index(letter)
    if ans >= len(choices):
        raise RuntimeError(f"{item_id}: key {letter} out of range")
    qhtml = clean(body)
    if n.get("alt"):
        qhtml = qhtml.replace('alt="No Alt Text"', 'alt="' + html.escape(n["alt"], quote=True) + '"')
    for old, new in n.get("replace", []):
        if old not in qhtml:
            raise RuntimeError(f"{item_id}: replace text not found: {old!r}")
        qhtml = qhtml.replace(old, new)
    pid = None
    if n.get("passage"):
        stim = passage_override(n["passage"])
    if stim:
        phtml = re.sub(r'<div class="naep-paragraph">\s*Page \d+\s*</div>', "", clean(stim))
        pid = "p-" + hashlib.sha1(phtml.encode()).hexdigest()[:10]
        passages[pid] = phtml
    q = {
        "id": f"naep-{item_id}",
        "type": "choice",
        "topic": topic,
        "skill": d["meta"]["description"],
        "difficulty": d["meta"]["difficulty"],
        "html": qhtml,
        "choices": [clean(c) if not screenshot else c for c in choices],
        "answer": ans,
        "explanation": n.get("why", ""),
        "source": source_of(d),
    }
    if pid:
        q["passage"] = pid
    if n.get("credit"):
        q["source"]["extraCredit"] = n["credit"]
    if screenshot:
        q["screenshot"] = True
    if n.get("wrong"):
        q["wrong"] = n["wrong"]
    if "Calculator: Yes" in d["item"].get("titleLine2", "") or "calculator available" in d["meta"]["description"].lower():
        q["calculator"] = True
    return q


GED_ESSAY_TRAITS = [
    {"trait": 1, "name": "Creation of Arguments and Use of Evidence",
     "levels": ["0: Little or no argument; minimal or irrelevant evidence; no analysis of the sources' arguments.",
                "1: An argument with some connection to the prompt; some evidence from the passages, partly relevant; partial or simplistic evaluation of the arguments.",
                "2: A clear, text-based argument that answers the prompt; specific, relevant evidence from both passages; analysis of the strength of each argument (e.g., quality of evidence, unsupported claims, faulty reasoning)."]},
    {"trait": 2, "name": "Development of Ideas and Organizational Structure",
     "levels": ["0: Undeveloped or unclear ideas; little or no organization.",
                "1: Some development, uneven organization; limited transitions; inconsistent sense of audience and purpose.",
                "2: Well-developed ideas with logical progression; clear introduction, body and conclusion; effective transitions; appropriate formal style."]},
    {"trait": 3, "name": "Clarity and Command of Standard English",
     "levels": ["0: Frequent errors in grammar, usage, mechanics and sentence structure that make the response hard to understand.",
                "1: Inconsistent control; some awkward sentences and errors, but understandable.",
                "2: Generally correct grammar, usage, capitalization, punctuation and spelling; varied, clear sentence structure; errors don't interfere with meaning."]},
]


def build_written(raw):
    spec = json.load(open(os.path.join(ROOT, "tools", "naep", "written.json")))
    for st in spec["sets"]:
        passages, qs = {}, []
        for w in st["questions"]:
            d = load(raw, w["naep"])
            stim, body = split_stimulus(d["item"]["itemHTML"])
            if w.get("prompt"):
                prompt = w["prompt"]
            else:
                prompt = clean(body)
                prompt = re.sub(r"<div[^>]*>\s*Did you use the calculator.*?</div>", "", prompt, flags=re.S)
                prompt = re.sub(r"<div[^>]*>\s*(\d\)|Equipment:|Procedure:)\s*</div>", "", prompt)
            pid = None
            override = (w.get("passage") or (d["meta"]["blockID"] == "12R5" and "frost-death-of-the-hired-man.html"))
            if override:
                stim = passage_override(override)
            if stim and not re.search(r'class="stimlabel">\s*(Additional Material|Video)\s*<', stim):
                phtml = re.sub(r'<div class="naep-paragraph">\s*Page \d+\s*</div>', "", clean(stim))
                pid = "p-" + hashlib.sha1(phtml.encode()).hexdigest()[:10]
                passages[pid] = phtml
            rub = w["rubric"]
            q = {
                "id": f"naep-{w['naep']}",
                "type": "written",
                "topic": w["topic"],
                "skill": d["meta"]["description"],
                "html": prompt,
                "maxScore": len(rub) - 1,
                "rubric": [{"points": len(rub) - 1 - k, "label": lab, "description": desc} for k, (lab, desc) in enumerate(rub)],
                "keyPoints": w["keyPoints"],
                "modelAnswer": w["modelAnswer"],
                "source": source_of(d),
            }
            if pid:
                q["passage"] = pid
            qs.append(q)
        for e in st.get("essays", []):
            pid = "p-" + e["id"]
            passages[pid] = "".join(
                f'<section class="essay-source"><h4>{html.escape(p["title"])}</h4><p class="byline">{html.escape(p["byline"])}</p>{p["html"]}</section>'
                for p in e["passages"])
            qs.append({
                "id": e["id"],
                "type": "essay",
                "topic": e["topic"],
                "title": e["title"],
                "html": e["prompt"],
                "passage": pid,
                "timeMinutes": e["timeMinutes"],
                "maxScore": 6,
                "traits": GED_ESSAY_TRAITS,
                "keyPoints": e["keyPoints"],
                "modelAnswer": e["modelAnswer"],
                "source": {"label": "Original GED-style practice prompt written for this app. Passages and figures are illustrative, not real data."},
            })
        out = {
            "id": f"written-{st['subject']}",
            "kind": "written",
            "subject": st["subject"],
            "title": st["title"],
            "description": st["description"],
            "provenance": "Prompts and scoring levels adapted from released NAEP constructed-response items (public domain); model answers written for this study app.",
            "passages": passages,
            "questions": qs,
        }
        dst = os.path.join(ROOT, "content", "written", st["subject"])
        os.makedirs(dst, exist_ok=True)
        with open(os.path.join(dst, out["id"] + ".json"), "w") as f:
            json.dump(out, f, indent=1, ensure_ascii=False)
        print(out["id"], len(qs))


def main():
    raw, cmd = sys.argv[1], sys.argv[2]
    sel = json.load(open(os.path.join(ROOT, "tools", "naep", "selection.json")))
    notes = {}
    notes_dir = os.path.join(ROOT, "tools", "naep", "explanations")
    for name in sorted(os.listdir(notes_dir)):
        if name.endswith(".json"):
            with open(os.path.join(notes_dir, name)) as f:
                for k, v in json.load(f).items():
                    if k in notes:
                        raise SystemExit(f"duplicate explanation for {k} in {name}")
                    notes[k] = v
    if cmd == "dump":
        want = sys.argv[3]
        for t in sel["tests"]:
            if t["id"] != want:
                continue
            for topic, ids in t["groups"].items():
                for i in ids:
                    d = load(raw, i)
                    print(f"\n######## {i} [{topic}] {d['meta']['description']} | key={answer_letter(d['guide'])}")
                    print(text(d["item"]["itemHTML"]))
        return
    if cmd == "build":
        missing = []
        for t in sel["tests"]:
            qs, passages = [], {}
            for topic, ids in t["groups"].items():
                for i in ids:
                    q = build_question(raw, i, topic, notes, passages)
                    if not q["explanation"]:
                        missing.append(i)
                    qs.append(q)
            out = {
                "id": t["id"],
                "kind": "practice",
                "subject": t["subject"],
                "title": t["title"],
                "description": "Real questions released from the National Assessment of Educational Progress (NAEP), chosen to match the GED content blueprint. Answer keys are the official NAEP keys.",
                "timeMinutes": t["timeMinutes"],
                "provenance": "Released NAEP items (public domain). Explanations written for this study app.",
                "passages": passages,
                "questions": qs,
            }
            d = os.path.join(ROOT, "content", "practice", t["subject"])
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, t["id"] + ".json"), "w") as f:
                json.dump(out, f, indent=1, ensure_ascii=False)
            print(t["id"], len(qs))
        if missing:
            print("MISSING EXPLANATIONS:", " ".join(missing))
        return
    if cmd == "written":
        build_written(raw)
        return
    raise SystemExit("unknown command")


if __name__ == "__main__":
    main()
