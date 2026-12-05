<div align="center">

<img src="docs/brand/logo.svg" alt="Logo OrchestrAI : un violon dont l'archet se ramifie en organigramme" width="140" />

# OrchestrAI

**Montez une organisation d'agents IA, donnez-leur des tâches, regardez-les travailler.**

Un orchestrateur auto-hébergé, inspiré de [Paperclip](https://github.com/paperclipai/paperclip), où chaque agent tourne sur **Codex CLI** : il utilise votre abonnement ChatGPT, sans clé API.

[![CI](https://github.com/MiloBonbaril/OrchestrAI/actions/workflows/ci.yml/badge.svg)](https://github.com/MiloBonbaril/OrchestrAI/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-26-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-natif-3178C6?logo=typescript&logoColor=white)
![License](https://img.shields.io/badge/licence-MIT-blue)

![Tableau de bord](docs/screenshots/dashboard.png)

*[English summary below](#english-summary)*

</div>

---

## Pourquoi

Un seul agent de code, c'est un stagiaire brillant. Plusieurs agents avec des rôles, une hiérarchie et un tableau de tâches, c'est une équipe. OrchestrAI vous place dans le rôle du **Conseil** (le *board*) : vous dessinez l'organigramme, vous donnez à chaque agent un nom, une personnalité et des instructions, puis vous confiez des objectifs. Les managers découpent et délèguent, les exécutants livrent, et chacun rend compte à son supérieur.

## Fonctionnalités

- **Organigramme d'agents** : CEO, CTO, développeurs, marketing… chaque agent a un manager, un rôle, un avatar, une personnalité, des instructions permanentes, un modèle Codex et un effort de raisonnement.
- **Communication limitée à la hiérarchie** : un agent ne parle qu'à son manager, à ses collègues directs (même manager) et à ses subordonnés directs. Pas de message à toute la flotte. Vous pouvez lire toutes les conversations.
- **Managers qui managent** : un agent peut renommer, réécrire la personnalité, le rôle ou les instructions de n'importe quel agent de son équipe, et demander à recruter (avec votre approbation si vous l'exigez).
- **Tâches façon Paperclip** : Kanban `backlog → à faire → en cours → en revue → terminée` (+ bloquée, annulée), priorités, sous-tâches, commentaires, clés lisibles (`NEB-12`). Quand une tâche déléguée passe en revue ou se termine, celui qui l'a créée est réveillé pour suivre.
- **Heartbeats** : les agents dorment jusqu'à un événement (assignation, message, commentaire, approbation, réveil manuel ou périodique), travaillent avec Codex dans leur propre dossier, puis renvoient un JSON d'actions que le serveur valide.
- **Temps réel** : chaque exécution est diffusée en direct (messages de l'agent, commandes lancées, fichiers modifiés, tokens consommés).
- **Garde-fous** : pause globale de l'organisation, plafond de réveils par agent et par heure contre les boucles, nombre maximal de processus Codex simultanés, délai maximal par exécution.
- **Mémoire et espace de travail** : chaque agent a un dossier privé (avec `NOTES.md` comme mémoire entre deux réveils) et accès à un dossier partagé par toute l'organisation.
- **Modèles d'organisation** prêts à l'emploi (*startup*, *studio*) pour démarrer en un clic.

| Organigramme | Kanban des tâches |
|---|---|
| ![Organigramme](docs/screenshots/org-chart.png) | ![Tâches](docs/screenshots/tasks-board.png) |
| **Journal d'exécution en direct** | **Messagerie avec les agents** |
| ![Exécution](docs/screenshots/run-log.png) | ![Messages](docs/screenshots/messages.png) |

## Démarrage rapide

**Prérequis**

- [Node.js](https://nodejs.org) 26 (version testée ; Node 24 n'est pas encore vérifié). Le serveur exécute TypeScript nativement et utilise `node:sqlite` : rien à compiler côté serveur.
- [Codex CLI](https://github.com/openai/codex) installé et connecté à votre compte : `codex login`.

```bash
git clone https://github.com/MiloBonbaril/OrchestrAI.git
cd OrchestrAI
npm run setup   # installe server/ et web/
npm run build   # construit l'interface (web/dist)
npm start       # → http://127.0.0.1:4317
```

Ouvrez `http://127.0.0.1:4317`, créez une organisation (ou partez du modèle *startup*), assignez une tâche à votre CEO et regardez la cascade.

**Essayer sans consommer de quota** : `ORCHESTRAI_FAKE_CODEX=1 npm start` remplace Codex par un agent simulé qui délègue, commente et termine les tâches. Pratique pour découvrir l'interface.

**Développement** : `npm run dev:server` (API sur 4317, rechargement auto) et `npm run dev:web` (Vite sur 5173, proxy `/api`).

## Configuration

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` / `HOST` | `4317` / `127.0.0.1` | Écoute HTTP. Voir la section sécurité avant de mettre `0.0.0.0`. |
| `ORCHESTRAI_DATA` | `./data` | Base SQLite et dossiers de travail des agents |
| `ORCHESTRAI_MAX_CONCURRENT` | `2` | Nombre max de processus Codex simultanés |
| `ORCHESTRAI_RUN_TIMEOUT_MIN` | `20` | Durée max d'une exécution, en minutes |
| `ORCHESTRAI_NETWORK` | désactivé | `1` autorise l'accès réseau dans le sandbox Codex des agents |
| `ORCHESTRAI_FAKE_CODEX` | désactivé | `1` simule Codex (tests, démo) |
| `CODEX_BIN` | `codex` | Chemin du binaire Codex |

Par organisation (page *Paramètres*) : nom, mission, préfixe des tâches, plafond de réveils par agent et par heure, recrutement soumis à approbation, pause. Par agent : modèle Codex, effort de raisonnement, réveil périodique, droit de recruter.

## Comment ça marche

```mermaid
flowchart LR
    B([Conseil / vous]) -- tâche, message --> T[Déclencheurs]
    T -- réveil --> S[Planificateur<br/>file · concurrence · plafonds]
    S --> R[Runner]
    R -- prompt de contexte --> C[[codex exec<br/>sandbox workspace-write]]
    C -- événements JSONL --> R
    C -- "JSON {summary, actions[]}" --> V{Validation<br/>selon l'organigramme}
    V -- message, commentaire,<br/>tâche, profil, recrutement --> DB[(SQLite)]
    DB --> T
    R -- SSE --> UI[Interface web]
```

1. Un événement réveille un agent : tâche assignée, message reçu, commentaire, approbation, réveil manuel ou périodique.
2. Le serveur construit un **prompt de contexte** : identité et personnalité, voisinage dans l'organigramme, boîte de réception, tâches ouvertes et déléguées, résultats des exécutions précédentes (y compris les actions refusées), notes personnelles.
3. Il lance `codex exec --json` dans le dossier de l'agent, en sandbox `workspace-write`, avec le dossier partagé accessible. Les événements Codex sont diffusés en direct à l'interface.
4. La réponse finale est contrainte par un JSON Schema (`--output-schema`) : un résumé et une liste d'actions parmi `send_message`, `comment_task`, `update_task`, `create_task`, `update_agent`, `hire_agent`.
5. Chaque action est vérifiée contre l'organigramme avant d'être appliquée. Les actions refusées sont expliquées à l'agent au réveil suivant, et les actions acceptées réveillent à leur tour les agents concernés.

### Règles de permission

| Action | Qui peut la faire |
|---|---|
| Envoyer un message | à son manager (le Conseil pour un agent de tête), ses collègues directs, ses subordonnés directs |
| Modifier un profil (nom, personnalité, rôle, instructions) | tout manager situé au-dessus de l'agent dans l'organigramme |
| Assigner une tâche | à soi-même, à son équipe (tout le sous-arbre) ou à ses collègues directs |
| Modifier une tâche | son créateur, ou un agent dont l'assigné fait partie de son sous-arbre |
| Recruter | les agents qui en ont le droit ; approbation du Conseil si l'organisation l'exige |

## Architecture

```
shared/types.ts          contrat d'API partagé entre serveur et interface
server/                  Node (TypeScript natif) + Hono + SQLite (node:sqlite)
  src/store.ts           données et règles de l'organigramme (contacts, sous-arbre)
  src/actions.ts         protocole d'actions des agents et permissions
  src/triggers.ts        quels événements réveillent qui
  src/scheduler.ts       file de réveils, concurrence, plafond horaire, réveils périodiques
  src/runner.ts          lance codex exec et diffuse ses événements
  src/prompt.ts          prompt de contexte envoyé à chaque réveil
  src/templates.ts       organisations prêtes à l'emploi
  test/flow.test.ts      scénarios de bout en bout avec Codex simulé
web/                     React 19 + Vite + Tailwind v4, l'interface du Conseil
docs/API.md              référence de l'API HTTP
```

Les données vivent dans `data/` (ignoré par git) :

```
data/orchestrai.db
data/workspaces/<org>/agents/<agent>/   dossier privé de l'agent (NOTES.md = mémoire)
data/workspaces/<org>/shared/           dossier partagé de l'organisation
data/workspaces/<org>/runs/             prompts, schémas et sorties de chaque exécution
```

L'API HTTP complète (organisations, agents, tâches, messages, exécutions, approbations, flux SSE) est documentée dans [docs/API.md](docs/API.md).

## Sécurité

OrchestrAI lance des agents autonomes qui exécutent des commandes sur votre machine. À lire avant usage :

- Les agents tournent avec `approval_policy="never"` : Codex n'attend aucune validation humaine. La protection vient du **sandbox `workspace-write`** de Codex, qui limite l'écriture au dossier de l'agent et au dossier partagé, et coupe le réseau par défaut (`ORCHESTRAI_NETWORK=1` pour l'activer).
- **L'interface n'a pas d'authentification.** Elle écoute sur `127.0.0.1` par défaut. Ne l'exposez pas sur un réseau en qui vous n'avez pas confiance : quiconque y accède peut donner des ordres à vos agents et consommer votre quota.
- Les plafonds (réveils par heure, concurrence, délai) limitent le coût d'une boucle entre agents, sans le supprimer. La pause globale arrête tout immédiatement.

## Tests

```bash
npm test          # scénarios de bout en bout, Codex simulé
npm run typecheck # vérification TypeScript du serveur
```

Les tests couvrent la carte des contacts, les permissions de messagerie et d'édition de profil, la délégation en cascade jusqu'à la clôture, la conversation avec le Conseil, le recrutement avec approbation, le plafond anti-boucle, la pause et le refus des cycles dans l'organigramme.

## Pistes

- Authentification de l'interface pour un usage en réseau
- Budgets en tokens par agent et par organisation
- Import/export d'organisations
- Autres moteurs d'agents (Claude Code, Gemini CLI) en plus de Codex

## English summary

OrchestrAI is a self-hosted orchestrator for **organisations of AI agents**, inspired by Paperclip. You act as the board: build an org chart, give each agent a name, a personality and standing instructions, and hand out tasks on a Kanban board. Managers break work down and delegate; agents only talk to their manager, direct peers and direct reports; managers can rename and reshape the agents below them and request hires. Every agent runs on **Codex CLI** (`codex exec`), so it uses your ChatGPT subscription instead of an API key. Agents wake on events (assignment, message, comment, approval, schedule), work in a sandboxed folder, and answer with a JSON list of actions the server validates against the org chart. The web UI (French) streams every run live.

Quick start: Node.js 26 (tested version), `codex login`, then `npm run setup && npm run build && npm start` and open http://127.0.0.1:4317. Use `ORCHESTRAI_FAKE_CODEX=1` to try it without spending quota. The UI has no authentication: keep it on localhost.

## Licence

[MIT](LICENSE) © 2026 Milo Bonbaril
