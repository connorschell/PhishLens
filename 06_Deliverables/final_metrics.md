# Final held-out evaluation

**WBS 5.5** · PhishLens · Connor Schell · CYBR 498W
Deliverable #9 (held-out precision / recall / false-positive rate). Written
2026-11-30 against the rebuilt corpus from WBS 1.6 and the calibration from
WBS 2.4.

Source files: `02_Model/results/metrics_full.json`,
`02_Model/results/metrics_ablated.json`,
`02_Model/results/metrics_rebuild_summary.json`,
`01_Data/processed/splits/dataset_report.json`. Every figure in this document
is read from those files. Nothing here is estimated.

---

## 1. What was measured, and what was not

This document answers *how well does PhishLens classify*. It does not answer
*does the system work end to end* — that is WBS 5.4,
`05_Deployment/test_plan_and_results.md`. The two are reported separately and
neither substitutes for the other. A live run over a few dozen seeded messages
is not a measurement of precision or recall and is not presented as one.

**Accuracy is not reported anywhere in this project.** The held-out split is
33.7% phishing. A real inbox is a fraction of a percent phishing. An accuracy
figure on this split would be dominated by the majority class and would say
nothing about whether the tool is usable.

The three numbers that matter are stated together throughout: precision, recall,
and the false-positive rate **on ordinary correspondence**, kept separate from
the false-positive rate on spam. Flagging unsolicited bulk mail is a much
smaller wrong than flagging a colleague's message, and folding the two together
would hide the one that decides whether anyone keeps the extension installed.

## 2. Evaluation data

| | value |
|---|---|
| Corpus total | 20,404 records |
| Train | 16,317 |
| Held-out test | 4,087 |
| Features | 43 |
| Test class balance | 33.7% phishing |
| Legitimate messages in test | 2,352 |
| Spam messages in test | 359 |
| Phishing messages in test | 1,376 |
| Split | campaign-aware, union-find grouped |
| Measured leakage | 0 shared record ids, 0 shared fingerprints, 0 shared campaigns |
| Evaluated | 2026-11-24T17:03:21Z |

The campaign-aware split exists because the stratified split it replaced put
29.7% of test phishing in the same campaign as a training record. Testing a
model on messages it has effectively already seen produces a flattering number
that means nothing.

## 3. Headline results — shipped model

L2-regularised logistic regression over 43 features, at the `caution`
threshold (0.5785):

| metric | value |
|---|---|
| **Precision** | **75.5%** |
| **Recall** | **83.9%** |
| **False-positive rate, ordinary correspondence** | **12.2%** |
| False-positive rate, spam | 24.2% |
| False-positive rate, all non-phishing | 13.8% |
| ROC AUC | 0.9311 |
| PR AUC | 0.8854 |

Confusion at that threshold: 1,154 true positives, 375 false positives, 222
false negatives, 2,336 true negatives.

**The miss rate is 16.1%.** Roughly one phishing message in six is scored
`clear`. That is the number to state out loud rather than lead with precision,
and it is the honest ceiling on what a tool built only from what the Gmail
rendered DOM exposes can claim.

## 4. Performance by severity tier

Verdicts are tiers, not a binary flag. Each tier's threshold was set from a
false-positive budget on legitimate mail, measured on out-of-fold predictions
over the training set — never on the test set.

| tier | threshold | precision | recall | FPR, legitimate | FPR, spam |
|---|---|---|---|---|---|
| dangerous | 0.9385 | 96.2% | 42.8% | 0.9% | 0.3% |
| suspicious | 0.8286 | 88.2% | 62.7% | 3.7% | 7.8% |
| caution | 0.5785 | 75.5% | 83.9% | 12.2% | 24.2% |

Tier distribution over the held-out split:

| | clear | caution | suspicious | dangerous |
|---|---|---|---|---|
| legitimate | 87.8% | 8.5% | 2.8% | 0.9% |
| phishing | 16.1% | 21.2% | 19.9% | 42.8% |

| tier bucket | messages | % actually phishing |
|---|---|---|
| clear | 2,558 | 8.7 |
| caution | 550 | 52.9 |
| suspicious | 367 | 74.7 |
| dangerous | 612 | 96.2 |

### Budgets met in-sample, missed out-of-sample

