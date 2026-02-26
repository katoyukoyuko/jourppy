import { useAuth } from "@/hooks/useAuth";
import { useLanguage } from "@/contexts/LanguageContext";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import JourppyLogo from "@/components/jourppy-logo";
import LanguageSelector from "@/components/language-selector";
import type { User } from "@shared/schema";

export default function Navigation() {
  const { user } = useAuth() as { user: User | null };
  const { t } = useLanguage();

  const getInitials = (firstName?: string, lastName?: string) => {
    const first = firstName?.[0] || '';
    const last = lastName?.[0] || '';
    return (first + last).toUpperCase() || 'U';
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      // Redirect to landing page after logout
      window.location.href = '/';
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  return (
    <nav className="bg-white shadow-sm border-b border-gray-100 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">
          <div className="flex items-center space-x-8">
            <Link href="/">
              <div className="flex items-center cursor-pointer">
                <JourppyLogo variant="full" size="lg" />
              </div>
            </Link>
            <div className="hidden md:flex space-x-6">
              <Link href="/" className="text-neutral-500 hover:text-neutral-800 transition-colors">
                {t('nav.myTrips')}
              </Link>
              <span className="text-neutral-500 hover:text-neutral-800 transition-colors cursor-pointer">
                {t('nav.dashboard')}
              </span>
            </div>
          </div>
          <div className="flex items-center space-x-4">
            <LanguageSelector />
            <button className="text-neutral-500 hover:text-neutral-800 transition-colors">
              <i className="fas fa-bell text-lg"></i>
            </button>
            <div className="relative group">
              <div className="w-8 h-8 bg-primary rounded-full flex items-center justify-center cursor-pointer">
                <span className="text-white text-sm font-medium">
                  {user?.profileImageUrl ? (
                    <img 
                      src={user.profileImageUrl} 
                      alt="Profile" 
                      className="w-8 h-8 rounded-full object-cover"
                    />
                  ) : (
                    getInitials(user?.firstName ?? undefined, user?.lastName ?? undefined)
                  )}
                </span>
              </div>
              <div className="absolute right-0 mt-2 w-48 bg-white rounded-md shadow-lg py-1 z-50 hidden group-hover:block">
                <div className="px-4 py-2 text-sm text-gray-700 border-b">
                  {user?.firstName || ''} {user?.lastName || ''}
                  <div className="text-xs text-gray-500">{user?.email || ''}</div>
                </div>
                <a href="#" className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">
                  {t('nav.profile')}
                </a>
                <button
                  onClick={handleLogout}
                  className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  {t('nav.logout')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </nav>
  );
}
