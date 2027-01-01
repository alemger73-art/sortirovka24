import CabinetPreferencesMigration from '@/components/cabinet/CabinetPreferencesMigration';
import { Suspense, useCallback, useEffect, useState } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { Capacitor } from "@capacitor/core";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from "react-router-dom";
import { trackPageView } from "@/lib/analytics";
import { Toaster } from "@/components/ui/sonner";
import { splashReady } from "@/lib/splash";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import AuthGateLoader from "@/components/AuthGateLoader";
import RequireCabinetRole from "@/components/RequireCabinetRole";
import RequireUserAuth from "@/components/RequireUserAuth";
import ModuleRoute from "@/components/ModuleRoute";
import SeoManager from "@/components/SeoManager";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { SeasonalThemeProvider } from "@/components/seasonal/SeasonalThemeProvider";
import { getAccountToken } from "@/lib/accountApi";
import { refreshAccountProfile } from "@/lib/localAuth";

// Critical path — loaded eagerly (homepage)
import Index from "./pages/Index";

const DirectoryTopicPage = lazyRetry(() => import('./pages/DirectoryTopic'));
const OutagesPage = lazyRetry(() => import('./pages/Outages'));
const TodayPage = lazyRetry(() => import('./pages/Today'));
const DeleteAccount = lazyRetry(() => import('./pages/DeleteAccount'));

// Lazy-loaded pages via named export wrappers
const MastersCatalog = lazyRetry(() => import("./pages/Masters").then(m => ({ default: m.MastersCatalog })));
const MasterDetail = lazyRetry(() => import("./pages/Masters").then(m => ({ default: m.MasterDetail })));
const MasterRequestForm = lazyRetry(() => import("./pages/Masters").then(m => ({ default: m.MasterRequestForm })));
const BecomeMasterForm = lazyRetry(() => import("./pages/Masters").then(m => ({ default: m.BecomeMasterForm })));

const NewsList = lazyRetry(() => import("./pages/Content").then(m => ({ default: m.NewsList })));
const NewsDetail = lazyRetry(() => import("./pages/Content").then(m => ({ default: m.NewsDetail })));
const ComplaintsList = lazyRetry(() => import("./pages/Content").then(m => ({ default: m.ComplaintsList })));
const NewComplaintForm = lazyRetry(() => import("./pages/Content").then(m => ({ default: m.NewComplaintForm })));
const AnnouncementsList = lazyRetry(() => import("./pages/Announcements").then(m => ({ default: m.AdsList })));
const AnnouncementDetail = lazyRetry(() => import("./pages/Announcements").then(m => ({ default: m.AdDetail })));
const NewAnnouncementForm = lazyRetry(() => import("./pages/Announcements").then(m => ({ default: m.NewAdWizard })));
const OfficialAdPage = lazyRetry(() => import("./pages/OfficialAd"));
const ToyLanding = lazyRetry(() => import("./pages/Toy").then(m => ({ default: m.ToyLanding })));
const ToyBuilder = lazyRetry(() => import("./pages/Toy").then(m => ({ default: m.ToyBuilder })));
const ToyMine = lazyRetry(() => import("./pages/Toy").then(m => ({ default: m.ToyMine })));
const NeighborsPage = lazyRetry(() => import("./pages/Neighbors").then(m => ({ default: m.NeighborsPage })));
const ContestPage = lazyRetry(() => import("./pages/Contest"));
const LettersPage = lazyRetry(() => import("./pages/Letters"));
const WishesPage = lazyRetry(() => import("./pages/Wishes"));
const LetterPage = lazyRetry(() => import("./pages/Letter"));
const AiStudioPage = lazyRetry(() => import("./pages/AiStudio"));
const BanyaPage = lazyRetry(() => import("./pages/Banya"));
const SurveysPage = lazyRetry(() => import("./pages/Surveys").then(m => ({ default: m.SurveysPage })));
const SurveyRunPage = lazyRetry(() => import("./pages/Surveys").then(m => ({ default: m.SurveyRunPage })));
const UsefulPage = lazyRetry(() => import("./pages/Useful"));
const InstructionsPage = lazyRetry(() => import("./pages/Instructions"));
const NeighborPostPage = lazyRetry(() => import("./pages/Neighbors").then(m => ({ default: m.NeighborPostPage })));
const ToyPublic = lazyRetry(() => import("./pages/Toy").then(m => ({ default: m.ToyPublic })));
const EditAnnouncementForm = lazyRetry(() => import("./pages/Announcements").then(m => ({ default: m.EditAdWizard })));
const RealEstateList = lazyRetry(() => import("./pages/RealEstate").then(m => ({ default: m.RealEstateList })));
const RealEstateDetail = lazyRetry(() => import("./pages/RealEstate").then(m => ({ default: m.RealEstateDetail })));
const NewRealEstateForm = lazyRetry(() => import("./pages/RealEstate").then(m => ({ default: m.NewRealEstateForm })));
const EditRealEstateForm = lazyRetry(() => import("./pages/RealEstate").then(m => ({ default: m.EditRealEstateForm })));
const JobDetail = lazyRetry(() => import("./pages/Content").then(m => ({ default: m.JobDetail })));
const QuestionsList = lazyRetry(() => import("./pages/Content").then(m => ({ default: m.QuestionsList })));
const QuestionDetail = lazyRetry(() => import("./pages/Content").then(m => ({ default: m.QuestionDetail })));
const NewQuestionForm = lazyRetry(() => import("./pages/Content").then(m => ({ default: m.NewQuestionForm })));
const DirectoryPage = lazyRetry(() => import("./pages/Directory"));
const DistrictMapPage = lazyRetry(() => import("./pages/DistrictMap"));
const DistrictMapAddPage = lazyRetry(() => import("./pages/DistrictMapAdd"));
const MorePage = lazyRetry(() => import("./pages/More"));
const ServicesPage = lazyRetry(() => import("./pages/Services"));
const FavoritesPage = lazyRetry(() => import("./pages/Favorites"));

