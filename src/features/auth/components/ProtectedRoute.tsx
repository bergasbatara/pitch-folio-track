import {canVisit,landing} from '@/features/workspace/roles';
import { Navigate,useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useOnboarding } from '@/features/onboarding';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { user, isLoading } = useAuth();
  const {pathname}=useLocation();
  const { role,completed, isLoading: isOnboardingLoading } = useOnboarding();

  if (isLoading || (user && isOnboardingLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Redirect to onboarding if not completed
  if (!completed) {
    return <Navigate to="/onboarding/welcome" replace />;
  }

  if(!canVisit(role,pathname))return <Navigate to={pathname==='/'?landing(role):'/tim'} replace/>;
  return <>{children}</>;
}