| tier | budget on legitimate mail | observed on held-out |
|---|---|---|
| caution | 10.0% | 12.2% |
| suspicious | 2.0% | 3.7% |
| dangerous | 0.5% | 0.9% |

Every tier overshoots its budget by roughly a factor of two. That gap is
reported rather than tuned away. Tightening the thresholds against the test set
would improve these numbers and invalidate them; what is shown is a
generalization gap, not a calibration error.

## 5. The corpus rebuild, and why the numbers got worse

The headline figures are lower than those reported at Intermediate Milestone 1.
That is the result of WBS 1.6, not a regression.

| at the caution threshold | before rebuild | after rebuild |
|---|---|---|
| precision | 88.2% | 75.5% |
| recall | 95.6% | 83.9% |
| FPR, legitimate | 11.9% | 12.2% |
| FPR, legitimate, dangerous tier | 0.6% | 0.9% |

Before the rebuild the legitimate half of the corpus was from 2002 and the
phishing half from 2022 onward. The model was separating old mail from new mail,
not phishing from legitimate mail. `has_http_only_link` appeared in 80% of the
2002 legitimate messages and 37% of the phishing, so a plain `http` link read as
evidence of *safety* — and modern mail, which is `https` throughout, scored as
unsafe in consequence.

The proof is a counterfactual: take the legitimate test messages, flip that one
feature to `https`, and rescore.

| | before rebuild (818 legit) | after rebuild (2,352 legit) |
|---|---|---|
| caution rate, as measured | 11.9% | 12.2% |
| caution rate, flipped to `https` | 59.2% | 17.2% |
| **change** | **+47.3 points** | **+5.0 points** |
| dangerous rate, as measured | 0.7% | 0.9% |
| dangerous rate, flipped to `https` | 8.7% | 1.2% |
| **change** | **+8.0 points** | **+0.2 points** |

A model that loses 47 points of caution rate when one link changes scheme is not
a phishing detector. A model that loses 5 points is. The feature's fitted
coefficient fell from −2.1481 to −0.4481 — a 79% reduction — and its prevalence
is now 39.8% in legitimate test mail against 41.1% in phishing, carrying almost
no class information either way.

Twelve points of precision and twelve of recall were being earned by a shortcut
that disappears the moment the tool meets a real inbox. The figure to present is
75.5%, with this counterfactual beside it.

Two things are also genuinely harder about the rebuilt corpus, and both are
real: the legitimate half is now a modern student inbox, much of it sent by
third parties on the sender's behalf and therefore structurally similar to a
lookalike attack; and the class balance moved from 53.7% phishing to 33.4%, so
the same false-positive count costs more precision.

## 6. Ablation — are the strong features real?

WBS 1.5 flagged six features whose single-feature AUC suggested they were
separating corpus vintage rather than class: `has_http_only_link`,
`link_density_per_100_words`, `max_url_length`, `subject_has_reply_prefix`,
`subject_length`, `subject_nonascii`. The committed test was to train and
evaluate without them.

| | full (43) | ablated (37) |
|---|---|---|
| precision | 75.5% | 73.1% |
| recall | 83.9% | 69.0% |
| FPR, legitimate | 12.2% | 10.5% |
| FPR, spam | 24.2% | 28.7% |
| ROC AUC | 0.9311 | 0.8824 |
| PR AUC | 0.8854 | 0.8119 |

At matched false-positive cost on ordinary correspondence — the comparison that
actually matters, because a user chooses a tolerance, not a threshold:

| recall at matched FPR on legitimate mail | full | ablated |
|---|---|---|
| 1% | 0.3975 (P 0.9681) | 0.3670 (P 0.9335) |
| 5% | 0.6722 (P 0.8702) | 0.5334 (P 0.8110) |
| 10% | 0.8205 (P 0.7797) | 0.6352 (P 0.7457) |

Before the rebuild this comparison was uninformative: both variants were trained
and tested on the same vintage gap, and recall collapsed from 0.847 to 0.306 at
a 1% budget. It now says something real — removing the six costs 14.9 points of
recall to buy 1.7 points of false-positive rate. They carry signal, not
artifact. **The full variant is the shipped model.**

## 7. What explainability costs

A gradient-boosted tree ensemble was trained on the same features and evaluated
only to price the architectural choice. It is not shipped.

