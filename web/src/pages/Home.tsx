import { Navigate } from "react-router";
import { api } from "../api.ts";
import { LAST_ORG_KEY } from "../components/Layout.tsx";
import { ErrorBox, Loading } from "../components/ui.tsx";
import { useResource } from "../hooks.ts";
import Onboarding from "./Onboarding.tsx";

/** `/`: onboarding when no org exists, otherwise redirect to the last used org. */
export default function Home() {
  const orgs = useResource(() => api.listOrgs(), []);
  if (orgs.loading && !orgs.data) return <Loading label="Connexion au serveur…" />;
  if (orgs.error && !orgs.data)
    return (
      <div className="mx-auto max-w-md p-6">
        <ErrorBox message={`Impossible de joindre le serveur OrchestrAI : ${orgs.error}`} onRetry={orgs.reload} />
      </div>
    );
  const list = orgs.data ?? [];
  if (list.length === 0) return <Onboarding hasOrgs={false} />;
  let last: string | null = null;
  try {
    last = localStorage.getItem(LAST_ORG_KEY);
  } catch {
    /* ignore */
  }
  const target = list.find((o) => o.id === last) ?? list[0]!;
  return <Navigate to={`/o/${target.id}`} replace />;
}
