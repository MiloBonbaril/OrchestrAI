import { BrowserRouter, Link, Route, Routes } from "react-router";
import { ConfirmProvider } from "./components/Confirm.tsx";
import { OrgLayout } from "./components/Layout.tsx";
import { ToastProvider } from "./components/Toast.tsx";
import ActivityPage from "./pages/ActivityPage.tsx";
import AgentDetail from "./pages/AgentDetail.tsx";
import AgentsPage from "./pages/AgentsPage.tsx";
import CodexPage from "./pages/CodexPage.tsx";
import StandaloneCodex from "./pages/StandaloneCodex.tsx";
import ApprovalsPage from "./pages/ApprovalsPage.tsx";
import Dashboard from "./pages/Dashboard.tsx";
import Home from "./pages/Home.tsx";
import MessagesPage from "./pages/MessagesPage.tsx";
import Onboarding from "./pages/Onboarding.tsx";
import OrgChartPage from "./pages/OrgChartPage.tsx";
import RunPage from "./pages/RunPage.tsx";
import SettingsPage from "./pages/SettingsPage.tsx";
import TaskDetailPage from "./pages/TaskDetailPage.tsx";
import TasksPage from "./pages/TasksPage.tsx";

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <ConfirmProvider>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/new" element={<Onboarding hasOrgs />} />
            <Route path="/codex" element={<StandaloneCodex />} />
            <Route path="/o/:orgId" element={<OrgLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="organigramme" element={<OrgChartPage />} />
              <Route path="agents" element={<AgentsPage />} />
              <Route path="agents/:agentId" element={<AgentDetail />} />
              <Route path="runs/:runId" element={<RunPage />} />
              <Route path="taches" element={<TasksPage />} />
              <Route path="taches/:taskId" element={<TaskDetailPage />} />
              <Route path="messages" element={<MessagesPage />} />
              <Route path="messages/:a/:b" element={<MessagesPage />} />
              <Route path="activite" element={<ActivityPage />} />
              <Route path="approbations" element={<ApprovalsPage />} />
              <Route path="codex" element={<CodexPage />} />
              <Route path="parametres" element={<SettingsPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

function NotFound() {
  return (
    <div className="flex flex-col items-center gap-3 p-10 text-center">
      <div className="text-lg font-semibold">Page introuvable</div>
      <Link to="/" className="btn btn-primary">
        Retour à l'accueil
      </Link>
    </div>
  );
}
