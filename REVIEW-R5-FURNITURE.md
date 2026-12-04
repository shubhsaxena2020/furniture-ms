# Review R5: furniture-ms (HEAD~1 da339d6 stake CTA + aria-describedby, HEAD 5a0f5a3 a11y sweep)

Read-only review. No builds or tests were run. Nothing here is VERIFIED at runtime.
No code changes were made: the one real fix (finding 1) touches the workshop scoping model, so I did not change it unilaterally.

## Findings

### 1. Medium: jobs-due stake is not branch-scoped (`src/app/(staff)/dashboard/page.tsx`, `jobsDueRows` query, ~line 50)
`job_cards.branch_id` is NOT NULL, but the new count has no branch filter. The leads count right next to it does filter by branch.
Scenario: a branch-scoped `workshop` or `sales` user (`scopeBranch(user)` returns a branch id) hovers "Workshop job cards" and sees "N jobs due within 2 days". N includes other branches' jobs.
Context: the existing `delayedJobs` list and `/workshop` page are also unscoped, so this matches current behaviour rather than adding a new hole. It is still a number the user cannot reconcile with their own branch.
Fix: add `branchId ? eq(jobCards.branchId, branchId) : undefined` to `jobsDueRows`, and to `delayedJobs` and the workshop list if jobs are meant to be per-branch. The owner decides which.

### 2. Low: sales stake does not match /leads (`dashboard/page.tsx`, `openLeadRows`)
The stake is filtered with `mine` (the sales user's own leads). `/leads` open tab shows all branch leads (leads/page.tsx:41), and the CTA goes to `/quotes/new`.
Scenario: a sales user sees "3 enquiries open" but /leads lists 12.
Fix: reword to "3 of your enquiries open", or drop `mine`.

### 3. Low: `StakeCta` Esc cannot dismiss a hover-only tooltip (`src/components/stake-cta.tsx`)
`onKeyDown` is only reached when focus is inside the span. A mouse user who hovers without focusing cannot press Esc, so WCAG 1.4.13 "dismissible" is not met for hover.
The tooltip is `pointer-events-none`, so it is also not "hoverable".
After Esc on a focused link, `onMouseLeave` or a re-hover sets `dismissed=false` while focus is still on the link, so the tooltip reappears.
Fix: attach a `document` keydown listener (with cleanup) while hovered or focused. Drop `pointer-events-none` on the tooltip or accept the gap. Only reset `dismissed` on blur.

### 4. Low: tooltip is not hidden from assistive tech on a stale state
The stake `<span>` is only `opacity-0`, so it stays in the a11y tree and is announced as the link description. This is intended and fine.
Touch users never see it, because there is no hover or focus. It is not a defect, but the stake is invisible on mobile.

### 5. Low: tabIndex=0 on every scroll container (HEAD: `kit.tsx` DataTable and TabLinks, `ui/table.tsx`, `doc-lines.tsx`, `charts.tsx`, `bom-editor.tsx`, deliveries nav, workshop stage `<ol>`)
This fixes axe `scrollable-region-focusable`, but the container is now a tab stop even when it does not overflow (every table, at desktop widths).
It is an unnamed focusable element with no role, so screen readers announce nothing useful.
Fix: add `role="region"` plus `aria-label` (or `aria-labelledby`) to the key tables. A cleaner approach is a small `ScrollRegion` wrapper that sets tabIndex only when `scrollWidth > clientWidth`.

### 6. Low (test): reduced-motion test can pass vacuously (`tests/e2e/a11y.spec.ts`, last test)
The selector is `main details summary svg`, falling back to `document.body` (`transitionDuration` is `0s` by default). If no fold is present, or the svg is missing, the assertion passes whether or not the media query works.
Fix: assert the element exists, e.g. `expect(page.locator("main details summary svg").first()).toBeVisible()` before reading style.

### 7. Low (coverage gap): nothing tests the new feature
`tests/unit/pure.test.ts` covers `ctaStake` formatting only. No e2e or unit test covers:
- StakeCta Esc, hover or focus, or aria-describedby resolving to an existing id;
- role gating (accounts sees dues, workshop sees jobs, sales cannot see dues);
- the branch scoping in finding 1.
Axe also only scans the dashboard at rest, with the tooltip at opacity 0.

### 8. Info: form aria-describedby (HEAD~1 `form.tsx`): OK
TextField and SelectField now have matching `${id}-err` and `${id}-hint` ids, and Field already did. Ids come from `useId`, so there are no duplicates and no hydration risk.
`role="alert"` on errors that render at first paint is not announced, but that is harmless.

## Checked and fine
- Role leakage of dues: `dueAmount` is gated by `dashboard.sales` (owner, sales, accounts), and `salesSummary.outstanding` is branch-scoped.
- Lead count: gated by `leads.manage`, branch-scoped, and `mine` for sales. The stage list matches the open stages (`LEAD_STAGES` minus won and lost).
- Only one StakeCta renders on the dashboard, and `useId` makes ids unique anyway.
- No hook-rule or effect-cleanup issues in `stake-cta.tsx`.
