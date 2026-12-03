import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import Login from './pages/Login';
import Home from './pages/Home';
import Telegram from './pages/Telegram';
import MoviesPage from './pages/Movies';
import MovieDetail from './pages/MovieDetail';
import AlertsPage from './pages/Alerts';
import AdminPage from './pages/Admin';
import PaymentResult from './pages/PaymentResult';
import DeleteMyData from './pages/DeleteMyData';

// Content pages
import About from './pages/About';
import Contact from './pages/Contact';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import Refunds from './pages/Refunds';
import DMCA from './pages/DMCA';
import FAQ from './pages/FAQ';
import HowItWorks from './pages/HowItWorks';
import Features from './pages/Features';
import Pricing from './pages/Pricing';
import Subscription from './pages/Subscription';

// No login wall: browsing the tracker is open to everyone.
// Sign-in is required to CREATE an alert (and to manage one).
export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        {/* Open tracker experience */}
        <Route path="/" element={<Home />} />
        <Route path="/movies" element={<Home />} />
        <Route path="/movies/:source/:movieId" element={<MovieDetail />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/telegram" element={<Telegram />} />
        <Route path="/dashboard" element={<Home />} />

        {/* Payments */}
        <Route path="/payment/result" element={<PaymentResult />} />

        {/* Content */}
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/cancellation-refunds" element={<Refunds />} />
        <Route path="/refund-policy" element={<Refunds />} />
        <Route path="/dmca" element={<DMCA />} />
        <Route path="/faq" element={<FAQ />} />
        <Route path="/how-it-works" element={<HowItWorks />} />
        <Route path="/features" element={<Features />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/subscription" element={<Subscription />} />
        <Route path="/delete-my-data" element={<DeleteMyData />} />

      </Route>

      <Route path="/webuildin/admin" element={<AdminPage />} />
      {/* Optional auth (never forced) */}
      <Route path="/login" element={<Login />} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
