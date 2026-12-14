import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnalyticsLabView } from './components/AnalyticsLabView';
import { AuthDialog } from './components/AuthDialog';
import { CoachView } from './components/CoachView';
import { CompetitionPrepView } from './components/CompetitionPrepView';
import { DashboardView } from './components/DashboardView';
import { HelpGlossaryView } from './components/HelpGlossaryView';
import { Layout, type AppTabId } from './components/Layout';
import { PlanStudioView } from './components/PlanStudioView';
import { ProfileSafetyView } from './components/ProfileSafetyView';
import { ResearchLibraryView } from './components/ResearchLibraryView';
import { computeEwmaAcwrSeries } from './engine/loadModel';
import { assessYouthAndFemaleSafety } from './engine/safetyGuardrails';
import { cloudSync, type CloudSyncStatus } from './lib/cloudSync';
import {
  applyCrossAppToSafety,
  isDemoCruxlabAthlete,
  normalizeCruxlabSessionToLoadEvent,
  resolveCrossLabOptions,
  summarizeCrossAppForCruxlab,
} from './lib/crossAppCoach';
import {
  getClimbingStoreState,
  registerCruxLabSyncHooks,
  useClimbingStore,
} from './store/useClimbingStore';
import type { CrossAppContextSummary } from './types/climbing';

const VALID_TABS: ReadonlySet<AppTabId> = new Set([
  'dashboard',
  'plan',
  'coach',
  'analytics',
  'profile',
  'competition',
  'research',
  'help',
]);

function readTabFromHash(): AppTabId {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = window.location.hash.replace(/^#\/?/, '').toLowerCase() as AppTabId;
  return VALID_TABS.has(raw) ? raw : 'dashboard';
}

export default function App() {
  const store = useClimbingStore();
  const [activeTab, setActiveTab] = useState<AppTabId>(() => readTabFromHash());
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>(() => cloudSync.getStatus());
  const [crossAppContext, setCrossAppContext] = useState<CrossAppContextSummary | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'invite' | 'recovery'>('signin');
  const [inviteToken, setInviteToken] = useState('');

  useEffect(() => {
    const onHash = () => setActiveTab(readTabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const unsubStatus = cloudSync.subscribe(setCloudStatus);
    const unsubCross = cloudSync.subscribeCrossApp(setCrossAppContext);
    const unregHooks = registerCruxLabSyncHooks({
      onStateChange: () => {
        cloudSync.schedulePush();
      },
      onSessionCompleted: (session, athlete) => {
        if (!cloudSync.getStatus().user) return;
        if (isDemoCruxlabAthlete(athlete) || String(session.id || '').startsWith('demo-')) {
          return;
        }
        const { crossLabSettings } = getClimbingStoreState();
        if (
          !crossLabSettings.crossAppAgentEnabled &&
          !crossLabSettings.includeFieldworkLoad &&
          !crossLabSettings.includeBiegatakLoad
        ) {
          return;
        }
        const ev = normalizeCruxlabSessionToLoadEvent(session, athlete);
        void cloudSync.pushLoadEvents([ev]).then(async () => {
          await cloudSync.refreshCrossAppContext();
        });
      },
    });

    void cloudSync.init().then((res) => {
      if (res.callbackType === 'invite' && res.inviteToken) {
        setAuthMode('invite');
        setInviteToken(res.inviteToken);
        setAuthOpen(true);
      } else if (res.callbackType === 'recovery') {
        setAuthMode('recovery');
        setAuthOpen(true);
      }
    });

    return () => {
      unsubStatus();
      unsubCross();
      unregHooks();
    };
  }, []);

  const crossSummary = useMemo(
    () =>
      summarizeCrossAppForCruxlab(
        crossAppContext,
        Date.now(),
        resolveCrossLabOptions(store.crossLabSettings),
      ),
    [crossAppContext, store.crossLabSettings],
  );

  const safety = useMemo(() => {
    const loadSeries = computeEwmaAcwrSeries(store.sessionLogs);
    const latestReadiness =
      store.readinessLogs.length > 0
        ? store.readinessLogs[store.readinessLogs.length - 1]
        : undefined;
    return applyCrossAppToSafety(
      assessYouthAndFemaleSafety(store.athlete, loadSeries, latestReadiness),
      crossSummary,
    );
  }, [store.athlete, store.sessionLogs, store.readinessLogs, crossSummary]);

  const handleSelectTab = useCallback((tab: AppTabId) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const targetHash = `#${tab}`;
      if (window.location.hash !== targetHash) {
        try {
          window.history.replaceState(null, '', targetHash);
        } catch {
          // Ignore history errors in restricted environments
        }
      }
    }
  }, []);

  const handleRefreshCrossApp = useCallback(async () => {
    await cloudSync.refreshCrossAppContext();
  }, []);

  const handleOpenAuth = () => {
    setAuthMode('signin');
    setAuthOpen(true);
  };

  return (
    <>
      <Layout
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        theme={store.theme}
        onToggleTheme={store.toggleTheme}
        gradeScale={store.gradeScale}
        onChangeGradeScale={store.setGradeScale}
        athlete={store.athlete}
        safety={safety}
        cloudStatus={cloudStatus}
        onOpenAuth={handleOpenAuth}
      >
        {activeTab === 'dashboard' && (
          <DashboardView
            store={store}
            onNavigate={handleSelectTab}
            crossAppContext={crossAppContext}
          />
        )}
        {activeTab === 'plan' && <PlanStudioView />}
        {activeTab === 'coach' && (
          <CoachView
            crossAppContext={crossAppContext}
            crossSummary={crossSummary}
            cloudStatus={cloudStatus}
            onOpenAuth={handleOpenAuth}
            onRefreshCrossApp={handleRefreshCrossApp}
          />
        )}
        {activeTab === 'analytics' && <AnalyticsLabView />}
        {activeTab === 'profile' && (
          <ProfileSafetyView store={store} crossAppContext={crossAppContext} />
        )}
        {activeTab === 'competition' && <CompetitionPrepView />}
        {activeTab === 'research' && <ResearchLibraryView />}
        {activeTab === 'help' && <HelpGlossaryView />}
      </Layout>

      <AuthDialog
        open={authOpen}
        initialMode={authMode}
        inviteToken={inviteToken}
        cloudStatus={cloudStatus}
        onClose={() => setAuthOpen(false)}
        onAuthSuccess={() => {
          void cloudSync.refreshCrossAppContext();
        }}
      />
    </>
  );
}
