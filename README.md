# Market Wise

Topic 10 Hackathon, challenge M3: Where should the money go?

How might we help a marketing team decide, on evidence, which channels to stop, keep and test?

Live app: https://aronasmatulevicius1-cmyk.github.io/topic10-hackathon-m3/

## Problem

The marketing budget does not grow, but the number of channels does. Managers keep paying for what they used last year without evidence that it still works.

Market Wise helps a marketing team decide, on evidence, which channels to stop, keep and test when the budget does not grow.

## How it works

1. **Rules.** Set targets, weighted criteria and a pass mark, then lock them. Scores stay hidden until the rules are locked.
2. **Evidence.** Enter last period's spend, revenue and customers for each channel, and say how the numbers were collected: measured, estimated or none.
3. **Decision.** Each channel gets a score and a verdict:
   - Keep: score at or above the pass mark
   - Test: borderline, or no data. Small capped budget
   - Stop: below the stop line, or no retests left

   Money from stopped channels moves to the others. The total budget stays the same.
4. **Record.** A printable summary of the rules, decisions, overrides and bias flags.
5. **Advice.** What to do next, built from this decision's own numbers: biased decisions to reconsider, channels to stop, how to run each test, how to raise budgets safely, what to watch during the period and what to do before the next review. It also shows the expected revenue from kept channels and how much is at risk in tests.

On a phone the same link switches to a phone layout: tabs move to a bottom bar, the tables become one card per channel, and dialogs slide up from the bottom.

Every label and column header has a small **i** button. Tapping it opens a short explanation above the item. The period is picked as a quarter and a year, not typed.

Every page has a **Download PDF** button that saves that page on its own as an A4 PDF, with the company, period and export time in the header.

## Course model in the app

| Theory | In the app |
|---|---|
| Decision criteria | Four weighted criteria (ROAS, cost per customer, trend, strategic fit) give one score from 0 to 100 |
| Pass mark set in advance | No scores are shown until the rules are locked. Changing the rules after the results were seen is flagged in the record |
| Decisions under risk | Measured and estimated channels have known outcomes, so they are scored |
| Decisions under uncertainty | Channels with no data are not scored. They get a small, capped test |
| Sunk cost | Overruling a stop requires a reason. "We have already invested too much" is named as the sunk cost fallacy |
| Control | The Advice page turns the decision into checkpoints: stop dates, a halfway check for tests, budget limits and what to update before the next review |
| Escalation of commitment | A retest limit set in advance. A channel that misses the pass mark again is stopped. "Stopping would admit we were wrong" is flagged |

Valid reasons to overrule a stop are handled too. A contract keeps only the committed amount. New evidence turns the channel into a final test, and the evidence has to be written down.

## Demo

Click **Load demo**: Kava & Co, a coffee roaster with 8 channels and a €60,000 budget.

1. Lock the rules and open Decision. Google, Email and Instagram are kept. Print and Radio are stopped. The trade fair is stopped by the retest limit. TikTok has no data, so it becomes a test.
2. Overrule the trade fair stop and choose "We have already invested too much to stop now". The app names the sunk cost fallacy.
3. Go back to Rules, unlock, and lower the pass mark to 50. The trade fair now passes, and the record flags that the pass mark was moved after the results were seen.

## Tech

Plain HTML, CSS and JavaScript. No build step and no server. PDF export uses html2pdf.js, bundled in `vendor/` (MIT licence). Data stays in the browser. Hosted on GitHub Pages.

```sh
python3 -m http.server 8000
```
