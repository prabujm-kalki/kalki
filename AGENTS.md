<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Kalki BOS Core Development Principles

## 1. Configurable, Reusable & Production-Grade Architecture
**Nothing should be built as a temporary, fixed, hard-coded solution when the requirement can reasonably be made configurable, reusable, scalable, and production-ready.**

- **Configurable over hard-coded**: Do not assume fixed formats for reports, external exports, UI field terminologies, or workflows.
- **Intelligent matching**: Implement intelligent auto-detect and fuzzy matching for user inputs (e.g., Excel header mapping) before falling back to manual mapping.
- **Save configurations**: Always persist user configurations (mappings, preferences) so they don't have to repeat manual work.
- **Production-readiness**: Evaluate every feature against real-world scenarios (multiple locations, changing integrations, dirty data, etc). Do not just solve for the immediate test case.
- **Customer Experience**: Optimize for the end-user. Minimize repetitive, confusing, or error-prone manual tasks.
- **Deep Root-Cause Analysis**: Whenever the user reports an issue or shares information, go deep into the code, verify the logic against industry standards, clearly identify the root-cause bug and expected result, and propose/apply the proper fix.
- **Evidence-First Verification (Never Guess State)**: Never assume database values or runtime behavior from UI labels or a single `if` condition. Before explaining why records are in a given state, trace every writer/cron/sweeper that mutates those columns AND verify the actual database rows via read-only `SELECT` (checking production DB via the SSH credentials in `scripts/deploy-production.ps1` when investigating a production screenshot).

## 2. UI & Styling Rules
- **No Tailwind**: NEVER use Tailwind CSS classes (e.g. `flex`, `p-4`, `text-center`). The project uses Vanilla CSS.
- **Kalki Premium UI**: Look at existing modules (like `SalesOverview.tsx`) for reference. Use inline styles with clean, professional, premium UI layouts.
- **Standard Classes**: Use the global CSS classes like `.card`, `.kalki-module-topbar`, `.kalki-login-wrapper` instead of Tailwind.

## 3. Strict Three-Tier Deployment Rule (100% Code Parity & Fast Local Build Artifacts)
- **Zero Direct Server Edits**: Under NO circumstances should any AI agent or tool edit code directly on the remote production server.
- **Mandatory Flow**: All code changes MUST follow:
  $$\text{Local Workspace} \longrightarrow \text{GitHub (origin/main)} \longrightarrow \text{Production Server (git pull + artifact ship)}$$
- **100% Parity**: Local code, GitHub main, and Production Server code must be strictly identical at all times. No drifts, no untracked server patches.

## 4. Batched Deployment & Explicit Production Push Authorization
- **Do NOT push to production automatically**: All fixes, enhancements, and tasks must be developed, tested, and verified **locally** first.
- **Explicit Instruction Required**: NEVER push commits to `origin/main` or trigger a production server deployment unless the user **explicitly commands** to push to production (e.g., *"push this to production"*, *"deploy to server"*).
- **Mandatory End-to-End Execution (Fast Artifact Pipeline)**: When the user explicitly commands to push to production, the agent MUST NOT trigger `npm run build` on the remote server (which has limited RAM and freezes). Instead, the agent MUST execute the automated fast deployment pipeline locally in the same turn:
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/deploy-production.ps1
  ```
  *(or via `npm run deploy:prod`)*. This builds the bundle locally in ~9s, pushes to Git, SCPs the ~22 MB pre-built `.next` bundle to production, pulls git, and restarts `kalki-web` via PM2 in under 60 seconds.
- **Batching Workflow**: Work accumulates locally across tasks. Multiple fixes will be verified locally and then deployed together in a single batch when requested.

