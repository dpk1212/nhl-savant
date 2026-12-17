import { HashRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import Papa from 'papaparse';
import { trackPageView, trackEngagement, trackFirstVisit, trackEvent, getPageName } from './utils/analytics';
import { loadNHLData, loadOddsFiles, loadStartingGoalies, loadGoaliesCSV } from './utils/dataProcessing';
import { GoalieProcessor } from './utils/goalieProcessor';
import { ScheduleHelper } from './utils/scheduleHelper';
import { extractGamesListFromOdds, parseBothFiles } from './utils/oddsTraderParser';
import { AdvancedStatsAnalyzer } from './utils/advancedStatsAnalyzer';
import { EdgeFactorCalculator } from './utils/edgeFactorCalculator';
import { PlayerMatchupAnalyzer, loadPlayerProps, loadSkatersData } from './utils/playerMatchupAnalyzer';
import Navigation from './components/Navigation';
import LoadingSpinner from './components/LoadingSpinner';
import ErrorBoundary from './components/ErrorBoundary';
import LegalFooter from './components/LegalFooter';
import PaidPushGate from './components/PaidPushGate';
import PushMoveNotice from './components/PushMoveNotice';
import SharpFlow from './pages/SharpFlow';
import SplashScreenFallback from './components/SplashScreenFallback';
import { useSplashScreen } from './hooks/useSplashScreen';
import { startLadderInvite } from './lib/ladderInviteClaim.js';
// DISABLED: WelcomeModal (replaced by WelcomePopupModal in TodaysGames)
// import WelcomeModal from './components/WelcomeModal';

// Route-level code splitting — SharpFlow is the landing page and stays eager;
// every other page loads on navigation so "/" ships the smallest bundle.
const DataInspector = lazy(() => import('./components/DataInspector'));
const TodaysGames = lazy(() => import('./components/TodaysGames'));
const PerformanceDashboard = lazy(() => import('./components/PerformanceDashboard'));
const Methodology = lazy(() => import('./components/Methodology'));
const Disclaimer = lazy(() => import('./pages/Disclaimer'));
const MyPicks = lazy(() => import('./pages/MyPicks'));
const Pricing = lazy(() => import('./pages/Pricing'));
const Account = lazy(() => import('./pages/Account'));
const Basketball = lazy(() => import('./pages/Basketball'));
const BasketballMappingAudit = lazy(() => import('./pages/BasketballMappingAudit'));
const MLB = lazy(() => import('./pages/MLB'));
const FAQ = lazy(() => import('./pages/FAQ'));
const TodaysPicksPreview = lazy(() => import('./pages/TodaysPicksPreview'));
const PDORegressionGuide = lazy(() => import('./pages/guides/PDORegressionGuide'));
const EVNHLGuide = lazy(() => import('./pages/guides/EVNHLGuide'));
const EVCBBGuide = lazy(() => import('./pages/guides/EVCBBGuide'));
const Data = lazy(() => import('./pages/Data'));

// Lazy load 3D splash screen to reduce initial bundle size
const SplashScreen = lazy(() => import('./components/SplashScreen'));

// Sharp Ladder moments (a step, a new level, a friend). Loaded apart from the main bundle.
const LadderMoments = lazy(() => import('./components/LadderMoments.jsx'));

// Design sandbox for the AGSU V12 locked-pick card redesign — #/card-lab
const LockedPickCardLab = lazy(() => import('./components/preview/LockedPickCardLab'));
// Design sandbox for Live Position card redesign — #/position-lab (isolated; no SharpFlow changes)
const LivePositionCardLab = lazy(() => import('./components/preview/LivePositionCardLab'));
// Design sandbox for sharp wallet quadrant map — #/sharp-map-lab
const SharpMapLab = lazy(() => import('./components/preview/SharpMapLab'));
const LockedCardStates = lazy(() => import('./components/preview/LockedCardStates'));
const LockedStoryLab = lazy(() => import('./components/preview/LockedStoryLab'));

/** Design sandboxes — no auth, no paywall, no splash, no data bootstrap. */
const MySharpsDeskLab = lazy(() => import('./components/preview/MySharpsDeskLab'));
const ActionCardLab = lazy(() => import('./components/preview/ActionCardLab'));

const DESIGN_LAB_PATHS = [
  '/card-lab',
  '/position-lab',
  '/sharp-map-lab',
  '/locked-card-states',
  '/locked-story-lab',
  '/my-sharps-lab',
  '/action-card-lab',
];

function hashPath() {
  const raw = (typeof window !== 'undefined' ? window.location.hash : '') || '#/';
  const path = raw.replace(/^#/, '').split('?')[0] || '/';
  return path.startsWith('/') ? path : `/${path}`;
}

function isDesignLabPath(path = hashPath()) {
  return DESIGN_LAB_PATHS.includes(path);
}

/** If someone hits /locked-story-lab (no hash), bounce into HashRouter. */
function useDesignLabPathRedirect() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const path = window.location.pathname.replace(/\/$/, '') || '/';
    if (!DESIGN_LAB_PATHS.includes(path)) return;
    if (hashPath() === path) return;
    window.location.replace(`${window.location.origin}/#${path}`);
  }, []);
}

