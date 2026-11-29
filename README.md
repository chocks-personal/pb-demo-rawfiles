# pb-demo-rawfiles

A responsive calculator with dark and light themes, built with plain HTML, CSS and JavaScript. The site has no dependencies and no build step.

## Run it

Open `index.html` in any modern browser.

## Features

- `+`, `−`, `×`, `÷` with standard operator precedence (`2 + 3 × 4 = 14`), evaluated by a small recursive-descent parser (no `eval()`)
- `AC` resets the expression and the history, `DEL` removes the last digit or operator, `+/−` toggles the sign, `%` divides the current value by 100
- Only one decimal point per number
- Two-line display: the expression above, the current value or result below
- Session history panel: click a past result to reuse it in the current calculation
- Results are rounded to 15 significant digits, so `0.1 + 0.2` shows `0.3`
- Division by zero and incomplete expressions show `Error`, which clears on the next key
- A bell tone plays whenever pressing `=` gives a result above 1000. Pressing `=` again without changing anything doesn't ring again. The tone is generated with the Web Audio API, so there's no sound file
- Dark and Light themes, switched from the header. The choice is saved in the browser and applied before the page first renders
- Portrait and Landscape layouts, switched from the header with a keyboard- and screen-reader-accessible switch. Landscape arranges the same 20 keys in a wide five-column keypad, and on a narrow screen it shrinks to fit instead of scrolling sideways. Switching keeps the current calculation and the history. The choice is saved in the browser and applied before the page first renders

### Keyboard

| Key | Action |
| --- | --- |
| `0`–`9`, `.` | Enter digits and the decimal point |
| `+` `-` `*` `/` | Operators |
| `Enter` or `=` | Evaluate |
| `Backspace` | Delete |
| `Escape` | All clear |
| `%` | Percent |

## Tests

```sh
npm test
```

`script.js` exports its calculation engine when loaded under Node, so the unit tests exercise the same code the page runs.

### Browser QA

```sh
npm ci
npx playwright install chromium
npm run qa
```

`npm run qa` builds `dist/`, serves it locally and runs the Playwright suite in `qa/` in desktop Chrome (1280×800) and an emulated Pixel 7. It covers operator precedence, keyboard input, division by zero, history reuse, the bell, the themes, the portrait and landscape layouts and how the page fits the screen. Every test saves screenshots of its key states.

Reports go to `reports/qa/`: open `reports/qa/html/index.html` for steps and screenshots. Failed tests also keep a trace, which opens from the report when it's served with `npx playwright show-report reports/qa/html`. `results.json` and `junit.xml` are there for other tools.

To test a deployed site instead of the local build, set `QA_BASE_URL`:

```sh
QA_BASE_URL=http://pb-demo-calculator-site-chocks.s3-website-us-east-1.amazonaws.com npx playwright test
```

Playwright is the only dependency, and it's a development one. The site itself has none.
## Build

```sh
npm run build
```

This copies the site into `dist/` and fails if `index.html` references a local file that isn't in the build.

## CI/CD

`.github/workflows/ci-cd.yml` builds, tests and deploys everything from GitHub Actions. Nothing needs to run on your own machine.

| Job | When | What it does |
| --- | --- | --- |
| Test | Every run | Unit tests. Results table in the run summary, JUnit XML in the `unit-test-report-<commit sha>` artifact |
| Terraform check | Every run | `terraform fmt -check` and `terraform validate` |
| Package | After Test passes | `npm run build`, then uploads `dist/` as the `site-<commit sha>` artifact |
| Browser QA | After Package | Runs the Playwright suite against the packaged `dist/`. Results table in the run summary, full report with screenshots in the `qa-report-<commit sha>` artifact. A failure blocks deploy |
| Check AWS settings | Every run | Reads `backend.hcl` and checks the AWS secrets exist. If they don't, it shows a warning and the jobs below are skipped |
| Terraform plan | Every run with AWS secrets | Creates the state bucket if needed, runs `terraform plan`, and shows the plan in the run summary. On `main` it saves the plan for the deploy job |
| Apply and deploy | Pushes to `main` and manual runs on `main` | Waits for approval, applies the saved plan, uploads the site to S3 and checks the live site |
| Browser QA (live site) | After Apply and deploy | Runs the same Playwright suite against the deployed site. Report in the `qa-live-report-<commit sha>` artifact |

On pull requests you can review the plan before merging. On `main`, the run pauses at **Apply and deploy** until a reviewer approves. That job then applies exactly the plan from the same run, and Terraform refuses if anything changed in between.

### QA reports

Each run's summary page (the run's **Summary** tab) shows the unit test and browser QA results tables, with failure messages and a link to the report artifact. To see screenshots, download `qa-report-<commit sha>` (or `qa-live-report-<commit sha>`) from the run's **Artifacts** section, unzip it and open `html/index.html`. To open failure traces, run `npx playwright show-report html` in the unzipped folder. Artifacts are kept for 30 days.
### Configuration in the repository

| File | Holds |
| --- | --- |
| `infra/terraform/production.tfvars` | Site bucket name and region |
| `infra/terraform/backend.hcl` | Terraform state bucket, state file key and region |

None of these values are secret. Bucket names must be globally unique across AWS and must start with `pb-demo-calculator-` so the IAM policy below covers them. If a name is taken, change it in these files.

### AWS setup (browser only)

1. **IAM user** (AWS Console → IAM → Users). The user behind the `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` secrets needs this inline policy:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "ManageCalculatorBuckets",
         "Effect": "Allow",
         "Action": "s3:*",
         "Resource": [
           "arn:aws:s3:::pb-demo-calculator-*",
           "arn:aws:s3:::pb-demo-calculator-*/*"
         ]
       }
     ]
   }
   ```

2. **Secrets** (GitHub → Settings → Secrets and variables → Actions → Repository secrets): `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. They must be repository secrets, not environment secrets, because the settings check and the plan job don't use an environment.

3. **Approval** (GitHub → Settings → Environments → `production` → Required reviewers): add who may approve deploys. GitHub creates the `production` environment the first time the deploy job runs. Until a reviewer is set, the deploy job stops with an "Approval not configured" error rather than deploying unapproved. Add the reviewer, then re-run the failed job.

4. **Account-wide S3 Block Public Access** (AWS Console → S3 → Block Public Access settings for this account). The site bucket needs a public-read bucket policy. If "Block public access to buckets and objects granted through new public bucket or access point policies" is on for the account, the apply fails with `AccessDenied` on the bucket policy.

Notes:

- S3 website endpoints serve plain HTTP only.
- The state bucket is private and versioned. The workflow creates it outside Terraform, because Terraform can't create the bucket that holds its own state. It's the only thing a pull request run can create in AWS.
- Removing the site later means running `terraform destroy` with the same backend. `force_destroy` is set, so it also deletes the deployed files.