const SalonsCatalog = lazyRetry(() => import("./pages/Salons").then(m => ({ default: m.SalonsCatalog })));
const SalonDetail = lazyRetry(() => import("./pages/Salons").then(m => ({ default: m.SalonDetail })));

const InspectorsPage = lazyRetry(() => import("./pages/Inspectors"));
const HistoryPage = lazyRetry(() => import("./pages/History"));
const AdminPanel = lazyRetry(() => import("./pages/Admin"));
const PwaDiagnostics = lazyRetry(() => import('./pages/PwaDiagnostics'));
const PartnerDamAlemAdmin = lazyRetry(() => import("./pages/PartnerDamAlemAdmin"));
const PartnerGastronomAdmin = lazyRetry(() => import("./pages/PartnerGastronomAdmin"));
const PartnerVolnaAdmin = lazyRetry(() => import("./pages/PartnerVolnaAdmin"));
const PartnerProrabAdmin = lazyRetry(() => import("./pages/PartnerProrabAdmin"));
const PartnerPharmacyAdmin = lazyRetry(() => import("./pages/PartnerPharmacyAdmin"));
const Gastronom = lazyRetry(() => import("./pages/Gastronom"));
const Volna = lazyRetry(() => import("./pages/Volna"));
const Prorab = lazyRetry(() => import("./pages/Prorab"));
const Pharmacy = lazyRetry(() => import("./pages/Pharmacy"));
const Food = lazyRetry(() => import("./pages/Food"));
const FoodRestaurants = lazyRetry(() => import("./pages/FoodDelivery"));
const FoodPark = lazyRetry(() => import("./pages/FoodPark"));
const BusinessPage = lazyRetry(() => import("./pages/Business"));
const PartnersPage = lazyRetry(() => import("./pages/Partners"));
const PartnerShopPage = lazyRetry(() => import("./pages/PartnerShop"));
const ShopsPage = lazyRetry(() => import("./pages/Shops"));
const PartnerShopCabinetPage = lazyRetry(() => import("./pages/PartnerShopCabinet"));
const SupportPage = lazyRetry(() => import("./pages/Support"));
const ReportProblemPage = lazyRetry(() => import("./pages/ReportProblem"));
const TransportPage = lazyRetry(() => import("./pages/Transport"));
const TaxiPage = lazyRetry(() => import("./pages/Taxi"));
const TaxiRidePage = lazyRetry(() => import("./pages/TaxiRide"));
const TaxiDriverHub = lazyRetry(() => import("./pages/TaxiDriverHub"));
const AccountAuth = lazyRetry(() => import("./pages/AccountAuth"));
const GoogleAccountCallback = lazyRetry(() => import("./pages/GoogleAccountCallback"));
const LegalPage = lazyRetry(() => import("./pages/LegalPage"));
const Cabinet = lazyRetry(() => import("./pages/Cabinet"));
const CabinetMaster = lazyRetry(() => import("./pages/CabinetMaster"));
const CabinetDriver = lazyRetry(() => import("./pages/CabinetDriver"));
const DeliveryTrack = lazyRetry(() => import("./pages/DeliveryTrack"));
const CabinetPartner = lazyRetry(() => import("./pages/CabinetPartner"));
const CabinetAdmin = lazyRetry(() => import("./pages/CabinetAdmin"));
const CabinetOrderDetail = lazyRetry(() => import("./pages/CabinetOrderDetail"));
const DamAlemCourier = lazyRetry(() => import("./pages/DamAlemCourier"));
const DamOperatorDesktop = lazyRetry(() => import("./pages/DamOperatorDesktop"));
const NotFound = lazyRetry(() => import("./pages/NotFound"));

