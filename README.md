AOS26

# Abacus Online (Markitech)

An online test system for abacus academies, run by Markitech. This repo holds
the design (`design/`) and the code for the **Markitech owner website**:

| Folder | What it is |
|--------|-----------|
| `back/` | Express API (Node 22), talks to PostgreSQL on Supabase |
| `front/` | React website (Vite + Tailwind CSS), built from the Figma design |
| `design/` | The 10 design steps and the modules. Start at `design/AOS26-00-overview.md` |
| `render.yaml` | Render Blueprint: creates the API and the website on Render |

**How to run it on your PC, and how to put it online:** see
[AOS26-dev-setup.md](AOS26-dev-setup.md).

The `back/` and `front/` folders follow the same layout as the team's Abacus
repo (routes, controllers, services, models on the API; pages by feature,
components, context and api on the website). The map is in section 8 of the guide.

Quick start (after the one-time set-up in that guide):

```bash
npm run setup      # install everything
npm run dev        # API on http://localhost:4000, website on http://localhost:5173
```
