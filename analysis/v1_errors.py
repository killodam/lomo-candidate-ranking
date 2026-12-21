"""Error analysis of v1 (RQ3).

Usage:
    .venv/bin/python analysis/v1_errors.py

Errors of v1 for every vacancy, on the LLM labels:
- false positive: a profile in the v1 top-5 with label 0 or 1;
- missed strong profile: label 3 and v1 rank below 20 (rank > 20).

Causes. A cause explains an error if removing the cause removes the error;
the lexical trap is the generation type of the profile:
- lexical trap (false positives only): the generator made the profile as a
  lexical trap (data/profiles_meta.jsonl, type lexical_trap): many words in
  common with a vacancy, but no key competence;
- tokenizer: in v1-fixtok the false positive leaves the top-5, or the missed
  profile gets into the top-20;
- dictionaries, expansion: the same check with v1-nosyn, v1-noimpl or
  v1-nodict (any of them): a dictionary pulls the wrong profiles up;
- dictionaries, gap (missed only): the profile was generated with paraphrased
  skills for this vacancy, and for at least one of them the paraphrase shares
  no v1 token with the skill name: no dictionary entry connects them;
- no IDF: in the counterfactual "v1 with IDF" (analysis/v1_diagnostics.js) the
  false positive leaves the top-5, or the missed profile gets into the top-20.
An error can have several causes or none of them.

Inputs: as analysis/rq3_tokenizer.py, plus annotation/pool.csv for the
pair_id values. Output: results/v1_errors.md. Every number in it comes from
this script; the examples are chosen by the rules in pick().
"""

import evaluate as E
from evaluate import ROOT, fmt, intent, read_csv, table
from rq3_tokenizer import NAMES, diagnostics, load_variants

TOP = 5
MISSED_RANK = 20
COMMON_DF = 0.25  # a token is common if at least this share of the 360 profiles has it
ABLATIONS = ("v1-nosyn", "v1-noimpl", "v1-nodict")
IDF = "v1 with IDF"
V05 = [("v05", "p090"), ("v05", "p033")]
OUT = ROOT / "results" / "v1_errors.md"

CAUSES = [  # key, name, how it is checked
    ("trap", "Lexical trap", "the profile was generated as a lexical trap (false positives only)"),
    ("tokenizer", "Tokenizer", f"v1-fixtok moves the false positive out of the top-{TOP} / the missed profile into the top-{MISSED_RANK}"),
    ("dict_expansion", "Dictionaries: expansion",
     f"v1-nosyn, v1-noimpl or v1-nodict moves the false positive out of the top-{TOP} / the missed profile into the top-{MISSED_RANK}"),
    ("dict_gap", "Dictionaries: gap",
     "the missed profile names a required skill in other words, and the paraphrase shares no v1 token with the skill name (missed only)"),
    ("idf", "No IDF", f"\"v1 with IDF\" moves the false positive out of the top-{TOP} / the missed profile into the top-{MISSED_RANK}"),
]
CAUSE_NAME = {k: n for k, n, _ in CAUSES}


def tok(t):
    """A token in backticks, with the English gloss of a Russian token."""
    g = E.gloss(t)
    return f"`{t}`" + g[len(t):]


def term(t):
    """A skill name from the data, with the English gloss if it is Russian."""
    return f"«{t}»" + E.gloss(t)[len(t):] if E.CYRILLIC.search(t) else f"«{t}»"


def quote(t):
    """A quote from the data (vacancy title, profile text), kept as it is, as in results/examples.md."""
    return f"«{t}»"


def pct(x):
    return f"{round(100 * x)}%"


def shared_line(expl, n=5):
    parts = []
    for t in expl["tokens"][:n]:
        flags = [f"in {pct(t['df'])} of profiles"]
        if t["implied"]:
            flags.append("implied")
        if t["synonym"]:
            flags.append("from SYNONYMS")
        parts.append(f"{tok(t['token'])} {pct(t['share'])} ({', '.join(flags)})")
    return ", ".join(parts) if parts else "no shared tokens"


