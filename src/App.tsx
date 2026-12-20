import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Briefcase,
  Building2,
  FileText,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { ClientsView } from './components/ClientsView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FieldMobileMode } from './components/FieldMobileMode';
import { JobDetailView } from './components/JobDetailView';
import { JobsListView } from './components/JobsListView';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { PropertiesView } from './components/PropertiesView';
import { TeamAndAuditView } from './components/TeamAndAuditView';
import { TemplatesLibraryView } from './components/TemplatesLibraryView';
import {
  fetchOrganization,
  getOrCreateUserProfile,
  listAuditLogs,
  listClients,
  listJobs,
  listMembers,
  listOrgTemplates,
  listProfessionals,
  listProperties,
  seedExplicitDemoData,
} from './lib/dataService';
import { auth, logOutUser, testFirestoreConnection } from './lib/firebase';
import { listOfflineItems, type OfflineQueueItem } from './lib/offlineSync';
import {
  ROLE_LABELS,
  type AuditLog,
  type Client,
  type JobModality,
  type MemberRole,
  type OrgMember,
  type Organization,
  type Professional,
  type Property,
  type ReportTemplate,
  type TechnicalJob,
} from './types/domain';

type NavKey =
  | 'dashboard'
  | 'jobs'
  | 'clients'
  | 'properties'
  | 'field'
  | 'templates'
  | 'team';

