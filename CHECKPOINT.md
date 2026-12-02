# Checkpoint — Time Capsule v2 overhaul (2026-12-01)

Spec: docs/superpowers/specs/2026-12-01-social-overhaul-design.md
Workers (Codex gpt-6.2-sol): A backend, B frontend, C deploy — separate worktrees, disjoint files.
Test DB: docker container `tc-testdb` on 127.0.0.1:5433 (user capsule / testpass), DBs capsules_test_a/b/c.
Deploy target: ubuntu@92.5.171.120 (key ~/Downloads/ssh-key-2026-11-07.key), host timecapsule.ailab-sdu.com.
Status: spec committed; workers launching.
- Deploy kit DONE: branch t3/add-production-deployment @ fd84651 (docker amd64+arm64 OK, local stack healthy).
- Tunnel `timecapsule` id d9c732c6-8085-44a6-ba57-14b609a21fb6; token at ~/.cloudflared/timecapsule.token. DNS: timecapsule + time-capsule (user adding) CNAME -> tunnel. Ingress must serve both hostnames -> http://localhost:8010.
- After merge TODO: redirect `/` -> `/app/` in main.py.
- User: Claude audits GPT frontend design after it finishes; decide polish vs redesign of visual layer (keep JS).
- Backend DONE 9596ee9 (92 tests pass, alembic 5d275d99ea11). Merged backend+deploy into local branch v2-integration. Gemini Neon reviewing backend. Deviation: /media hidden even for owner while sealed.
- BRANCH RULE: teammate (balausa-2007) does Assignment 8 frontend auth on `main`. ALL v2 work stays on branch `v2`; never push/merge v2 into main. After her submission, merge main into v2 keeping her commits. Deploy from v2.
- User asked: Google SSO, defense deck (frontend-slides, stages per week), client/teacher audit+refine loop. Budget: Claude full 5h window, Codex to 50% weekly, agy any.
- Google OIDC backend DONE (2026-12-02): /auth/config and /auth/google; migration 6a8b9c0d1e22 on 5d275d99ea11. 109 pytest tests pass on capsules_test_c; populated downgrade/re-upgrade passes; pip check passes. No frontend changes. GOOGLE_CLIENT_ID required to enable sign-in.
- Frontend merged (a9fb7e4), SSO merged (c30e1f1). Design audit verdict: REDESIGN visual layer (postal/airmail concept) by Claude worker; backend review 14 findings -> Codex fix worker. Dev server: uvicorn :8000 on capsules_dev, seed/shots scripts in scratchpad.
- DEPLOYED v2@6f0d3d6 live at https://time-capsule.ailab-sdu.com/app/ (tunnel service time-capsule-tunnel). Redeploy: ssh server, cd ~/time-capsule && sh deploy/deploy.sh
- Steered redesign worker: break-the-seal = showpiece (press-hold, seal crack, particles, 3D flap, letter rise, replay). Deck worker (Claude Opus) building presentation/defense.html in English; screenshots slot presentation/img/*.png to fill after redesign.
- Deck merged (76f73e8): 22 slides Night Airmail, img slots empty -> fill after redesign.
- Redesign merged+deployed (e37a237 + Dockerfile img fix). Persona audit (Gemini Neon) running. TODO after refinements: capture clean viewport screenshots into presentation/img/{landing,home,create,break-seal-1,break-seal-2,capsule-open,feed,friends,profile,mobile}.png; seed prod demo account.
- Audit (25 findings) triaged -> 3 workers: Codex backend refine, Claude frontend UX refine (port 8300), Claude deck refine. Then: merge, tests, deploy, clean screenshots into presentation/img, prod demo seed (TC_BASE_URL), final re-audit.
- Claude 5h limit hit 04:10 (resets ~09:10). Frontend refine WIP e3b296e -> Codex finishing. Deck refine merged (8eced7e, 23 slides).
- DONE 2026-12-02: refine merged+deployed (39cdf8d, 138 tests), deck auth slide fixed, live screenshots in deck (04ff53d), prod demo seeded (creds in .demo-credentials, gitignored). Open: Google client id from user; slide 21 <Name> placeholders; merge teammate main into v2 after her submission.
- Song autoplay on break (122ed50) verified locally; app files no-cache (29d760f). Live needs CF purge (old JS cached at edge); CF Browser Cache TTL forces max-age=14400 -> ask user to set 'Respect existing headers'.
