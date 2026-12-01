# Checkpoint — Time Capsule v2 overhaul (2026-12-01)

Spec: docs/superpowers/specs/2026-12-01-social-overhaul-design.md
Workers (Codex gpt-6.2-sol): A backend, B frontend, C deploy — separate worktrees, disjoint files.
Test DB: docker container `tc-testdb` on 127.0.0.1:5433 (user capsule / testpass), DBs capsules_test_a/b/c.
Deploy target: ubuntu@92.5.171.120 (key ~/Downloads/ssh-key-2026-11-07.key), host timecapsule.ailab-sdu.com.
Status: spec committed; workers launching.
