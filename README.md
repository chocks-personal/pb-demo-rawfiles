# pb-demo-rawfiles

A responsive, dark-mode calculator built with plain HTML, CSS and JavaScript. It has no dependencies and no build step.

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
node --test tests/*.test.js
```

`script.js` exports its calculation engine when loaded under Node, so the tests exercise the same code the page runs.

## Build

```sh
npm run build
```

This copies the site into `dist/` and fails if `index.html` references a local file that isn't in the build.

## CI/CD

`.github/workflows/ci-cd.yml` runs these jobs:

| Job | When | What it does |
| --- | --- | --- |
| Test | Every push and pull request | `npm test` |
| Terraform check | Every push and pull request | `terraform fmt -check` and `terraform validate` |
| Package | After Test passes | `npm run build`, then uploads `dist/` as the `site-<commit sha>` artifact |
| Check deploy settings | Pushes to `main` and manual runs | Checks that the AWS secrets and variables below are set |
| Deploy to S3 | After all of the above, when the settings check passes | Uploads that artifact to the S3 bucket, then checks the live site |

If a setting is missing, the deploy job is skipped and the run shows a "Deploy to S3 skipped" warning that lists what to add. The rest of CI still runs and stays green.

### One-time AWS setup

1. Create the bucket and the deploy user. This needs AWS credentials that can create S3 buckets and IAM users:

   ```sh
   cd infra/terraform
   cp terraform.tfvars.example terraform.tfvars   # set a globally unique bucket_name
   terraform init
   terraform apply
   ```

   If applying the bucket policy fails with `AccessDenied`, S3 Block Public Access is turned on for the whole AWS account. It must allow public bucket policies for this site to be readable.

2. Create the deploy user's access key. Terraform doesn't create it, so the secret never ends up in Terraform state:

   ```sh
   $(terraform output -raw create_access_key_command)
   ```

3. In the GitHub repository, open **Settings → Secrets and variables → Actions** and add these at repository level. Settings added only to the `production` environment aren't seen by the settings check.

   | Type | Name | Value |
   | --- | --- | --- |
   | Secret | `AWS_ACCESS_KEY_ID` | `AccessKeyId` from step 2 |
   | Secret | `AWS_SECRET_ACCESS_KEY` | `SecretAccessKey` from step 2 |
   | Variable | `S3_BUCKET` | `terraform output -raw bucket_name` |
   | Variable | `AWS_REGION` | `terraform output -raw aws_region` |
   | Variable | `SITE_URL` | `terraform output -raw website_url` |

4. Push to `main`, or start the workflow from the **Actions** tab (or run `gh workflow run ci-cd.yml --ref main`). The site is served at `SITE_URL`.

Notes:

- S3 website endpoints serve plain HTTP only.
- Terraform keeps its state in `infra/terraform/terraform.tfstate`, which is git-ignored. Keep that file safe, or configure a remote backend, so you can change or destroy the resources later. `terraform destroy` also deletes the deployed files.