function useIsDesignLab() {
  const [lab, setLab] = useState(() => isDesignLabPath());
  useEffect(() => {
    const sync = () => setLab(isDesignLabPath());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return lab;
}

function DesignLabApp() {
  return (
    <ErrorBoundary>
      <Router>
        <Suspense fallback={<LoadingSpinner />}>
          <Routes>
            <Route path="/card-lab" element={<LockedPickCardLab />} />
            <Route path="/position-lab" element={<LivePositionCardLab />} />
            <Route path="/sharp-map-lab" element={<SharpMapLab />} />
            <Route path="/locked-card-states" element={<LockedCardStates />} />
            <Route path="/locked-story-lab" element={<LockedStoryLab />} />
            <Route path="/my-sharps-lab" element={<MySharpsDeskLab />} />
            <Route path="/action-card-lab" element={<ActionCardLab />} />
          </Routes>
        </Suspense>
      </Router>
    </ErrorBoundary>
  );
}

function App() {
  // ALL HOOKS FIRST - Called on every render
  useDesignLabPathRedirect();
  const onDesignLab = useIsDesignLab();
  const { showSplash, hasWebGL, dismissSplash } = useSplashScreen();
  const [dataProcessor, setDataProcessor] = useState(null);
  const [oddsData, setOddsData] = useState(null);
  const [goalieData, setGoalieData] = useState(null);
  const [startingGoalies, setStartingGoalies] = useState(null);
  const [statsAnalyzer, setStatsAnalyzer] = useState(null);
  const [edgeFactorCalc, setEdgeFactorCalc] = useState(null);
  const [scheduleHelper, setScheduleHelper] = useState(null);
  const [playerMatchups, setPlayerMatchups] = useState(null);
  const [skatersData, setSkatersData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState(false);

  // Stripe checkout return — UI only. Revenue / trial_start come from the
  // Stripe webhook via GA4 Measurement Protocol (deduped by invoice/session id).
  useEffect(() => {
    // Sharp Ladder invite link (/?invite=CODE). Does nothing for anyone else.
    startLadderInvite();

    const params = new URLSearchParams(window.location.search);
    const checkoutParam = params.get('checkout');
    
    if (checkoutParam === 'success') {
      console.log('🎉 Checkout success detected!');
      setCheckoutSuccess(true);
      try {
        if (sessionStorage.getItem('sf_checkout_return') !== '1') {
          sessionStorage.setItem('sf_checkout_return', '1');
          trackEvent('checkout_return');
        }
      } catch {
        trackEvent('checkout_return');
      }
      
      // Clean up URL
      const url = new URL(window.location.href);
      url.searchParams.delete('checkout');
      window.history.replaceState({}, '', url.pathname + url.hash);
      
      // Auto-dismiss after 5 seconds
      setTimeout(() => setCheckoutSuccess(false), 5000);
    }
  }, []);
  
  // useEffect hook - MUST be before any returns
  useEffect(() => {
    if (onDesignLab) {
      setLoading(false);
      return;
    }
    const loadData = async () => {
      // Only load data if NOT showing splash
      if (showSplash) {
        return;
      }
      
      try {
        setLoading(true);
        
        // Load schedule data for B2B/rest adjustments
        console.log('📅 Loading schedule data for B2B adjustments...');
        let loadedScheduleHelper = null;
        try {
          // Use import.meta.env.BASE_URL to respect Vite's base path
          const schedulePath = `${import.meta.env.BASE_URL}nhl-202526-asplayed.csv`;
          console.log(`📂 Fetching schedule from: ${schedulePath}`);
          const scheduleResponse = await fetch(schedulePath);
          if (!scheduleResponse.ok) {
            throw new Error(`Failed to fetch schedule: ${scheduleResponse.status} ${scheduleResponse.statusText}`);
          }
          const scheduleText = await scheduleResponse.text();
          
          // Wrap Papa.parse in a Promise to properly await it
          loadedScheduleHelper = await new Promise((resolve, reject) => {
            Papa.parse(scheduleText, {
              header: true,
              skipEmptyLines: true,
              complete: (results) => {
                if (results.data && results.data.length > 0) {
                  const helper = new ScheduleHelper(results.data);
                  console.log(`✅ Loaded ${Object.keys(helper.gamesByTeam).length} teams into schedule helper`);
                  setScheduleHelper(helper);
                  resolve(helper);
                } else {
                  reject(new Error('No schedule data parsed'));
                }
              },
              error: (err) => {
                reject(err);
              }
            });
          });
        } catch (scheduleErr) {
          console.warn('⚠️ Could not load schedule data:', scheduleErr.message);
          console.warn('   B2B adjustments will be disabled');
        }
        
        // Load team data (no longer needs goalie processor in constructor)
        console.log('🏒 Loading team data...');
        const processor = await loadNHLData(loadedScheduleHelper);
        setDataProcessor(processor);
        
        // Load goalies.csv for advanced goalie statistics
        console.log('🥅 Loading goalie stats from CSV...');
        const goaliesCSV = await loadGoaliesCSV();
        setGoalieData(goaliesCSV);
        
        // Initialize advanced stats analyzer
        console.log('📊 Initializing advanced stats analyzer...');
        const analyzer = new AdvancedStatsAnalyzer(processor);
        setStatsAnalyzer(analyzer);
        
        // Initialize edge factor calculator
        console.log('🎯 Initializing edge factor calculator...');
        const factorCalc = new EdgeFactorCalculator(analyzer);
        setEdgeFactorCalc(factorCalc);
        
        setError(null);
        
        // Load both odds files (Money + Total)
        console.log('💰 Loading odds data...');
        const oddsFiles = await loadOddsFiles();
        
        // Parse and merge odds files to get games (includes Odds API overlay)
        if (oddsFiles) {
          const mergedGames = parseBothFiles(
            oddsFiles.moneyText || '',
            oddsFiles.totalText || '',
            oddsFiles.oddsApiData
          );
          oddsFiles.todaysGames = extractGamesListFromOdds(mergedGames);
          console.log(`📋 Extracted ${oddsFiles.todaysGames.length} games for admin`);
        }
        
        // FIX: Load starting goalies selections
        console.log('🥅 Loading starting goalie selections...');
        const goalieSelections = await loadStartingGoalies();
        setStartingGoalies(goalieSelections);
        
        setOddsData(oddsFiles);
        
        // Load player props and skaters data for player matchup analysis
        console.log('🎯 Loading player props and skaters data...');
        try {
          const playerProps = await loadPlayerProps();
          const skaters = await loadSkatersData();
          setSkatersData(skaters);
          
          if (playerProps && playerProps.players && playerProps.players.length > 0) {
            console.log(`📊 Found ${playerProps.players.length} player props`);
            
            // Create player matchup analyzer
            const matchupAnalyzer = new PlayerMatchupAnalyzer(
              processor,
              goaliesCSV,
              goalieSelections
            );
            
            // Analyze all players
            const analyzedPlayers = matchupAnalyzer.analyzeAllPlayers(playerProps, skaters);
            console.log(`✅ Analyzed ${analyzedPlayers.length} player matchups`);
            
            setPlayerMatchups(analyzedPlayers);
          } else {
            console.warn('⚠️ No player props data available');
          }
        } catch (propsErr) {
          console.warn('⚠️ Could not load player props:', propsErr.message);
          console.warn('   Player matchup analysis will be unavailable');
        }
        
        console.log('✅ All data loaded successfully');
        
      } catch (err) {
        console.error('Failed to load NHL data:', err);
        setError('Failed to load NHL data. Please check if teams.csv is available.');
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [showSplash, onDesignLab]); // re-trigger when splash dismisses
  
  // Design labs: no splash, no Sharp Flow paywall, no nav shell.
  if (onDesignLab) {
    return <DesignLabApp />;
  }

  // CONDITIONAL RENDERING - After all hooks
  if (showSplash) {
    return hasWebGL ? (
      <Suspense fallback={<SplashScreenFallback onComplete={dismissSplash} />}>
        <SplashScreen onComplete={dismissSplash} />
      </Suspense>
    ) : (
      <SplashScreenFallback onComplete={dismissSplash} />
    );
  }

  if (loading) {
    return <LoadingSpinner />;
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-bold text-red-500 mb-4">Error Loading Data</h1>
          <p className="text-gray-300 mb-6">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-yellow-400 text-gray-900 font-bold rounded hover:bg-yellow-300 transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!dataProcessor) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-300">No Data Available</h1>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <Router>
        {/* OneSignal: prompt + subscribe only for paid active users */}
        <PaidPushGate />
        {/* Moved from nhlsavant.com: ask members who had alerts on to turn them on here */}
        <PushMoveNotice />
        {/* 🎉 Checkout Success Banner */}
        {checkoutSuccess && (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 9999,
            background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
            color: 'white',
            padding: '1rem',
            textAlign: 'center',
            boxShadow: '0 4px 20px rgba(16, 185, 129, 0.4)',
            animation: 'slideDown 0.3s ease-out'
          }}>
            <div style={{ fontWeight: '700', fontSize: '1.125rem', marginBottom: '0.25rem' }}>
              Welcome to Sharp Flow
            </div>
            <div style={{ opacity: 0.9, fontSize: '0.875rem' }}>
              Your subscription is now active. Refreshing your access...
            </div>
          </div>
        )}
        <AppContent 
          dataProcessor={dataProcessor}
          oddsData={oddsData}
          startingGoalies={startingGoalies}
          goalieData={goalieData}
          statsAnalyzer={statsAnalyzer}
          edgeFactorCalc={edgeFactorCalc}
          playerMatchups={playerMatchups}
          skatersData={skatersData}
          loading={loading}
          error={error}
        />
        {/* DISABLED: WelcomeModal (replaced by WelcomePopupModal in TodaysGames) */}
        {/* <WelcomeModal /> */}
      </Router>
    </ErrorBoundary>
  );
}

// Separate component to use useLocation hook
function AppContent({ dataProcessor, oddsData, startingGoalies, goalieData, statsAnalyzer, edgeFactorCalc, playerMatchups, skatersData, loading, error }) {
  const location = useLocation();
  const pageStartTime = useRef(Date.now());

  // Track first visit
  useEffect(() => {
    trackFirstVisit();
  }, []);

  // Track page views and engagement on route change
  useEffect(() => {
    const pageName = getPageName(location.pathname);
    trackPageView(pageName);
    pageStartTime.current = Date.now();

    // Track time on page when leaving
    return () => {
      const timeSpent = Math.floor((Date.now() - pageStartTime.current) / 1000);
      if (timeSpent > 3) { // Only track if spent more than 3 seconds
        trackEngagement(pageName, timeSpent);
      }
    };
  }, [location.pathname]);

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--color-background)' }}>
      <Navigation />
      <main>
        <Suspense fallback={<LoadingSpinner />}>
        <Routes>
              {/* SharpFlow product loop: Market · Engine · Sharps · Record */}
              <Route path="/" element={<SharpFlow />} />
              <Route path="/market" element={<Navigate to="/" replace />} />
              <Route path="/board" element={<Navigate to="/" replace />} />
              <Route path="/engine" element={<SharpFlow />} />
              <Route path="/locks" element={<Navigate to="/engine" replace />} />
              <Route path="/sharps" element={<SharpFlow />} />
              <Route path="/record" element={<SharpFlow />} />
              {/* Back-compat aliases */}
              <Route path="/sharp-flow" element={<Navigate to="/" replace />} />
              {/* Analytics Hub removed from product surface */}
              <Route path="/dashboard" element={<Navigate to="/" replace />} />

              {/* Sport models (relocated under Models — NOT SharpFlow Record) */}
              <Route path="/todays-games" element={<TodaysGames 
                dataProcessor={dataProcessor} 
                oddsData={oddsData} 
                startingGoalies={startingGoalies}
                goalieData={goalieData}
                statsAnalyzer={statsAnalyzer}
                edgeFactorCalc={edgeFactorCalc}
              />} />
              {/* NHL model graded performance — model surface only */}
              <Route path="/performance" element={<PerformanceDashboard />} />
              <Route path="/mlb" element={<MLB />} />
              <Route path="/basketball" element={<Basketball />} />
              <Route path="/basketball/mapping-audit" element={<BasketballMappingAudit />} />

              <Route path="/my-picks" element={<MyPicks />} />
              <Route path="/methodology" element={<Methodology />} />
              <Route path="/inspector" element={<DataInspector dataProcessor={dataProcessor} />} />
              <Route path="/pricing" element={<Pricing />} />
              <Route path="/account" element={<Account />} />
              <Route path="/faq" element={<FAQ />} />
              <Route path="/todays-picks" element={<TodaysPicksPreview />} />
              <Route path="/guides/pdo-regression-nhl-betting" element={<PDORegressionGuide />} />
              <Route path="/guides/how-to-find-ev-nhl-picks" element={<EVNHLGuide />} />
              <Route path="/guides/how-to-find-ev-college-basketball-picks" element={<EVCBBGuide />} />
              <Route path="/data" element={<Data />} />
              <Route path="/disclaimer" element={<Disclaimer />} />
          </Routes>
        </Suspense>
        </main>
        
        {/* Legal footer on every page */}
        <LegalFooter />

        {/* Draws nothing unless a signed-in member has something new on their ladder */}
        <Suspense fallback={null}>
          <LadderMoments />
        </Suspense>
      </div>
    );
  }

export default App;