| variant | logistic PR AUC | GBM PR AUC | cost |
|---|---|---|---|
| full | 0.8854 | 0.9886 | 10.3 points |
| ablated | 0.8119 | 0.9670 | 15.5 points |

The ensemble is the better classifier and cannot do what this project is for. It
offers no exact per-feature decomposition of a score, and WBS 2.2 and 2.3 depend
on one: the explanation shown to the user is derived algebraically from the
model's own contributions, with the reconstruction asserted over the whole
held-out split to a worst error of 1.6e-14. An approximation would mean the
panel's stated reasons had no provable relationship to the verdict.

Ten points of PR AUC is the measured price of being able to prove why.

## 8. What still false-positives

Of 2,352 legitimate test messages, 288 were flagged: 200 `caution`, 66
`suspicious`, 22 `dangerous`.

| feature | mean, flagged | mean, cleared |
|---|---|---|
| `link_domain_matches_sender` | 0.076 | 0.653 |
| `no_link_matches_sender_domain` | 0.722 | 0.306 |
| `link_count` (log) | 1.582 | 2.607 |
| `link_density_per_100_words` | 3.265 | 10.053 |

Legitimate mail is flagged when its links do not point back at the sending
domain: a university notice delivered through a mailing vendor, a receipt from a
payment processor, a newsletter through a campaign platform, a link wrapped in a
click-tracking redirector. The sending domain and the link domain genuinely
differ — which is also exactly what a lookalike attack looks like.

This is a limitation, not a defect to tune out. Separating the two cases needs
sender authentication — SPF, DKIM, DMARC — which the Gmail rendered DOM does not
expose, so this project structurally cannot use it.

A secondary cluster: `sender_display_nonascii` appears in 3.8% of flagged
legitimate messages against 0.1% of cleared ones. The model treats non-Latin
display names as a homograph signal. It is a real signal with a real cost to
senders whose names are not Latin-script, and it is recorded here rather than
left implicit.

## 9. Strongest learned weights

| feature | standardised weight |
|---|---|
| `link_domain_matches_sender` | −2.015 |
| `max_url_length` | +1.283 |
| `subject_length` | +1.249 |
| `link_count` | −1.153 |
| `no_link_matches_sender_domain` | −1.090 |
| `link_density_per_100_words` | −0.953 |
| `sender_display_nonascii` | +0.741 |
| `has_url_shortener` | +0.692 |
| `subject_has_reply_prefix` | −0.689 |
| `brand_claimed_but_sender_unrelated` | +0.489 |
| `has_http_only_link` | −0.448 |
| `body_word_count` | −0.410 |

`no_link_matches_sender_domain` carrying a negative weight alongside
`link_domain_matches_sender` at −2.015 is a correlation artifact between two
related encodings of the same fact, not a claim that mismatched links indicate
safety; the dominant term is the first.

## 10. Reproducibility and limits

- The personal half of the corpus is the author's own Gmail export and **cannot
  be redistributed**, so this evaluation is not independently reproducible. That
  is the reason the counterfactual, the ablation and the tier budgets are all
  reported in full: a reader who cannot rerun the experiment can still see
  exactly what was measured.
- These figures were produced under scikit-learn 1.9.1 where the project pins
  1.6.0. Logistic regression with lbfgs is stable across those versions, but the
  canonical bundle for deployment should be regenerated against the pinned
  environment before it is pushed to the production host.
- Third-party corpora are pinned by source commit hash in
  `01_Data/raw/manifest`, so every public component of these numbers traces back
  to a specific version of a specific corpus.
- The evaluation measures the model, not the deployed chain. Live parsing
  against the Gmail DOM can supply different field values than corpus parsing;
  that risk is what WBS 5.4 tests.

## 11. Against the proposal's success criteria

| criterion from the approved proposal | result |
|---|---|
| Report precision, recall and false-positive rate; never accuracy | Met — accuracy appears nowhere |
| Severity tiers rather than a binary verdict | Met — four tiers, each with its own measured FP rate |
| Thresholds justified by a false-positive budget | Met — budgets stated, and the 2× out-of-sample overshoot reported |
| Explanations derived from real model contributions | Met — exact decomposition, worst reconstruction error 1.6e-14 |
| No LLM in the scoring path | Met |
| Evaluate on a split with no campaign leakage | Met — leakage measured at 0 |
