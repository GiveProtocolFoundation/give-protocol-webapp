import React from "react";

interface CharityHeroSectionProps {
  image: string;
  title: string;
  description: string;
  country?: string;
  verified?: boolean;
}

/**
 * Charity-specific hero banner with an optional country label and verification badge.
 * @param props - Component props.
 * @param props.image - Source URL for the background image.
 * @param props.title - Charity name displayed prominently.
 * @param props.description - Charity tagline or short description.
 * @param props.country - Optional country label shown above the title.
 * @param props.verified - When `true`, renders a "Verified" badge.
 * @returns The charity hero section element.
 */
export const CharityHeroSection: React.FC<CharityHeroSectionProps> = ({
  image,
  title,
  description,
  country,
  verified,
}) => {
  return (
    <div className="relative min-h-[16rem] sm:min-h-[20rem] flex flex-col justify-end rounded-xl overflow-hidden mb-6 mx-4 sm:mx-6 lg:mx-8 mt-4 sm:mt-8 bg-slate-900">
      <img
        src={image}
        alt={title}
        className="absolute inset-0 w-full h-full object-cover"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/25"
      />
      <div className="relative z-10 flex flex-col justify-end p-5 sm:p-8 text-white">
        {verified && (
          <span className="px-3 py-1 bg-green-500 text-gray-900 text-sm font-medium rounded-full self-start mb-2">
            Verified
          </span>
        )}
        {country && (
          <span className="text-sm text-white/90 mb-2">{country}</span>
        )}
        <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold mb-2 leading-tight break-words">
          {title}
        </h1>
        <p className="text-sm sm:text-base md:text-lg text-white/90 leading-relaxed">
          {description}
        </p>
      </div>
    </div>
  );
};