const NAV_ITEMS: Array<{ key: NavKey; label: string; shortLabel: string; icon: typeof LayoutDashboard }> = [
  { key: 'dashboard', label: 'Painel', shortLabel: 'Painel', icon: LayoutDashboard },
  { key: 'jobs', label: 'Trabalhos', shortLabel: 'Trabalhos', icon: Briefcase },
  { key: 'clients', label: 'Clientes', shortLabel: 'Clientes', icon: Users },
  { key: 'properties', label: 'Imóveis', shortLabel: 'Imóveis', icon: Building2 },
  { key: 'field', label: 'Modo Campo', shortLabel: 'Campo', icon: Smartphone },
  { key: 'templates', label: 'Modelos e Normas', shortLabel: 'Modelos', icon: FileText },
  { key: 'team', label: 'Equipe e Auditoria', shortLabel: 'Equipe', icon: ShieldCheck },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [availableOrgs, setAvailableOrgs] = useState<Organization[]>([]);
  const [activeOrg, setActiveOrg] = useState<Organization | null>(null);
  const [role, setRole] = useState<MemberRole>('admin');

  const [nav, setNav] = useState<NavKey>('dashboard');
  const [selectedJob, setSelectedJob] = useState<TechnicalJob | null>(null);
  const [initialCreateModality, setInitialCreateModality] = useState<JobModality | null>(null);

  const [clients, setClients] = useState<Client[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [jobs, setJobs] = useState<TechnicalJob[]>([]);
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>([]);
  const [loadingOrgData, setLoadingOrgData] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        try {
          const profile = await getOrCreateUserProfile();
          const orgIds = Array.from(
            new Set([...(profile?.orgIds ?? []), ...(profile?.defaultOrgId ? [profile.defaultOrgId] : [])]),
          );
          const loadedOrgs: Organization[] = [];
          for (const oid of orgIds) {
            try {
              const o = await fetchOrganization(oid);
              if (o) loadedOrgs.push(o);
            } catch {
              // ignore inaccessible org id
            }
          }
          setAvailableOrgs(loadedOrgs);
          if (loadedOrgs.length > 0) {
            const preferred = loadedOrgs.find((o) => o.id === profile?.defaultOrgId) ?? loadedOrgs[0];
            setActiveOrg(preferred);
          }
        } catch (err) {
          console.error('Erro ao carregar perfil:', err);
        }
      } else {
        setActiveOrg(null);
        setAvailableOrgs([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshQueue = useCallback(async () => {
    if (!activeOrg) return;
    const q = await listOfflineItems(activeOrg.id);
    setOfflineQueue(q);
  }, [activeOrg]);

  const refreshOrgData = useCallback(async () => {
    if (!activeOrg || !user) return;
    setLoadingOrgData(true);
    try {
      const [cli, prop, jbs, profs, mems, tpls] = await Promise.all([
        listClients(activeOrg.id),
        listProperties(activeOrg.id),
        listJobs(activeOrg.id),
        listProfessionals(activeOrg.id),
        listMembers(activeOrg.id),
        listOrgTemplates(activeOrg.id),
      ]);
      setClients(cli);
      setProperties(prop);
      setJobs(jbs);
      setProfessionals(profs);
      setMembers(mems);
      setTemplates(tpls);

      const me = mems.find((m) => m.uid === user.uid);
      const myRole = me?.role ?? 'colaborador';
      setRole(myRole);

      if (myRole === 'admin' || myRole === 'revisor') {
        try {
          const logs = await listAuditLogs(activeOrg.id);
          setAuditLogs(logs);
        } catch {
          setAuditLogs([]);
        }
      } else {
        setAuditLogs([]);
      }

      if (selectedJob) {
        const updated = jbs.find((j) => j.id === selectedJob.id);
        if (updated) setSelectedJob(updated);
      }

      await refreshQueue();
    } catch (err) {
      console.error('Erro ao sincronizar dados da organização:', err);
    } finally {
      setLoadingOrgData(false);
    }
  }, [activeOrg, user, selectedJob?.id, refreshQueue]);

  useEffect(() => {
    if (activeOrg) {
      refreshOrgData();
    }
  }, [activeOrg?.id]);

  const handleLoadDemo = async () => {
    if (!activeOrg) return;
    setLoadingDemo(true);
    try {
      await seedExplicitDemoData(activeOrg.id);
      await refreshOrgData();
    } catch (err) {
      console.error('Erro ao carregar dados demo:', err);
    } finally {
      setLoadingDemo(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-600">
        Carregando plataforma...
      </div>
    );
  }

  if (!user) {
    return (
      <ErrorBoundary>
        <AuthGate mode="login" onOrgReady={(org) => setActiveOrg(org)} />
      </ErrorBoundary>
    );
  }

  if (!activeOrg) {
    return (
      <ErrorBoundary>
        <AuthGate
          mode="onboarding"
          availableOrgs={availableOrgs}
          onSelectOrg={(org) => setActiveOrg(org)}
          onOrgReady={(org) => {
            setAvailableOrgs((prev) => [...prev, org]);
            setActiveOrg(org);
          }}
        />
      </ErrorBoundary>
    );
  }

  const activeNavLabel = selectedJob
    ? selectedJob.code || 'Trabalho técnico'
    : NAV_ITEMS.find((n) => n.key === nav)?.label ?? 'Painel';

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-slate-900 text-slate-200 border-r border-slate-800">
          <div className="px-5 h-16 flex items-center border-b border-slate-800">
            <span className="font-display text-lg font-semibold text-white tracking-tight">
              BaseTécnica
            </span>
          </div>

          <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = nav === item.key && !selectedJob;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setSelectedJob(null);
                    setNav(item.key);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-800 space-y-3">
            <div className="text-xs">
              <p className="font-medium text-white truncate">{activeOrg.name}</p>
              <p className="text-slate-400 truncate mt-0.5">{ROLE_LABELS[role]} · {user.email}</p>
            </div>
            <button
              type="button"
              onClick={() => logOutUser()}
              className="w-full flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair da conta
            </button>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex-1 lg:pl-60 flex flex-col min-h-screen">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display font-semibold text-slate-900 lg:hidden whitespace-nowrap">
                BaseTécnica
              </span>
              <span className="text-slate-300 lg:hidden">/</span>
              <span className="text-sm font-medium text-slate-700 truncate">
                {activeNavLabel}
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <PWAInstallButton />
              <span className="hidden sm:inline text-xs text-slate-500 truncate max-w-[180px]">
                {activeOrg.name}
              </span>
              <button
                type="button"
                onClick={() => logOutUser()}
                aria-label="Sair"
                className="lg:hidden p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </header>

          <OfflineBanner pendingCount={offlineQueue.length} />

          {/* Main Viewport */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
            {loadingOrgData && jobs.length === 0 && clients.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                Sincronizando registros da organização...
              </div>
            ) : selectedJob ? (
              <JobDetailView
                org={activeOrg}
                role={role}
                job={selectedJob}
                clients={clients}
                properties={properties}
                professionals={professionals}
                templates={templates}
                onBack={() => setSelectedJob(null)}
                onJobUpdated={refreshOrgData}
                onQueueChanged={refreshQueue}
              />
            ) : nav === 'dashboard' ? (
              <DashboardView
                jobs={jobs}
                professionals={professionals}
                auditLogs={auditLogs}
                loadingDemo={loadingDemo}
                onLoadDemo={handleLoadDemo}
                onGoToProperties={() => setNav('properties')}
                onQuickCreateJob={(mod) => {
                  setInitialCreateModality(mod);
                  setNav('jobs');
                }}
                onOpenJob={(j) => setSelectedJob(j)}
              />
            ) : nav === 'jobs' ? (
              <JobsListView
                orgId={activeOrg.id}
                role={role}
                jobs={jobs}
                clients={clients}
                properties={properties}
                professionals={professionals}
                initialCreateModality={initialCreateModality}
                onClearInitialCreate={() => setInitialCreateModality(null)}
                onOpenJob={(j) => setSelectedJob(j)}
                onRefresh={refreshOrgData}
              />
            ) : nav === 'clients' ? (
              <ClientsView
                orgId={activeOrg.id}
                role={role}
                clients={clients}
                jobs={jobs}
                onRefresh={refreshOrgData}
              />
            ) : nav === 'properties' ? (
              <PropertiesView
                orgId={activeOrg.id}
                role={role}
                properties={properties}
                clients={clients}
                jobs={jobs}
                onRefresh={refreshOrgData}
              />
            ) : nav === 'field' ? (
              <FieldMobileMode
                orgId={activeOrg.id}
                jobs={jobs}
                properties={properties}
                queue={offlineQueue}
                onRefreshQueue={refreshQueue}
                onRefreshJobs={refreshOrgData}
              />
            ) : nav === 'templates' ? (
              <TemplatesLibraryView
                orgId={activeOrg.id}
                role={role}
                templates={templates}
                onRefresh={refreshOrgData}
              />
            ) : (
              <TeamAndAuditView
                org={activeOrg}
                role={role}
                currentUserUid={user.uid}
                members={members}
                professionals={professionals}
                auditLogs={auditLogs}
                onRefresh={refreshOrgData}
              />
            )}
          </main>
        </div>

        {/* Mobile Bottom Tab Bar (5 primary destinations, compact height) */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 pb-safe bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5">
          {([
            NAV_ITEMS[0],
            NAV_ITEMS[1],
            NAV_ITEMS[4],
            NAV_ITEMS[3],
            NAV_ITEMS[5],
          ]).map((item) => {
            const Icon = item.icon;
            const active = nav === item.key && !selectedJob;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setSelectedJob(null);
                  setNav(item.key);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                  active ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </ErrorBoundary>
  );
}
