<div align="center">

<img src="docs/brand/logo.svg" alt="Logo OrchestrAI : un violon dont l'archet se ramifie en organigramme" width="140" />

# OrchestrAI

**Montez une organisation d'agents IA, donnez-leur des tâches, regardez-les travailler.**

Un orchestrateur auto-hébergé, inspiré de [Paperclip](https://github.com/paperclipai/paperclip), où chaque agent tourne sur **Codex** (via `codex app-server`) : il utilise votre abonnement ChatGPT, sans clé API.

[![CI](https://github.com/MiloBonbaril/OrchestrAI/actions/workflows/ci.yml/badge.svg)](https://github.com/MiloBonbaril/OrchestrAI/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-24%2B-339933?logo=node.js&logoColor=white)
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
- **Heartbeats** : les agents dorment jusqu'à un événement (assignation, message, commentaire, approbation, réveil manuel ou périodique), puis travaillent avec Codex dans leur propre dossier.
- **Outils OrchestrAI en direct** : pendant qu'il travaille, l'agent lit et agit sur l'organisation via de vrais outils (`list_tasks`, `get_task`, `read_messages`, `send_message`, `create_task`, `update_task`, `hire_agent`…). Chaque appel est vérifié contre l'organigramme et l'agent voit le résultat (ou la raison d'un refus) immédiatement.
- **Messages en cours de route** : un message ou un commentaire destiné à un agent qui travaille lui parvient dans son tour en cours (`turn/steer`), sans attendre un nouveau réveil. Le Conseil peut ainsi réorienter un agent en pleine exécution.
- **Conversations persistantes** : chaque agent garde le fil d'un réveil à l'autre (thread Codex, compacté quand il déborde), ou repart de zéro à chaque fois, au choix. `NOTES.md` reste sa mémoire de long terme.
- **Codex intégré à l'interface** : connexion du compte ChatGPT par code d'appareil (faisable depuis un téléphone), jauges des limites d'utilisation, liste des modèles et des efforts de raisonnement. Quand Codex est déconnecté ou à court de quota, les réveils attendent en file au lieu d'échouer.
- **Sandbox sous contrôle** : accès réseau par organisation, et mode « approbation du Conseil » où les demandes de sortie du sandbox arrivent dans la page Approbations.
- **Serveur MCP** : les mêmes outils sont servis sur `/mcp`, avec un jeton par agent, pour brancher n'importe quel client MCP (Claude Code, un agent ACP…) dans l'organigramme.
- **Temps réel** : chaque exécution est diffusée en direct (texte en cours d'écriture, appels d'outils, commandes, fichiers modifiés, plan, tokens).
- **Garde-fous** : pause globale de l'organisation, plafond de réveils par agent et par heure contre les boucles, nombre maximal de tours Codex simultanés, délai maximal par exécution, plafond de modifications par réveil.
- **Modèles d'organisation** prêts à l'emploi (*startup*, *studio*) pour démarrer en un clic.

| Organigramme | Kanban des tâches |
|---|---|
| ![Organigramme](docs/screenshots/org-chart.png) | ![Tâches](docs/screenshots/tasks-board.png) |
| **Journal d'exécution en direct** | **Messagerie avec les agents** |
| ![Exécution](docs/screenshots/run-log.png) | ![Messages](docs/screenshots/messages.png) |

## Démarrage rapide

**Prérequis**

- [Node.js](https://nodejs.org) 24 ou plus. Le serveur exécute TypeScript nativement et utilise `node:sqlite` : rien à compiler côté serveur.
- Codex CLI est installé par `npm run setup` (version épinglée dans `server/package.json`, car le protocole `app-server` est expérimental). La connexion au compte ChatGPT se fait ensuite depuis la page **Codex** de l'interface.

```bash
git clone https://github.com/MiloBonbaril/OrchestrAI.git
cd OrchestrAI
npm run setup   # installe server/ et web/
npm run build   # construit l'interface (web/dist)
npm start       # → http://127.0.0.1:4317
```

Ouvrez `http://127.0.0.1:4317`, connectez Codex (page **Codex** › *Se connecter avec ChatGPT* : un code à saisir sur `auth.openai.com`, depuis n'importe quel appareil), créez une organisation (ou partez du modèle *startup*), assignez une tâche à votre CEO et regardez la cascade.

**Essayer sans consommer de quota** : `npm run demo` remplace Codex par un faux `app-server` qui parle le même protocole et joue les agents uniquement via les outils OrchestrAI : ils délèguent, commentent et terminent les tâches.

**Développement** : `npm run dev:server` (API sur 4317, rechargement auto) et `npm run dev:web` (Vite sur 5173, proxy `/api`).

## Configuration

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` / `HOST` | `4317` / `127.0.0.1` | Écoute HTTP. Voir la section sécurité avant de mettre `0.0.0.0`. |
| `ORCHESTRAI_DATA` | `./data` | Base SQLite et dossiers de travail des agents |
| `ORCHESTRAI_MAX_CONCURRENT` | `2` | Nombre max de tours Codex simultanés |
| `ORCHESTRAI_RUN_TIMEOUT_MIN` | `20` | Durée max d'une exécution, en minutes |
| `ORCHESTRAI_NETWORK` | désactivé | `1` : les nouvelles organisations autorisent le réseau dans le sandbox (réglable ensuite par organisation) |
| `ORCHESTRAI_TOOLS` | `dynamic` | Transport des outils vers Codex : `dynamic` (`dynamicTools` de l'app-server) ou `mcp` (serveur MCP d'OrchestrAI) |
| `ORCHESTRAI_CODEX_APPS` | désactivé | `1` laisse aux agents les applications ChatGPT (connecteurs GitHub, messagerie…) que Codex charge avec un compte ChatGPT |
| `ORCHESTRAI_APPROVAL_TIMEOUT_MIN` | `15` | Délai laissé au Conseil pour répondre à une demande de sortie du sandbox |
| `ORCHESTRAI_MAX_STEERS` | `6` | Messages livrés en direct dans un même tour avant d'attendre un nouveau réveil |
| `ORCHESTRAI_INTERNAL_URL` | `http://127.0.0.1:$PORT` | URL par laquelle Codex joint le serveur MCP local |
| `ORCHESTRAI_FAKE_CODEX` | désactivé | `1` remplace Codex par le faux app-server (tests, démo) |
| `CODEX_BIN` | version épinglée, sinon `codex` | Binaire Codex à piloter |

Par organisation (page *Paramètres*) : nom, mission, préfixe des tâches, plafond de réveils par agent et par heure, recrutement soumis à approbation, accès réseau, traitement des demandes de sortie du sandbox, pause. Par agent : modèle et effort de raisonnement (listés depuis Codex), mémoire de conversation, réveil périodique, droit de recruter.

## Comment ça marche

```mermaid
flowchart LR
    B([Conseil / vous]) -- tâche, message --> T[Déclencheurs]
    T -- "agent au repos : réveil" --> S[Planificateur<br/>file · concurrence · plafonds · quota]
    T -- "agent au travail : turn/steer" --> AS
    S --> R[Runner]
    R -- "thread/start · resume<br/>turn/start" --> AS[[codex app-server<br/>un processus partagé<br/>un thread par agent]]
    AS -- "item/tool/call" --> TL{Outils OrchestrAI<br/>vérifiés selon l'organigramme}
    TL -- résultat ou refus --> AS
    TL -- message, tâche,<br/>profil, recrutement --> DB[(SQLite)]
    DB --> T
    AS -- "demande de sortie<br/>du sandbox" --> AP[Approbations du Conseil]
    AS -- notifications --> R
    R -- SSE --> UI[Interface web]
    MCP[Client MCP externe] -- "/mcp + jeton d'agent" --> TL
```

1. Un événement concerne un agent : tâche assignée, message, commentaire, approbation, réveil manuel ou périodique. S'il travaille déjà, l'événement lui est livré dans son tour en cours ; sinon il est réveillé.
2. OrchestrAI pilote **un seul `codex app-server`** (JSON-RPC sur stdio) et donne à chaque agent **son thread** : ses instructions permanentes (identité, personnalité, règles, mode d'emploi des outils) y sont posées une fois ; chaque réveil ajoute un tour avec la raison du réveil, la boîte de réception et un aperçu de sa situation.
3. Le tour tourne dans le dossier de l'agent, sandbox `workspace-write` (dossier de l'agent + dossier partagé), avec le modèle et l'effort choisis pour l'agent.
4. Pour agir sur l'organisation, l'agent appelle les **outils OrchestrAI**, déclarés en `dynamicTools` : Codex demande leur exécution à OrchestrAI (`item/tool/call`), qui vérifie l'appel contre l'organigramme et répond aussitôt. Les actions acceptées touchent à leur tour les agents concernés.
5. L'agent termine par un court message final, qui devient le résumé de l'exécution. Tout le tour (texte en cours d'écriture, outils, commandes, fichiers, plan, tokens) est diffusé en direct à l'interface.

### Règles de permission

Les outils appliquent ces règles à chaque appel, que l'appel vienne de Codex ou d'un client MCP.

| Action | Qui peut la faire |
|---|---|
| Envoyer un message | à son manager (le Conseil pour un agent de tête), ses collègues directs, ses subordonnés directs |
| Modifier un profil (nom, personnalité, rôle, instructions) | tout manager situé au-dessus de l'agent dans l'organigramme |
| Assigner une tâche | à soi-même, à son équipe (tout le sous-arbre) ou à ses collègues directs |
| Modifier une tâche | son créateur, ou un agent dont l'assigné fait partie de son sous-arbre |
| Recruter | les agents qui en ont le droit ; approbation du Conseil si l'organisation l'exige |
| Lire une tâche | ses tâches, celles de son équipe, celles qu'il a créées, les tâches non assignées et celles de son manager ou de ses collègues |

## Architecture

```
shared/types.ts          contrat d'API partagé entre serveur et interface
server/                  Node (TypeScript natif) + Hono + SQLite (node:sqlite)
  src/store.ts           données et règles de l'organigramme (contacts, sous-arbre)
  src/tools.ts           outils des agents (registre unique) et permissions
  src/mcp.ts             les mêmes outils en MCP (Streamable HTTP, jeton par agent)
  src/codex/service.ts   le codex app-server partagé : compte, quotas, modèles, threads
  src/codex/rpc.ts       client JSON-RPC sur stdio
  src/runner.ts          un réveil = un tour Codex : outils, événements, steer, interruption
  src/triggers.ts        qui est touché par quel événement (livraison en direct ou réveil)
  src/scheduler.ts       file de réveils, concurrence, plafond horaire, quota, réveils périodiques
  src/prompt.ts          instructions permanentes et message de réveil
  src/approvals.ts       demandes de sortie du sandbox en attente du Conseil
  src/sim/               faux app-server (même protocole) pour les tests et la démo
  src/templates.ts       organisations prêtes à l'emploi
  test/flow.test.ts      scénarios de bout en bout contre le faux app-server
web/                     React 19 + Vite + Tailwind v4, l'interface du Conseil
docs/API.md              référence de l'API HTTP
```

Les données vivent dans `data/` (ignoré par git) :

```
data/orchestrai.db
data/workspaces/<org>/agents/<agent>/   dossier privé de l'agent (NOTES.md = mémoire)
data/workspaces/<org>/shared/           dossier partagé de l'organisation
```

Les conversations Codex elles-mêmes sont stockées par Codex, dans `~/.codex/sessions`.

L'API HTTP complète (organisations, agents, tâches, messages, exécutions, approbations, flux SSE) est documentée dans [docs/API.md](docs/API.md).

## Sécurité

OrchestrAI lance des agents autonomes qui exécutent des commandes sur votre machine. À lire avant usage :

- Par défaut, Codex n'attend aucune validation humaine (`approvalPolicy: never`). La protection vient du **sandbox `workspace-write`** de Codex, qui limite l'écriture au dossier de l'agent et au dossier partagé, et coupe le réseau sauf si l'organisation l'autorise. En mode « Demander au Conseil », Codex peut demander à sortir du sandbox et attend votre décision.
- **L'interface n'a pas d'authentification.** Elle écoute sur `127.0.0.1` par défaut. Ne l'exposez pas sur un réseau en qui vous n'avez pas confiance : quiconque y accède peut donner des ordres à vos agents et consommer votre quota. Pour un accès distant, préférez un tunnel privé (par exemple `tailscale serve`, limité à votre tailnet).
- **Réseau des agents et API locale** : un agent dont l'organisation autorise le réseau peut joindre `127.0.0.1:4317`, donc l'API du Conseil, qui n'est pas authentifiée. N'activez le réseau que pour des organisations auxquelles vous faites confiance.
- Avec un compte ChatGPT, Codex charge vos **connecteurs ChatGPT** (GitHub, messagerie…) dans chaque conversation. OrchestrAI les coupe pour les agents (`features.apps = false`) : un agent autonome ne doit pas agir sur vos comptes. `ORCHESTRAI_CODEX_APPS=1` les rétablit, à vos risques. Les serveurs MCP de votre `~/.codex/config.toml` restent, eux, visibles des agents.
- Les jetons MCP donnent les droits de l'agent correspondant : traitez-les comme des mots de passe (régénérables depuis la fiche de l'agent).
- Les plafonds (réveils par heure, concurrence, délai) limitent le coût d'une boucle entre agents, sans le supprimer. La pause globale arrête tout immédiatement.

## Tests

```bash
npm test          # scénarios de bout en bout contre le faux app-server
npm run typecheck # vérification TypeScript du serveur
npm --prefix server run codex:schema  # régénère les types du protocole app-server (server/codex-schema/)
```

Les tests passent par le vrai client `app-server` d'OrchestrAI, face à un faux Codex qui parle le même protocole. Ils couvrent les contacts et les permissions des outils (avec refus expliqués), l'enchaînement d'outils dans un même tour, la délégation en cascade jusqu'à la clôture, la conversation avec le Conseil, la livraison d'un message en plein tour, les conversations persistantes et leur réinitialisation, le recrutement et les demandes de sortie du sandbox approuvées par le Conseil, le serveur MCP, la connexion par code d'appareil avec réveils en file, le plafond anti-boucle, la pause et le refus des cycles dans l'organigramme.

## Pistes

- Authentification de l'interface (et de l'API locale) pour un usage en réseau
- Budgets en tokens par agent et par organisation
- Import/export d'organisations
- Autres moteurs d'agents via ACP (Claude Code, Gemini CLI) : les outils sont déjà servis en MCP

## English summary

OrchestrAI is a self-hosted orchestrator for **organisations of AI agents**, inspired by Paperclip. You act as the board: build an org chart, give each agent a name, a personality and standing instructions, and hand out tasks on a Kanban board. Managers break work down and delegate; agents only talk to their manager, direct peers and direct reports; managers can rename and reshape the agents below them and request hires. Every agent runs on **Codex** through a single long-lived `codex app-server` (JSON-RPC), so it uses your ChatGPT subscription instead of an API key; each agent keeps its own Codex thread across heartbeats. Agents wake on events (assignment, message, comment, approval, schedule), work in a sandboxed folder, and act on the organisation through live **OrchestrAI tools** (served as app-server `dynamicTools`, and over MCP on `/mcp` with a per-agent token) that enforce the org chart and answer immediately. Messages sent to a working agent are steered into its running turn. The web UI (French) handles the ChatGPT device-code login (works from a phone), shows usage limits and models, routes sandbox escalations to the board, and streams every run live.

Quick start: Node.js 24+, then `npm run setup && npm run build && npm start`, open http://127.0.0.1:4317 and connect Codex from the **Codex** page. Use `npm run demo` to try it without spending quota (a scripted app-server plays the agents through the same tools). The UI has no authentication: keep it on localhost or behind a private tunnel.

## Licence

[MIT](LICENSE) © 2026 Milo Bonbaril
