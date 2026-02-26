import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "wouter";
import Navigation from "@/components/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { useLanguage } from "@/contexts/LanguageContext";
import type { Trip } from "@shared/schema";

export default function Home() {
  const { user } = useAuth();
  const { t } = useLanguage();
  
  const { data: trips, isLoading } = useQuery<Trip[]>({
    queryKey: ["/api/trips"],
  });

  return (
    <div className="min-h-screen bg-neutral-50">
      <Navigation />
      
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Welcome Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-neutral-800 mb-2">
            {user?.firstName 
              ? t('home.welcome').replace('{name}', user.firstName)
              : t('home.welcomeDefault')
            }
          </h1>
          <p className="text-neutral-500">{t('home.subtitle')}</p>
        </div>

        {/* Quick Actions */}
        <div className="mb-8">
          <Link href="/create-trip">
            <Button size="lg" className="bg-primary hover:bg-primary/90" data-testid="button-create-trip">
              <i className="fas fa-plus mr-2"></i>
              {t('home.createNewTrip')}
            </Button>
          </Link>
        </div>

        {/* Trips Grid */}
        <div>
          <h2 className="text-xl font-semibold text-neutral-800 mb-6">{t('home.yourTrips')}</h2>
          
          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <Card key={i}>
                  <CardHeader>
                    <Skeleton className="h-6 w-3/4" />
                    <Skeleton className="h-4 w-1/2" />
                  </CardHeader>
                  <CardContent>
                    <Skeleton className="h-4 w-full mb-2" />
                    <Skeleton className="h-4 w-2/3" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : trips && trips.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {trips.map((trip) => (
                <Card key={trip.id} className="hover:shadow-md transition-shadow cursor-pointer">
                  <CardHeader>
                    <CardTitle className="text-lg">{trip.title}</CardTitle>
                    <p className="text-sm text-neutral-500">
                      {new Date(trip.startDate).toLocaleDateString()} - {new Date(trip.endDate).toLocaleDateString()}
                    </p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      <div className="flex items-center text-sm text-neutral-600">
                        <i className="fas fa-map-marker-alt mr-2 text-primary"></i>
                        {trip.startLocation}
                      </div>
                      <div className="flex items-center text-sm text-neutral-600">
                        <i className="fas fa-flag-checkered mr-2 text-secondary"></i>
                        {trip.endLocation}
                      </div>
                      <div className="flex items-center justify-between mt-4">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                          trip.status === 'draft' ? 'bg-yellow-100 text-yellow-800' :
                          trip.status === 'optimized' ? 'bg-green-100 text-green-800' :
                          'bg-blue-100 text-blue-800'
                        }`}>
                          {trip.status === 'draft' ? t('home.status.draft') : 
                           trip.status === 'optimized' ? t('home.status.optimized') : t('home.status.completed')}
                        </span>
                        <Link href={`/create-trip/${trip.id}`}>
                          <Button variant="outline" size="sm" data-testid={`button-trip-${trip.id}`}>
                            {trip.status === 'draft' ? t('home.continue') : t('home.view')}
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="p-12 text-center">
              <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <i className="fas fa-suitcase text-primary text-2xl"></i>
              </div>
              <h3 className="text-xl font-semibold mb-2">{t('home.noTrips')}</h3>
              <p className="text-neutral-500 mb-6">{t('home.noTripsDescription')}</p>
              <Link href="/create-trip">
                <Button className="bg-primary hover:bg-primary/90" data-testid="button-create-first-trip">
                  <i className="fas fa-plus mr-2"></i>
                  {t('home.createFirstTrip')}
                </Button>
              </Link>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
