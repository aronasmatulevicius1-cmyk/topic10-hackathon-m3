# Stop · Keep · Test

**Topic 10 Hackathon · Challenge M3: "Where should the money go?"**

> *How might we help a marketing team decide, on evidence, which channels to stop, keep and test?*

🔗 **Live app:** https://aronasmatulevicius1-cmyk.github.io/topic10-hackathon-m3/

## The problem

The marketing budget doesn't grow, but the number of channels does. Managers keep paying for what they used last year, without evidence that it still works.

## What the app does

A four-step decision tool for a marketing team:

1. **Set the rules before you see the results.** Choose targets (ROAS, cost per customer), weighted decision criteria and a **pass mark**, then **lock** them. Until you lock, no channel scores are shown.
2. **Enter the evidence.** Spend, revenue, new customers and trend for each channel, plus how good the evidence is (measured, estimated or none).
3. **Decide.** Every channel gets a score and a verdict:
   - 🟢 **KEEP**: score ≥ pass mark
   - 🟡 **TEST**: borderline, or no data → small, capped budget
   - 🔴 **STOP**: below the stop line, or out of retests

   The money from stopped channels is reallocated **within the same total budget**.
4. **Decision record.** A printable, shareable record of the rules, the decisions, every override and every bias flag.

## Course theory built into the app

| Theory | Where it is in the app |
|---|---|
| **Decision criteria** | Step 1: four weighted criteria (ROAS, cost per customer, trend, strategic fit) become one 0–100 score |
| **A pass mark set in advance** | Scores are hidden until the rules are **locked**. If someone unlocks the rules and changes the pass mark after seeing the results, it is flagged in the decision record as "rules changed after results" |
| **Decisions under risk** | Channels with measured or estimated data: the outcomes can be calculated (ROAS, cost per customer, profit after ads), so they are scored |
| **Decisions under uncertainty** | Channels with no data (e.g. a new channel) are **not scored**, because that would be guessing. They automatically become a small, capped **TEST** |
| **Sunk cost** | To overrule a STOP, the manager must pick a reason. "We've already invested too much" is named as the **sunk cost fallacy** and logged as a bias flag |
| **Escalation of commitment** | The **max retests** rule: a channel that has already missed the pass mark can't be "given one more chance" again. It becomes STOP. "Stopping would admit we were wrong" is flagged as escalation of commitment |

Legitimate reasons to overrule a STOP are also handled. A real contract keeps only the committed money, with an exit plan. New evidence turns the channel into a last-chance TEST, and the evidence must be written down.

## Demo

Click **Load demo** for "Kava & Co", a coffee roaster with 8 channels and a €60,000 budget. Try this:
1. Lock the rules → Decide: Google, Email and Instagram are kept. Print and Radio are stopped. The trade fair is stopped by the escalation rule. TikTok (new) becomes an uncertainty test.
2. Click **Keep anyway…** on the trade fair → choose "We have already invested too much": the app names the sunk cost fallacy.
3. Go back to step 1, unlock, lower the pass mark to 50 → the trade fair suddenly "passes". The decision record shows that the pass mark was moved after the results were seen.

## Tech

Plain HTML, CSS and JavaScript. No build step, no server, no tracking. Data stays in the browser (localStorage). Hosted on GitHub Pages.

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```