// Minimal skeleton loading fallback
/** Statistics: one page view per route change (path without hash). */
function PageViewTracker() {
  const location = useLocation();
  useEffect(() => { trackPageView(location.pathname + location.search); }, [location.pathname, location.search]);
  return null;
}

/** Stands next to the routes under one Suspense: it mounts only when the first page itself is ready to be shown. */
function FirstPageShown() {
  useEffect(splashReady, []);
  return null;
}

function PageLoader() {
  const native = Capacitor.isNativePlatform();
  if (native) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-[#0B0F19] to-[#111827] flex flex-col items-center justify-center gap-3">
        <img src="/icon-192-v4.png" alt="" width={56} height={56} className="rounded-xl opacity-90" />
        <div className="h-1 w-24 overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-yellow-400" />
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-background">
      <div className="h-16 bg-card shadow-sm" />
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="space-y-4">
          <div className="h-8 w-48 bg-muted rounded-lg animate-pulse" />
          <div className="h-4 w-full bg-muted rounded animate-pulse" />
          <div className="h-4 w-3/4 bg-muted rounded animate-pulse" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-6">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-48 bg-muted rounded-2xl animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Protected({ children }: { children: JSX.Element }) {
  const navigate = useNavigate();
  const location = useLocation();
  const authed = Boolean(getAccountToken());

  useEffect(() => {
    if (!authed) navigate('/account?redirect=' + encodeURIComponent(location.pathname + location.search), { replace: true });
  }, [authed, navigate, location.pathname, location.search]);

  if (!authed) return <AuthGateLoader />;
  return <CabinetPreferencesMigration>{children}</CabinetPreferencesMigration>;
}

function App() {
  useEffect(() => {
    if (!getAccountToken()) return;
    void refreshAccountProfile();
  }, []);

  return (
    <ThemeProvider>
      <LanguageProvider>
       <SeasonalThemeProvider>
        {/* startTransition: while the next page's code loads, the current page stays on screen instead of a blank skeleton. */}
        <BrowserRouter future={{ v7_startTransition: true }}>
          <SeoManager />
          <PageViewTracker />
          <Toaster position="top-center" richColors />
          <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              {/* Home — eagerly loaded for instant FCP */}
              <Route path="/" element={<Index />} />

              {/* Masters — lazy */}
              <Route path="/masters" element={<ModuleRoute module="masters"><MastersCatalog /></ModuleRoute>} />
              <Route path="/masters/request" element={<ModuleRoute module="masters"><RequireUserAuth><MasterRequestForm /></RequireUserAuth></ModuleRoute>} />
              <Route path="/masters/become" element={<ModuleRoute module="masters"><RequireUserAuth><BecomeMasterForm /></RequireUserAuth></ModuleRoute>} />
              <Route path="/masters/:id" element={<ModuleRoute module="masters"><MasterDetail /></ModuleRoute>} />

              {/* Салоны красоты — lazy */}
              <Route path="/salons" element={<ModuleRoute module="salons"><SalonsCatalog /></ModuleRoute>} />
              <Route path="/salons/:id" element={<ModuleRoute module="salons"><SalonDetail /></ModuleRoute>} />

              {/* Content pages — lazy */}
              <Route path="/news" element={<ModuleRoute module="news"><NewsList /></ModuleRoute>} />
              <Route path="/news/:id" element={<ModuleRoute module="news"><NewsDetail /></ModuleRoute>} />
              <Route path="/complaints" element={<ModuleRoute module="complaints"><ComplaintsList /></ModuleRoute>} />
              <Route path="/complaints/new" element={<ModuleRoute module="complaints"><RequireUserAuth><NewComplaintForm /></RequireUserAuth></ModuleRoute>} />
              <Route path="/announcements" element={<ModuleRoute module="announcements"><AnnouncementsList /></ModuleRoute>} />
              <Route path="/dom" element={<NeighborsPage />} />
              <Route path="/konkurs" element={<ContestPage />} />
              <Route path="/spasibo" element={<LettersPage />} />
              <Route path="/zhelaniya" element={<WishesPage />} />
              <Route path="/letter/:key" element={<LetterPage />} />
              <Route path="/ai-studio" element={<AiStudioPage />} />
              <Route path="/banya" element={<BanyaPage />} />
              <Route path="/ai" element={<Navigate to="/ai-studio" replace />} />
              <Route path="/surveys" element={<SurveysPage />} />
              <Route path="/surveys/:id" element={<SurveyRunPage />} />
              <Route path="/otklyucheniya" element={<OutagesPage />} />
              <Route path="/segodnya" element={<TodayPage />} />
              <Route path="/useful" element={<UsefulPage />} />
              <Route path="/useful/:slug" element={<UsefulPage />} />
              <Route path="/instructions" element={<InstructionsPage />} />
              <Route path="/instructions/:slug" element={<InstructionsPage />} />
              <Route path="/dom/post/:id" element={<RequireUserAuth><NeighborPostPage /></RequireUserAuth>} />
              <Route path="/toy" element={<ModuleRoute module="toy"><ToyLanding /></ModuleRoute>} />
              <Route path="/toy/new" element={<ModuleRoute module="toy"><ToyBuilder /></ModuleRoute>} />
              <Route path="/toy/edit/:id" element={<ModuleRoute module="toy"><RequireUserAuth><ToyBuilder /></RequireUserAuth></ModuleRoute>} />
              <Route path="/toy/my" element={<ModuleRoute module="toy"><RequireUserAuth><ToyMine /></RequireUserAuth></ModuleRoute>} />
              <Route path="/toy/:slug" element={<ToyPublic />} />
              <Route path="/announcements/official" element={<ModuleRoute module="announcements"><OfficialAdPage /></ModuleRoute>} />
              <Route path="/announcements/new" element={<ModuleRoute module="announcements"><RequireUserAuth><NewAnnouncementForm /></RequireUserAuth></ModuleRoute>} />
              <Route path="/announcements/:id/edit" element={<ModuleRoute module="announcements"><RequireUserAuth><EditAnnouncementForm /></RequireUserAuth></ModuleRoute>} />
              <Route path="/announcements/:id" element={<ModuleRoute module="announcements"><AnnouncementDetail /></ModuleRoute>} />
              <Route path="/real-estate" element={<ModuleRoute module="real_estate"><RealEstateList /></ModuleRoute>} />
              <Route path="/real-estate/new" element={<ModuleRoute module="real_estate"><RequireUserAuth><NewRealEstateForm /></RequireUserAuth></ModuleRoute>} />
              <Route path="/real-estate/:id/edit" element={<ModuleRoute module="real_estate"><RequireUserAuth><EditRealEstateForm /></RequireUserAuth></ModuleRoute>} />
              <Route path="/real-estate/:id" element={<ModuleRoute module="real_estate"><RealEstateDetail /></ModuleRoute>} />
              {/* Work lives inside «Объявления»: vacancies and job seekers. */}
              <Route path="/jobs" element={<Navigate to="/announcements?type=job" replace />} />
              <Route path="/jobs/:id" element={<ModuleRoute module="jobs"><JobDetail /></ModuleRoute>} />
              <Route path="/jobs/new" element={<Navigate to="/announcements/new?type=job" replace />} />
              <Route path="/questions" element={<ModuleRoute module="questions"><QuestionsList /></ModuleRoute>} />
              <Route path="/questions/new" element={<ModuleRoute module="questions"><NewQuestionForm /></ModuleRoute>} />
              <Route path="/questions/:id" element={<ModuleRoute module="questions"><QuestionDetail /></ModuleRoute>} />
              <Route path="/directory" element={<ModuleRoute module="directory"><DirectoryPage /></ModuleRoute>} />
              <Route path="/directory/:topic" element={<ModuleRoute module="directory"><DirectoryTopicPage /></ModuleRoute>} />
              <Route path="/map" element={<ModuleRoute module="directory"><DistrictMapPage /></ModuleRoute>} />
              <Route path="/map/add" element={<ModuleRoute module="directory"><DistrictMapAddPage /></ModuleRoute>} />
              <Route path="/more" element={<MorePage />} />
              <Route path="/services" element={<ServicesPage />} />
              <Route path="/favorites" element={<FavoritesPage />} />
              <Route path="/taxi" element={<TaxiPage />} />
              <Route path="/taxi/driver" element={<TaxiDriverHub />} />
              <Route path="/delivery/courier" element={<Navigate to="/food/courier" replace />} />
              <Route path="/taxi/ride/:id" element={<RequireUserAuth><TaxiRidePage /></RequireUserAuth>} />
              <Route path="/transport" element={<ModuleRoute module="transport"><TransportPage /></ModuleRoute>} />
              <Route path="/account" element={<AccountAuth />} />
              <Route path="/cabinet" element={<Protected><Cabinet /></Protected>} />
              <Route path="/cabinet/orders/:source/:orderId" element={<Protected><ModuleRoute><CabinetOrderDetail /></ModuleRoute></Protected>} />
              <Route path="/cabinet/master" element={<Protected><RequireCabinetRole allowedRoles={["master"]}><ModuleRoute module="masters"><CabinetMaster /></ModuleRoute></RequireCabinetRole></Protected>} />
              <Route path="/cabinet/driver" element={<Protected><RequireCabinetRole allowedRoles={["driver"]}><CabinetDriver /></RequireCabinetRole></Protected>} />
              <Route path="/cabinet/courier" element={<Navigate to="/food/courier" replace />} />
              <Route path="/dam-alem/courier" element={<Navigate to="/food/courier" replace />} />
              <Route path="/delivery/food/:orderId" element={<DeliveryTrack />} />
              <Route path="/cabinet/partner" element={<Protected><RequireCabinetRole allowedRoles={["seller"]}><CabinetPartner /></RequireCabinetRole></Protected>} />
              <Route path="/cabinet/admin" element={<Protected><RequireCabinetRole allowedRoles={["admin", "superadmin", "moderator"]}><CabinetAdmin /></RequireCabinetRole></Protected>} />

              {/* Other pages — lazy */}
              <Route path="/inspectors" element={<ModuleRoute module="inspectors"><InspectorsPage /></ModuleRoute>} />
              <Route path="/history" element={<ModuleRoute module="history"><HistoryPage /></ModuleRoute>} />
              <Route path="/food" element={<ModuleRoute module="food"><Food /></ModuleRoute>} />
              <Route path="/food/restaurants" element={<ModuleRoute module="food"><FoodRestaurants /></ModuleRoute>} />
              <Route path="/gastronom" element={<ModuleRoute module="gastronom"><Gastronom /></ModuleRoute>} />
              <Route path="/volna" element={<ModuleRoute module="volna"><Volna /></ModuleRoute>} />
              <Route path="/prorab" element={<ModuleRoute module="prorab"><Prorab /></ModuleRoute>} />
              <Route path="/apteka" element={<ModuleRoute module="pharmacy"><Pharmacy /></ModuleRoute>} />
              <Route path="/pharmacy" element={<Navigate to="/apteka" replace />} />
              <Route path="/food/park" element={<ModuleRoute module="food"><FoodPark /></ModuleRoute>} />
              <Route path="/food/courier" element={<ModuleRoute module="food"><DamAlemCourier /></ModuleRoute>} />
              <Route path="/business" element={<ModuleRoute module="business"><BusinessPage /></ModuleRoute>} />
              <Route path="/partners" element={<ModuleRoute module="business"><PartnersPage /></ModuleRoute>} />
              <Route path="/partners/:slug" element={<ModuleRoute module="business"><PartnersPage /></ModuleRoute>} />
              <Route path="/shops" element={<ModuleRoute module="business"><ShopsPage /></ModuleRoute>} />
              <Route path="/shop/:slug" element={<ModuleRoute module="business"><PartnerShopPage /></ModuleRoute>} />
              <Route path="/shop/:slug/cabinet" element={<ModuleRoute module="business"><PartnerShopCabinetPage /></ModuleRoute>} />
              <Route path="/support" element={<SupportPage />} />
              <Route path="/delete-account" element={<DeleteAccount />} />
              <Route path="/report-problem" element={<ReportProblemPage />} />

              {/* Admin panel — accessible via /admin */}
              <Route path="/admin" element={<AdminPanel />} />
              <Route path="/admin/pwa-diagnostics" element={<PwaDiagnostics />} />
              <Route path="/partner/dam-alem/operator" element={<DamOperatorDesktop />} />
              <Route path="/partner/dam-alem" element={<PartnerDamAlemAdmin />} />
              <Route path="/partner/gastronom" element={<PartnerGastronomAdmin />} />
              <Route path="/partner/volna" element={<PartnerVolnaAdmin />} />
              <Route path="/partner/prorab" element={<PartnerProrabAdmin />} />
              <Route path="/partner/pharmacy" element={<PartnerPharmacyAdmin />} />
              {/* Legacy hidden URL — redirect to /admin */}
              <Route path="/system-portal-924" element={<Navigate to="/admin" replace />} />

              {/* Friendly aliases */}
              <Route path="/ads" element={<Navigate to="/announcements" replace />} />
              <Route path="/register" element={<AccountAuth />} />
              <Route path="/login" element={<AccountAuth />} />
              <Route path="/login/google/callback" element={<GoogleAccountCallback />} />
              <Route path="/legal/:doc" element={<LegalPage />} />

              {/* Block common attack paths — redirect to home */}
              <Route path="/dashboard" element={<Navigate to="/" replace />} />
              <Route path="/dashboard/*" element={<Navigate to="/" replace />} />
              <Route path="/panel" element={<Navigate to="/" replace />} />
              <Route path="/panel/*" element={<Navigate to="/" replace />} />
              <Route path="/wp-admin" element={<Navigate to="/" replace />} />
              <Route path="/wp-admin/*" element={<Navigate to="/" replace />} />

              <Route path="/auth/callback" element={<Navigate to="/" replace />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            <FirstPageShown />
          </Suspense>
          </ErrorBoundary>
        </BrowserRouter>
       </SeasonalThemeProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;
