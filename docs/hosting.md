# Where tradereye runs

Since Dec 2026: its own EC2 machine (t4g.small, Ubuntu 24.04 ARM, Mumbai), not Vercel.

| Piece | What |
|---|---|
| Machine | `infra/terraform/tradereye-app.tf`. First boot (`infra/tradereye-app/bootstrap.sh`) installs Node 22, pm2, cloudflared, 3 GB swap, clones the repo, writes `~/deploy.sh` |
| App | `~/tradereye`, run by pm2 as `tradereye` on `localhost:3000` (`pm2 ls`, `pm2 logs tradereye`) |
| Environment | `~/tradereye/.env.local` on the machine (every variable: `docs/env.md`; template: `infra/tradereye-app/env.local.template`) |
| Domain | Cloudflare Tunnel `tradereye` (service `cloudflared`, config `/etc/cloudflared/config.yml`, with `httpHostHeader`) carries https://tradereye.candlesbeforecubicles.com to `localhost:3000`. No open web port; the public IP may change |
| Public address | `APP_URL` must be set: Next sees every request as `http://localhost:3000`, so redirects are built from `APP_URL` |
| Clock | UTC, as on Vercel |

## Deploys
- **Automatic:** a merge to `main` runs `.github/workflows/deploy.yml`: GitHub asks AWS Systems Manager to run the
  `tradereye-deploy` document on the machine (`infra/terraform/tradereye-deploy.tf`), which pulls `main` and runs
  `scripts/deploy-ec2.sh` (npm ci, build, pm2 reload, health check). Merges that touch only docs, infra, `*.md` or
  `.github` do not deploy.
- **Never in market hours:** the workflow refuses Mon-Fri 09:00-15:30 IST (red X). Re-run it after 15:30 from
  Actions > Deploy tradereye > Run workflow. Its "force" box is for emergencies only.
- **By hand:** SSH in, `~/deploy.sh` (same steps), outside market hours.

## SSH
`ssh -i ~/.ssh/trading.pem ubuntu@<public IP>` (`terraform output tradereye_app_ssh`). Only `my_ip_cidr` may connect: when
your IP changes, update it in `terraform.tfvars` and `terraform apply`.

## The deploy key
IAM user `tradereye-deployer` can only run the `tradereye-deploy` document on this machine. Its key lives only in the
GitHub secrets `DEPLOY_AWS_ACCESS_KEY_ID` / `DEPLOY_AWS_SECRET_ACCESS_KEY`:
`aws iam create-access-key --user-name tradereye-deployer --profile tradereye-tf`.
