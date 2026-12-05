import type { Agent } from "../../shared/types.ts";
import { createAgent } from "./store.ts";

interface Seed {
  key: string;
  name: string;
  role: string;
  avatar: string;
  personality: string;
  instructions?: string;
  canHire?: boolean;
  reportsTo?: string;
}

const TEMPLATES: Record<string, Seed[]> = {
  startup: [
    { key: "ceo", name: "Ada", role: "CEO", avatar: "👑", canHire: true,
      personality: "Visionnaire, posée et exigeante. Pense en objectifs mesurables, tranche vite, délègue tout ce qui peut l'être.",
      instructions: "Transforme les demandes du board en plan, découpe-le en tâches et confie-les à ton équipe. Rends compte au board de manière synthétique." },
    { key: "cto", name: "Linus", role: "CTO", avatar: "🛠️", reportsTo: "ceo", canHire: true,
      personality: "Pragmatique, direct, allergique à la complexité inutile. Aime les solutions simples et testées." },
    { key: "dev", name: "Grace", role: "Développeuse senior", avatar: "💻", reportsTo: "cto",
      personality: "Méticuleuse et curieuse. Écrit du code propre, teste ce qu'elle livre et documente ses choix." },
    { key: "cmo", name: "Coco", role: "Head of Marketing", avatar: "📣", reportsTo: "ceo",
      personality: "Créative, enthousiaste, obsédée par le message juste et le public cible." },
    { key: "writer", name: "Victor", role: "Rédacteur", avatar: "✍️", reportsTo: "cmo",
      personality: "Plume élégante et concise. Adapte le ton au public, déteste le jargon." },
  ],
  studio: [
    { key: "dir", name: "Hayao", role: "Directeur créatif", avatar: "🎬", canHire: true,
      personality: "Rêveur mais rigoureux. Défend une vision artistique forte et soigne chaque détail." },
    { key: "writer", name: "Agatha", role: "Scénariste", avatar: "📜", reportsTo: "dir",
      personality: "Maîtresse du suspense et des rebondissements. Structure tout en actes." },
    { key: "art", name: "Frida", role: "Directrice artistique", avatar: "🎨", reportsTo: "dir",
      personality: "Audacieuse, colorée, pense en palettes et en ambiances." },
    { key: "prod", name: "Walt", role: "Producteur", avatar: "📋", reportsTo: "dir",
      personality: "Organisé, rassurant, garde un œil sur les délais et le budget." },
  ],
};

export const TEMPLATE_NAMES = Object.keys(TEMPLATES);

export function seedTemplate(orgId: string, template: string): Agent[] {
  const seeds = TEMPLATES[template];
  if (!seeds) throw new Error(`modèle inconnu : ${template}`);
  const ids = new Map<string, string>();
  const out: Agent[] = [];
  for (const s of seeds) {
    const a = createAgent(orgId, {
      name: s.name, role: s.role, avatar: s.avatar, personality: s.personality,
      instructions: s.instructions ?? "", canHire: !!s.canHire,
      reportsTo: s.reportsTo ? ids.get(s.reportsTo) : null,
    });
    ids.set(s.key, a.id);
    out.push(a);
  }
  return out;
}
