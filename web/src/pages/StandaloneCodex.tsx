import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";
import { useLiveConnection } from "../live.ts";
import { SystemProvider } from "../system.tsx";
import CodexPage from "./CodexPage.tsx";

/** `/codex`: the Codex page outside any organisation (first launch, login from a phone). */
export default function StandaloneCodex() {
  useLiveConnection(null);
  return (
    <SystemProvider>
      <div className="mx-auto w-full max-w-4xl p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:p-6">
        <Link to="/" className="mb-3 inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
          <ArrowLeft size={13} /> OrchestrAI
        </Link>
        <CodexPage />
      </div>
    </SystemProvider>
  );
}
