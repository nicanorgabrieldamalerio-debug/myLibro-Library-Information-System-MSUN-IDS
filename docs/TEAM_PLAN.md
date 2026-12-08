# Team plan
| Member | Screens | Files | DevOps / Docs |
|---|---|---|---|
| A | Admin Login, Student/Faculty Login and Sign-Up, Student/Faculty Dashboard, Book list, Request to borrow, Clearance and history | `src/pages/Auth.jsx`, `src/pages/User.jsx`, `src/App.jsx` | Docker: `Dockerfile`, `nginx.conf`, `.dockerignore`, `docker-compose.yml`, README "Run with Docker" |
| B | Admin Dashboard, Account verification, Accession, Request approval and returns, Disposal, Log History | `src/pages/Admin.jsx`, `src/pages/Disposal.jsx` | CI/CD: `ci.yml`, `vercel.json`, README "Deployment"; owns the Vercel project and the repository |
| C | Inventory, Reports and analytics, e-Book management and viewer | `src/pages/Inventory.jsx`, `Reports.jsx`, `EBooks.jsx`, `src/ui.jsx`, `src/mock/db.js` | Docs: `docs/SRS_TRACEABILITY.md`, `docs/DEFENSE_GUIDE.md`, `API.md`, README features and team table |

## Merge order (keeps CI green)
| # | Who | Pull Request | Reviewer |
|---|---|---|---|
| 0 | B | Initial setup, pushed directly to `main` (empty repository only) | – |
| 1 | B | `ci/add-github-actions`: `ci.yml` + `vercel.json` | A |
| 2 | C | `feature/c-screens`: Inventory, Reports, EBooks, `ui.jsx`, `db.js` | B |
| 3 | B | `feature/b-admin-screens`: `Admin.jsx`, `Disposal.jsx` | A |
| 4 | A | `feature/a-user-screens`: `Auth.jsx`, `User.jsx`, real `App.jsx` (only after 2 and 3 are merged) | C |
| 5 | A | `feature/a-docker`: Docker files + README "Run with Docker" | C |
| 6 | B | `docs/b-deployment`: README "Deployment" with the live link | A |
| 7 | C | `docs/c-docs-and-team`: docs files + README features and team table | B |

Review circle: **A reviews B, B reviews C, C reviews A.** B (the Vercel owner) clicks Merge after the review and a green CI check.

## Rules
- Everyone commits under their own name and email. No fake or backdated commits. The panel checks the history and asks about your commits.
- Nobody commits to `main` except B's first setup commit. Use a branch and a Pull Request for everything else.
- Edit only your own files. For README sections, replace only your own marker line.
- Merge only when CI is green. Commit messages: `feat:`, `fix:`, `docs:`, `chore:`.

## Everyone learns everything
Do each drill once, on your own computer: run the project · read the console (F12) · rebuild Docker (`docker compose up --build -d`) · open the Actions tab and read a run · deploy a personal copy on your own free Vercel account and practise Instant Rollback.
Then: teach-back (each member explains their screens to the others, 15 min each) · bug-fix practice (break something, fix it in under 5 min, explain out loud) · question practice with the Panel Question Guide (answer about another member's part).

## Evidence checklist (each member)
- [ ] At least 4 commits under my own name · [ ] 1 authored and 1 reviewed Pull Request
- [ ] Ran the project and read a console error · [ ] Rebuilt the Docker image · [ ] Read an Actions run
- [ ] Deployed a personal Vercel copy and practised a rollback
- [ ] Can explain every Table 33 screen and the path from `git push` to production
