import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import JourppyLogo from "@/components/jourppy-logo";
import LanguageSelector from "@/components/language-selector";

export default function Landing() {
  const { t } = useLanguage();
  
  return (
    <div className="min-h-screen bg-gradient-to-br from-primary/5 via-accent/5 to-secondary/5">
      {/* Navigation */}
      <nav className="bg-white/80 backdrop-blur-sm shadow-sm border-b border-gray-100 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="flex items-center">
              <JourppyLogo variant="full" size="lg" />
            </div>
            <div className="flex items-center space-x-4">
              <LanguageSelector />
              <Button 
                onClick={() => window.location.href = "/api/login"}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-login"
              >
                {t('nav.login')}
              </Button>
            </div>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="text-center mb-16">
          <h1 className="text-5xl font-bold text-neutral-800 mb-6">
            {t('landing.title')}
          </h1>
          <p className="text-xl text-neutral-600 mb-8 max-w-3xl mx-auto">
            {t('landing.subtitle')}
          </p>
          <Button 
            size="lg"
            onClick={() => window.location.href = "/api/login"}
            className="bg-primary hover:bg-primary/90 text-lg px-8 py-4"
            data-testid="button-get-started"
          >
            {t('landing.getStarted')}
            <i className="fas fa-arrow-right ml-2"></i>
          </Button>
        </div>

        {/* Features Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-16">
          <Card className="border-0 shadow-lg bg-white/60 backdrop-blur-sm hover:shadow-xl transition-all">
            <CardContent className="p-8 text-center">
              <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <i className="fas fa-brain text-primary text-2xl"></i>
              </div>
              <h3 className="text-xl font-semibold mb-3">{t('landing.feature1.title')}</h3>
              <p className="text-neutral-600">
                {t('landing.feature1.description')}
              </p>
            </CardContent>
          </Card>

          <Card className="border-0 shadow-lg bg-white/60 backdrop-blur-sm hover:shadow-xl transition-all">
            <CardContent className="p-8 text-center">
              <div className="w-16 h-16 bg-secondary/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <i className="fas fa-users text-secondary text-2xl"></i>
              </div>
              <h3 className="text-xl font-semibold mb-3">{t('landing.feature2.title')}</h3>
              <p className="text-neutral-600">
                {t('landing.feature2.description')}
              </p>
            </CardContent>
          </Card>

          <Card className="border-0 shadow-lg bg-white/60 backdrop-blur-sm hover:shadow-xl transition-all">
            <CardContent className="p-8 text-center">
              <div className="w-16 h-16 bg-accent/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <i className="fas fa-route text-accent text-2xl"></i>
              </div>
              <h3 className="text-xl font-semibold mb-3">{t('landing.feature3.title')}</h3>
              <p className="text-neutral-600">
                {t('landing.feature3.description')}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* How It Works */}
        <div className="text-center mb-16">
          <h2 className="text-3xl font-bold text-neutral-800 mb-12">{t('landing.howItWorks.title')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            <div className="flex flex-col items-center">
              <div className="w-12 h-12 bg-primary rounded-full flex items-center justify-center mb-4">
                <span className="text-white font-bold">1</span>
              </div>
              <h4 className="font-semibold mb-2">{t('landing.howItWorks.step1.title')}</h4>
              <p className="text-sm text-neutral-600">{t('landing.howItWorks.step1.description')}</p>
            </div>
            <div className="flex flex-col items-center">
              <div className="w-12 h-12 bg-primary rounded-full flex items-center justify-center mb-4">
                <span className="text-white font-bold">2</span>
              </div>
              <h4 className="font-semibold mb-2">{t('landing.howItWorks.step2.title')}</h4>
              <p className="text-sm text-neutral-600">{t('landing.howItWorks.step2.description')}</p>
            </div>
            <div className="flex flex-col items-center">
              <div className="w-12 h-12 bg-primary rounded-full flex items-center justify-center mb-4">
                <span className="text-white font-bold">3</span>
              </div>
              <h4 className="font-semibold mb-2">{t('landing.howItWorks.step3.title')}</h4>
              <p className="text-sm text-neutral-600">{t('landing.howItWorks.step3.description')}</p>
            </div>
            <div className="flex flex-col items-center">
              <div className="w-12 h-12 bg-primary rounded-full flex items-center justify-center mb-4">
                <span className="text-white font-bold">4</span>
              </div>
              <h4 className="font-semibold mb-2">{t('landing.howItWorks.step4.title')}</h4>
              <p className="text-sm text-neutral-600">{t('landing.howItWorks.step4.description')}</p>
            </div>
          </div>
        </div>

        {/* CTA Section */}
        <Card className="border-0 shadow-xl bg-gradient-to-r from-primary to-accent text-white">
          <CardContent className="p-12 text-center">
            <h2 className="text-3xl font-bold mb-4">{t('landing.cta.title')}</h2>
            <p className="text-xl mb-8 opacity-90">
              {t('landing.cta.subtitle')}
            </p>
            <Button 
              size="lg"
              variant="secondary"
              onClick={() => window.location.href = "/api/login"}
              className="bg-white text-primary hover:bg-white/90 text-lg px-8 py-4"
              data-testid="button-cta-start"
            >
              {t('landing.cta.button')}
              <i className="fas fa-rocket ml-2"></i>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
