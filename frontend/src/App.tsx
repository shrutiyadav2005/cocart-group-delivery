import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { wakeBackend } from './lib/api';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { SocketProvider } from './context/SocketContext';
import { Navbar } from './components/layout/Navbar';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { ToastContainer } from './components/ui/ToastContainer';

import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { HomePage } from './pages/HomePage';
import { ProductDetailsPage } from './pages/ProductDetailsPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { GroupDiscoveryPage } from './pages/GroupDiscoveryPage';
import { CreateGroupPage } from './pages/CreateGroupPage';
import { GroupDashboardPage } from './pages/GroupDashboardPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { FinalPaymentPage } from './pages/FinalPaymentPage';
import { GroupChatPage } from './pages/GroupChatPage';
import { OrderConfirmationPage } from './pages/OrderConfirmationPage';
import { PackagingAdminPage } from './pages/PackagingAdminPage';
import { DeliveryPartnerPage } from './pages/DeliveryPartnerPage';
import { DeliveryTrackingPage } from './pages/DeliveryTrackingPage';
import { OrderHistoryPage } from './pages/OrderHistoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { CancellationFeesPage } from './pages/CancellationFeesPage';

export const App: React.FC = () => {
  useEffect(() => {
    void wakeBackend();
  }, []);

  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <SocketProvider>
            <div className="min-h-screen flex flex-col bg-[#f4f7fc]">
              <Navbar />
              <ToastContainer />
              <main className="flex-1">
                <Routes>
                  {/* Public / Storefront */}
                  <Route path="/" element={<HomePage />} />
                  <Route path="/products/:id" element={<ProductDetailsPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />

                  {/* Authenticated Student Routes */}
                  <Route
                    path="/cart"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <CartPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/checkout"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <CheckoutPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/groups/discover"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <GroupDiscoveryPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/groups/create"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <CreateGroupPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/groups/:id"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <GroupDashboardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/groups/:id/payment"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <FinalPaymentPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/groups/:id/chat"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <GroupChatPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/orders"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <OrderHistoryPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/orders/confirmation/:groupId"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <OrderConfirmationPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/tracking/:orderId"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <DeliveryTrackingPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/cancellation-fees"
                    element={
                      <ProtectedRoute roles={['student']}>
                        <CancellationFeesPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Shared Authenticated Routes */}
                  <Route
                    path="/notifications"
                    element={
                      <ProtectedRoute>
                        <NotificationsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/profile"
                    element={
                      <ProtectedRoute>
                        <ProfilePage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Packaging / Admin Role */}
                  <Route
                    path="/admin/packaging"
                    element={
                      <ProtectedRoute roles={['admin']}>
                        <PackagingAdminPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Delivery Partner Role */}
                  <Route
                    path="/delivery/dashboard"
                    element={
                      <ProtectedRoute roles={['delivery_partner']}>
                        <DeliveryPartnerPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </main>
              <MobileBottomNav />
            </div>
          </SocketProvider>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
};

export default App;