def main():
    vacancies, grade, why, runs, meta, _other = load_variants()
    vids = [v["id"] for v in vacancies]
    title = {v["id"]: v["title"] for v in vacancies}
    pair_id = {(r["vacancy_id"], r["profile_id"]): r["pair_id"] for r in read_csv(ROOT / "annotation/pool.csv")}

    fp = [(v, p) for v in vids for p in runs["v1"][v][:TOP] if grade[v].get(p, 0) <= 1]
    missed = [(v, p) for v in vids for i, p in enumerate(runs["v1"][v]) if grade[v].get(p) == 3 and i + 1 > MISSED_RANK]

    para_texts = sorted({x for v, p in missed if meta[p]["target_vacancy"] == v and meta[p].get("paraphrased")
                         for skill, para in meta[p]["paraphrased"].items() for x in (skill, para["text"])})
    top_pairs = [(v, q) for v in vids for m in ("v1", "v1-fixtok") for q in runs[m][v][:TOP]]
    pairs = list(dict.fromkeys(fp + missed + V05 + top_pairs))
    diag = diagnostics(pairs, para_texts)
    D = {(d["vacancy_id"], d["profile_id"]): d for d in diag["pairs"]}
    TOK = {t["text"]: t for t in diag["texts"]}

    rk = {m: {v: {p: i + 1 for i, p in enumerate(runs[m][v])} for v in vids} for m in NAMES}
    rk[IDF] = {v: {p: i + 1 for i, p in enumerate(diag["idf_rankings"][v])} for v in vids}

    def gap(v, p, engine="v1"):
        """Paraphrased skills of the profile whose paraphrase shares no token with the skill name."""
        m = meta[p]
        if m["target_vacancy"] != v or not m.get("paraphrased"):
            return [], 0
        out = [(s, x) for s, x in m["paraphrased"].items() if not set(TOK[s][engine]) & set(TOK[x["text"]][engine])]
        return out, len(m["paraphrased"])

    def causes(v, p):
        c = []
        if (v, p) in fp_set:
            if meta[p]["type"] == "lexical_trap":
                c.append("trap")
            if rk["v1-fixtok"][v][p] > TOP:
                c.append("tokenizer")
            if any(rk[m][v][p] > TOP for m in ABLATIONS):
                c.append("dict_expansion")
            if rk[IDF][v][p] > TOP:
                c.append("idf")
        else:
            if rk["v1-fixtok"][v][p] <= MISSED_RANK:
                c.append("tokenizer")
            if any(rk[m][v][p] <= MISSED_RANK for m in ABLATIONS):
                c.append("dict_expansion")
            if gap(v, p)[0]:
                c.append("dict_gap")
            if rk[IDF][v][p] <= MISSED_RANK:
                c.append("idf")
        return c

    fp_set = set(fp)
    C = {e: causes(*e) for e in fp + missed}

    def type_text(v, p):
        return intent(meta[p], v)

    def overtaken(v, p, model):
        """Profiles that change sides with p: for a false positive, the profiles that move above it; for a missed
        profile, the profiles that move below it."""
        if (v, p) in fp_set:
            out = [q for q in runs["v1"][v] if rk["v1"][v][q] > rk["v1"][v][p] and rk[model][v][q] < rk[model][v][p]]
            verb = "move above it"
        else:
            out = [q for q in runs["v1"][v] if rk["v1"][v][q] < rk["v1"][v][p] and rk[model][v][q] > rk[model][v][p]]
            verb = "move below it"
        out.sort(key=lambda q: rk[model][v][q])
        shown = ", ".join(f"{q} (label {grade[v].get(q, 'none')})" for q in out[:3])
        return f"In {model}, {len(out)} profiles {verb}" + (f", for example {shown}" if out else "") + "."

    def shared_changed(v, p):
        return {t["token"] for t in D[(v, p)]["v1"]["tokens"]} != {t["token"] for t in D[(v, p)]["fixtok"]["tokens"]}

    def ranks_text(v, p, models):
        return ", ".join(f"{m} {rk[m][v][p]}" for m in models)

    # ------------------------------------------------------------ report
    md = ["# Error analysis of v1", "",
          f"Generated by `analysis/v1_errors.py`. No number was edited by hand. Labels: LLM labels 0–3 "
          "(`annotation/llm_labels.csv`). The variants of v1 and their metrics: `results/rq3_tokenizer.md`.", "",
          f"- **False positive:** a profile in the v1 top-{TOP} with label 0 or 1. There are {len(fp)} "
          f"in {len({v for v, _ in fp})} vacancies (of {TOP * len(vids)} top-{TOP} places).",
          f"- **Missed strong profile:** label 3 and v1 rank below {MISSED_RANK}. There are {len(missed)} in "
          f"{len({v for v, _ in missed})} vacancies (of {sum(g == 3 for v in vids for g in grade[v].values())} profiles with label 3).",
          "- A pair is shown as `pair_id` from `annotation/pool.csv`, then the rank in v1 and the label. The profile type is "
          "the intent of the generator (`data/profiles_meta.jsonl`); \"strong for v04\" means that the profile was "
          "generated for another vacancy.", "",
          "## Causes", "",
          "A cause explains an error if removing the cause removes the error. Each check changes one thing in v1 and "
          "looks at the new rank:", "",
          f"- **v1-fixtok**: the fixed tokenizer; **v1-nosyn**, **v1-noimpl**, **v1-nodict**: v1 without the SYNONYMS "
          "dictionary, without the IMPLIED dictionary, without both (`results/rq3_tokenizer.md`).",
          "- **v1 with IDF**: a check made only for this analysis (`analysis/v1_diagnostics.js`). Every token weight in both "
          "vectors is multiplied by idf = ln((1 + 360) / (1 + df)) + 1, where df is the number of profiles that have the "
          "token. Rare words then weigh more than common ones. The rest of the score is the v1 formula. The script "
          "checks that the same code without IDF gives exactly the score of the engine.", "",
          "The new rank depends on the whole ranking: a check can remove an error by changing the score of the profile "
          "itself or by moving other profiles above or below it. The examples show which of the two happens. One error "
          "can have several causes, so the counts do not add up.", ""]
    rows = []
    for key, name, how in CAUSES:
        n_fp = sum(key in C[e] for e in fp)
        n_m = sum(key in C[e] for e in missed)
        rows.append([f"**{name}**", how, f"{n_fp} of {len(fp)}" if key != "dict_gap" else "—",
                     f"{n_m} of {len(missed)}" if key != "trap" else "—"])
    any_dict_fp = sum(bool({"dict_expansion", "dict_gap"} & set(C[e])) for e in fp)
    any_dict_m = sum(bool({"dict_expansion", "dict_gap"} & set(C[e])) for e in missed)
    rows.insert(4, ["Dictionaries, any of the two", "", f"{any_dict_fp} of {len(fp)}", f"{any_dict_m} of {len(missed)}"])
    rows.append(["None of these", "no check explains the error", f"{sum(not C[e] for e in fp)} of {len(fp)}",
                 f"{sum(not C[e] for e in missed)} of {len(missed)}"])
    md += [table(["Cause", "How it is checked", "False positives", "Missed strong"], rows), ""]

    trap_above = sum(1 for v, p in missed
                     if any(meta[q]["type"] == "lexical_trap" and meta[q]["target_vacancy"] == v and rk["v1"][v][q] < rk["v1"][v][p]
                            for q in runs["v1"][v]))
    para_missed = sum(meta[p]["type"] == "paraphrase" and meta[p]["target_vacancy"] == v for v, p in missed)
    fp_types = {}
    for v, p in fp:
        t = type_text(v, p)
        t = t if " for " not in t else t.split(" for ")[0] + " for another vacancy"
        fp_types[t] = fp_types.get(t, 0) + 1
    md += [f"- Of the {len(missed)} missed profiles, {para_missed} were generated as paraphrase profiles for this vacancy. "
           f"In {trap_above} of the {len(missed)} cases the lexical trap of the same vacancy is above the missed profile in v1.",
           "- Types of the false positives: " + ", ".join(f"{t} {n}" for t, n in sorted(fp_types.items(), key=lambda x: -x[1])) + ".",
           f"- False positives explained by a lexical trap or a dictionary (or both): "
           f"{sum(bool({'trap', 'dict_expansion'} & set(C[e])) for e in fp)} of {len(fp)}. Missed profiles explained by a "
           f"dictionary gap: {sum('dict_gap' in C[e] for e in missed)} of {len(missed)}.", ""]

    # --- what the fixed tokenizer changes in the errors
    fixed_fp = [e for e in fp if rk["v1-fixtok"][e[0]][e[1]] > TOP]
    fixed_m = [e for e in missed if rk["v1-fixtok"][e[0]][e[1]] <= MISSED_RANK]
    new_fp = [(v, p) for v in vids for p in runs["v1-fixtok"][v][:TOP] if p in grade[v] and grade[v][p] <= 1 and (v, p) not in fp_set]
    unlabeled = [(v, p) for v in vids for p in runs["v1-fixtok"][v][:TOP] if p not in grade[v]]
    new_m = [(v, p) for v in vids for p, g in grade[v].items() if g == 3 and rk["v1-fixtok"][v][p] > MISSED_RANK >= rk["v1"][v][p]]
    pl = lambda es: ", ".join(f"{pair_id[e]} ({e[0]})" if e in pair_id else f"{e[0]}/{e[1]}" for e in es) or "none"
    md += ["## What v1-fixtok changes in these errors", "",
           f"- False positives that leave the top-{TOP}: {len(fixed_fp)} of {len(fp)}: {pl(fixed_fp)}.",
           f"- Missed profiles that get into the top-{MISSED_RANK}: {len(fixed_m)} of {len(missed)}: {pl(fixed_m)}.",
           f"- New false positives in the v1-fixtok top-{TOP}: {len(new_fp)}: {pl(new_fp)}. Profiles without a label in the "
           f"v1-fixtok top-{TOP}: {len(unlabeled)} ({', '.join(f'{v}/{p}' for v, p in unlabeled) or 'none'}); they are not judged.",
           f"- Profiles with label 3 that fall below rank {MISSED_RANK} in v1-fixtok but not in v1: {len(new_m)}: {pl(new_m)}.", ""]

    # --- examples
    def pick(key):
        """Up to 3 examples: the false positives and missed profiles with the largest effect of the check."""
        fps = [e for e in fp if key in C[e] and e not in V05]
        ms = [e for e in missed if key in C[e] and e not in V05]
        if key == "trap":
            fps.sort(key=lambda e: (rk["v1"][e[0]][e[1]], pair_id[e]))
        elif key == "dict_gap":
            ms.sort(key=lambda e: (-rk["v1"][e[0]][e[1]], pair_id[e]))
        else:
            model = {"tokenizer": lambda v, p: rk["v1-fixtok"][v][p], "idf": lambda v, p: rk[IDF][v][p],
                     "dict_expansion": None}[key]
            if key == "dict_expansion":
                fps.sort(key=lambda e: (-(max(rk[m][e[0]][e[1]] for m in ABLATIONS) - rk["v1"][e[0]][e[1]]), pair_id[e]))
                ms.sort(key=lambda e: (-(rk["v1"][e[0]][e[1]] - min(rk[m][e[0]][e[1]] for m in ABLATIONS)), pair_id[e]))
            elif key == "tokenizer":  # first the pairs whose own shared tokens change
                fps.sort(key=lambda e: (not shared_changed(*e), -(model(*e) - rk["v1"][e[0]][e[1]]), pair_id[e]))
                ms.sort(key=lambda e: (not shared_changed(*e), -(rk["v1"][e[0]][e[1]] - model(*e)), pair_id[e]))
            else:
                fps.sort(key=lambda e: (-(model(*e) - rk["v1"][e[0]][e[1]]), pair_id[e]))
                ms.sort(key=lambda e: (-(rk["v1"][e[0]][e[1]] - model(*e)), pair_id[e]))
        a, b = fps[:2], ms[:1]
        if len(a) < 2:
            b = ms[:3 - len(a)]
        if len(b) < 1:
            a = fps[:3]
        return a + b

    def head(v, p):
        kind = "false positive" if (v, p) in fp_set else "missed"
        return (f"**{pair_id[(v, p)]}** ({kind}): {v} {quote(title[v])} × {p} ({type_text(v, p)}), LLM label {grade[v][p]} "
                f"«{why[v][p]}». v1 rank {rk['v1'][v][p]}.")

    def detail(key, v, p):
        d1, df_ = D[(v, p)]["v1"], D[(v, p)]["fixtok"]
        lines = [f"  Shared tokens in v1 (part of the cosine): {shared_line(d1)}."]
        if key == "trap":
            m = meta[p]
            lines.append(f"  The generator left out: {', '.join(term(x) for x in m.get('lacks') or [])}; "
                         f"words in common with the vacancy by design: {', '.join(term(x) for x in m.get('shared_with_vacancy') or [])}. "
                         f"Rank in v1-fixtok {rk['v1-fixtok'][v][p]}, in v1 with IDF {rk[IDF][v][p]}.")
        elif key == "tokenizer":
            s1 = {t["token"] for t in d1["tokens"]}
            s2 = {t["token"] for t in df_["tokens"]}
            new = [t["token"] for t in df_["tokens"] if t["token"] not in s1][:6]
            lost = [t["token"] for t in d1["tokens"] if t["token"] not in s2][:6]
            lines.append(f"  v1-fixtok: rank {rk['v1-fixtok'][v][p]}, cosine {fmt(d1['cosine'])} → {fmt(df_['cosine'])}, "
                         f"domain bonus {d1['domain_bonus']:.1f} → {df_['domain_bonus']:.1f}. New shared tokens: "
                         f"{', '.join(tok(t) for t in new) or 'none'}; shared tokens that disappear: {', '.join(tok(t) for t in lost) or 'none'}. "
                         + overtaken(v, p, "v1-fixtok"))
        elif key == "dict_expansion":
            dict_tokens = [t for t in d1["tokens"] if t["implied"] or t["synonym"]]
            lines.append(f"  Ranks: {ranks_text(v, p, ABLATIONS)}. Part of the v1 cosine from implied or synonym tokens: "
                         f"{pct(sum(t['share'] for t in dict_tokens))} ({', '.join(tok(t['token']) for t in dict_tokens[:5]) or 'none'}). "
                         + overtaken(v, p, max(ABLATIONS, key=lambda m: abs(rk[m][v][p] - rk["v1"][v][p]))))
        elif key == "dict_gap":
            g, n = gap(v, p)
            gf, _ = gap(v, p, "fixtok")
            ex = "; ".join(f"{term(s)} → {quote(x['text'])}" for s, x in g[:2])
            lines.append(f"  {len(g)} of {n} paraphrased skills share no v1 token with the skill name, for example {ex}. "
                         f"With the fixed tokenizer: {len(gf)} of {n}.")
        elif key == "idf":
            common = [t for t in d1["tokens"] if t["df"] >= COMMON_DF]
            lines.append(f"  v1 with IDF: rank {rk[IDF][v][p]}. Part of the v1 cosine from tokens that at least "
                         f"{pct(COMMON_DF)} of the profiles have: {pct(sum(t['share'] for t in common))} "
                         f"({', '.join(tok(t['token']) for t in common[:5]) or 'none'}). " + overtaken(v, p, IDF))
        else:
            lines.append(f"  Ranks: {ranks_text(v, p, ['v1-fixtok', *ABLATIONS, IDF])}. Grade multiplier {d1['grade_multiplier']}.")
        return lines

    md += ["## Examples", "",
           "Up to 3 examples per cause: the errors where the check changes the rank most (for the tokenizer: first the "
           "pairs whose own shared tokens change; for the lexical trap: the highest v1 rank; for the dictionary gap: the "
           "lowest v1 rank). v05 p090 and p033 are in the next section. \"in N% of "
           "profiles\": the share of the 360 profiles that have the token; \"implied\": the token is only implied (weight "
           "0.6) on one side; \"from SYNONYMS\": the token comes from the synonym dictionary on one side.", ""]
    for key, name, _ in CAUSES:
        md += [f"### {name}", ""]
        for v, p in pick(key):
            md += ["- " + head(v, p)] + detail(key, v, p)
        md.append("")
    none = [e for e in fp + missed if not C[e]]
    md += ["### None of these", ""]
    for v, p in (none[:2] + [e for e in none if e in missed][:1])[:3]:
        md += ["- " + head(v, p)] + detail("none", v, p)
    md.append("")

    # --- v05
    ch = diag["token_changes"]["vacancies"]["v05"]
    md += ["## v05: p090 and p033 after the fix", "",
           f"Vacancy v05 {quote(title['v05'])}. The fixed tokenizer adds to the vacancy the tokens "
           f"{', '.join(tok(t) for t in ch['added'])} and removes {', '.join(tok(t) for t in ch['removed'])}. "
           "`dotnet` was already there in v1: «.NET» became «NET», and the synonym `net` → `dotnet` caught it.", "",
           table(["Profile", "Pair", "Type", "LLM label", "v1", "v1-fixtok", "v1-nosyn", "v1-noimpl", "v1-nodict", "v1 with IDF"],
                 [[p, pair_id[(v, p)], type_text(v, p), grade[v][p]] + [rk[m][v][p] for m in ["v1", "v1-fixtok", *ABLATIONS, IDF]]
                  for v, p in V05]), ""]
    for v, p in V05:
        d = D[(v, p)]
        pt = d["profile_tokens"]
        added = [t for t in pt["fixtok"] if t not in pt["v1"]]
        removed = [t for t in pt["v1"] if t not in pt["fixtok"]]
        md += [f"**{p}** ({type_text(v, p)}, LLM label {grade[v][p]}: «{why[v][p]}»)", ""]
        for name, key in (("v1", "v1"), ("v1-fixtok", "fixtok")):
            e = d[key]
            md.append(f"- {name}: rank {rk[name][v][p]}, cosine {fmt(e['cosine'])}, grade multiplier {e['grade_multiplier']}, "
                      f"domain bonus {e['domain_bonus']:.1f}, raw score {e['raw_score']:.1f}. Shared tokens: {shared_line(e, 6)}.")
        md.append(f"- The fix changes the profile tokens: adds {', '.join(tok(t) for t in added) or 'nothing'}; removes "
                  f"{', '.join(tok(t) for t in removed) or 'nothing'}.")
        m = meta[p]
        if m.get("paraphrased"):
            cs = [(s, x) for s, x in m["paraphrased"].items() if s in ("C#", ".NET")]
            md.append("- How the generator wrote the key skills: " + "; ".join(
                f"{term(s)} as a {'task' if x['as'] == 'task' else 'synonym'}: {quote(x['text'])}" for s, x in cs) + ".")
        if m.get("lacks"):
            md.append(f"- The generator left out: {', '.join(term(x) for x in m['lacks'])}.")
        md.append("")
    top_v1 = runs["v1"]["v05"][:TOP]
    top_fix = runs["v1-fixtok"]["v05"][:TOP]
    lab = lambda p: str(grade["v05"].get(p, "no label"))
    md += [f"Top-{TOP} of v05 (profile, LLM label, type):", "",
           table(["Rank", "v1", "v1-fixtok"],
                 [[i + 1, f"{a} ({lab(a)}, {type_text('v05', a)})", f"{b} ({lab(b)}, {type_text('v05', b)})"]
                  for i, (a, b) in enumerate(zip(top_v1, top_fix))]), ""]
    r1, r2 = rk["v1"]["v05"]["p090"], rk["v1-fixtok"]["v05"]["p090"]
    t1, t2 = rk["v1"]["v05"]["p033"], rk["v1-fixtok"]["v05"]["p033"]
    move = lambda a, b: f"stays at rank {a}" if a == b else f"moves from rank {a} to {b}"
    no_cs = [p for _, p in V05 if "csharp" not in D[("v05", p)]["profile_tokens"]["fixtok"]]
    s1 = {t["token"] for t in D[("v05", "p090")]["v1"]["tokens"]}
    gained = [t["token"] for t in D[("v05", "p090")]["fixtok"]["tokens"] if t["token"] not in s1]
    md += [f"In short: with the fixed tokenizer p090 {move(r1, r2)}, and p033 {move(t1, t2)}. "
           + ("The lexical trap stays above the strong candidate. " if t2 < r2 else "The strong candidate is now above the lexical trap. ")
           + (f"{' and '.join(no_cs)} {'have' if len(no_cs) > 1 else 'has'} no token `csharp`, so the new vacancy token "
              f"`csharp` does not help {'them' if len(no_cs) > 1 else 'it'}. " if no_cs else "")
           + f"p090 gains the shared tokens {', '.join(tok(t) for t in gained) or 'none'} from its split hyphenated words.", ""]

    # --- the Cyrillic «1С»
    cyr_1c = lambda change: any(t.startswith("1с") for t in change["removed"])
    v1c = [v for v in vids if cyr_1c(diag["token_changes"]["vacancies"][v])]
    p1c = [p for p, c in diag["token_changes"]["profiles"].items() if cyr_1c(c)]
    nd = lambda m, v: E.metrics_for(runs[m][v], grade[v])["nDCG@5"]
    doms = diag["vacancy_domains"]
    dom_text = lambda d: ", ".join(f"{k} {n}" for k, n in d.items()) or "none"
    md += ["## «1С» written in Cyrillic", "",
           "v1 turns «1С» typed with a Cyrillic «С» into the token `1с`, while the finance cluster of v1 lists `1c` with a "
           "Latin «c». Such a word gets no cluster weight and does not match a profile that writes «1C» in Latin. v1-fixtok "
           f"turns it into `1c`. This changes the tokens of {len(v1c)} vacancies and {len(p1c)} profiles. The vacancies "
           "(domains = the domains that the engine finds in the vacancy text, with the number of vacancy tokens that are "
           "in the CLUSTERS list of the domain):", "",
           table(["Vacancy", "Title", "domains v1", "domains v1-fixtok", "nDCG@5 v1", "nDCG@5 v1-fixtok",
                  f"false positives of v1 in the top-{TOP}", f"of them out of the top-{TOP} in v1-fixtok"],
                 [[v, quote(title[v]), dom_text(doms[v]["v1"]), dom_text(doms[v]["fixtok"]), fmt(nd("v1", v)),
                   fmt(nd("v1-fixtok", v)), sum(1 for e in fp if e[0] == v),
                   sum(1 for e in fp if e[0] == v and rk["v1-fixtok"][v][e[1]] > TOP)] for v in v1c]), ""]
    for v in v1c:
        if round(nd("v1", v), 3) == round(nd("v1-fixtok", v), 3):
            continue
        lab = lambda p: str(grade[v].get(p, "no label"))
        bonus = lambda p, e: D[(v, p)][e]["domain_bonus"]
        cell = lambda p, e: f"{p} ({lab(p)}, {type_text(v, p)}, domain bonus {bonus(p, e):.1f})"
        md += [f"Top-{TOP} of {v} (profile, LLM label, type, domain bonus):", "",
               table(["Rank", "v1", "v1-fixtok"],
                     [[i + 1, cell(a, "v1"), cell(b, "fixtok")]
                      for i, (a, b) in enumerate(zip(runs["v1"][v][:TOP], runs["v1-fixtok"][v][:TOP]))]), ""]
        new_dom = [d for d in doms[v]["fixtok"] if d not in doms[v]["v1"]]
        up = [p for p in runs["v1-fixtok"][v][:TOP] if bonus(p, "fixtok") > bonus(p, "v1")]
        line = f"In short: nDCG@5 of {v} goes from {fmt(nd('v1', v))} to {fmt(nd('v1-fixtok', v))}. "
        if new_dom:
            line += (f"In v1-fixtok the vacancy text also gives the domain{'s' if len(new_dom) > 1 else ''} "
                     + ", ".join(f"{d} ({doms[v]['fixtok'][d]} tokens)" for d in new_dom)
                     + ", because `1c` is in the finance list of CLUSTERS. For a domain of the vacancy, a profile gets a "
                     "domain bonus of 8 points for every 3 different profile tokens in the list of the domain, at most 12. ")
        line += (f"{len(up)} of the {TOP} profiles in the v1-fixtok top-{TOP} get a higher domain bonus than in v1"
                 + (": " + ", ".join(f"{p} (label {lab(p)}, {fmt(bonus(p, 'v1'), 1)} → {fmt(bonus(p, 'fixtok'), 1)})"
                                     for p in up) if up else "") + ".")
        md += [line, ""]

    if E.MISSING_GLOSS:
        raise SystemExit("analysis/gloss_en.py has no English gloss for: " + str(sorted(E.MISSING_GLOSS)))
    OUT.write_text("\n".join(md), encoding="utf-8")
    print(f"v1 errors: {len(fp)} false positives, {len(missed)} missed strong -> results/v1_errors.md")
    for key, name, _ in CAUSES:
        print(f"  {name:26s} fp {sum(key in C[e] for e in fp):2d}  missed {sum(key in C[e] for e in missed):2d}")


if __name__ == "__main__":
    main()
