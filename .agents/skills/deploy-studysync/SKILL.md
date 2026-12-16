---
name: deploy-studysync
description: >-
  Commit, push StudySync changes to GitHub, and rebuild/restart the production
  Docker Compose stack via SSH on 192.168.0.23:2296 after major changes or when
  asked to deploy.
---

# Deploy StudySync to Production

Use this skill when deploying StudySync changes to the homelab production environment.

## Prerequisites & Safety

1. Verify `npm run db:generate && npx tsc --noEmit && npm run lint` pass locally before committing.
2. Check `git status -s` and stage only intentional source/schema files.
3. Run `git` write/push commands and `ssh` commands with `BypassSandbox: true` (standard sandbox blocks `.git/index.lock` and network access).
4. Always pass `-o BatchMode=yes` to `ssh` so missing key authentication fails cleanly instead of hanging at a password prompt.

## Steps

1. **Commit & Push to GitHub (`origin main`)**:
   ```bash
   git add <files>
   git commit -m "<concise message>"
   git push origin main
   ```

2. **Sync Files to Production (`192.168.0.23:2296`)**:
   `/home/pratik2296/homelab/stacks/studysync` sits inside the parent `homelab` repo (not its own `StudySync` git clone) and keeps its own production `.env` and `docker-compose.yml`. Sync via `rsync` while preserving server-only files:
   ```bash
   rsync -avz --delete \
     --exclude='.git' --exclude='node_modules' --exclude='.next' \
     --exclude='dev.db' --exclude='dev.db-*' --exclude='uploads' \
     --exclude='.env' --exclude='.env.*' --exclude='docker-compose.yml' \
     --exclude='pnpm-lock.yaml' --exclude='tsconfig.tsbuildinfo' \
     -e "ssh -p 2296 -o BatchMode=yes" \
     ./ pratik2296@192.168.0.23:/home/pratik2296/homelab/stacks/studysync/
   ```

3. **Rebuild & Restart on Production**:
   ```bash
   ssh -p 2296 -o BatchMode=yes pratik2296@192.168.0.23 "cd /home/pratik2296/homelab/stacks/studysync && docker compose up -d --build && docker compose ps"
   ```

4. **Verify Health**:
   ```bash
   ssh -p 2296 -o BatchMode=yes pratik2296@192.168.0.23 "cd /home/pratik2296/homelab/stacks/studysync && docker compose ps && docker compose logs --tail=20 app"
   ```
   Confirm `studysync-app-1` is `(healthy)` and Prisma schema sync (`docker/entrypoint.sh`) succeeded.
