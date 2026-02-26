import logoImage from "@assets/Group 13 (1)_1750937502941.png";

interface JourppyLogoProps {
  variant?: 'full' | 'icon';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export default function JourppyLogo({ variant = 'full', size = 'md', className = '' }: JourppyLogoProps) {
  const sizeClasses = {
    sm: 'h-6',
    md: 'h-8',
    lg: 'h-12'
  };

  if (variant === 'icon') {
    return (
      <div className={`${sizeClasses[size]} ${className} flex items-center`}>
        <img 
          src={logoImage} 
          alt="Jourppy" 
          className="h-full w-auto object-contain"
          style={{ 
            clipPath: 'inset(0 85% 0 0)', // Show only the left 15% (J icon part)
            objectFit: 'cover',
            objectPosition: 'left center'
          }}
        />
      </div>
    );
  }

  return (
    <div className={`${sizeClasses[size]} ${className} flex items-center`}>
      <img 
        src={logoImage} 
        alt="Jourppy" 
        className="h-full w-auto object-contain"
      />
    </div>
  );
}