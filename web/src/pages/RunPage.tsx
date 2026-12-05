import { Link, useParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { RunDetailView } from "../components/RunDetailView.tsx";
import { useOrg } from "../org.tsx";

/** Standalone, linkable view of one run (linked from the dashboard and the activity log). */
export default function RunPage() {
  const { runId = "" } = useParams();
  const { orgId } = useOrg();
  return (
    <div>
      <Link to={`/o/${orgId}/agents`} className="mb-3 inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
        <ArrowLeft size={13} /> Agents
      </Link>
      <h1 className="h-page mb-4">Exécution</h1>
      <RunDetailView runId={runId} />
    </div>
  );
}
