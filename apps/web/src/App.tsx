import { Loader2 } from "lucide-react";
import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import "./lib/fonts";

// Route-level code splitting keeps the first load small; the 3D/editor stack loads on demand.
const HomePage = lazy(() => import("./pages/HomePage").then((m) => ({ default: m.HomePage })));
const EditorPage = lazy(() =>
  import("./editor/EditorPage").then((m) => ({ default: m.EditorPage })),
);
const AboutPage = lazy(() => import("./pages/AboutPage").then((m) => ({ default: m.AboutPage })));
const LoginPage = lazy(() => import("./pages/AuthPages").then((m) => ({ default: m.LoginPage })));
const SignupPage = lazy(() => import("./pages/AuthPages").then((m) => ({ default: m.SignupPage })));
const ShareViewer = lazy(() =>
  import("./pages/SharePage").then((m) => ({ default: m.ShareViewer })),
);
const EmbedPage = lazy(() => import("./pages/SharePage").then((m) => ({ default: m.EmbedPage })));

function Loading() {
  return (
    <div className="flex h-full items-center justify-center text-slate-500">
      <Loader2 className="mr-2 animate-spin" size={18} /> Loading…
    </div>
  );
}

function NotFound() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-600">
      <p className="text-lg font-semibold">Page not found</p>
      <Link to="/" className="text-sm font-medium text-brand-700">
        Back to OpenPack3D
      </Link>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/editor" element={<EditorPage />} />
          <Route path="/editor/:source/:id" element={<EditorPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/s/:slug" element={<ShareViewer />} />
          <Route path="/embed/:slug" element={<EmbedPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <Toaster position="bottom-right" richColors closeButton />
    </BrowserRouter>
  );
}
