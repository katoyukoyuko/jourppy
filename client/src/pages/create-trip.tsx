import { useState, useEffect } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useLanguage } from "@/contexts/LanguageContext";
import Navigation from "@/components/navigation";
import Step1TravelDetails from "@/components/trip-planning/step1-travel-details";
import Step2Accommodation from "@/components/trip-planning/step2-accommodation";
import Step3Wishlist from "@/components/trip-planning/step3-wishlist";
import Step4Optimize from "@/components/trip-planning/step4-optimize";
import type { Trip } from "@shared/schema";

const useSteps = () => {
  const { t } = useLanguage();
  return [
    { number: 1, title: t('step1.shortTitle'), component: Step1TravelDetails },
    { number: 2, title: t('step2.shortTitle'), component: Step2Accommodation },
    { number: 3, title: t('step3.shortTitle'), component: Step3Wishlist },
    { number: 4, title: t('step4.shortTitle'), component: Step4Optimize },
  ];
};

export default function CreateTrip() {
  const { id } = useParams();
  const [location] = useLocation();
  const { t } = useLanguage();
  const STEPS = useSteps();
  const [currentStep, setCurrentStep] = useState(() => {
    // If URL contains "optimize", start at step 4
    if (location.includes('/optimize')) {
      return 4;
    }
    return 1;
  });
  const [tripId, setTripId] = useState<number | null>(id ? parseInt(id) : null);
  
  const { data: trip, isLoading } = useQuery<Trip>({
    queryKey: [`/api/trips/${tripId}`],
    enabled: !!tripId,
  });

  useEffect(() => {
    if (trip && trip.status === 'optimized' && !location.includes('/optimize')) {
      setCurrentStep(4);
    }
  }, [trip, location]);

  const handleStepComplete = (step: number, data?: any) => {
    if (step === 1 && data?.tripId) {
      setTripId(data.tripId);
    }
    if (step < 4) {
      setCurrentStep(step + 1);
    }
  };

  const handleStepBack = (step: number) => {
    if (step > 1) {
      setCurrentStep(step - 1);
    }
  };

  const CurrentStepComponent = STEPS[currentStep - 1].component;

  return (
    <div className="min-h-screen bg-neutral-50">
      <Navigation />
      
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Page Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-neutral-800 mb-2">
            {tripId ? t('trip.edit.title') : t('trip.create.title')}
          </h1>
          <p className="text-neutral-500">
            {t('trip.create.subtitle')}
          </p>
        </div>

        {/* Progress Indicator */}
        <div className="mb-8">
          <div className="grid grid-cols-4 gap-2 sm:gap-4 max-w-3xl">
            {STEPS.map((step, index) => (
              <div key={step.number} className="flex flex-col items-center relative">
                <div className={`w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 mb-2 ${
                  currentStep >= step.number 
                    ? 'bg-primary text-white' 
                    : 'bg-gray-200 text-gray-500'
                }`}>
                  <span className="text-sm font-semibold">{step.number}</span>
                </div>
                <span className={`text-xs font-medium text-center leading-tight px-1 ${
                  currentStep >= step.number 
                    ? 'text-primary' 
                    : 'text-gray-500'
                }`}>
                  {step.title}
                </span>
                {index < STEPS.length - 1 && (
                  <div className="absolute top-6 left-1/2 transform translate-x-6 w-8 sm:w-12 h-0.5 bg-gray-200 hidden sm:block"></div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Step Content */}
        <CurrentStepComponent
          tripId={tripId}
          trip={trip}
          isLoading={isLoading}
          onStepComplete={handleStepComplete}
          onStepBack={handleStepBack}
          currentStep={currentStep}
        />
      </div>
    </div>
  );
}
